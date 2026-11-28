import http, { IncomingMessage, ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { computeUlawFrameRms } from './audio.js';
import { VoiceBridgeConfig, loadConfig } from './config.js';
import { GeminiVoiceSession } from './gemini-session.js';
import { CallAbuseGuard, terminateTwilioCall } from './guard.js';
import {
  buildFallbackTwiML,
  buildRateLimitedTwiML,
  buildTwiMLStreamResponse,
  verifyTwilioSignature,
} from './twilio-security.js';

const SPEECH_RMS_THRESHOLD = 350;

function maskPhone(phone: string): string {
  const clean = (phone || '').trim();
  if (clean.length <= 6) return '***';
  return `${clean.slice(0, 4)}***${clean.slice(-4)}`;
}

async function readRequestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseFormBody(rawBody: string): Record<string, string> {
  const params: Record<string, string> = {};
  const sp = new URLSearchParams(rawBody);
  for (const [k, v] of sp.entries()) {
    params[k] = v;
  }
  return params;
}

function resolveExternalRequestUrl(req: IncomingMessage, config: VoiceBridgeConfig): {
  httpUrl: string;
  wsStreamUrl: string;
} {
  const reqPath = req.url || '/twilio/voice';
  if (config.publicBaseUrl) {
    const httpUrl = `${config.publicBaseUrl}${reqPath}`;
    const wsBase = config.publicBaseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return { httpUrl, wsStreamUrl: `${wsBase}/twilio/stream` };
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.trim()
      ? protoHeader.split(',')[0].trim()
      : 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost';
  const wsProto = proto === 'http' ? 'ws' : 'wss';
  return {
    httpUrl: `${proto}://${host}${reqPath}`,
    wsStreamUrl: `${wsProto}://${host}/twilio/stream`,
  };
}

interface TwilioStreamMessage {
  event: 'connected' | 'start' | 'media' | 'stop' | 'mark';
  streamSid?: string;
  start?: {
    streamSid?: string;
    callSid?: string;
    customParameters?: Record<string, string>;
  };
  media?: {
    payload?: string;
  };
}

export function createVoiceBridgeServer(config: VoiceBridgeConfig = loadConfig()): {
  server: http.Server;
  wss: WebSocketServer;
  guard: CallAbuseGuard;
} {
  const wss = new WebSocketServer({ noServer: true });
  const guard = new CallAbuseGuard({
    maxCallsPerHourPerCaller: config.maxCallsPerHourPerCaller,
    maxCallsPerDayPerCaller: config.maxCallsPerDayPerCaller,
    maxConcurrentCalls: config.maxConcurrentCalls,
    blockedCallerNumbers: config.blockedCallerNumbers,
  });

  const server = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || 'GET').toUpperCase();
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;

    if (method === 'GET' && pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'kheadspa-voice-bridge',
          model: config.geminiLiveModel,
          voice: config.geminiVoiceName,
          kheadspaApiBaseUrl: config.kheadspaApiBaseUrl,
          activeCalls: guard.getActiveCallCount(),
          limits: {
            maxCallDurationSec: config.maxCallDurationSec,
            idleHangupSec: config.idleHangupSec,
            maxCallsPerHourPerCaller: config.maxCallsPerHourPerCaller,
            maxCallsPerDayPerCaller: config.maxCallsPerDayPerCaller,
            maxConcurrentCalls: config.maxConcurrentCalls,
          },
          configured: {
            gemini: Boolean(config.geminiApiKey),
            twilio: Boolean(config.twilioAuthToken),
            quo: Boolean(config.quoApiKey && config.quoFromNumber),
            resend: Boolean(config.resendApiKey),
          },
        })
      );
      return;
    }

    if (method === 'POST' && pathname === '/twilio/voice') {
      const rawBody = await readRequestBody(req);
      const params = parseFormBody(rawBody);
      const { httpUrl, wsStreamUrl } = resolveExternalRequestUrl(req, config);

      if (config.twilioValidateSignature) {
        const sig = req.headers['x-twilio-signature'];
        const sigStr = Array.isArray(sig) ? sig[0] : sig;
        const valid = verifyTwilioSignature(config.twilioAuthToken, sigStr, httpUrl, params);
        if (!valid) {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Forbidden: Invalid Twilio signature');
          return;
        }
      }

      if (!config.geminiApiKey) {
        res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
        res.end(buildFallbackTwiML());
        return;
      }

      const callerNumber = params.From || '';
      const callSid = params.CallSid || 'unknown';

      const guardCheck = guard.checkAndRecordInboundCall(callerNumber);
      if (!guardCheck.allowed) {
        console.warn(
          JSON.stringify({
            event: 'voice_call_rejected',
            callSid,
            callerMasked: maskPhone(callerNumber),
            reason: guardCheck.reason,
          })
        );
        res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
        res.end(buildRateLimitedTwiML());
        return;
      }

      const twiml = buildTwiMLStreamResponse({
        wsUrl: wsStreamUrl,
        callerNumber,
        callSid,
      });

      res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
      res.end(twiml);
      return;
    }

    if (method === 'POST' && pathname === '/twilio/fallback') {
      res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
      res.end(buildFallbackTwiML());
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname !== '/twilio/stream') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    let streamSid = '';
    let callSid = 'unknown';
    let callerNumber = '';
    const startedAtMs = Date.now();
    let lastCallerSpeechAtMs = Date.now();
    let idlePromptSent = false;
    let slotAcquired = false;
    let ending = false;
    let geminiSession: GeminiVoiceSession | null = null;
    let wrapUpTimer: ReturnType<typeof setTimeout> | null = null;
    let hardStopTimer: ReturnType<typeof setTimeout> | null = null;
    let hangupDelayTimer: ReturnType<typeof setTimeout> | null = null;
    let idleInterval: ReturnType<typeof setInterval> | null = null;

    const clearAllTimers = () => {
      if (wrapUpTimer) clearTimeout(wrapUpTimer);
      if (hardStopTimer) clearTimeout(hardStopTimer);
      if (hangupDelayTimer) clearTimeout(hangupDelayTimer);
      if (idleInterval) clearInterval(idleInterval);
      wrapUpTimer = null;
      hardStopTimer = null;
      hangupDelayTimer = null;
      idleInterval = null;
    };

    const cleanup = (reason: string) => {
      clearAllTimers();
      if (slotAcquired) {
        guard.releaseActiveCall();
        slotAcquired = false;
      }
      if (geminiSession) {
        const stats = geminiSession.getStats();
        geminiSession.close();
        geminiSession = null;
        console.log(
          JSON.stringify({
            event: 'voice_call_ended',
            callSid,
            callerMasked: maskPhone(callerNumber),
            durationSec: Math.round((Date.now() - startedAtMs) / 1000),
            toolCallCount: stats.toolCallCount,
            smsSentCount: stats.smsSentCount,
            reason,
          })
        );
      }
    };

    const endCall = (reason: string, delayMs: number) => {
      if (ending) return;
      ending = true;
      const finalize = async () => {
        if (config.twilioAccountSid && config.twilioAuthToken && callSid !== 'unknown') {
          await terminateTwilioCall({
            accountSid: config.twilioAccountSid,
            authToken: config.twilioAuthToken,
            callSid,
          });
        }
        cleanup(reason);
        if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      };

      if (delayMs > 0) {
        hangupDelayTimer = setTimeout(() => {
          void finalize();
        }, delayMs);
        hangupDelayTimer.unref?.();
      } else {
        void finalize();
      }
    };

    ws.on('message', async (rawData) => {
      let msg: TwilioStreamMessage;
      try {
        msg = JSON.parse(rawData.toString()) as TwilioStreamMessage;
      } catch {
        return;
      }

      if (msg.event === 'start') {
        streamSid = msg.start?.streamSid || msg.streamSid || '';
        callSid = msg.start?.callSid || msg.start?.customParameters?.callSid || 'unknown';
        callerNumber = msg.start?.customParameters?.callerNumber || '';

        if (!guard.acquireActiveCall()) {
          console.warn(
            JSON.stringify({
              event: 'voice_stream_rejected_concurrency',
              callSid,
              callerMasked: maskPhone(callerNumber),
            })
          );
          if (ws.readyState === WebSocket.OPEN) {
            ws.close();
          }
          return;
        }
        slotAcquired = true;

        console.log(
          JSON.stringify({
            event: 'voice_call_started',
            callSid,
            callerMasked: maskPhone(callerNumber),
            streamSid,
          })
        );

        geminiSession = new GeminiVoiceSession({
          config,
          callerNumber,
          callSid,
          callbacks: {
            onAudioOut: (base64Ulaw) => {
              if (ws.readyState === WebSocket.OPEN && streamSid) {
                ws.send(
                  JSON.stringify({
                    event: 'media',
                    streamSid,
                    media: { payload: base64Ulaw },
                  })
                );
              }
            },
            onInterrupted: () => {
              if (ws.readyState === WebSocket.OPEN && streamSid) {
                ws.send(JSON.stringify({ event: 'clear', streamSid }));
              }
            },
            onRequestHangup: (reason) => {
              // Wait briefly so the AI's polite goodbye audio finishes playing to the caller
              endCall(`ai_${reason}`, 3500);
            },
            onError: (err) => {
              console.error(
                JSON.stringify({
                  event: 'gemini_live_error',
                  callSid,
                  message: err.message,
                })
              );
            },
            onClose: (reason) => {
              console.log(
                JSON.stringify({
                  event: 'gemini_live_closed',
                  callSid,
                  reason,
                })
              );
            },
          },
        });

        try {
          await geminiSession.connect();
          geminiSession.triggerInitialGreeting();
          lastCallerSpeechAtMs = Date.now();

          wrapUpTimer = setTimeout(() => {
            if (geminiSession && !ending) {
              geminiSession.disableResumption();
              geminiSession.sendTextTurn(
                'Call time is almost up. Politely wrap up the conversation in 1-2 sentences, offer to text a link if needed, and thank the caller.'
              );
            }
          }, config.callWrapUpWarningSec * 1000);
          wrapUpTimer.unref?.();

          hardStopTimer = setTimeout(() => {
            endCall('duration_limit', 0);
          }, config.maxCallDurationSec * 1000);
          hardStopTimer.unref?.();

          idleInterval = setInterval(() => {
            if (!geminiSession || ending) return;
            const now = Date.now();
            const silenceAnchor = Math.max(
              lastCallerSpeechAtMs,
              geminiSession.getLastModelAudioAtMs()
            );
            const silentMs = now - silenceAnchor;

            if (!idlePromptSent && silentMs >= config.idlePromptSec * 1000) {
              idlePromptSent = true;
              geminiSession.sendTextTurn(
                'The caller has been quiet for a while. Briefly and warmly ask in English and Korean if they are still there or need anything else.'
              );
            } else if (silentMs >= config.idleHangupSec * 1000) {
              endCall('caller_silent', 0);
            }
          }, 5000);
          idleInterval.unref?.();
        } catch (err) {
          console.error(
            JSON.stringify({
              event: 'gemini_connect_failed',
              callSid,
              message: err instanceof Error ? err.message : String(err),
            })
          );
          cleanup('gemini_connect_failed');
          if (ws.readyState === WebSocket.OPEN) {
            ws.close();
          }
        }
        return;
      }

      if (msg.event === 'media' && msg.media?.payload && geminiSession) {
        const ulawBuf = Buffer.from(msg.media.payload, 'base64');
        if (computeUlawFrameRms(ulawBuf) >= SPEECH_RMS_THRESHOLD) {
          lastCallerSpeechAtMs = Date.now();
          idlePromptSent = false;
        }
        geminiSession.sendCallerAudioUlaw(msg.media.payload);
        return;
      }

      if (msg.event === 'stop') {
        cleanup('twilio_stop');
      }
    });

    ws.on('close', () => cleanup('ws_close'));
    ws.on('error', () => cleanup('ws_error'));
  });

  return { server, wss, guard };
}

const isEntrypoint =
  Boolean(process.argv[1]) && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isEntrypoint) {
  const config = loadConfig();
  const { server } = createVoiceBridgeServer(config);
  server.listen(config.port, () => {
    console.log(
      JSON.stringify({
        event: 'voice_bridge_listening',
        port: config.port,
        model: config.geminiLiveModel,
        voice: config.geminiVoiceName,
        kheadspaApiBaseUrl: config.kheadspaApiBaseUrl,
        limits: {
          maxCallDurationSec: config.maxCallDurationSec,
          idleHangupSec: config.idleHangupSec,
          maxCallsPerHourPerCaller: config.maxCallsPerHourPerCaller,
          maxCallsPerDayPerCaller: config.maxCallsPerDayPerCaller,
          maxConcurrentCalls: config.maxConcurrentCalls,
        },
      })
    );
  });
}
