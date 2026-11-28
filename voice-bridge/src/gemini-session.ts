import { GoogleGenAI, LiveServerMessage, Modality, Session } from '@google/genai';
import { AudioStreamBridge } from './audio.js';
import { VoiceBridgeConfig } from './config.js';
import { buildSystemInstruction } from './prompt.js';
import { VOICE_TOOL_DECLARATIONS, VoiceToolContext, executeVoiceTool } from './tools.js';

function getNyDateParts(now: Date = new Date()): {
  nowNyIso: string;
  nyTodayDateKey: string;
  nyTomorrowDateKey: string;
} {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const nyTodayDateKey = `${parts.year}-${parts.month}-${parts.day}`;
  const tomorrowUtc = new Date(`${nyTodayDateKey}T12:00:00Z`);
  tomorrowUtc.setUTCDate(tomorrowUtc.getUTCDate() + 1);
  const nyTomorrowDateKey = tomorrowUtc.toISOString().slice(0, 10);
  const nowNyIso = `${nyTodayDateKey}T${parts.hour}:${parts.minute}:${parts.second} (America/New_York)`;
  return { nowNyIso, nyTodayDateKey, nyTomorrowDateKey };
}

export interface GeminiVoiceSessionCallbacks {
  onAudioOut: (base64Ulaw: string) => void;
  onInterrupted: () => void;
  onRequestHangup?: (reason: string) => void;
  onError?: (err: Error) => void;
  onClose?: (reason: string) => void;
}

export class GeminiVoiceSession {
  private readonly ai: GoogleGenAI;
  private readonly config: VoiceBridgeConfig;
  private readonly toolCtx: VoiceToolContext;
  private readonly callbacks: GeminiVoiceSessionCallbacks;
  private session: Session | null = null;
  private closed = false;
  private resumptionHandle: string | undefined;
  private allowResumption = true;
  private reconnecting = false;
  private lastModelAudioAtMs = Date.now();
  private readonly audioBridge = new AudioStreamBridge();

  constructor(opts: {
    config: VoiceBridgeConfig;
    callerNumber: string;
    callSid: string;
    callbacks: GeminiVoiceSessionCallbacks;
    dryRun?: boolean;
  }) {
    this.config = opts.config;
    this.callbacks = opts.callbacks;
    this.ai = new GoogleGenAI({
      apiKey: opts.config.geminiApiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });
    this.toolCtx = {
      config: opts.config,
      callerNumber: opts.callerNumber,
      callSid: opts.callSid,
      smsSentCount: 0,
      callbackLoggedCount: 0,
      toolCallCount: 0,
      dryRun: opts.dryRun,
      onRequestHangup: opts.callbacks.onRequestHangup,
    };
  }

  getLastModelAudioAtMs(): number {
    return this.lastModelAudioAtMs;
  }

  disableResumption(): void {
    this.allowResumption = false;
  }

  getStats(): { smsSentCount: number; toolCallCount: number } {
    return {
      smsSentCount: this.toolCtx.smsSentCount,
      toolCallCount: this.toolCtx.toolCallCount,
    };
  }

  async connect(resumeHandle?: string): Promise<void> {
    if (this.closed) return;

    const { nowNyIso, nyTodayDateKey, nyTomorrowDateKey } = getNyDateParts();
    const systemInstruction = buildSystemInstruction({
      nowNyIso,
      nyTodayDateKey,
      nyTomorrowDateKey,
      callerNumber: this.toolCtx.callerNumber,
    });

    this.session = await this.ai.live.connect({
      model: this.config.geminiLiveModel,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: this.config.geminiVoiceName,
            },
          },
        },
        systemInstruction,
        tools: [{ functionDeclarations: VOICE_TOOL_DECLARATIONS }],
        contextWindowCompression: {
          slidingWindow: {},
        },
        sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
      },
      callbacks: {
        onmessage: (msg: LiveServerMessage) => {
          void this.handleServerMessage(msg);
        },
        onerror: (ev: ErrorEvent) => {
          const err =
            ev.error instanceof Error
              ? ev.error
              : new Error(ev.message || 'Gemini Live WebSocket error');
          this.callbacks.onError?.(err);
        },
        onclose: (ev: CloseEvent) => {
          if (!this.closed && !this.reconnecting) {
            this.callbacks.onClose?.(ev.reason || `code=${ev.code}`);
          }
        },
      },
    });
  }

  private async handleServerMessage(msg: LiveServerMessage): Promise<void> {
    if (this.closed) return;

    if (msg.sessionResumptionUpdate?.newHandle && msg.sessionResumptionUpdate.resumable !== false) {
      this.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
    }

    if (msg.goAway && this.allowResumption && !this.reconnecting && this.resumptionHandle) {
      void this.reconnectWithHandle();
    }

    if (msg.serverContent?.interrupted) {
      this.audioBridge.resetOutput();
      this.callbacks.onInterrupted();
    }

    const parts = msg.serverContent?.modelTurn?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (part.inlineData?.data) {
          const pcm24k = Buffer.from(part.inlineData.data, 'base64');
          const ulaw8k = this.audioBridge.processGeminiPcm24k(pcm24k);
          if (ulaw8k.length > 0) {
            this.lastModelAudioAtMs = Date.now();
            this.callbacks.onAudioOut(ulaw8k.toString('base64'));
          }
        }
      }
    }

    const functionCalls = msg.toolCall?.functionCalls;
    if (Array.isArray(functionCalls) && functionCalls.length > 0) {
      const functionResponses = await Promise.all(
        functionCalls.map(async (call) => {
          const fnName = call.name || '';
          const args = (call.args && typeof call.args === 'object'
            ? call.args
            : {}) as Record<string, unknown>;
          let result: Record<string, unknown>;
          try {
            result = await executeVoiceTool(fnName, args, this.toolCtx);
          } catch (err) {
            result = {
              ok: false,
              error: err instanceof Error ? err.message : 'Tool execution error',
            };
          }
          return {
            id: call.id,
            name: fnName,
            response: { result },
          };
        })
      );

      if (!this.closed && this.session) {
        this.session.sendToolResponse({ functionResponses });
      }
    }
  }

  private async reconnectWithHandle(): Promise<void> {
    if (this.closed || this.reconnecting || !this.resumptionHandle) return;
    this.reconnecting = true;
    const oldSession = this.session;
    const handle = this.resumptionHandle;
    try {
      await this.connect(handle);
      oldSession?.close();
    } catch (err) {
      this.callbacks.onError?.(
        err instanceof Error ? err : new Error('Session resumption reconnect failed')
      );
    } finally {
      this.reconnecting = false;
    }
  }

  triggerInitialGreeting(): void {
    this.sendTextTurn(
      'The phone call just connected. Please deliver the bilingual opening greeting now.'
    );
  }

  sendTextTurn(text: string): void {
    if (this.closed || !this.session) return;
    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text }] }],
      turnComplete: true,
    });
  }

  sendCallerAudioUlaw(base64Ulaw: string): void {
    if (this.closed || !this.session || !base64Ulaw) return;
    const ulawBuf = Buffer.from(base64Ulaw, 'base64');
    if (ulawBuf.length === 0) return;
    const pcm16k = this.audioBridge.processTwilioUlaw8k(ulawBuf);
    this.session.sendRealtimeInput({
      audio: {
        data: pcm16k.toString('base64'),
        mimeType: 'audio/pcm;rate=16000',
      },
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.session?.close();
    } catch {
      // ignore close errors
    }
    this.session = null;
  }
}
