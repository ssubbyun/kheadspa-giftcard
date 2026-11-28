import crypto from 'node:crypto';

/**
 * Computes Twilio's X-Twilio-Signature HMAC-SHA1 over URL + sorted POST parameters.
 */
export function computeTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>
): string {
  const sortedKeys = Object.keys(params).sort();
  let payload = url;
  for (const key of sortedKeys) {
    payload += key + (params[key] ?? '');
  }
  return crypto.createHmac('sha1', authToken).update(payload, 'utf8').digest('base64');
}

export function verifyTwilioSignature(
  authToken: string,
  signatureHeader: string | undefined,
  url: string,
  params: Record<string, string>
): boolean {
  if (!authToken || !signatureHeader) return false;
  const expected = computeTwilioSignature(authToken, url, params);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildTwiMLStreamResponse(opts: {
  wsUrl: string;
  callerNumber: string;
  callSid: string;
}): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Connect>',
    `    <Stream url="${escapeXml(opts.wsUrl)}">`,
    `      <Parameter name="callerNumber" value="${escapeXml(opts.callerNumber)}" />`,
    `      <Parameter name="callSid" value="${escapeXml(opts.callSid)}" />`,
    '    </Stream>',
    '  </Connect>',
    '</Response>',
  ].join('\n');
}

export function buildFallbackTwiML(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Say language="en-US">Thank you for calling K-headspa and wellness. All specialists are currently assisting other guests. Please send us a text message to this same number and we will reply shortly.</Say>',
    '  <Say language="ko-KR">케이헤드스파 앤 웰니스에 전화해 주셔서 감사합니다. 현재 상담 연결이 지연되고 있으니 이 번호로 문자 메시지를 남겨주시면 빠르게 답변드리겠습니다.</Say>',
    '  <Hangup />',
    '</Response>',
  ].join('\n');
}

export function buildRateLimitedTwiML(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Say language="en-US">Thank you for calling K-headspa and wellness. We are experiencing high call volume right now. Please text this number or visit gift dot k head spa wellness dot com for instant booking and gift cards.</Say>',
    '  <Say language="ko-KR">현재 전화 문의가 많아 연결이 어렵습니다. 이 번호로 문자 메시지를 남겨주시거나 웹사이트에서 바로 예약 및 기프트카드 이용이 가능합니다.</Say>',
    '  <Hangup />',
    '</Response>',
  ].join('\n');
}
