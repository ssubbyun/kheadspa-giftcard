import zlib from 'zlib';
import { encodeCode128B } from './barcode';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Precomputed CRC-32 table for PNG chunks (ISO 3309 / ITU-T V.42)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export interface Code128PngResult {
  buffer: Buffer;
  base64: string;
  width: number;
  height: number;
}

/**
 * 이메일 클라이언트(Gmail/Outlook/Apple Mail/Naver) 호환을 위해
 * 순수 JS + Node 내장 zlib로 ISO/IEC 15417 Code 128B 24-bit RGB PNG를 생성합니다.
 * 외부 네이티브 의존성(canvas/sharp 등) 불필요.
 */
export function generateCode128PngBuffer(
  text: string,
  opts?: { height?: number; moduleWidth?: number; paddingY?: number }
): Code128PngResult {
  const barHeight = Math.max(24, Math.floor(opts?.height ?? 68));
  const moduleWidth = Math.max(1, Math.floor(opts?.moduleWidth ?? 2));
  const paddingY = Math.max(4, Math.floor(opts?.paddingY ?? 10));

  const encoded = encodeCode128B(text);
  if (!encoded.cleanText || encoded.totalModules <= 0) {
    throw new Error('Cannot generate Code 128B PNG for empty text.');
  }

  const width = encoded.totalModules * moduleWidth;
  const height = barHeight + paddingY * 2;
  const stride = 1 + width * 3; // 1 filter byte + 3 RGB bytes per pixel

  // Build one white padding scanline and one barcode scanline
  const whiteRow = Buffer.alloc(stride, 0xff);
  whiteRow[0] = 0x00; // PNG filter type 0 (None)

  const barRow = Buffer.alloc(stride, 0xff);
  barRow[0] = 0x00; // PNG filter type 0 (None)

  let cursor = encoded.quietModules;
  for (const pat of encoded.barPatterns) {
    for (let i = 0; i < pat.length; i++) {
      const widthModules = Number(pat[i]);
      const isBar = i % 2 === 0;
      if (isBar) {
        const startX = cursor * moduleWidth;
        const endX = (cursor + widthModules) * moduleWidth;
        for (let x = startX; x < endX; x++) {
          const offset = 1 + x * 3;
          barRow[offset] = 0x00;
          barRow[offset + 1] = 0x00;
          barRow[offset + 2] = 0x00;
        }
      }
      cursor += widthModules;
    }
  }

  const rawImage = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const srcRow = y < paddingY || y >= paddingY + barHeight ? whiteRow : barRow;
    srcRow.copy(rawImage, y * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth: 8
  ihdr[9] = 2; // color type: 2 (Truecolor RGB — maximum email client compatibility)
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none

  const compressed = zlib.deflateSync(rawImage, { level: 9 });

  const buffer = Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);

  return {
    buffer,
    base64: buffer.toString('base64'),
    width,
    height,
  };
}

export function generateCode128PngBase64(
  text: string,
  opts?: { height?: number; moduleWidth?: number; paddingY?: number }
): string {
  return generateCode128PngBuffer(text, opts).base64;
}
