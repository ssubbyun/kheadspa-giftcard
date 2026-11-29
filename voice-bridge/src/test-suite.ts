import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  AudioStreamBridge,
  computeUlawFrameRms,
  pcm16SampleToUlaw,
  pcm24kToUlaw8k,
  ulaw8kToPcm16k,
  ulawByteToPcm16,
} from './audio.js';
import { STUDIO_BRANCHES, STUDIO_POLICIES, STUDIO_SERVICES, queryStudioCatalog } from './catalog.js';
import { loadConfig } from './config.js';
import { GeminiVoiceSession } from './gemini-session.js';
import { CallAbuseGuard } from './guard.js';
import { createVoiceBridgeServer } from './server.js';
import { VoiceToolContext, executeVoiceTool } from './tools.js';
import {
  buildTwiMLStreamResponse,
  computeTwilioSignature,
  verifyTwilioSignature,
} from './twilio-security.js';

async function runTests(): Promise<void> {
  const results: Array<{ name: string; status: 'PASS' | 'FAIL'; detail?: string }> = [];

  async function test(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      results.push({ name, status: 'PASS' });
      console.log(`PASS | ${name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ name, status: 'FAIL', detail: msg });
      console.error(`FAIL | ${name}: ${msg}`);
    }
  }

  // 1. DSP Audio Conversion
  await test('T1: G.711 u-law <-> PCM16 16kHz/24kHz round-trip & byte alignment', () => {
    // Silence sample
    const silenceUlaw = pcm16SampleToUlaw(0);
    assert.ok(Math.abs(ulawByteToPcm16(silenceUlaw)) <= 4);

    // 8kHz u-law (160 bytes = 20ms) -> 16kHz PCM16 (640 bytes)
    const ulawIn = Buffer.alloc(160);
    for (let i = 0; i < 160; i++) {
      const sample = Math.round(Math.sin((2 * Math.PI * 400 * i) / 8000) * 12000);
      ulawIn[i] = pcm16SampleToUlaw(sample);
    }
    const pcm16k = ulaw8kToPcm16k(ulawIn);
    assert.equal(pcm16k.length, 640);

    // 24kHz PCM16 (480 samples = 960 bytes = 20ms) -> 8kHz u-law (160 bytes)
    const pcm24k = Buffer.alloc(960);
    for (let i = 0; i < 480; i++) {
      const sample = Math.round(Math.sin((2 * Math.PI * 400 * i) / 24000) * 12000);
      pcm24k.writeInt16LE(sample, i * 2);
    }
    const ulawOut = pcm24kToUlaw8k(pcm24k);
    assert.equal(ulawOut.length, 160);
    const decodedPeak = Math.max(
      ...Array.from(ulawOut).map((b) => Math.abs(ulawByteToPcm16(b)))
    );
    assert.ok(decodedPeak > 8000, `Expected sine wave peak > 8000, got ${decodedPeak}`);

    // AudioStreamBridge: arbitrary unaligned chunks + FIR anti-aliasing + resetOutput
    const bridge = new AudioStreamBridge();
    const c1 = bridge.processGeminiPcm24k(pcm24k.subarray(0, 7));
    const c2 = bridge.processGeminiPcm24k(pcm24k.subarray(7, 20));
    const c3 = bridge.processGeminiPcm24k(pcm24k.subarray(20));
    const totalStreamOut = Buffer.concat([c1, c2, c3]);
    assert.equal(totalStreamOut.length, 160);
    const passbandPeak = Math.max(
      ...Array.from(totalStreamOut).map((b) => Math.abs(ulawByteToPcm16(b)))
    );
    assert.ok(passbandPeak > 8400, `Expected 400Hz passband peak > 8400, got ${passbandPeak}`);

    // 6000Hz signal @ 24kHz must be heavily attenuated by 3400Hz FIR filter
    bridge.resetOutput();
    const pcmHigh = Buffer.alloc(1920);
    for (let i = 0; i < 960; i++) {
      const sample = Math.round(Math.sin((2 * Math.PI * 6000 * i) / 24000) * 12000);
      pcmHigh.writeInt16LE(sample, i * 2);
    }
    const highOut = bridge.processGeminiPcm24k(pcmHigh);
    assert.equal(highOut.length, 320);
    // Skip first 5ms FIR transient, verify stopband attenuation < 25% (< 3000)
    const steadyHighPeak = Math.max(
      ...Array.from(highOut.subarray(40)).map((b) => Math.abs(ulawByteToPcm16(b)))
    );
    assert.ok(steadyHighPeak < 3000, `Expected 6kHz aliasing attenuated < 3000, got ${steadyHighPeak}`);

    // Continuous 2-packet inbound interpolation
    const in1 = bridge.processTwilioUlaw8k(ulawIn);
    const in2 = bridge.processTwilioUlaw8k(ulawIn);
    assert.equal(in1.length, 640);
    assert.equal(in2.length, 640);
  });

  // 2. Twilio Security & TwiML
  await test('T2: Twilio HMAC-SHA1 signature verification & XML escaping', () => {
    const token = 'test_twilio_auth_token_123';
    const url = 'https://voice.example.com/twilio/voice';
    const params = { CallSid: 'CA123', From: '+15515550100', To: '+15512641119' };
    const sig = computeTwilioSignature(token, url, params);
    assert.equal(verifyTwilioSignature(token, sig, url, params), true);
    assert.equal(
      verifyTwilioSignature(token, sig, url, { ...params, From: '+15515559999' }),
      false
    );
    assert.equal(verifyTwilioSignature('wrong_token', sig, url, params), false);

    const twiml = buildTwiMLStreamResponse({
      wsUrl: 'wss://voice.example.com/twilio/stream?a=1&b=2',
      callerNumber: '+15515550100',
      callSid: 'CA123',
    });
    assert.ok(twiml.includes('&amp;b=2'));
    assert.ok(twiml.includes('<Connect>'));
    assert.ok(twiml.includes('<Parameter name="callerNumber" value="+15515550100" />'));
  });

  // 3. Studio Catalog Integrity
  await test('T3: Catalog has 3 studios, 17 main services, 5 add-ons, and Wet Head Spa excluded from Fort Lee', () => {
    assert.equal(Object.keys(STUDIO_BRANCHES).length, 3);
    const mainServices = STUDIO_SERVICES.filter((s) => !s.isAddon);
    const addons = STUDIO_SERVICES.filter((s) => s.isAddon);
    assert.equal(mainServices.length, 17);
    assert.equal(addons.length, 5);

    const fortLeeWet = queryStudioCatalog({ branchId: 'fort-lee', category: 'Wet Head Spa' });
    assert.equal(fortLeeWet.services.length, 0);
    const manhattanWet = queryStudioCatalog({ branchId: 'manhattan', category: 'Wet Head Spa' });
    assert.equal(manhattanWet.services.length, 6);

    assert.ok(STUDIO_BRANCHES.manhattan.hoursEn.includes('Sun 1 PM - 7 PM'));
    assert.ok(STUDIO_POLICIES.booking.cancellationAndNoShow.includes('20%'));
    assert.ok(!STUDIO_POLICIES.booking.cancellationAndNoShow.includes('50%'));
    assert.ok(STUDIO_POLICIES.booking.onlineBookingWindow.includes('3 hours'));
    const rootRevival = STUDIO_SERVICES.find((s) => s.id === 'service-root-revival');
    assert.ok(rootRevival);
    assert.ok(!/MTS|LED Phototherapy/i.test(rootRevival.summaryEn));
  });

  const config = loadConfig();

  // 4. Live K-HeadSpa API Tools
  await test('T4: Live K-HeadSpa API tools (catalog live schedule, promotions & tomorrow availability)', async () => {
    const ctx: VoiceToolContext = {
      config,
      callerNumber: '+15515550100',
      callSid: 'CA_TEST_4',
      smsSentCount: 0,
      toolCallCount: 0,
      dryRun: true,
    };

    const liveCatalog = await executeVoiceTool(
      'get_studio_catalog',
      { branchId: 'manhattan' },
      ctx
    );
    assert.equal(liveCatalog.ok, true);
    assert.equal(liveCatalog.liveScheduleSynced, true);
    const mhBranches = liveCatalog.branches as Array<{ id: string; hoursEn: string }>;
    assert.equal(mhBranches[0]?.id, 'manhattan');
    assert.ok(mhBranches[0]?.hoursEn.includes('1 PM–7 PM') || mhBranches[0]?.hoursEn.includes('1 PM - 7 PM'));

    const promo = await executeVoiceTool('get_active_promotions', {}, ctx);
    assert.equal(promo.ok, true);
    assert.ok('promotion' in promo);

    // Compute tomorrow in America/New_York
    const nyToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const d = new Date(`${nyToday}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    const nyTomorrow = d.toISOString().slice(0, 10);

    const avail = await executeVoiceTool(
      'check_booking_availability',
      { branchId: 'fort-lee', date: nyTomorrow, durationMin: 60 },
      ctx
    );
    assert.equal(avail.ok, true);
    assert.equal(avail.branchId, 'fort-lee');
    assert.ok('sameDayBlocked' in avail);
    assert.ok('sameDayMinLeadMin' in avail);
    assert.ok(typeof avail.totalAvailableCount === 'number');
  });

  // 5. Quo SMS Security & Rate Limit (dryRun)
  await test('T5: Quo SMS whitelist URLs, US E.164 normalization, and 2-SMS/call cap (dryRun)', async () => {
    const ctx: VoiceToolContext = {
      config,
      callerNumber: '(551) 555-0199',
      callSid: 'CA_TEST_5',
      smsSentCount: 0,
      toolCallCount: 0,
      dryRun: true,
    };

    const first = await executeVoiceTool(
      'send_quo_sms_link',
      { linkType: 'booking_fort_lee', lang: 'ko' },
      ctx
    );
    assert.equal(first.ok, true);
    assert.equal(first.to, '+15515550199');
    assert.equal(first.url, `${config.bookingBaseUrl}/book?branch=fort-lee`);

    const second = await executeVoiceTool(
      'send_quo_sms_link',
      { linkType: 'gift_card_buy', lang: 'en', recipientPhone: '201-555-0123' },
      ctx
    );
    assert.equal(second.ok, true);
    assert.equal(second.to, '+12015550123');
    assert.equal(second.url, `${config.bookingBaseUrl}/#gift-card-builder`);

    // 3rd SMS in same call must be blocked
    const third = await executeVoiceTool(
      'send_quo_sms_link',
      { linkType: 'gift_card_check', lang: 'en' },
      ctx
    );
    assert.equal(third.ok, false);

    // Invalid linkType rejected
    ctx.smsSentCount = 0;
    const badType = await executeVoiceTool(
      'send_quo_sms_link',
      { linkType: 'https://evil.com', lang: 'en' },
      ctx
    );
    assert.equal(badType.ok, false);
  });

  // 6. Callback Request Tool (dryRun)
  await test('T6: Callback request validation & structured handling (dryRun)', async () => {
    const ctx: VoiceToolContext = {
      config,
      callerNumber: '+15515550188',
      callSid: 'CA_TEST_6',
      smsSentCount: 0,
      toolCallCount: 0,
      dryRun: true,
    };

    const res = await executeVoiceTool(
      'log_callback_request',
      {
        customerName: 'Minji Kim',
        branchId: 'manhattan',
        topic: 'same_day_booking',
        preferredTime: 'Today 3:00 PM',
        notes: 'Korean Head Spa The Unwind 70m',
        lang: 'ko',
      },
      ctx
    );
    assert.equal(res.ok, true);
    assert.equal(res.recorded, true);
    assert.equal(res.callbackPhone, '+15515550188');
  });

  // 7. HTTP Server & Signed Webhook Smoke Test
  await test('T7: HTTP /health, unsigned POST /twilio/voice -> 403, signed POST -> 200 TwiML', async () => {
    const testCfg = {
      ...config,
      twilioAuthToken: config.twilioAuthToken || 'local_test_token',
      twilioValidateSignature: true,
    };
    const { server } = createVoiceBridgeServer(testCfg);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const port = (server.address() as AddressInfo).port;
      const base = `http://127.0.0.1:${port}`;

      const health = await fetch(`${base}/health`);
      assert.equal(health.status, 200);
      const healthJson = (await health.json()) as Record<string, unknown>;
      assert.equal(healthJson.ok, true);

      // Unsigned request must be rejected with 403
      const unsigned = await fetch(`${base}/twilio/voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'CallSid=CA999&From=%2B15515550100',
      });
      assert.equal(unsigned.status, 403);

      // Signed request using publicBaseUrl override or host header
      const params = { CallSid: 'CA999', From: '+15515550100' };
      const signedUrl = testCfg.publicBaseUrl
        ? `${testCfg.publicBaseUrl}/twilio/voice`
        : `https://127.0.0.1:${port}/twilio/voice`;
      const sig = computeTwilioSignature(testCfg.twilioAuthToken, signedUrl, params);

      const signed = await fetch(`${base}/twilio/voice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Twilio-Signature': sig,
          'X-Forwarded-Proto': 'https',
        },
        body: new URLSearchParams(params).toString(),
      });
      assert.equal(signed.status, 200);
      const xml = await signed.text();
      assert.ok(xml.includes('<Stream url="wss://'));
      assert.ok(xml.includes('callerNumber'));

      const fb = await fetch(`${base}/twilio/fallback`, { method: 'POST' });
      assert.equal(fb.status, 200);
      const fbXml = await fb.text();
      assert.ok(fbXml.includes('ko-KR'));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 8. Live Gemini Live API Smoke Test
  await test('T8: Live Gemini Live API (gemini-3.8-live) audio response smoke test', async () => {
    assert.ok(config.geminiApiKey, 'GEMINI_API_KEY must be set in secrets/voice-agent.env');

    let audioChunks = 0;
    let totalUlawBytes = 0;
    let sessionError: Error | null = null;

    let resolveAudio!: () => void;
    const gotAudio = new Promise<void>((resolve) => {
      resolveAudio = resolve;
    });

    const session = new GeminiVoiceSession({
      config,
      callerNumber: '+15515550100',
      callSid: 'CA_LIVE_SMOKE',
      dryRun: true,
      callbacks: {
        onAudioOut: (base64Ulaw) => {
          audioChunks += 1;
          totalUlawBytes += Buffer.from(base64Ulaw, 'base64').length;
          if (audioChunks === 1) resolveAudio();
        },
        onInterrupted: () => {},
        onError: (err) => {
          sessionError = err;
        },
      },
    });

    try {
      await session.connect();
      session.sendTextTurn('안녕하세요, 맨해튼 지점 영업시간 간단히 한 문장으로 알려주세요.');

      await Promise.race([
        gotAudio,
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  sessionError
                    ? `Gemini Live error: ${sessionError.message}`
                    : 'Timed out waiting for Gemini Live audio chunk (15s)'
                )
              ),
            15000
          )
        ),
      ]);

      // Wait briefly to gather a few more frames before closing
      await new Promise((r) => setTimeout(r, 800));
      assert.ok(audioChunks >= 1 && totalUlawBytes > 0, 'Expected non-empty u-law audio frames');
      console.log(`   -> Received ${audioChunks} u-law audio chunks (${totalUlawBytes} bytes) from ${config.geminiLiveModel}`);
    } finally {
      session.close();
    }
  });

  // 9. Abuse Protection: Rate Limiting, Blocklist, Concurrency Cap & HTTP Rejection
  await test('T9: CallAbuseGuard rate limits, blocklist, concurrency cap, and HTTP rejection', async () => {
    const guard = new CallAbuseGuard({
      maxCallsPerHourPerCaller: 4,
      maxCallsPerDayPerCaller: 8,
      maxConcurrentCalls: 5,
      blockedCallerNumbers: ['+15515556666'],
    });

    assert.equal(guard.checkAndRecordInboundCall('+15515556666', 1000).reason, 'blocked');

    // 4 calls in same hour pass; 5th fails hourly limit
    for (let i = 0; i < 4; i++) {
      assert.equal(guard.checkAndRecordInboundCall('551-555-7777', 10_000 + i * 1000).allowed, true);
    }
    assert.equal(
      guard.checkAndRecordInboundCall('+15515557777', 20_000).reason,
      'hourly_rate_limit'
    );

    // 4 more calls 2 hours later pass; 9th call 4 hours later (0 in current hour, 8 in 24h) hits daily limit
    const twoHoursLater = 2 * 60 * 60 * 1000;
    for (let i = 0; i < 4; i++) {
      assert.equal(
        guard.checkAndRecordInboundCall('+15515557777', twoHoursLater + i * 1000).allowed,
        true
      );
    }
    const fourHoursLater = 4 * 60 * 60 * 1000;
    assert.equal(
      guard.checkAndRecordInboundCall('+15515557777', fourHoursLater).reason,
      'daily_rate_limit'
    );

    // Concurrency cap (max 5)
    for (let i = 0; i < 5; i++) assert.equal(guard.acquireActiveCall(), true);
    assert.equal(guard.acquireActiveCall(), false);
    assert.equal(guard.checkAndRecordInboundCall('+15515558888', 50_000).reason, 'concurrency_limit');
    guard.releaseActiveCall();
    assert.equal(guard.acquireActiveCall(), true);

    // Live HTTP test: 5th rapid call from same caller returns rate-limit TwiML (<Hangup /> without <Stream>)
    const testCfg = {
      ...config,
      twilioAuthToken: config.twilioAuthToken || 'local_test_token',
      twilioValidateSignature: true,
      maxCallsPerHourPerCaller: 4,
    };
    const { server } = createVoiceBridgeServer(testCfg);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const base = `http://127.0.0.1:${port}`;
      const signedUrl = testCfg.publicBaseUrl
        ? `${testCfg.publicBaseUrl}/twilio/voice`
        : `https://127.0.0.1:${port}/twilio/voice`;
      for (let i = 1; i <= 5; i++) {
        const params = { CallSid: `CA_RATE_${i}`, From: '+15515559000' };
        const sig = computeTwilioSignature(testCfg.twilioAuthToken, signedUrl, params);
        const res = await fetch(`${base}/twilio/voice`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Twilio-Signature': sig,
            'X-Forwarded-Proto': 'https',
          },
          body: new URLSearchParams(params).toString(),
        });
        assert.equal(res.status, 200);
        const xml = await res.text();
        if (i <= 4) {
          assert.ok(xml.includes('<Stream url="wss://'), `Call ${i} should open stream`);
        } else {
          assert.ok(!xml.includes('<Stream'), '5th call must NOT open Gemini stream');
          assert.ok(xml.includes('<Hangup />'), '5th call must hang up politely');
        }
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 10. DSP Silence RMS, end_call Tool, Callback Cap & Max Tool Calls Cap
  await test('T10: Silence RMS detection, end_call hangup hook, callback 1-per-call & tool cap', async () => {
    const silenceBuf = Buffer.alloc(160, pcm16SampleToUlaw(0));
    assert.ok(computeUlawFrameRms(silenceBuf) < 50);

    const speechBuf = Buffer.alloc(160);
    for (let i = 0; i < 160; i++) {
      speechBuf[i] = pcm16SampleToUlaw(Math.round(Math.sin((2 * Math.PI * 400 * i) / 8000) * 8000));
    }
    assert.ok(computeUlawFrameRms(speechBuf) > 2000);

    let hangupReason = '';
    const ctx: VoiceToolContext = {
      config,
      callerNumber: '+15515550199',
      callSid: 'CA_TEST_10',
      smsSentCount: 0,
      callbackLoggedCount: 0,
      toolCallCount: 0,
      dryRun: true,
      onRequestHangup: (r) => {
        hangupReason = r;
      },
    };

    // Callback cap = 1 per call
    const cb1 = await executeVoiceTool(
      'log_callback_request',
      { topic: 'same_day_booking', notes: 'first' },
      ctx
    );
    assert.equal(cb1.ok, true);
    const cb2 = await executeVoiceTool(
      'log_callback_request',
      { topic: 'same_day_booking', notes: 'spam second' },
      ctx
    );
    assert.equal(cb2.ok, false);

    // Max tool calls cap blocks further normal tools, while end_call always remains callable
    ctx.toolCallCount = config.maxToolCallsPerCall;
    const blockedTool = await executeVoiceTool('get_studio_catalog', {}, ctx);
    assert.equal(blockedTool.ok, false);

    const endRes = await executeVoiceTool('end_call', { reason: 'off_topic_abuse' }, ctx);
    assert.equal(endRes.ok, true);
    assert.equal(hangupReason, 'off_topic_abuse');
  });

  const failed = results.filter((r) => r.status === 'FAIL');
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} tests passed.`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
