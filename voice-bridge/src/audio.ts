/**
 * Pure Node.js DSP audio converters between Twilio Media Streams (8kHz G.711 u-law)
 * and Google Gemini Live API (16kHz PCM16 LE input / 24kHz PCM16 LE output).
 *
 * Includes stateful streaming FIR anti-alias filtering and cross-chunk buffering
 * to eliminate packet-boundary clicks and high-frequency aliasing in phone calls.
 */

const ULAW_BIAS = 0x84;
const ULAW_CLIP = 32635;

// Precomputed 256-entry G.711 u-law -> 16-bit signed linear PCM lookup table
const ULAW_TO_PCM16 = new Int16Array(256);

for (let i = 0; i < 256; i++) {
  const mu = ~i & 0xff;
  const sign = mu & 0x80;
  const exponent = (mu >> 4) & 0x07;
  const mantissa = mu & 0x0f;
  let sample = ((mantissa << 3) + ULAW_BIAS) << exponent;
  sample -= ULAW_BIAS;
  ULAW_TO_PCM16[i] = sign !== 0 ? -sample : sample;
}

// 15-tap Hann-windowed sinc low-pass FIR kernel for 24kHz -> 8kHz decimation (fc = 3400 Hz)
const FIR_TAP_COUNT = 15;
const FIR_KERNEL = new Float64Array(FIR_TAP_COUNT);
{
  const fc = 3400 / 24000;
  const half = (FIR_TAP_COUNT - 1) / 2;
  let sum = 0;
  for (let n = 0; n < FIR_TAP_COUNT; n++) {
    const k = n - half;
    const sinc = k === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * k) / (Math.PI * k);
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (FIR_TAP_COUNT - 1)));
    FIR_KERNEL[n] = sinc * hann;
    sum += FIR_KERNEL[n];
  }
  for (let n = 0; n < FIR_TAP_COUNT; n++) {
    FIR_KERNEL[n] /= sum;
  }
}

export function ulawByteToPcm16(ulawByte: number): number {
  return ULAW_TO_PCM16[ulawByte & 0xff];
}

export function computeUlawFrameRms(ulawBuf: Buffer): number {
  if (ulawBuf.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < ulawBuf.length; i++) {
    const sample = ULAW_TO_PCM16[ulawBuf[i]];
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / ulawBuf.length);
}

