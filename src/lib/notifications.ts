import { DeliveryStatus, GiftCard } from '@/types/gift-card';
import { getCardDesign } from './card-designs';
import {
  getErrorMessage,
  isTestEnvironment,
  normalizeUsPhone,
} from './barcode';
import { generateCode128PngBuffer } from './barcode-png';
import {
  getAppBaseUrl,
  getTodayEstDateString,
  getVoucherUrl,
  isFutureScheduledDate,
  updateGiftCardDeliveryAsync,
} from './storage';
import { getAbsoluteBookingUrl } from './booking-config';

export { getTodayEstDateString, isFutureScheduledDate };

export interface ResendEmailAttachment {
  filename: string;
  content: string; // base64 encoded binary
  content_type: string;
  content_id?: string;
}

export interface RecipientEmailPayload {
  html: string;
  attachments: ResendEmailAttachment[];
}

export type SmsProviderType = 'quo' | 'twilio';
export type SmsChannel = 'gift' | 'booking';

export interface ChannelDispatchResult {
  sent: boolean;
  provider?: SmsProviderType;
  skipped?: boolean;
  reason?: string;
  error?: string;
  messageId?: string;
  statusCode?: number;
  retryable?: boolean;
}

export interface NotificationDispatchSummary {
  deliveryStatus: DeliveryStatus;
  scheduledFor?: string;
  email: ChannelDispatchResult;
  sms: ChannelDispatchResult;
  buyerReceipt?: ChannelDispatchResult;
}

const EXTERNAL_DISPATCH_TIMEOUT_MS = 8000;
const BARCODE_CONTENT_ID = 'giftcard-barcode';
const QR_CONTENT_ID = 'giftcard-qr';
const DEFAULT_QUO_BASE_URL = 'https://api.quo.com/v1';

function sanitizeDispatchError(raw: string): string {
  let cleaned = (raw || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/re_[A-Za-z0-9_-]{8,}/g, '[REDACTED_RESEND_KEY]');

  const quoKey = (process.env.QUO_API_KEY || '').trim();
  if (quoKey && quoKey.length >= 8) {
    cleaned = cleaned.split(quoKey).join('[REDACTED_QUO_KEY]');
  }
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  if (twilioToken && twilioToken.length >= 8) {
    cleaned = cleaned.split(twilioToken).join('[REDACTED_TWILIO_TOKEN]');
  }

  return cleaned.replace(/\s+/g, ' ').trim().slice(0, 300);
}

function extractPngBase64FromDataUrl(dataUrl?: string): string | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const prefix = 'data:image/png;base64,';
  if (!dataUrl.startsWith(prefix)) return null;
  const b64 = dataUrl.slice(prefix.length).trim();
  return b64.length > 0 ? b64 : null;
}

