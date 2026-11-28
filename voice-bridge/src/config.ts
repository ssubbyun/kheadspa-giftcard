import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export interface VoiceBridgeConfig {
  port: number;
  publicBaseUrl: string;
  kheadspaApiBaseUrl: string;
  bookingBaseUrl: string;
  geminiApiKey: string;
  geminiLiveModel: string;
  geminiVoiceName: string;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioValidateSignature: boolean;
  quoApiKey: string;
  quoPhoneNumberId: string;
  quoFromNumber: string;
  quoUserId: string;
  quoBaseUrl: string;
  resendApiKey: string;
  adminNotificationEmail: string;
  emailFrom: string;
  maxSmsPerCall: number;
  maxCallbacksPerCall: number;
  maxToolCallsPerCall: number;
  maxCallDurationSec: number;
  callWrapUpWarningSec: number;
  idlePromptSec: number;
  idleHangupSec: number;
  maxCallsPerHourPerCaller: number;
  maxCallsPerDayPerCaller: number;
  maxConcurrentCalls: number;
  blockedCallerNumbers: string[];
}

let envLoaded = false;

function loadLocalEnvOnce(): void {
  if (envLoaded) return;
  envLoaded = true;

  const candidates = [
    path.resolve(process.cwd(), '../secrets/voice-agent.env'),
    path.resolve(process.cwd(), 'secrets/voice-agent.env'),
    path.resolve(process.cwd(), '.env'),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

function positiveIntEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function loadConfig(): VoiceBridgeConfig {
  loadLocalEnvOnce();

  const port = Number(process.env.PORT || 8080);
  const blockedRaw = (process.env.BLOCKED_CALLER_NUMBERS || '').trim();
  const blockedCallerNumbers = blockedRaw
    ? blockedRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    port: Number.isFinite(port) && port > 0 ? port : 8080,
    publicBaseUrl: (process.env.VOICE_BRIDGE_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    kheadspaApiBaseUrl: (
      process.env.KHEADSPA_API_BASE_URL || 'https://gift.kheadspawellness.com'
    )
      .trim()
      .replace(/\/+$/, ''),
    bookingBaseUrl: (
      process.env.KHEADSPA_BOOKING_BASE_URL || 'https://gift.kheadspawellness.com'
    )
      .trim()
      .replace(/\/+$/, ''),
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiLiveModel: (process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live').trim(),
    geminiVoiceName: (process.env.GEMINI_VOICE_NAME || 'Sulafat').trim(),
    twilioAccountSid: (process.env.TWILIO_ACCOUNT_SID || '').trim(),
    twilioAuthToken: (process.env.TWILIO_AUTH_TOKEN || '').trim(),
    twilioValidateSignature: process.env.TWILIO_VALIDATE_SIGNATURE !== 'false',
    quoApiKey: (process.env.QUO_API_KEY || '').trim(),
    quoPhoneNumberId: (process.env.QUO_PHONE_NUMBER_ID || '').trim(),
    quoFromNumber: (process.env.QUO_FROM_NUMBER || '+15513054770').trim(),
    quoUserId: (process.env.QUO_USER_ID || '').trim(),
    quoBaseUrl: (process.env.QUO_BASE_URL || 'https://api.quo.com/v1')
      .trim()
      .replace(/\/+$/, ''),
    resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
    adminNotificationEmail: (
      process.env.ADMIN_NOTIFICATION_EMAIL || 'kheadspawellness@gmail.com'
    ).trim(),
    emailFrom: (
      process.env.EMAIL_FROM || 'K-headspa & wellness <noreply@kheadspawellness.com>'
    ).trim(),
    maxSmsPerCall: 2,
    maxCallbacksPerCall: positiveIntEnv('MAX_CALLBACKS_PER_CALL', 1),
    maxToolCallsPerCall: positiveIntEnv('MAX_TOOL_CALLS_PER_CALL', 12),
    maxCallDurationSec: positiveIntEnv('MAX_CALL_DURATION_SEC', 240),
    callWrapUpWarningSec: positiveIntEnv('CALL_WRAP_UP_WARNING_SEC', 210),
    idlePromptSec: positiveIntEnv('IDLE_PROMPT_SEC', 25),
    idleHangupSec: positiveIntEnv('IDLE_HANGUP_SEC', 45),
    maxCallsPerHourPerCaller: positiveIntEnv('MAX_CALLS_PER_HOUR_PER_CALLER', 4),
    maxCallsPerDayPerCaller: positiveIntEnv('MAX_CALLS_PER_DAY_PER_CALLER', 8),
    maxConcurrentCalls: positiveIntEnv('MAX_CONCURRENT_CALLS', 5),
    blockedCallerNumbers,
  };
}