export function pcm16SampleToUlaw(sample: number): number {
  let s = sample | 0;
  let sign = 0;
  if (s < 0) {
    sign = 0x80;
    s = -s;
  }
  if (s > ULAW_CLIP) {
    s = ULAW_CLIP;
  }
  s += ULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (s & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    // find highest active segment
  }
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

/**
 * Decodes 8kHz G.711 u-law bytes into 16kHz 16-bit signed little-endian PCM
 * via 2x linear interpolation (output length = input.length * 4 bytes).
 */
export function ulaw8kToPcm16k(ulawBuf: Buffer): Buffer {
  const count = ulawBuf.length;
  if (count === 0) return Buffer.alloc(0);

  const out = Buffer.allocUnsafe(count * 4);
  for (let i = 0; i < count; i++) {
    const s0 = ULAW_TO_PCM16[ulawBuf[i]];
    const s1 = i + 1 < count ? ULAW_TO_PCM16[ulawBuf[i + 1]] : s0;
    const mid = (s0 + s1) >> 1;
    const offset = i * 4;
    out.writeInt16LE(s0, offset);
    out.writeInt16LE(mid, offset + 2);
  }
  return out;
}

/**
 * Downsamples 24kHz 16-bit signed little-endian PCM (3x -> 8kHz) using
 * a 3-sample box anti-alias filter and encodes to G.711 u-law bytes.
 */
export function pcm24kToUlaw8k(pcmBuf: Buffer): Buffer {
  const totalSamples = Math.floor(pcmBuf.length / 2);
  const outSamples = Math.floor(totalSamples / 3);
  if (outSamples === 0) return Buffer.alloc(0);

  const out = Buffer.allocUnsafe(outSamples);
  for (let i = 0; i < outSamples; i++) {
    const base = i * 6;
    const s0 = pcmBuf.readInt16LE(base);
    const s1 = pcmBuf.readInt16LE(base + 2);
    const s2 = pcmBuf.readInt16LE(base + 4);
    const avg = Math.round((s0 + s1 + s2) / 3);
    out[i] = pcm16SampleToUlaw(avg);
  }
  return out;
}

/**
 * Stateful streaming audio converter for a single call session.
 * Eliminates cross-chunk discontinuities and high-frequency aliasing.
 */
export class AudioStreamBridge {
  private outByteRemainder: number | null = null;
  private outSampleQueue: number[] = [];
  private readonly firHistory = new Float64Array(FIR_TAP_COUNT);

  private hasLastInSample = false;
  private lastInSample = 0;

  /**
   * Converts arbitrary-sized 24kHz PCM16 LE chunks from Gemini Live into
   * smooth anti-aliased 8kHz G.711 u-law bytes for Twilio Media Streams.
   */
  processGeminiPcm24k(pcmChunk: Buffer): Buffer {
    if (pcmChunk.length === 0) return Buffer.alloc(0);

    let offset = 0;
    if (this.outByteRemainder !== null) {
      const combined = (pcmChunk[0] << 8) | this.outByteRemainder;
      const signed = combined >= 0x8000 ? combined - 0x10000 : combined;
      this.outSampleQueue.push(signed);
      this.outByteRemainder = null;
      offset = 1;
    }

    const remainingBytes = pcmChunk.length - offset;
    const alignedBytes = remainingBytes - (remainingBytes % 2);
    for (let i = 0; i < alignedBytes; i += 2) {
      this.outSampleQueue.push(pcmChunk.readInt16LE(offset + i));
    }

    if (remainingBytes % 2 === 1) {
      this.outByteRemainder = pcmChunk[pcmChunk.length - 1];
    }

    const outCount = Math.floor(this.outSampleQueue.length / 3);
    if (outCount === 0) return Buffer.alloc(0);

    const out = Buffer.allocUnsafe(outCount);
    let readIdx = 0;
    for (let o = 0; o < outCount; o++) {
      // Shift 3 new 24kHz samples through the 15-tap FIR delay line
      for (let step = 0; step < 3; step++) {
        this.firHistory.copyWithin(0, 1);
        this.firHistory[FIR_TAP_COUNT - 1] = this.outSampleQueue[readIdx++];
      }

      let acc = 0;
      for (let t = 0; t < FIR_TAP_COUNT; t++) {
        acc += this.firHistory[t] * FIR_KERNEL[t];
      }

      const clamped = Math.max(-32767, Math.min(32767, Math.round(acc)));
      out[o] = pcm16SampleToUlaw(clamped);
    }

    // Keep unconsumed 0..2 tail samples seamlessly for the next chunk
    this.outSampleQueue = this.outSampleQueue.slice(readIdx);
    return out;
  }

  /**
   * Clears outbound FIR and sample buffers when Gemini interrupts speech (barge-in).
   */
  resetOutput(): void {
    this.outByteRemainder = null;
    this.outSampleQueue = [];
    this.firHistory.fill(0);
  }

  /**
   * Converts 8kHz G.711 u-law packets from Twilio into 16kHz PCM16 LE chunks
   * with continuous cross-packet linear interpolation.
   */
  processTwilioUlaw8k(ulawChunk: Buffer): Buffer {
    const count = ulawChunk.length;
    if (count === 0) return Buffer.alloc(0);

    const out = Buffer.allocUnsafe(count * 4);
    let writeOffset = 0;

    for (let i = 0; i < count; i++) {
      const sample = ULAW_TO_PCM16[ulawChunk[i]];
      if (this.hasLastInSample) {
        const mid = (this.lastInSample + sample) >> 1;
        out.writeInt16LE(mid, writeOffset);
        out.writeInt16LE(sample, writeOffset + 2);
      } else {
        out.writeInt16LE(sample, writeOffset);
        out.writeInt16LE(sample, writeOffset + 2);
        this.hasLastInSample = true;
      }
      this.lastInSample = sample;
      writeOffset += 4;
    }

    return out;
  }
}