function getBookingUrl(): string {
  return getAbsoluteBookingUrl(getAppBaseUrl()).replace(/\/+$/, '');
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hasResendKey(): string | null {
  const key = (process.env.RESEND_API_KEY || '').trim();
  if (!key || key.includes('sample') || key.includes('placeholder')) {
    return null;
  }
  return key;
}

export function isQuoConfigured(): boolean {
  return Boolean(getQuoCredentials());
}

export function getQuoFromIdentifier(): string | null {
  const creds = getQuoCredentials();
  return creds ? creds.from : null;
}

function getQuoCredentials(): {
  apiKey: string;
  from: string;
  phoneNumberId?: string;
  fromNumber?: string;
  userId?: string;
  baseUrl: string;
  inboxStatus?: 'done';
} | null {
  const apiKey = (process.env.QUO_API_KEY || '').trim();
  const phoneNumberId = (process.env.QUO_PHONE_NUMBER_ID || '').trim();
  const fromNumber = (process.env.QUO_FROM_NUMBER || '').trim();
  const userId = (process.env.QUO_USER_ID || '').trim();
  const baseUrl = (process.env.QUO_BASE_URL || DEFAULT_QUO_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const rawInboxStatus = (process.env.QUO_INBOX_STATUS || 'done').trim().toLowerCase();
  const from = phoneNumberId || fromNumber;

  if (
    !apiKey ||
    !from ||
    apiKey.includes('sample') ||
    apiKey.includes('placeholder')
  ) {
    return null;
  }

  return {
    apiKey,
    from,
    ...(phoneNumberId ? { phoneNumberId } : {}),
    ...(fromNumber ? { fromNumber } : {}),
    ...(userId ? { userId } : {}),
    baseUrl: baseUrl || DEFAULT_QUO_BASE_URL,
    ...(rawInboxStatus === 'done' ? { inboxStatus: 'done' as const } : {}),
  };
}

export function isTwilioConfigured(): boolean {
  return Boolean(getTwilioCredentials());
}

export function getTwilioFromNumber(): string | null {
  const creds = getTwilioCredentials();
  return creds ? creds.fromNumber : null;
}

function getTwilioCredentials(): {
  accountSid: string;
  authToken: string;
  fromNumber: string;
} | null {
  const accountSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const fromNumber = (process.env.TWILIO_FROM_NUMBER || '').trim();

  if (
    !accountSid ||
    !authToken ||
    !fromNumber ||
    accountSid.includes('sample') ||
    accountSid.includes('placeholder')
  ) {
    return null;
  }
  return { accountSid, authToken, fromNumber };
}

export function resolveSmsProviderPreference(
  channel?: SmsChannel
): 'quo' | 'twilio' | 'auto' {
  const channelSpecific =
    channel === 'gift'
      ? process.env.GIFT_SMS_PROVIDER
      : channel === 'booking'
        ? process.env.BOOKING_SMS_PROVIDER
        : undefined;
  const raw = (channelSpecific || process.env.SMS_PROVIDER || 'auto')
    .trim()
    .toLowerCase();
  if (raw === 'quo' || raw === 'openphone') return 'quo';
  if (raw === 'twilio') return 'twilio';
  return 'auto';
}

export function getActiveSmsProvider(channel?: SmsChannel): SmsProviderType | 'none' {
  const pref = resolveSmsProviderPreference(channel);
  if (pref === 'quo') return isQuoConfigured() ? 'quo' : 'none';
  if (pref === 'twilio') return isTwilioConfigured() ? 'twilio' : 'none';
  if (isQuoConfigured()) return 'quo';
  if (isTwilioConfigured()) return 'twilio';
  return 'none';
}

export function isUsOrCanadaE164(e164: string): boolean {
  return /^\+1\d{10}$/.test(e164);
}

function isLikelyGsm7(text: string): boolean {
  return /^[\x20-\x7E\r\n]*$/.test(text);
}

/**
 * SMS 본문 삽입용 개인 메시지를 GSM-7 친화적으로 정규화하고 세그먼트 폭증을 방지하기 위해 안전하게 절단합니다.
 * HTML 이스케이프는 절대 적용하지 않습니다(문자 원문 보존).
 */
export function formatSmsPersonalMessage(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return undefined;

  const maxLen = isLikelyGsm7(normalized) ? 120 : 80;
  if (normalized.length <= maxLen) {
    return normalized;
  }
  return `${normalized.slice(0, maxLen - 3).trimEnd()}...`;
}

const CARRIER_FILTERED_SHARED_HOST_SUFFIXES = [
  '.web.app',
  '.firebaseapp.com',
  '.vercel.app',
  '.netlify.app',
  '.pages.dev',
  '.ngrok.io',
  '.ngrok-free.app',
];

/**
 * 미국 A2P 10DLC 통신사 스팸 필터(Error 30007 / undelivered)는
 * *.web.app 등 공용 호스팅 도메인 URL이 포함된 SMS를 차단합니다.
 * - SMS_INCLUDE_LINKS=false|0|off: 브랜드 도메인 포함 모든 SMS URL 제외(긴급 스위치)
 * - SMS_INCLUDE_LINKS=true|1|on: 명시적 허용
 * - 기본(auto): 공식 브랜드 도메인만 포함, 공용 호스팅/localhost URL 자동 제외
 */
export function isCarrierSafeSmsUrl(rawUrl?: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const flag = (process.env.SMS_INCLUDE_LINKS || 'auto').trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'off') return false;
  if (flag === 'true' || flag === '1' || flag === 'on') return true;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1') return false;
    if (CARRIER_FILTERED_SHARED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildGiftCardSmsBody(card: GiftCard): string {
  const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';
  const voucherUrl = getVoucherUrl(card.code);
  const personalMsg = formatSmsPersonalMessage(card.message);
  const msgSegment = personalMsg ? ` Msg: "${personalMsg}"` : '';
  const branchInfo = 'Valid at Manhattan, Norwood & Fort Lee.';
  const tailSegment = isCarrierSafeSmsUrl(voucherUrl)
    ? `Voucher: ${voucherUrl}`
    : 'Check your email for your barcode voucher.';

  if (card.recipientType === 'gift') {
    const sender = (card.buyerName || 'A friend').replace(/\s+/g, ' ').trim();
    return `${subjectPrefix}K-headspa & wellness: ${sender} sent you a $${card.initialBalance.toFixed(2)} Gift Card. Code: ${card.code}.${msgSegment} ${branchInfo} ${tailSegment}`;
  }

  return `${subjectPrefix}K-headspa & wellness: Your $${card.initialBalance.toFixed(2)} Gift Card is ready. Code: ${card.code}.${msgSegment} ${branchInfo} ${tailSegment}`;
}

export function buildRecipientEmailPayload(card: GiftCard): RecipientEmailPayload {
  const design = getCardDesign(card.designId);
  const voucherUrl = getVoucherUrl(card.code);
  const bookingUrl = getBookingUrl();
  const appUrl = getAppBaseUrl();
  const attachments: ResendEmailAttachment[] = [];

  let hasBarcodeCid = false;
  let barcodeDisplayHeight = 74;
  try {
    const png = generateCode128PngBuffer(card.code, { height: 68, moduleWidth: 2, paddingY: 10 });
    attachments.push({
      filename: 'giftcard-barcode.png',
      content: png.base64,
      content_type: 'image/png',
      content_id: BARCODE_CONTENT_ID,
    });
    hasBarcodeCid = true;
    barcodeDisplayHeight = Math.max(50, Math.round((440 * png.height) / png.width));
  } catch (err) {
    console.warn(
      '[GiftCard Email] Failed to generate Code128 PNG, falling back to text code:',
      getErrorMessage(err, 'Unknown barcode PNG error')
    );
  }

  let hasQrCid = false;
  const qrPngBase64 = extractPngBase64FromDataUrl(card.qrCodeDataUrl);
  if (qrPngBase64) {
    attachments.push({
      filename: 'giftcard-qr.png',
      content: qrPngBase64,
      content_type: 'image/png',
      content_id: QR_CONTENT_ID,
    });
    hasQrCid = true;
  }

  const headline =
    card.recipientType === 'gift'
      ? `${escapeHtml(card.buyerName)} sent you a gift card`
      : 'Your K-headspa &amp; wellness Gift Card';

  const barcodeBlockHtml = hasBarcodeCid
    ? `<img src="cid:${BARCODE_CONTENT_ID}" alt="Gift card barcode ${escapeHtml(card.code)}" width="440" height="${barcodeDisplayHeight}" style="display:block;margin:0 auto;max-width:100%;height:auto;border-radius:6px;background:#FFFFFF;padding:6px;" />`
    : '';

  const qrBlockHtml = hasQrCid
    ? `<div style="margin-top:12px;">
          <img src="cid:${QR_CONTENT_ID}" alt="Gift card QR code" width="110" height="110" style="display:block;margin:0 auto;border-radius:8px;border:1px solid #E5E0D8;background:#FFFFFF;padding:4px;" />
        </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>K-headspa &amp; wellness Gift Card</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#FBF9F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1A1816;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #EBE7DF;border-radius:18px;overflow:hidden;box-shadow:0 12px 30px rgba(26,24,22,0.06);">
    <div style="background:${design.emailBgGradient};padding:28px 24px;text-align:center;color:${design.emailTextColor};">
      <div style="font-family:Georgia,serif;font-size:30px;font-weight:600;line-height:1.25;">
        ${escapeHtml(design.headlineEn)}
      </div>
      <div style="font-size:13px;font-style:italic;opacity:0.9;margin-top:6px;">
        ${escapeHtml(design.subtitleEn)}
      </div>
      <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:${design.emailAccentColor};font-weight:700;margin-top:14px;">
        K-headspa &amp; wellness
      </div>
    </div>

    <div style="padding:28px 24px;">
      <h1 style="margin:0 0 22px;font-size:24px;line-height:1.3;font-weight:700;text-align:center;color:#1A1816;">
        ${headline}
      </h1>

      <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:22px;font-size:14px;">
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;color:#6E675F;width:140px;">Value</td>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;font-weight:700;font-size:16px;color:#1A1816;">$${card.initialBalance.toFixed(2)}</td>
        </tr>
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;color:#6E675F;">Redemption code</td>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;font-family:monospace;font-weight:700;font-size:15px;letter-spacing:0.5px;color:#1A1816;">${escapeHtml(card.code)}</td>
        </tr>
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;color:#6E675F;">Purchaser</td>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;font-weight:600;color:#1A1816;">${escapeHtml(card.buyerName)}</td>
        </tr>
        ${
          card.message
            ? `<tr>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;color:#6E675F;vertical-align:top;">Message</td>
          <td style="padding:10px 0;border-bottom:1px solid #F0ECE4;color:#1A1816;">${escapeHtml(card.message)}</td>
        </tr>`
            : ''
        }
        <tr>
          <td style="padding:10px 0;color:#6E675F;">Validity</td>
          <td style="padding:10px 0;font-weight:600;color:#047857;">No Expiration (Unlimited Validity)</td>
        </tr>
      </table>

      <div style="background:#FAF7F2;border:1px solid #EBE7DF;border-radius:14px;padding:18px;text-align:center;margin-bottom:22px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#6E675F;font-weight:700;margin-bottom:10px;">
          Scan Barcode at Checkout
        </div>
        ${barcodeBlockHtml}
        <div style="margin-top:10px;font-family:monospace;font-size:15px;font-weight:700;letter-spacing:1.5px;color:#1A1816;">
          ${escapeHtml(card.code)}
        </div>
        ${qrBlockHtml}
      </div>

      <div style="margin-bottom:12px;">
        <a href="${escapeHtml(bookingUrl)}" style="display:block;width:100%;box-sizing:border-box;padding:15px 20px;border-radius:999px;background-color:#111111;color:#FFFFFF;text-decoration:none;text-align:center;font-weight:700;font-size:15px;">
          Book a service
        </a>
      </div>

      <div style="margin-bottom:24px;">
        <a href="${escapeHtml(voucherUrl)}" style="display:block;width:100%;box-sizing:border-box;padding:13px 20px;border-radius:999px;border:1.5px solid #1A1816;color:#1A1816;text-decoration:none;text-align:center;font-weight:600;font-size:14px;">
          Open Barcode Voucher &amp; Balance
        </a>
      </div>

      <div style="border-top:1px solid #EBE7DF;padding-top:18px;font-size:12px;line-height:1.6;color:#57534E;">
        <strong style="display:block;color:#1A1816;margin-bottom:4px;">How to use it:</strong>
        Present this barcode or redemption code at check-in across our <strong>Manhattan</strong>, <strong>Norwood</strong>, and <strong>Fort Lee</strong> studios. Remaining balances never expire and carry over across visits.<br />
        매장 방문 시 위 바코드 또는 16자리 코드를 카운터에 제시해 주세요. 잔액은 유효기간 제한 없이 분할 사용 가능합니다.<br />
        <span style="display:inline-block;margin-top:8px;color:#78716C;">Check balance anytime at <a href="${escapeHtml(appUrl)}" style="color:#92400E;">${escapeHtml(appUrl)}</a></span>
      </div>
    </div>
  </div>
</body>
</html>`;

  return { html, attachments };
}

export function buildRecipientEmailHtml(card: GiftCard): string {
  return buildRecipientEmailPayload(card).html;
}

function buildBuyerReceiptHtml(card: GiftCard, isScheduledFuture: boolean): string {
  const voucherUrl = getVoucherUrl(card.code);
  const deliveryLine = isScheduledFuture
    ? `Scheduled for delivery on <strong>${escapeHtml(card.scheduledDeliveryDate || '')} at 8:00 AM EST</strong>.`
    : `Delivered to <strong>${escapeHtml(card.recipientEmail || card.buyerEmail)}</strong>.`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px 12px;background-color:#FBF9F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1A1816;">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #EBE7DF;border-radius:16px;padding:24px;">
    <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#92400E;font-weight:700;">Purchase Confirmation</div>
    <h2 style="margin:6px 0 14px;font-size:20px;color:#1A1816;">Thank you for your gift card order, ${escapeHtml(card.buyerName)}</h2>
    <p style="font-size:14px;line-height:1.6;color:#44403C;">${deliveryLine}</p>
    <div style="background:#FAF7F2;border-radius:12px;padding:16px;font-size:13px;line-height:1.7;margin:16px 0;">
      <div><strong>Card Value:</strong> $${card.initialBalance.toFixed(2)}</div>
      <div><strong>Amount Paid (Stripe):</strong> $${card.paidAmount.toFixed(2)}</div>
      <div><strong>Recipient:</strong> ${escapeHtml(card.recipientName || card.buyerName)}</div>
      <div><strong>Gift Code:</strong> <span style="font-family:monospace;font-weight:700;">${escapeHtml(card.code)}</span></div>
    </div>
    <a href="${escapeHtml(voucherUrl)}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#1A1816;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:600;">View Digital Voucher</a>
    <p style="font-size:11px;color:#78716C;margin-top:18px;">Gift card sales are final and non-refundable.</p>
  </div>
</body>
</html>`;
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  attachments?: ResendEmailAttachment[];
}): Promise<ChannelDispatchResult> {
  const apiKey = hasResendKey();
  if (!apiKey) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY not configured' };
  }

  const from =
    (process.env.EMAIL_FROM || '').trim() ||
    'K-headspa & wellness <noreply@kheadspawellness.com>';

  const requestBody: Record<string, unknown> = {
    from,
    to: [params.to],
    subject: params.subject,
    html: params.html,
  };
  if (params.attachments && params.attachments.length > 0) {
    requestBody.attachments = params.attachments;
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(EXTERNAL_DISPATCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      const rawErrText = await res.text().catch(() => '');
      const safeErrText = sanitizeDispatchError(rawErrText || res.statusText || 'Unknown error');
      const errorMsg = `Resend API ${res.status}: ${safeErrText}`;
      console.error('[GiftCard Email] Resend API error:', res.status, safeErrText);
      return {
        sent: false,
        statusCode: res.status,
        retryable: res.status >= 500 || res.status === 429,
        error: errorMsg,
      };
    }

    const resData = (await res.json().catch(() => ({}))) as { id?: string };
    const messageId = typeof resData?.id === 'string' && resData.id.trim() ? resData.id.trim() : undefined;
    return {
      sent: true,
      statusCode: res.status,
      ...(messageId ? { messageId } : {}),
    };
  } catch (err: unknown) {
    const safeErr = sanitizeDispatchError(getErrorMessage(err, 'Resend request failed'));
    console.error('[GiftCard Email] Resend request error:', safeErr);
    return {
      sent: false,
      retryable: true,
      error: safeErr,
    };
  }
}

export async function sendQuoSms(params: {
  to?: string;
  body: string;
}): Promise<ChannelDispatchResult> {
  const creds = getQuoCredentials();
  if (!creds) {
    return { sent: false, provider: 'quo', skipped: true, reason: 'Quo credentials not configured' };
  }

  const normalizedTo = normalizeUsPhone(params.to);
  if (!normalizedTo) {
    return { sent: false, provider: 'quo', skipped: true, reason: 'No valid recipient phone number' };
  }

  if (!isUsOrCanadaE164(normalizedTo)) {
    return {
      sent: false,
      provider: 'quo',
      skipped: true,
      reason: 'Quo SMS supports US/Canada (+1) phone numbers only',
    };
  }

  const requestBody: Record<string, unknown> = {
    content: params.body,
    from: creds.from,
    to: [normalizedTo],
  };
  if (creds.userId) {
    requestBody.userId = creds.userId;
  }
  if (creds.inboxStatus) {
    requestBody.setInboxStatus = creds.inboxStatus;
  }

  try {
    const res = await fetch(`${creds.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        // Quo (OpenPhone) REST API uses raw API key without "Bearer " prefix
        Authorization: creds.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(EXTERNAL_DISPATCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      const rawText = await res.text().catch(() => '');
      let parsedMessage = rawText || res.statusText || 'Unknown error';
      let errorCode: string | number | undefined;
      try {
        const json = JSON.parse(rawText) as {
          message?: string;
          code?: string | number;
          error?: string;
        };
        if (json && typeof json.message === 'string') {
          parsedMessage = json.message;
          errorCode = json.code;
        } else if (json && typeof json.error === 'string') {
          parsedMessage = json.error;
          errorCode = json.code;
        }
      } catch {
        // use rawText
      }

      const safeError = sanitizeDispatchError(
        errorCode
          ? `Quo API error ${errorCode} (${res.status}): ${parsedMessage}`
          : `Quo API ${res.status}: ${parsedMessage}`
      );
      console.warn(`[Quo SMS] Non-fatal dispatch warning (${res.status}): ${safeError}`);
      return {
        sent: false,
        provider: 'quo',
        statusCode: res.status,
        retryable: res.status >= 500 || res.status === 429,
        error: safeError,
      };
    }

    const resData = (await res.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      data?: { id?: string; status?: string };
    };
    const messageId =
      (typeof resData?.data?.id === 'string' && resData.data.id.trim()) ||
      (typeof resData?.id === 'string' && resData.id.trim()) ||
      undefined;
    const statusLabel = resData?.data?.status || resData?.status || 'sent';

    return {
      sent: true,
      provider: 'quo',
      statusCode: res.status,
      reason: messageId || statusLabel,
      ...(messageId ? { messageId } : {}),
    };
  } catch (err: unknown) {
    const errorMsg = sanitizeDispatchError(getErrorMessage(err, 'Quo request failed'));
    console.warn('[Quo SMS] Non-fatal request error:', errorMsg);
    return { sent: false, provider: 'quo', retryable: true, error: errorMsg };
  }
}

export async function sendTwilioSms(params: {
  to?: string;
  body: string;
}): Promise<ChannelDispatchResult> {
  const creds = getTwilioCredentials();
  if (!creds) {
    return { sent: false, provider: 'twilio', skipped: true, reason: 'Twilio credentials not configured' };
  }

  const normalizedTo = normalizeUsPhone(params.to);
  if (!normalizedTo) {
    return { sent: false, provider: 'twilio', skipped: true, reason: 'No valid recipient phone number' };
  }

  try {
    const auth = Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString('base64');
    const form = new URLSearchParams({
      To: normalizedTo,
      From: creds.fromNumber,
      Body: params.body,
    });

    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(creds.accountSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(EXTERNAL_DISPATCH_TIMEOUT_MS),
      }
    );

    if (!res.ok) {
      const rawText = await res.text().catch(() => '');
      let parsedMessage = rawText;
      let errorCode: number | undefined;
      try {
        const json = JSON.parse(rawText);
        if (json && typeof json.message === 'string') {
          parsedMessage = json.message;
          errorCode = json.code;
        }
      } catch {
        // use rawText
      }
      const safeError = sanitizeDispatchError(
        errorCode
          ? `Twilio API error ${errorCode}: ${parsedMessage}`
          : `Twilio API ${res.status}: ${parsedMessage}`
      );
      console.warn(`[Twilio SMS] Non-fatal dispatch warning (${res.status}): ${safeError}`);
      return {
        sent: false,
        provider: 'twilio',
        statusCode: res.status,
        retryable: res.status >= 500 || res.status === 429,
        error: safeError,
      };
    }

    const resData = (await res.json().catch(() => ({}))) as {
      sid?: string;
      status?: string;
    };
    return {
      sent: true,
      provider: 'twilio',
      statusCode: res.status,
      reason: resData.sid || resData.status || 'sent',
      ...(resData.sid ? { messageId: resData.sid } : {}),
    };
  } catch (err: unknown) {
    const errorMsg = sanitizeDispatchError(getErrorMessage(err, 'Twilio request failed'));
    console.warn('[Twilio SMS] Non-fatal request error:', errorMsg);
    return { sent: false, provider: 'twilio', retryable: true, error: errorMsg };
  }
}

export async function sendSms(params: {
  to?: string;
  body: string;
  channel?: SmsChannel;
}): Promise<ChannelDispatchResult> {
  const pref = resolveSmsProviderPreference(params.channel);

  if (pref === 'quo') {
    return sendQuoSms({ to: params.to, body: params.body });
  }
  if (pref === 'twilio') {
    return sendTwilioSms({ to: params.to, body: params.body });
  }

  // auto mode: prefer Quo when configured, fallback to Twilio for seamless rollback
  if (isQuoConfigured()) {
    return sendQuoSms({ to: params.to, body: params.body });
  }
  if (isTwilioConfigured()) {
    return sendTwilioSms({ to: params.to, body: params.body });
  }

  return { sent: false, skipped: true, reason: 'SMS credentials not configured' };
}

export async function dispatchGiftCardNotifications(
  card: GiftCard,
  opts?: { forceImmediate?: boolean; emailOnlyRetry?: boolean }
): Promise<NotificationDispatchSummary> {
  const isFuture = !opts?.forceImmediate && isFutureScheduledDate(card.scheduledDeliveryDate);
  const recipientEmail = (card.recipientEmail || card.buyerEmail || '').trim();
  const recipientPhone = card.recipientPhone || (card.recipientType === 'self' ? card.buyerPhone : undefined);

  const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';

  if (isFuture) {
    let buyerReceipt: ChannelDispatchResult | undefined;
    if (card.buyerEmail) {
      buyerReceipt = await sendResendEmail({
        to: card.buyerEmail,
        subject: `${subjectPrefix}[K-headspa & wellness] Gift Card Order Scheduled (${card.scheduledDeliveryDate})`,
        html: buildBuyerReceiptHtml(card, true),
      });
    }

    await updateGiftCardDeliveryAsync(card.code, {
      deliveryStatus: 'PENDING_SCHEDULED',
      notificationLockUntil: null,
      ...(buyerReceipt?.messageId ? { buyerReceiptEmailId: buyerReceipt.messageId } : {}),
    });

    return {
      deliveryStatus: 'PENDING_SCHEDULED',
      scheduledFor: card.scheduledDeliveryDate,
      email: { sent: false, skipped: true, reason: `Scheduled for ${card.scheduledDeliveryDate} 8:00 AM EST` },
      sms: { sent: false, skipped: true, reason: `Scheduled for ${card.scheduledDeliveryDate} 8:00 AM EST` },
      buyerReceipt,
    };
  }

  // 즉시 발송 처리 (이메일 CID PNG 첨부 + SMS 동시 시도; emailOnlyRetry 시 수령인 메일만 재시도)
  const recipientSubject =
    card.recipientType === 'gift'
      ? `${card.buyerName} sent you a $${card.initialBalance.toFixed(0)} K-headspa & wellness Gift Card`
      : `Your $${card.initialBalance.toFixed(0)} K-headspa & wellness Gift Card`;

  const recipientEmailPayload = recipientEmail ? buildRecipientEmailPayload(card) : null;

  const emailPromise =
    recipientEmail && recipientEmailPayload
      ? sendResendEmail({
          to: recipientEmail,
          subject: `${subjectPrefix}${recipientSubject}`,
          html: recipientEmailPayload.html,
          attachments: recipientEmailPayload.attachments,
        })
      : Promise.resolve<ChannelDispatchResult>({
          sent: false,
          skipped: true,
          reason: 'No recipient email',
        });

  const smsBody = buildGiftCardSmsBody(card);

  const smsPromise = opts?.emailOnlyRetry
    ? Promise.resolve<ChannelDispatchResult>({
        sent: false,
        skipped: true,
        reason: 'Email-only retry mode',
      })
    : sendSms({
        to: recipientPhone,
        body: smsBody,
        channel: 'gift',
      });

  const buyerReceiptPromise =
    !opts?.emailOnlyRetry &&
    card.recipientType === 'gift' &&
    card.buyerEmail &&
    card.buyerEmail.toLowerCase() !== recipientEmail.toLowerCase()
      ? sendResendEmail({
          to: card.buyerEmail,
          subject: `${subjectPrefix}[K-headspa & wellness] Gift Card Receipt & Delivery Confirmation`,
          html: buildBuyerReceiptHtml(card, false),
        })
      : Promise.resolve<ChannelDispatchResult | undefined>(undefined);

  const [emailRes, smsRes, buyerReceipt] = await Promise.all([
    emailPromise,
    smsPromise,
    buyerReceiptPromise,
  ]);

  const nowIso = new Date().toISOString();
  const attemptedResults = [emailRes, smsRes].filter((r) => !r.skipped);
  let deliveryStatus: DeliveryStatus;

  if (attemptedResults.length === 0) {
    deliveryStatus = 'SKIPPED_NO_CREDENTIALS';
  } else {
    const anySuccess = attemptedResults.some((r) => r.sent);
    const anyFailure = attemptedResults.some((r) => !r.sent);
    if (anySuccess && !anyFailure) {
      deliveryStatus = 'SENT';
    } else if (anySuccess && anyFailure) {
      deliveryStatus = 'PARTIAL';
    } else {
      deliveryStatus = 'FAILED';
    }
  }

  await updateGiftCardDeliveryAsync(card.code, {
    deliveryStatus,
    notificationLockUntil: null,
    scheduledLockUntil: null,
    ...(!emailRes.skipped ? { lastEmailAttemptAt: nowIso } : {}),
    ...(emailRes.sent
      ? {
          emailSentAt: nowIso,
          lastEmailError: null,
          ...(emailRes.messageId ? { lastEmailId: emailRes.messageId } : {}),
        }
      : emailRes.error
        ? { lastEmailError: sanitizeDispatchError(emailRes.error) }
        : {}),
    ...(buyerReceipt?.messageId ? { buyerReceiptEmailId: buyerReceipt.messageId } : {}),
    ...(smsRes.sent
      ? {
          smsSentAt: nowIso,
          lastSmsError: null,
          ...(smsRes.messageId ? { lastSmsSid: smsRes.messageId } : {}),
        }
      : smsRes.error
        ? { lastSmsError: sanitizeDispatchError(smsRes.error) }
        : {}),
  });

  return {
    deliveryStatus,
    email: emailRes,
    sms: smsRes,
    ...(buyerReceipt ? { buyerReceipt } : {}),
  };
}
