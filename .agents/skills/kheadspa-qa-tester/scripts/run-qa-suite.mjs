import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFileSync, execSync } from 'child_process';
import { createRequire } from 'module';

const ROOT_DIR = process.cwd();
const require = createRequire(path.join(ROOT_DIR, 'package.json'));
const esbuild = require('esbuild');

const INVARIANTS_PATH = path.join(ROOT_DIR, '.agents', 'memory', 'system-invariants.json');
const REPORTS_DIR = path.join(ROOT_DIR, '.agents', 'reports');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf-8');
}

function listFilesRecursive(dir, extFilter) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, extFilter));
    } else if (!extFilter || extFilter.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function buildIsolatedRunnerScript() {
  return `
const assert = require('assert');
const fs = require('fs');
const path = require('path');

async function runTests() {
  const results = [];
  async function test(id, name, fn) {
    const started = Date.now();
    try {
      await fn();
      results.push({ id, name, status: 'PASS', durationMs: Date.now() - started });
    } catch (err) {
      results.push({
        id,
        name,
        status: 'FAIL',
        durationMs: Date.now() - started,
        error: err && err.stack ? err.stack : String(err),
      });
    }
  }

  let mod = require('./bundle.cjs');
  // Allow seedInitialCard() if running on fresh tmp dir
  await new Promise((r) => setTimeout(r, 80));

  await test('QA-01', '20% promotion discount calculation precision', async () => {
    const calc200 = mod.calculatePromotionDiscount(200);
    assert.strictEqual(calc200.faceValue, 200);
    if (calc200.isPromoActive) {
      assert.strictEqual(calc200.discountRate, 20);
      assert.strictEqual(calc200.discountAmount, 40);
      assert.strictEqual(calc200.chargeAmount, 160);
    }
    const calc150 = mod.calculatePromotionDiscount(150);
    if (calc150.isPromoActive) {
      assert.strictEqual(calc150.chargeAmount, 120);
    }
  });

  await test('QA-02', 'CODE128B SVG & base64 Data URL generation and non-ASCII rejection', async () => {
    const svg = mod.generateCode128Svg('KSPA-8F2A-99B4-102C');
    assert(svg.startsWith('<svg') && svg.includes('<rect') && svg.includes('KSPA-8F2A-99B4-102C'));
    const dataUrl = mod.generateCode128DataUrl('KSPA-8F2A-99B4-102C');
    assert(dataUrl.startsWith('data:image/svg+xml;base64,'));
    assert.throws(() => mod.generateCode128Svg('KSPA-한글-TEST'), /Unsupported character/);
  });

  await test('QA-03', 'Gift card code normalization (compact, lowercase, voucher URL)', async () => {
    assert.strictEqual(mod.normalizeGiftCardCode('kspa8f2a99b4102c'), 'KSPA-8F2A-99B4-102C');
    assert.strictEqual(mod.normalizeGiftCardCode('test1234abcd5678'), 'TEST-1234-ABCD-5678');
    assert.strictEqual(
      mod.normalizeGiftCardCode('https://gift.kheadspawellness.com/?card=kspa-8f2a-99b4-102c'),
      'KSPA-8F2A-99B4-102C'
    );
    assert.strictEqual(
      mod.normalizeGiftCardCode('https://gift.kheadspawellness.com/?card=KSPA8F2A99B4102C'),
      'KSPA-8F2A-99B4-102C'
    );
  });

  await test('QA-04', 'US and international phone normalization', async () => {
    assert.strictEqual(mod.normalizeUsPhone('201-555-0123'), '+12015550123');
    assert.strictEqual(mod.normalizeUsPhone('1 (201) 555-0123'), '+12015550123');
    assert.strictEqual(mod.normalizeUsPhone('+821012345678'), '+821012345678');
    assert.strictEqual(mod.normalizeUsPhone('   '), undefined);
  });

  await test('QA-05', 'Seasonal +60d & General card designs catalog and legacy alias fallback', async () => {
    assert.ok(mod.CARD_DESIGNS.length >= 14);
    assert.strictEqual(mod.getCardDesign('happy-birthday').headlineEn, 'HAPPY BIRTHDAY');
    assert.strictEqual(mod.getCardDesign('non-existent-theme').id, 'with-love');

    const nov21 = mod.getOrderedVisibleCardDesigns('2026-11-21');
    const nov21SeasonalIds = nov21.seasonal.map((d) => d.id);
    assert.deepStrictEqual(nov21SeasonalIds, ['thanksgiving', 'christmas', 'new-year']);
    assert.ok(nov21.general.some((d) => d.id === 'congratulations'));
    assert.ok(nov21.general.some((d) => d.id === 'get-well-soon'));

    const jul01 = mod.getOrderedVisibleCardDesigns('2026-07-01');
    assert.strictEqual(jul01.seasonal.length, 0);
  });

  let issuedCode = '';
  const piId = 'pi_qa_test_0001';

  await test('QA-06', 'Issue gift card with unlimited validity (expiresAt: null), QR voucher URL, and 1D barcode', async () => {
    const card = await mod.issueGiftCard({
      faceValue: 200,
      paidAmount: 160,
      designId: 'happy-birthday',
      buyerName: 'June Cho',
      buyerEmail: 'june@example.com',
      buyerPhone: '201-555-0100',
      recipientType: 'gift',
      recipientName: 'Eunsook',
      recipientEmail: 'eunsook@example.com',
      recipientPhone: '201-555-0199',
      message: 'Happy Birthday!',
      stripePaymentIntentId: piId,
    });
    issuedCode = card.code;
    assert(card.code.startsWith('KSPA-'), 'Code format mismatch');
    assert.strictEqual(card.currentBalance, 200);
    assert.strictEqual(card.recipientPhone, '+12015550199');
    assert(card.qrCodeDataUrl && card.qrCodeDataUrl.startsWith('data:image/png;base64,'));
    assert(card.barcodeDataUrl && card.barcodeDataUrl.startsWith('data:image/svg+xml;base64,'));
    assert.strictEqual(card.expiresAt, null, 'Gift card must have unlimited validity (expiresAt: null)');
  });

  await test('QA-07', 'Prevent duplicate issuance for same PaymentIntent ID', async () => {
    await assert.rejects(
      () =>
        mod.issueGiftCard({
          faceValue: 200,
          paidAmount: 160,
          buyerName: 'June Cho',
          buyerEmail: 'june@example.com',
          recipientType: 'self',
          stripePaymentIntentId: piId,
        }),
      /PaymentIntent/
    );
  });

  await test('QA-08', 'Lookup via compact code and partial redemption ($200 - $150 = $50)', async () => {
    const compactCode = issuedCode.replace(/-/g, '');
    const lookup = await mod.getGiftCardByCodeAsync(compactCode);
    assert(lookup.card, 'Card should be found via compact code');
    assert.strictEqual(lookup.card.currentBalance, 200);

    const redeemRes = await mod.redeemGiftCardAsync({
      code: compactCode,
      redeemAmount: 150,
      location: 'Manhattan',
      staffName: 'Tester',
      staffNote: 'QA Partial Redeem',
    });
    assert.strictEqual(redeemRes.success, true);
    assert.strictEqual(redeemRes.remainingBalance, 50);

    const after = await mod.getGiftCardByCodeAsync(issuedCode);
    assert.strictEqual(after.card.currentBalance, 50);
    assert.strictEqual(after.card.status, 'ACTIVE');
    assert.strictEqual(after.transactions.length, 2);
  });

  await test('QA-09', 'Reject over-balance redemption ($60 on $50 balance)', async () => {
    const res = await mod.redeemGiftCardAsync({
      code: issuedCode,
      redeemAmount: 60,
      location: 'Norwood',
      staffName: 'Tester',
    });
    assert.strictEqual(res.success, false);
    const after = await mod.getGiftCardByCodeAsync(issuedCode);
    assert.strictEqual(after.card.currentBalance, 50);
  });

  await test('QA-10', 'Reject zero and negative redemption amounts', async () => {
    const resZero = await mod.redeemGiftCardAsync({
      code: issuedCode,
      redeemAmount: 0,
      location: 'Fort Lee',
      staffName: 'Tester',
    });
    assert.strictEqual(resZero.success, false);

    const resNeg = await mod.redeemGiftCardAsync({
      code: issuedCode,
      redeemAmount: -25,
      location: 'Fort Lee',
      staffName: 'Tester',
    });
    assert.strictEqual(resNeg.success, false);

    const after = await mod.getGiftCardByCodeAsync(issuedCode);
    assert.strictEqual(after.card.currentBalance, 50);
  });

  await test('QA-11', 'Mark card EXHAUSTED at $0 balance and block further redemption', async () => {
    const res = await mod.redeemGiftCardAsync({
      code: issuedCode,
      redeemAmount: 50,
      location: 'Fort Lee',
      staffName: 'Tester',
    });
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.remainingBalance, 0);

    const after = await mod.getGiftCardByCodeAsync(issuedCode);
    assert.strictEqual(after.card.status, 'EXHAUSTED');

    const blocked = await mod.redeemGiftCardAsync({
      code: issuedCode,
      redeemAmount: 1,
      location: 'Fort Lee',
      staffName: 'Tester',
    });
    assert.strictEqual(blocked.success, false);
  });

  await test('QA-12', 'Unlimited validity: legacy past expiresAt never expires while CANCELLED status blocks redemption', async () => {
    const expCard = await mod.issueGiftCard({
      faceValue: 100,
      paidAmount: 80,
      buyerName: 'Exp User',
      buyerEmail: 'exp@example.com',
      recipientType: 'self',
      stripePaymentIntentId: 'pi_qa_expired_test',
    });

    const storePath = path.join(process.cwd(), 'data', 'gift_cards_store.json');
    const storeJson = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
    storeJson.cards[expCard.code].createdAt = '2015-01-01T00:00:00.000Z';
    storeJson.cards[expCard.code].expiresAt = '2020-01-01T00:00:00.000Z';
    fs.writeFileSync(storePath, JSON.stringify(storeJson, null, 2), 'utf-8');

    delete require.cache[require.resolve('./bundle.cjs')];
    mod = require('./bundle.cjs');
    await new Promise((r) => setTimeout(r, 40));

    const checked = await mod.getGiftCardByCodeAsync(expCard.code);
    assert.strictEqual(checked.card.status, 'ACTIVE');
    assert.strictEqual(checked.card.expiresAt, null);

    const redeemOk = await mod.redeemGiftCardAsync({
      code: expCard.code,
      redeemAmount: 10,
      location: 'Manhattan',
      staffName: 'Tester',
    });
    assert.strictEqual(redeemOk.success, true);
    assert.strictEqual(redeemOk.remainingBalance, 90);

    const cancelledJson = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
    cancelledJson.cards[expCard.code].status = 'CANCELLED';
    fs.writeFileSync(storePath, JSON.stringify(cancelledJson, null, 2), 'utf-8');

    delete require.cache[require.resolve('./bundle.cjs')];
    mod = require('./bundle.cjs');
    await new Promise((r) => setTimeout(r, 40));

    const redeemBlocked = await mod.redeemGiftCardAsync({
      code: expCard.code,
      redeemAmount: 10,
      location: 'Manhattan',
      staffName: 'Tester',
    });
    assert.strictEqual(redeemBlocked.success, false);
  });

  await test('QA-13', 'Staff PIN authentication (missing, wrong, and timing-safe match)', async () => {
    const prevPin = process.env.STAFF_PORTAL_PIN;
    delete process.env.STAFF_PORTAL_PIN;
    assert.strictEqual(mod.verifyStaffAuth({ headers: new Headers({ 'x-staff-pin': '1234' }) }).authorized, false);

    process.env.STAFF_PORTAL_PIN = '9876';
    assert.strictEqual(mod.verifyStaffAuth({ headers: new Headers() }).authorized, false);
    assert.strictEqual(mod.verifyStaffAuth({ headers: new Headers({ 'x-staff-pin': '1234' }) }).authorized, false);
    assert.strictEqual(mod.verifyStaffAuth({ headers: new Headers({ 'x-staff-pin': '9876' }) }).authorized, true);
    assert.strictEqual(mod.verifyStaffAuth({ headers: new Headers({ authorization: 'Bearer 9876' }) }).authorized, true);

    if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
    else process.env.STAFF_PORTAL_PIN = prevPin;
  });

  await test('QA-14', 'Graceful SKIPPED_NO_CREDENTIALS when Email/SMS keys are empty', async () => {
    const card = await mod.issueGiftCard({
      faceValue: 100,
      paidAmount: 80,
      buyerName: 'NoKey Buyer',
      buyerEmail: 'nokey@example.com',
      recipientType: 'self',
      stripePaymentIntentId: 'pi_qa_nokey_001',
    });
    const dispatch = await mod.dispatchGiftCardNotifications(card);
    assert.strictEqual(dispatch.deliveryStatus, 'SKIPPED_NO_CREDENTIALS');
    assert.strictEqual(dispatch.email.skipped, true);
    assert.strictEqual(dispatch.sms.skipped, true);

    const updated = await mod.getGiftCardByCodeAsync(card.code);
    assert.strictEqual(updated.card.deliveryStatus, 'SKIPPED_NO_CREDENTIALS');
  });

  await test('QA-15', 'Scheduled future delivery status and due-date query filtering', async () => {
    const schedCard = await mod.issueGiftCard({
      faceValue: 300,
      paidAmount: 240,
      buyerName: 'Sched Buyer',
      buyerEmail: 'sched@example.com',
      recipientType: 'gift',
      recipientName: 'Future Friend',
      recipientEmail: 'future@example.com',
      scheduledDeliveryDate: '2099-12-31',
      stripePaymentIntentId: 'pi_qa_sched_001',
    });
    assert.strictEqual(schedCard.deliveryStatus, 'PENDING_SCHEDULED');

    const notDue = await mod.getDueScheduledGiftCardsAsync('2099-12-30');
    assert(!notDue.some((c) => c.code === schedCard.code), 'Should not appear before scheduled date');

    const due = await mod.getDueScheduledGiftCardsAsync('2099-12-31');
    assert(due.some((c) => c.code === schedCard.code), 'Should appear on or after scheduled date');
  });

  await test('QA-19', 'Reject sub-cent decimal and non-finite redemption amounts', async () => {
    const subCard = await mod.issueGiftCard({
      faceValue: 100,
      paidAmount: 80,
      buyerName: 'Cent Guard',
      buyerEmail: 'cent@example.com',
      recipientType: 'self',
      stripePaymentIntentId: 'pi_qa_subcent_001',
    });
    for (const badAmt of [0.004, 10.999, Number.NaN, Number.POSITIVE_INFINITY]) {
      const res = await mod.redeemGiftCardAsync({
        code: subCard.code,
        redeemAmount: badAmt,
        location: 'Manhattan',
        staffName: 'Tester',
      });
      assert.strictEqual(res.success, false, 'Expected rejection for amount ' + badAmt);
    }
    const after = await mod.getGiftCardByCodeAsync(subCard.code);
    assert.strictEqual(after.card.currentBalance, 100);
  });

  await test('QA-21', 'Validate resend contact inputs (reject invalid email or phone)', async () => {
    assert.strictEqual(typeof mod.validateResendContacts, 'function', 'validateResendContacts must be exported');
    assert.strictEqual(mod.validateResendContacts('', '').valid, true);
    assert.strictEqual(mod.validateResendContacts('invalid-email', '').valid, false);
    assert.strictEqual(mod.validateResendContacts('', '123').valid, false);
    const ok = mod.validateResendContacts('guest@example.com', '201-555-0144');
    assert.strictEqual(ok.valid, true);
    assert.strictEqual(ok.recipientEmail, 'guest@example.com');
    assert.strictEqual(ok.recipientPhone, '+12015550144');
  });

  await test('QA-26', 'Demo checkout HMAC verification, tamper rejection, and auto-disable in prod or with real Stripe key', async () => {
    const prevAllow = process.env.ALLOW_DEMO_CHECKOUT;
    const prevSecret = process.env.STRIPE_SECRET_KEY;
    const prevEnv = process.env.APP_ENV;

    try {
      process.env.APP_ENV = 'staging';
      process.env.ALLOW_DEMO_CHECKOUT = 'true';
      process.env.STRIPE_SECRET_KEY = 'sk_test_sample';
      assert.strictEqual(mod.isDemoCheckoutAllowed(), true);

      const demoIntent = await mod.createStripePaymentIntent({
        amountInDollars: 160,
        faceValue: 200,
        buyerEmail: 'demo-qa@example.com',
        demoMode: true,
      });
      assert.strictEqual(demoIntent.demoMode, true);
      assert(demoIntent.paymentIntentId.startsWith('pi_demo_'));

      const verified = await mod.verifySucceededPaymentIntent({
        paymentIntentId: demoIntent.paymentIntentId,
        expectedChargeDollars: 160,
        expectedFaceValue: 200,
      });
      assert.strictEqual(verified.status, 'succeeded');
      assert.strictEqual(verified.amount, 16000);

      await assert.rejects(
        () =>
          mod.verifySucceededPaymentIntent({
            paymentIntentId: demoIntent.paymentIntentId,
            expectedChargeDollars: 160,
            expectedFaceValue: 500,
          }),
        /액면가/
      );

      await assert.rejects(
        () =>
          mod.verifySucceededPaymentIntent({
            paymentIntentId: demoIntent.paymentIntentId.slice(0, -4) + 'ffff',
            expectedChargeDollars: 160,
            expectedFaceValue: 200,
          }),
        /서명/
      );

      // Production must block demo checkout even with ALLOW_DEMO_CHECKOUT=true and sk_test_sample
      process.env.APP_ENV = 'production';
      assert.strictEqual(mod.isDemoCheckoutAllowed(), false);

      // Back to staging with real Stripe key must also lock out demo mode
      process.env.APP_ENV = 'staging';
      process.env.STRIPE_SECRET_KEY = ['sk', 'live', 'qa_mock_123456789'].join('_');
      assert.strictEqual(mod.isDemoCheckoutAllowed(), false);

      await assert.rejects(
        () =>
          mod.verifySucceededPaymentIntent({
            paymentIntentId: demoIntent.paymentIntentId,
            expectedChargeDollars: 160,
            expectedFaceValue: 200,
          }),
        /비활성화/
      );
    } finally {
      if (prevAllow === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevAllow;
      if (prevSecret === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevSecret;
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
    }
  });

  await test('QA-27', 'Environment isolation: staging TEST- prefix issuance and cross-environment lookup/redeem rejection', async () => {
    const prevEnv = process.env.APP_ENV;
    try {
      process.env.APP_ENV = 'staging';
      const testCard = await mod.issueGiftCard({
        faceValue: 100,
        paidAmount: 80,
        buyerName: 'Staging Tester',
        buyerEmail: 'staging@example.com',
        recipientType: 'self',
        stripePaymentIntentId: 'pi_qa_staging_prefix_001',
      });
      assert(testCard.code.startsWith('TEST-'), 'Staging cards must start with TEST- prefix');
      assert.strictEqual(mod.validateCodeEnvironmentMatch('KSPA-AAAA-BBBB-CCCC').allowed, false);

      const stgLookup = await mod.getGiftCardByCodeAsync(testCard.code);
      assert(stgLookup.card && stgLookup.card.code === testCard.code);

      process.env.APP_ENV = 'production';
      assert.strictEqual(mod.validateCodeEnvironmentMatch(testCard.code).allowed, false);
      const prodLookup = await mod.getGiftCardByCodeAsync(testCard.code);
      assert.strictEqual(prodLookup.card, undefined);

      const prodRedeem = await mod.redeemGiftCardAsync({
        code: testCard.code,
        redeemAmount: 10,
        location: 'Manhattan',
        staffName: 'Tester',
      });
      assert.strictEqual(prodRedeem.success, false);
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
    }
  });

  await test('QA-31', 'Staging sk_test demo coexistence, invalid location guard, formatUsd, and PIN brute-force rate limit', async () => {
    const prevAllow = process.env.ALLOW_DEMO_CHECKOUT;
    const prevSecret = process.env.STRIPE_SECRET_KEY;
    const prevEnv = process.env.APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    try {
      // 1. Staging with sk_test_... AND ALLOW_DEMO_CHECKOUT=true enables demo checkout
      process.env.APP_ENV = 'staging';
      process.env.ALLOW_DEMO_CHECKOUT = 'true';
      process.env.STRIPE_SECRET_KEY = ['sk', 'test', 'qa_mock_key_99999'].join('_');
      assert.strictEqual(mod.isDemoCheckoutAllowed(), true);

      // 2. formatUsd, maskName, formatRecordCount, formatTxTimestamp, and localizeTxSummary helpers
      assert.strictEqual(mod.formatUsd(1600.8), '1,600.80');
      assert.strictEqual(mod.formatUsd(2000, 0), '2,000');
      assert.strictEqual(mod.localizeTxSummary('Gift Card Issued / 기프트 카드 충전 발급', 'INITIAL_PURCHASE', 'en'), 'Gift Card Issued');
      assert.strictEqual(mod.localizeTxSummary('Gift Card Issued / 기프트 카드 충전 발급', 'INITIAL_PURCHASE', 'ko'), '기프트 카드 충전 발급');
      assert.strictEqual(mod.localizeTxSummary('매장 시술 차감', 'REDEEM', 'en'), 'Spa Service Redemption');
      assert.strictEqual(mod.localizeTxSummary('Spa Service Redemption', 'REDEEM', 'ko'), '매장 시술 차감');
      assert.strictEqual(mod.formatRecordCount(1, 'en'), '1 record');
      assert.strictEqual(mod.formatRecordCount(3, 'en'), '3 records');
      assert.strictEqual(mod.formatRecordCount(1, 'ko'), '총 1건');
      assert(!/오전|오후/.test(mod.formatTxTimestamp('2026-11-19T02:07:59.000Z', 'en')));
      assert.strictEqual(mod.maskName('QA Tester'), 'Q***r');

      // 3. Invalid location rejection
      const locCard = await mod.issueGiftCard({
        faceValue: 100,
        paidAmount: 80,
        buyerName: 'Loc Tester',
        buyerEmail: 'loc@example.com',
        recipientType: 'self',
        stripePaymentIntentId: 'pi_qa_loc_001',
      });
      const badLocRes = await mod.redeemGiftCardAsync({
        code: locCard.code,
        redeemAmount: 20,
        location: 'Atlantis',
        staffName: 'Tester',
      });
      assert.strictEqual(badLocRes.success, false);
      assert.strictEqual((await mod.getGiftCardByCodeAsync(locCard.code)).card.currentBalance, 100);

      // 4. Per-IP PIN brute-force rate limit returns 429 after 5 failed attempts
      process.env.STAFF_PORTAL_PIN = '5678';
      mod.resetPinRateLimitForTests('203.0.113.99');
      for (let i = 0; i < 5; i++) {
        const failRes = mod.verifyStaffAuth({
          headers: new Headers({ 'x-staff-pin': '0000', 'x-forwarded-for': '203.0.113.99' }),
        });
        assert.strictEqual(failRes.authorized, false);
        assert.strictEqual(failRes.status, 401);
      }
      const lockedRes = mod.verifyStaffAuth({
        headers: new Headers({ 'x-staff-pin': '5678', 'x-forwarded-for': '203.0.113.99' }),
      });
      assert.strictEqual(lockedRes.authorized, false);
      assert.strictEqual(lockedRes.status, 429);
      assert(lockedRes.retryAfterSec >= 1);
      mod.resetPinRateLimitForTests('203.0.113.99');
    } finally {
      if (prevAllow === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevAllow;
      if (prevSecret === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevSecret;
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
    }
  });

  await test('QA-35', 'Booking v2: 15% promo (through Nov 30), add-on matching, for-two 2x/125m, and v2-10q intake validation', async () => {
    const nov25Ms = Date.UTC(2026, 10, 25, 16, 0, 0);
    const dec01Ms = Date.UTC(2026, 11, 1, 16, 0, 0);

    // 1. 15% Opening Promo active on Nov 25, automatically off on Dec 1; Aroma Glow Add-On is $0 Opening Free
    const promoPricing = mod.calculateBookingPricing({
      branchId: 'manhattan',
      serviceIds: ['service-the-reset', 'service-addon-aroma-glow-facial'],
      nowMs: nov25Ms,
    });
    assert.strictEqual(promoPricing.originalSubtotalCents, 17000);
    assert.strictEqual(promoPricing.subtotalCents, 14450);
    assert.strictEqual(promoPricing.discountCents, 2550);
    assert.ok(promoPricing.promoApplied && promoPricing.promoApplied.percent === 15);

    const paidAddonPricing = mod.calculateBookingPricing({
      branchId: 'manhattan',
      serviceIds: ['service-the-reset', 'service-addon-dewy-glow-facial'],
      nowMs: nov25Ms,
    });
    assert.strictEqual(paidAddonPricing.originalSubtotalCents, 26000);
    assert.strictEqual(paidAddonPricing.subtotalCents, 22100);
    assert.strictEqual(paidAddonPricing.discountCents, 3900);

    const expiredPricing = mod.calculateBookingPricing({
      branchId: 'manhattan',
      serviceIds: ['service-the-reset', 'service-addon-aroma-glow-facial'],
      nowMs: dec01Ms,
    });
    assert.strictEqual(expiredPricing.subtotalCents, 17000);
    assert.strictEqual(expiredPricing.discountCents, 0);
    assert.strictEqual(expiredPricing.promoApplied, null);

    // 2. For Two 2x Add-on price (+$180 Manhattan, +$120 Fort Lee) & 90m + 20m + 15m = 125m occupancy
    const forTwoManhattan = mod.calculateBookingPricing({
      branchId: 'manhattan',
      serviceIds: ['service-head-spa-for-two', 'service-addon-dewy-glow-facial'],
      nowMs: nov25Ms,
    });
    assert.strictEqual(forTwoManhattan.originalSubtotalCents, 68000);
    assert.strictEqual(forTwoManhattan.subtotalCents, 57800);
    assert.strictEqual(forTwoManhattan.durationMin + forTwoManhattan.bufferMin, 125);

    const forTwoFortLee = mod.calculateBookingPricing({
      branchId: 'fort-lee',
      serviceIds: ['service-signature-sculpt-lift-glow-for-two', 'service-addon-aroma-dry-head-spa'],
      nowMs: dec01Ms,
    });
    assert.strictEqual(forTwoFortLee.subtotalCents, 68000);

    // 3. Reject mismatched add-on and >1 add-on
    assert.throws(() =>
      mod.calculateBookingPricing({
        branchId: 'manhattan',
        serviceIds: ['service-the-reset', 'service-addon-shin-ki-chong'],
        nowMs: nov25Ms,
      })
    );
    assert.throws(() =>
      mod.calculateBookingPricing({
        branchId: 'manhattan',
        serviceIds: ['service-the-reset', 'service-addon-dewy-glow-facial', 'service-addon-aroma-glow-facial'],
        nowMs: nov25Ms,
      })
    );

    // 4. Intake v2-10q validation: missing required, conditional Q8/Q9, max 2 on Q3, and valid payload
    const missingCheck = mod.validateIntakeAnswers({}, 'ko');
    assert.strictEqual(missingCheck.valid, false);
    assert.ok(missingCheck.missingQuestionNumbers.includes(4));
    assert.ok(missingCheck.missingQuestionNumbers.includes(8));
    assert.ok(missingCheck.missingQuestionNumbers.includes(9));
    assert.ok(missingCheck.missingQuestionNumbers.includes(10));
    assert.ok(!missingCheck.missingQuestionNumbers.includes(11));
    assert.ok(!missingCheck.missingQuestionNumbers.includes(12));
    assert.ok(missingCheck.missingCheckboxes.includes('accuracy'));
    assert.ok(missingCheck.missingCheckboxes.includes('belongings'));
    assert.ok(missingCheck.errorDetail && missingCheck.errorDetail.includes('필수 문항'));

    const conditionalMissing = mod.validateIntakeAnswers({
      q4_scalp_type: 'Balanced',
      q8_allergies: 'Yes',
      q9_focus_notes: 'Yes, I’ll share a few details',
      q10_drying: 'Self-Dry',
      consent_accurate: true,
      consent_belongings: true,
    }, 'en');
    assert.strictEqual(conditionalMissing.valid, false);
    assert.ok(conditionalMissing.missingQuestionNumbers.includes(8));
    assert.ok(conditionalMissing.missingQuestionNumbers.includes(9));
    assert.ok(conditionalMissing.errorDetail && conditionalMissing.errorDetail.includes('details'));

    const validIntake = mod.validateIntakeAnswers({
      q1_dob: '05 / 12 / 1992',
      q3_visit_goal: ['Time to relax', 'A fresher-feeling scalp'],
      q4_scalp_type: 'Balanced',
      q8_allergies: 'Yes',
      q8_allergies_details: 'Lavender essential oil',
      q9_focus_notes: 'Yes, I’ll share a few details',
      q9_focus_details: 'Gentle pressure around neck',
      q10_drying: 'Staff Dry',
      consent_accurate: true,
      consent_belongings: true,
    });
    assert.strictEqual(validIntake.valid, true);
  });

  await test('QA-38', 'Intake Q1 DOB auto-formats digits with slashes without Backspace trap and validates calendar dates', async () => {
    assert.strictEqual(mod.formatIntakeDateInput('05'), '05');
    assert.strictEqual(mod.formatIntakeDateInput('051'), '05/1');
    assert.strictEqual(mod.formatIntakeDateInput('0512'), '05/12');
    assert.strictEqual(mod.formatIntakeDateInput('05121992'), '05/12/1992');
    assert.strictEqual(mod.formatIntakeDateInput('0512199299'), '05/12/1992');
    assert.strictEqual(mod.formatIntakeDateInput('05/12/'), '05/12');
    assert.strictEqual(mod.formatIntakeDateInput('05/'), '05');
    assert.strictEqual(mod.formatIntakeDateInput('5/'), '05/');
    assert.strictEqual(mod.formatIntakeDateInput('05/3/'), '05/03/');
    assert.strictEqual(mod.formatIntakeDateInput('05 / 12 / 1992'), '05/12/1992');
    assert.strictEqual(mod.formatIntakeDateInput('1992-05-12'), '05/12/1992');

    for (const validVal of ['', '05/12/1992', '05 / 12 / 1992', '5/3/1992', '05121992', '1992-05-12', '02/29/2000']) {
      assert.strictEqual(mod.isValidIntakeDateInput(validVal), true, 'Expected valid date: ' + validVal);
    }
    for (const invalidVal of ['0512199', '13/01/1992', '02/29/1999', '02/30/1992', '1992-13-45', 'abcd']) {
      assert.strictEqual(mod.isValidIntakeDateInput(invalidVal), false, 'Expected invalid date: ' + invalidVal);
    }
  });

  await test('QA-40', 'Booking feature flag switches all booking links cleanly between production GlossGenius and staging /book', async () => {
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    const prevAppEnv = process.env.APP_ENV;
    const prevPublicEnv = process.env.NEXT_PUBLIC_APP_ENV;
    try {
      delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      assert.strictEqual(mod.isInternalBookingEnabled(), false);
      assert.strictEqual(mod.getBookingHref(), 'https://kheadspawellness.glossgenius.com');
      assert.strictEqual(
        mod.getBookingHref('manhattan'),
        'https://kheadspawellness.glossgenius.com/locations/1003d-92bff44a-e4f4-49dd-b0f0-e0a85e9f6358'
      );
      assert.strictEqual(
        mod.getBookingHref('norwood'),
        'https://kheadspawellness.glossgenius.com/locations/1003d-a0600669-0997-46b7-bb20-35ad83d55941'
      );
      assert.strictEqual(
        mod.getBookingHref('fort-lee'),
        'https://kheadspawellness.glossgenius.com/locations/1003d-2539024f-b006-408a-a3dc-88134db81f29'
      );

      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';
      assert.strictEqual(mod.isInternalBookingEnabled(), true);
      assert.strictEqual(mod.getBookingHref(), '/book');
      assert.strictEqual(mod.getBookingHref('manhattan'), '/book?branch=manhattan');
      assert.strictEqual(mod.getBookingHref('norwood'), '/book?branch=norwood');
      assert.strictEqual(mod.getBookingHref('fort-lee'), '/book?branch=fort-lee');

      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'false';
      assert.strictEqual(mod.isInternalBookingEnabled(), false);
      assert.strictEqual(
        mod.getBookingHref('manhattan'),
        'https://kheadspawellness.glossgenius.com/locations/1003d-92bff44a-e4f4-49dd-b0f0-e0a85e9f6358'
      );
    } finally {
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevPublicEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPublicEnv;
    }
  });

  await test('QA-50', 'Booking email uses EMAIL_FROM (never onboarding@resend.dev) and handles missing Resend key non-fatally', async () => {
    const prevEmailFrom = process.env.EMAIL_FROM;
    const prevResendFrom = process.env.RESEND_FROM_EMAIL;
    const prevResendKey = process.env.RESEND_API_KEY;
    try {
      delete process.env.EMAIL_FROM;
      delete process.env.RESEND_FROM_EMAIL;
      assert.strictEqual(
        mod.getBookingEmailFrom(),
        'K-headspa & wellness <noreply@kheadspawellness.com>'
      );

      process.env.EMAIL_FROM = 'K-headspa & wellness [TEST] <noreply@kheadspawellness.com>';
      assert.strictEqual(
        mod.getBookingEmailFrom(),
        'K-headspa & wellness [TEST] <noreply@kheadspawellness.com>'
      );

      process.env.RESEND_API_KEY = '';
      const sampleBooking = {
        id: 'bk_test_email',
        bookingCode: 'TEST-BK-EMAIL1',
        env: 'staging',
        branchId: 'fort-lee',
        roomId: 'fl-r1',
        roomName: 'Room 1',
        dateKey: '2026-11-27',
        startMin: 570,
        durationMin: 80,
        bufferMin: 15,
        occupiedEndMin: 665,
        status: 'CONFIRMED',
        items: [
          {
            serviceId: 'service-deep-stillness',
            nameEn: 'K Head Spa — The Deep Stillness',
            nameKo: 'K 헤드스파 — 딥 스틸니스 드라이 (80분)',
            durationMin: 80,
            originalPriceCents: 18000,
            priceCents: 15300,
            isAddon: false,
          },
        ],
        blowoutAddonOption: 'none',
        blowoutPriceCents: 0,
        originalSubtotalCents: 18000,
        discountCents: 2700,
        subtotalCents: 15300,
        giftCardAppliedCents: 0,
        totalChargedCents: 0,
        paymentMethod: 'card_on_file',
        paymentStatus: 'card_on_file',
        customerName: 'Test Guest',
        customerEmail: 'delivered@resend.dev',
        customerPhone: '+15515550100',
        emailVerified: true,
        intake: {
          formVersion: 'v2-10q',
          answers: {},
          consentElectronic: true,
          signatureDataUrl: 'data:image/png;base64,TEST',
          signedAtIso: '2026-11-22T00:00:00.000Z',
        },
        idempotencyKey: 'idem_test_email',
        policyAcceptedAtIso: '2026-11-22T00:00:00.000Z',
        createdAt: '2026-11-22T00:00:00.000Z',
        updatedAt: '2026-11-22T00:00:00.000Z',
      };

      const confRes = await mod.sendBookingConfirmationEmail(sampleBooking);
      assert.strictEqual(confRes.sent, false);
      assert.strictEqual(confRes.skipped, true);

      const cancelRes = await mod.sendBookingCancellationEmail(sampleBooking);
      assert.strictEqual(cancelRes.sent, false);
      assert.strictEqual(cancelRes.skipped, true);

      const adminRes = await mod.sendAdminBookingNotificationEmail({
        event: 'created',
        booking: sampleBooking,
        actor: 'customer',
      });
      assert.strictEqual(adminRes.sent, false);
      assert.strictEqual(adminRes.skipped, true);

      const adminCancelRes = await mod.sendAdminBookingNotificationEmail({
        event: 'cancelled',
        booking: sampleBooking,
        cancelReason: 'Customer request',
        actor: 'customer',
      });
      assert.strictEqual(adminCancelRes.sent, false);
      assert.strictEqual(adminCancelRes.skipped, true);

      const adminUpdateRes = await mod.sendAdminBookingNotificationEmail({
        event: 'updated',
        booking: sampleBooking,
        previous: { startMin: 540, roomId: 'fl-r2', roomName: 'Room 2' },
        actor: 'admin',
      });
      assert.strictEqual(adminUpdateRes.sent, false);
      assert.strictEqual(adminUpdateRes.skipped, true);
    } finally {
      if (prevEmailFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = prevEmailFrom;
      if (prevResendFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
      else process.env.RESEND_FROM_EMAIL = prevResendFrom;
      if (prevResendKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResendKey;
    }
  });

  await test('QA-52', 'Same-day online booking is blocked in America/New_York with (551) 305-4770 notice while admin walk-in stays allowed', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    const todayKey = mod.getNyTodayDateKey();
    let todayWasHolidayClosed = false;
    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';

      todayWasHolidayClosed = mod.isBranchClosedOnDate('fort-lee', todayKey);
      if (todayWasHolidayClosed) {
        await mod.handleAdminBookings({
          method: 'POST',
          body: {
            type: 'schedule_override',
            branchId: 'fort-lee',
            dateKey: todayKey,
            mode: 'inherit_weekly',
          },
        });
      }

      // 1. Availability API blocks today by default and returns studio phone metadata (Fort Lee is open daily)
      const availToday = await mod.getAvailabilityForDate({
        branchId: 'fort-lee',
        dateKey: todayKey,
        durationMin: 60,
      });
      assert.strictEqual(availToday.sameDayBlocked, true);
      assert.strictEqual(availToday.slots.length, 0);
      assert.strictEqual(availToday.contactPhoneDisplay, '(551) 305-4770');
      assert.strictEqual(availToday.contactPhoneE164, '+15513054770');

      const handlerAvailToday = await mod.handleGetAvailability({
        branchId: 'fort-lee',
        date: todayKey,
        durationMin: '60',
      });
      assert.strictEqual(handlerAvailToday.status, 200);
      assert.strictEqual(handlerAvailToday.body.sameDayBlocked, true);
      assert.strictEqual(handlerAvailToday.body.slots.length, 0);

      // 2. Payment intent & confirm handlers block today with SAME_DAY_BOOKING_BLOCKED
      const piRes = await mod.handleCreateBookingPaymentIntent({
        branchId: 'fort-lee',
        dateKey: todayKey,
        serviceIds: ['service-stillness-ritual'],
        customerEmail: 'sameday@example.com',
        demoMode: true,
      });
      assert.strictEqual(piRes.status, 400);
      assert.strictEqual(piRes.body.code, 'SAME_DAY_BOOKING_BLOCKED');

      const confirmRes = await mod.handleConfirmBooking({
        branchId: 'fort-lee',
        dateKey: todayKey,
        startMin: 660,
        serviceIds: ['service-stillness-ritual'],
        customerName: 'Same Day Tester',
        customerEmail: 'sameday@example.com',
        customerPhone: '5513054770',
      });
      assert.strictEqual(confirmRes.status, 400);
      assert.strictEqual(confirmRes.body.code, 'SAME_DAY_BOOKING_BLOCKED');

      // 3. Engine rejects online same-day booking, but allows admin manual_booking (allowSameDay: true)
      let rejectedCode = '';
      try {
        await mod.createConfirmedBooking({
          branchId: 'fort-lee',
          dateKey: todayKey,
          startMin: 660,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'Same Day Online',
          customerEmail: 'sameday-online@example.com',
          customerPhone: '5513054770',
          emailVerified: true,
          intake: {
            formVersion: 'v2-10q',
            answers: {},
            consentElectronic: true,
            signatureDataUrl: 'data:image/png;base64,TEST',
            signedAtIso: new Date().toISOString(),
          },
          paymentMethod: 'demo',
          totalChargedCents: 0,
          idempotencyKey: 'qa52_online_today_' + Date.now(),
          policyAcceptedAtIso: new Date().toISOString(),
        });
      } catch (err) {
        rejectedCode = err.code || '';
      }
      assert.strictEqual(rejectedCode, 'SAME_DAY_BOOKING_BLOCKED');

      const adminWalkIn = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'manual_booking',
          branchId: 'fort-lee',
          dateKey: todayKey,
          startMin: 660,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'Walk-in Today Guest',
          customerEmail: 'walkin-today@example.com',
        },
      });
      assert.strictEqual(adminWalkIn.status, 200);
      assert.strictEqual(adminWalkIn.body.ok, true);
      assert.strictEqual(adminWalkIn.body.booking.dateKey, todayKey);
      if (todayWasHolidayClosed && adminWalkIn.body?.booking?.id) {
        await mod.handleAdminBookings({
          method: 'PATCH',
          body: { bookingId: adminWalkIn.body.booking.id, newStatus: 'CANCELED' },
        });
      }
    } finally {
      if (todayWasHolidayClosed) {
        const resetRes = await mod.handleAdminBookings({
          method: 'POST',
          body: {
            type: 'schedule_override',
            branchId: 'fort-lee',
            dateKey: todayKey,
            mode: 'reset',
          },
        });
        assert.strictEqual(resetRes.status, 200);
      }
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
    }
  });

  await test('QA-53', 'for Two 90m: Manhattan/Fort Lee auto-book 2 rooms ($0 companion), Norwood excludes all 3 for-Two menus & blocks APIs, synced cancel/move/swap & accurate admin summary', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';

      // 1. All 3 for Two services are 90 min, excluded from Norwood, and require 2 rooms consistently
      const forTwoIds = [
        'service-head-spa-for-two',
        'service-signature-sculpt-lift-glow-for-two',
        'service-complete-body-master-for-two',
      ];
      for (const id of forTwoIds) {
        const svc = mod.BOOKING_SERVICES.find((s) => s.id === id);
        assert.ok(svc, 'Missing for-two service: ' + id);
        assert.strictEqual(svc.durationMin, 90, id + ' must have durationMin 90');
        assert.strictEqual(svc.branchIds.includes('norwood'), false, id + ' must not include norwood');
        assert.strictEqual(svc.priceCentsByBranch.norwood, undefined, id + ' must not have norwood pricing');
      }
      const norwoodForTwo = mod.getServicesForBranch('norwood').filter((s) => s.isForTwo);
      assert.strictEqual(norwoodForTwo.length, 0, 'Norwood catalog must contain zero for-Two services');
      assert.strictEqual(mod.isForTwoSupportedAtBranch('manhattan'), true);
      assert.strictEqual(mod.isForTwoSupportedAtBranch('fort-lee'), true);
      assert.strictEqual(mod.isForTwoSupportedAtBranch('norwood'), false);
      assert.strictEqual(mod.getRequiredRoomsForServices('manhattan', ['service-head-spa-for-two']), 2);
      assert.strictEqual(mod.getRequiredRoomsForServices('fort-lee', ['service-signature-sculpt-lift-glow-for-two']), 2);
      assert.strictEqual(mod.getRequiredRoomsForServices('norwood', ['service-complete-body-master-for-two']), 2);
      assert.strictEqual(mod.getRequiredRoomsForServices('manhattan', ['service-the-reset']), 1);

      const futureDate = '2026-12-11'; // Friday (open day for Manhattan)
      const baseIntake = {
        formVersion: 'v2-10q',
        answers: { q4_scalp_type: 'Balanced', q8_allergies: 'No', q9_focus_notes: 'No', q10_drying: 'Self-Dry' },
        consentElectronic: true,
        signatureDataUrl: 'data:image/png;base64,DUO_PRIMARY_SIG',
        signedAtIso: '2026-11-24T00:00:00.000Z',
      };

      // 2. Book 1 regular guest at 10:00 AM (600m) in Manhattan -> fills Room 1, leaves 1 room free
      const soloRes = await mod.createConfirmedBooking({
        branchId: 'manhattan',
        dateKey: futureDate,
        startMin: 600,
        serviceIds: ['service-the-reset'],
        customerName: 'Solo Guest',
        customerEmail: 'solo@example.com',
        customerPhone: '5513054771',
        emailVerified: true,
        intake: baseIntake,
        paymentMethod: 'card_on_file',
        paymentStatus: 'card_on_file',
        totalChargedCents: 0,
        idempotencyKey: 'qa53_solo_' + Date.now(),
        policyAcceptedAtIso: '2026-11-24T00:00:00.000Z',
      });
      assert.strictEqual(soloRes.companionBookings.length, 0);

      // 3. Availability for 2 rooms at 10:00 AM is blocked (only 1 room left), while 12:00 PM (720m) is available (2 rooms free)
      const avail2Rooms = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: futureDate,
        durationMin: 90,
        requiredRooms: 2,
      });
      const slot10am = avail2Rooms.slots.find((s) => s.startMin === 600);
      const slot12pm = avail2Rooms.slots.find((s) => s.startMin === 720);
      assert.strictEqual(slot10am.availableRoomsCount, 1);
      assert.strictEqual(slot10am.available, false);
      assert.strictEqual(slot12pm.availableRoomsCount, 2);
      assert.strictEqual(slot12pm.available, true);

      // Attempting for-two at 10:00 AM must throw SLOT_UNAVAILABLE without creating a partial booking
      let conflictErrCode = '';
      try {
        await mod.createConfirmedBooking({
          branchId: 'manhattan',
          dateKey: futureDate,
          startMin: 600,
          serviceIds: ['service-head-spa-for-two'],
          customerName: 'Blocked Duo',
          customerEmail: 'blocked-duo@example.com',
          customerPhone: '5513054772',
          emailVerified: true,
          intake: baseIntake,
          paymentMethod: 'card_on_file',
          paymentStatus: 'card_on_file',
          totalChargedCents: 0,
          idempotencyKey: 'qa53_duo_fail_' + Date.now(),
          policyAcceptedAtIso: '2026-11-24T00:00:00.000Z',
        });
      } catch (err) {
        conflictErrCode = err.code || '';
      }
      assert.strictEqual(conflictErrCode, 'SLOT_UNAVAILABLE');

      // 4. Book for-two at 12:00 PM (720m) in Manhattan -> Primary + $0 Companion in Room 1 & Room 2
      const duoRes = await mod.createConfirmedBooking({
        branchId: 'manhattan',
        dateKey: futureDate,
        startMin: 720,
        serviceIds: ['service-head-spa-for-two'],
        customerName: 'Duo Primary Guest',
        customerEmail: 'duo@example.com',
        customerPhone: '5513054773',
        emailVerified: true,
        intake: baseIntake,
        paymentMethod: 'card_on_file',
        paymentStatus: 'card_on_file',
        stripeSetupIntentId: 'seti_demo_duo_001',
        totalChargedCents: 0,
        idempotencyKey: 'qa53_duo_ok_' + Date.now(),
        policyAcceptedAtIso: '2026-11-24T00:00:00.000Z',
      });
      assert.strictEqual(duoRes.booking.durationMin, 90);
      assert.strictEqual(duoRes.booking.occupiedEndMin, 825); // 720 + 90 + 15
      assert.strictEqual(duoRes.booking.bookingRole, 'primary');
      assert.strictEqual(duoRes.companionBookings.length, 1);

      const comp = duoRes.companionBookings[0];
      assert.strictEqual(comp.bookingRole, 'companion');
      assert.strictEqual(comp.parentBookingId, duoRes.booking.id);
      assert.strictEqual(comp.bookingCode, duoRes.booking.bookingCode + '-2');
      assert.notStrictEqual(comp.roomId, duoRes.booking.roomId);
      assert.strictEqual(comp.durationMin, 90);
      assert.strictEqual(comp.subtotalCents, 0);
      assert.strictEqual(comp.totalChargedCents, 0);
      assert.strictEqual(comp.stripeSetupIntentId, undefined);

      // Lookup by companion code resolves cleanly to Primary
      const lookedUp = await mod.lookupBookingByCode(comp.bookingCode, 'duo@example.com');
      assert.ok(lookedUp);
      assert.strictEqual(lookedUp.id, duoRes.booking.id);

      // 5. Admin GET summary counts actual bookings (solo + duo = 2, NOT 3) & exact revenue without double-counting
      const adminGet = await mod.handleAdminBookings({
        method: 'GET',
        dateKey: futureDate,
        branchId: 'manhattan',
      });
      assert.strictEqual(adminGet.status, 200);
      assert.strictEqual(adminGet.body.bookings.length, 3); // 3 room cards (Solo + Duo Primary + Duo Companion)
      assert.strictEqual(adminGet.body.summary.activeCount, 2); // 2 actual bookings
      assert.strictEqual(adminGet.body.summary.occupiedRoomSlots, 3);
      assert.strictEqual(
        adminGet.body.summary.totalRevenueCents,
        soloRes.booking.subtotalCents + duoRes.booking.subtotalCents
      );

      // 6. Admin time-move shifts BOTH primary & companion together; room-move swaps Room 1 <-> Room 2
      const origPrimaryRoom = duoRes.booking.roomId;
      const origCompRoom = comp.roomId;
      await mod.updateBookingAdmin({ bookingId: duoRes.booking.id, newStartMin: 780 }); // 1:00 PM
      const movedPrimary = await mod.getBookingById(duoRes.booking.id);
      const movedComp = await mod.getBookingById(comp.id);
      assert.strictEqual(movedPrimary.startMin, 780);
      assert.strictEqual(movedComp.startMin, 780);

      await mod.updateBookingAdmin({ bookingId: duoRes.booking.id, newRoomId: origCompRoom });
      const swappedPrimary = await mod.getBookingById(duoRes.booking.id);
      const swappedComp = await mod.getBookingById(comp.id);
      assert.strictEqual(swappedPrimary.roomId, origCompRoom);
      assert.strictEqual(swappedComp.roomId, origPrimaryRoom);

      // 7. Cancel primary -> cancels BOTH primary and companion together, freeing both rooms
      await mod.cancelBooking({
        bookingCode: duoRes.booking.bookingCode,
        email: 'duo@example.com',
        reason: 'QA Duo Cancel',
      });
      assert.strictEqual((await mod.getBookingById(duoRes.booking.id)).status, 'CANCELED');
      assert.strictEqual((await mod.getBookingById(comp.id)).status, 'CANCELED');

      const availAfterCancel = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: futureDate,
        durationMin: 90,
        requiredRooms: 2,
      });
      assert.strictEqual(availAfterCancel.slots.find((s) => s.startMin === 780).available, true);

      // 8. Fort Lee manual walk-in for Two creates 2 rooms (Primary + $0 Companion)
      const flWalkIn = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'manual_booking',
          branchId: 'fort-lee',
          dateKey: futureDate,
          startMin: 600,
          serviceIds: ['service-signature-sculpt-lift-glow-for-two'],
          customerName: 'Fort Lee Duo Walk-in',
        },
      });
      assert.strictEqual(flWalkIn.status, 200);
      assert.strictEqual(flWalkIn.body.booking.durationMin, 90);
      assert.strictEqual(flWalkIn.body.companionBookings.length, 1);
      assert.strictEqual(flWalkIn.body.companionBookings[0].subtotalCents, 0);

      // 9. Norwood rejects ALL 3 for Two services across availability, payment-intent, confirm, and admin walk-in APIs
      for (const forTwoId of forTwoIds) {
        const nwAvail = await mod.handleGetAvailability({
          branchId: 'norwood',
          date: futureDate,
          durationMin: '90',
          serviceIds: forTwoId,
        });
        assert.strictEqual(nwAvail.status, 400, 'Norwood availability must reject ' + forTwoId);
        assert.strictEqual(nwAvail.body.code, 'FOR_TWO_NOT_SUPPORTED_AT_BRANCH');

        const nwPi = await mod.handleCreateBookingPaymentIntent({
          branchId: 'norwood',
          dateKey: futureDate,
          serviceIds: [forTwoId],
          customerEmail: 'nw-duo@example.com',
          demoMode: true,
        });
        assert.strictEqual(nwPi.status, 400, 'Norwood payment-intent must reject ' + forTwoId);
        assert.strictEqual(nwPi.body.code, 'FOR_TWO_NOT_SUPPORTED_AT_BRANCH');

        const nwConfirm = await mod.handleConfirmBooking({
          branchId: 'norwood',
          dateKey: futureDate,
          startMin: 600,
          serviceIds: [forTwoId],
          customerName: 'Norwood Duo Blocked',
          customerEmail: 'nw-duo@example.com',
          customerPhone: '5513054770',
        });
        assert.strictEqual(nwConfirm.status, 400, 'Norwood confirm must reject ' + forTwoId);
        assert.strictEqual(nwConfirm.body.code, 'FOR_TWO_NOT_SUPPORTED_AT_BRANCH');

        const nwWalkIn = await mod.handleAdminBookings({
          method: 'POST',
          body: {
            type: 'manual_booking',
            branchId: 'norwood',
            dateKey: futureDate,
            startMin: 600,
            serviceIds: [forTwoId],
            customerName: 'Norwood Duo Walk-in Blocked',
          },
        });
        assert.strictEqual(nwWalkIn.status, 400, 'Norwood admin walk-in must reject ' + forTwoId);
        assert.strictEqual(nwWalkIn.body.code, 'FOR_TWO_NOT_SUPPORTED_AT_BRANCH');
      }
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
    }
  });

  await test('QA-55', 'AI scalp diagnostic copy removed & Manhattan per-room schedule: R1 daily (Mon-Sat 10-18, Sun 13-19) & R2 Tue/Fri/Sat 10-18 only', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';

      // 1. Exact updated description for The Unwind (70 min) and zero AI diagnostic copy across all services
      const unwind = mod.BOOKING_SERVICES.find((s) => s.id === 'service-the-unwind');
      assert.ok(unwind, 'Missing service-the-unwind');
      assert.strictEqual(
        unwind.descriptionEn,
        'Our most popular signature Korean head spa experience. Begins with warm décolleté, shoulder, and upper trapezius tension release. Features deep botanical scalp exfoliation with gentle nano-steam, relaxing acupressure massage, deep foam cleanse, restorative hair mask, extended Golden Halo waterfall immersion, and rebalancing scalp tonic. Includes basic hair rough dry.'
      );
      const bannedPattern = /AI scalp|scalp diagnostic|scalp analysis|follicle mapping|AI 두피|두피 정밀 진단|두피 진단|두피 분석|모낭 매핑/i;
      for (const svc of mod.BOOKING_SERVICES) {
        assert.ok(!bannedPattern.test(svc.descriptionEn), 'Banned diagnostic copy in EN: ' + svc.id);
        assert.ok(!bannedPattern.test(svc.descriptionKo), 'Banned diagnostic copy in KO: ' + svc.id);
        for (const step of svc.processSteps || []) {
          assert.ok(!bannedPattern.test(step), 'Banned diagnostic copy in processSteps: ' + svc.id + ' -> ' + step);
        }
      }

      // 2. Manhattan per-room weeklyHours: Room 1 daily (Sun 13-19, Mon-Sat 10-18); Room 2 Tue/Fri/Sat 10-18 only
      const mh = mod.BRANCHES.manhattan;
      assert.deepStrictEqual(mh.weeklyHours[0], { openMin: 780, closeMin: 1140 });
      for (const dow of [1, 2, 3, 4, 5, 6]) {
        assert.deepStrictEqual(mh.weeklyHours[dow], { openMin: 600, closeMin: 1080 });
      }
      assert.deepStrictEqual(mh.roomWeeklyHours['manhattan-r1'][0], { openMin: 780, closeMin: 1140 });
      for (const dow of [1, 2, 3, 4, 5, 6]) {
        assert.deepStrictEqual(mh.roomWeeklyHours['manhattan-r1'][dow], { openMin: 600, closeMin: 1080 });
      }
      for (const closedR2Dow of [0, 1, 3, 4]) {
        assert.strictEqual(mh.roomWeeklyHours['manhattan-r2'][closedR2Dow], null);
      }
      for (const openR2Dow of [2, 5, 6]) {
        assert.deepStrictEqual(mh.roomWeeklyHours['manhattan-r2'][openR2Dow], { openMin: 600, closeMin: 1080 });
      }
      assert.strictEqual(mod.BRANCHES['fort-lee'].weeklyHours[6].closeMin, 1080);
      assert.strictEqual(mod.BRANCHES.norwood.weeklyHours[6].closeMin, 1080);

      // 3. Sunday (2026-12-06): Room 1 ONLY 1:00 PM - 7:00 PM (for Two blocked)
      const sunKey = '2026-12-06';
      assert.strictEqual(mod.isBranchClosedOnDate('manhattan', sunKey), false);
      assert.deepStrictEqual(mod.getBranchHoursForDate('manhattan', sunKey), { openMin: 780, closeMin: 1140 });
      assert.deepStrictEqual(
        mod.getBranchRoomsForDate('manhattan', sunKey).map((r) => r.id),
        ['manhattan-r1']
      );
      const sunAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: sunKey,
        durationMin: 60,
      });
      assert.strictEqual(sunAvail.closed, false);
      assert.strictEqual(sunAvail.activeRoomsCount, 1);
      assert.strictEqual(sunAvail.slots[0].startMin, 780); // 1:00 PM
      assert.strictEqual(sunAvail.slots[0].availableRoomsCount, 1);
      assert.strictEqual(sunAvail.slots[sunAvail.slots.length - 1].startMin, 1080); // 6:00 PM (ends 7:00 PM)

      const sunForTwoAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: sunKey,
        durationMin: 90,
        serviceIds: ['service-head-spa-for-two'],
      });
      assert.strictEqual(sunForTwoAvail.activeRoomsCount, 1);
      assert.ok(sunForTwoAvail.slots.every((s) => !s.available), 'for Two must be unavailable on Sunday');

      await assert.rejects(
        () =>
          mod.createConfirmedBooking({
            branchId: 'manhattan',
            dateKey: sunKey,
            startMin: 1110, // 6:30 PM + 50 min -> 7:20 PM > 7:00 PM
            serviceIds: ['service-the-reset'],
            customerName: 'Sun Late Guest',
            customerEmail: 'sunlate@example.com',
            customerPhone: '5513054779',
            emailVerified: true,
            intake: {
              formVersion: 'v2-10q',
              answers: {},
              consentElectronic: true,
              signatureDataUrl: 'data:image/png;base64,SUN_LATE',
              signedAtIso: '2026-11-29T00:00:00.000Z',
            },
            paymentMethod: 'card_on_file',
            paymentStatus: 'card_on_file',
            totalChargedCents: 0,
            idempotencyKey: 'qa55_sun_late_' + Date.now(),
            policyAcceptedAtIso: '2026-11-29T00:00:00.000Z',
          }),
        /영업시간|outside|hours/i
      );

      const sunValidBooking = await mod.createConfirmedBooking({
        branchId: 'manhattan',
        dateKey: sunKey,
        startMin: 1080, // 6:00 PM + 50 min -> 6:50 PM <= 7:00 PM
        serviceIds: ['service-the-reset'],
        customerName: 'Sun Valid Guest',
        customerEmail: 'sunvalid@example.com',
        customerPhone: '5513054779',
        emailVerified: true,
        intake: {
          formVersion: 'v2-10q',
          answers: {},
          consentElectronic: true,
          signatureDataUrl: 'data:image/png;base64,SUN_VALID',
          signedAtIso: '2026-11-29T00:00:00.000Z',
        },
        paymentMethod: 'card_on_file',
        paymentStatus: 'card_on_file',
        totalChargedCents: 0,
        idempotencyKey: 'qa55_sun_valid_' + Date.now(),
        policyAcceptedAtIso: '2026-11-29T00:00:00.000Z',
      });
      assert.strictEqual(sunValidBooking.booking.roomId, 'manhattan-r1');

      // 4. Single-room weekdays (Mon 2026-12-07, Wed 2026-12-09, Thu 2026-12-10): Room 1 open 10-18, for Two blocked
      const oneRoomWeekdays = ['2026-12-07', '2026-12-09', '2026-12-10'];
      for (const dk of oneRoomWeekdays) {
        assert.strictEqual(mod.isBranchClosedOnDate('manhattan', dk), false, dk + ' must be open for Room 1');
        assert.deepStrictEqual(
          mod.getBranchRoomsForDate('manhattan', dk).map((r) => r.id),
          ['manhattan-r1']
        );
        const avail = await mod.getAvailabilityForDate({
          branchId: 'manhattan',
          dateKey: dk,
          durationMin: 60,
        });
        assert.strictEqual(avail.closed, false);
        assert.strictEqual(avail.activeRoomsCount, 1);
        assert.strictEqual(avail.slots[0].startMin, 600);
        assert.strictEqual(avail.slots[avail.slots.length - 1].startMin, 1020);
        assert.ok(avail.slots.some((s) => s.available && s.availableRoomsCount === 1));

        const duoPiBlocked = await mod.handleCreateBookingPaymentIntent({
          branchId: 'manhattan',
          dateKey: dk,
          serviceIds: ['service-head-spa-for-two'],
          customerEmail: 'duo-1room@example.com',
          demoMode: true,
        });
        assert.strictEqual(duoPiBlocked.status, 400);
        assert.strictEqual(duoPiBlocked.body.code, 'SLOT_UNAVAILABLE');

        const duoConfirmBlocked = await mod.handleConfirmBooking({
          branchId: 'manhattan',
          dateKey: dk,
          startMin: 660,
          serviceIds: ['service-head-spa-for-two'],
          customerName: 'Duo Blocked Guest',
          customerEmail: 'duo-1room@example.com',
          customerPhone: '5513054770',
        });
        assert.strictEqual(duoConfirmBlocked.status, 400);
        assert.strictEqual(duoConfirmBlocked.body.code, 'SLOT_UNAVAILABLE');
      }

      // 5. Two-room open days: Tue (2026-12-08), Fri (2026-12-11), Sat (2026-12-12) all 10:00-18:00 with both Manhattan rooms open
      const tueAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: '2026-12-08',
        durationMin: 60,
      });
      assert.strictEqual(tueAvail.closed, false);
      assert.strictEqual(tueAvail.slots[0].startMin, 600);
      assert.strictEqual(tueAvail.slots[0].availableRoomsCount, 2);
      assert.strictEqual(tueAvail.slots[tueAvail.slots.length - 1].startMin, 1020); // 5:00 PM (ends 6:00 PM)

      const satAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: '2026-12-12',
        durationMin: 60,
      });
      assert.strictEqual(satAvail.closed, false);
      assert.strictEqual(satAvail.slots[0].startMin, 600);
      assert.strictEqual(satAvail.slots[0].availableRoomsCount, 2);
      const satLast = satAvail.slots[satAvail.slots.length - 1];
      assert.strictEqual(satLast.startMin, 1020); // 5:00 PM (ends 6:00 PM)
      assert.strictEqual(satLast.available, true);

      // Saturday 90-min for Two: last slot 4:30 PM (990 -> ends 6:00 PM), both rooms open
      const satForTwoAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: '2026-12-12',
        durationMin: 90,
        requiredRooms: 2,
      });
      assert.strictEqual(satForTwoAvail.closed, false);
      assert.strictEqual(satForTwoAvail.slots[satForTwoAvail.slots.length - 1].startMin, 990); // 4:30 PM (ends 6:00 PM)

      // Saturday after 6:00 PM cutoff (e.g. 5:00 PM 70-min -> ends 6:10 PM, and 6:30 PM 70-min) must be rejected
      await assert.rejects(
        () =>
          mod.createConfirmedBooking({
            branchId: 'manhattan',
            dateKey: '2026-12-12',
            startMin: 1020, // 5:00 PM + 70 min -> 6:10 PM > 6:00 PM
            serviceIds: ['service-the-unwind'],
            customerName: 'Sat Late Guest',
            customerEmail: 'satlate@example.com',
            customerPhone: '5513054779',
            emailVerified: true,
            intake: {
              formVersion: 'v2-10q',
              answers: {},
              consentElectronic: true,
              signatureDataUrl: 'data:image/png;base64,SAT_LATE',
              signedAtIso: '2026-11-24T00:00:00.000Z',
            },
            paymentMethod: 'card_on_file',
            paymentStatus: 'card_on_file',
            totalChargedCents: 0,
            idempotencyKey: 'qa55_sat_late_' + Date.now(),
            policyAcceptedAtIso: '2026-11-24T00:00:00.000Z',
          }),
        /영업시간|outside|hours/i
      );
      const satLateWalkIn = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'manual_booking',
          branchId: 'manhattan',
          dateKey: '2026-12-12',
          startMin: 1110, // 6:30 PM -> past 6:00 PM closing
          serviceIds: ['service-the-unwind'],
          customerName: 'Sat Late Walk-in',
        },
      });
      assert.strictEqual(satLateWalkIn.status, 400);

      // Book a valid Saturday slot within 6:00 PM closing (4:45 PM = 1005 for 70-min -> ends 5:55 PM <= 6:00 PM) -> succeeds
      const satValidBooking = await mod.createConfirmedBooking({
        branchId: 'manhattan',
        dateKey: '2026-12-12',
        startMin: 1005,
        serviceIds: ['service-the-unwind'], // 70 min -> ends 5:55 PM <= 6:00 PM
        customerName: 'Sat Valid Guest',
        customerEmail: 'satvalid@example.com',
        customerPhone: '5513054779',
        emailVerified: true,
        intake: {
          formVersion: 'v2-10q',
          answers: {},
          consentElectronic: true,
          signatureDataUrl: 'data:image/png;base64,SAT_SIG',
          signedAtIso: '2026-11-24T00:00:00.000Z',
        },
        paymentMethod: 'card_on_file',
        paymentStatus: 'card_on_file',
        totalChargedCents: 0,
        idempotencyKey: 'qa55_sat_valid_' + Date.now(),
        policyAcceptedAtIso: '2026-11-24T00:00:00.000Z',
      });
      assert.strictEqual(satValidBooking.booking.dateKey, '2026-12-12');
      assert.strictEqual(satValidBooking.booking.startMin, 1005);

      // 6. Next open date helper advances daily across Mon-Sun
      assert.strictEqual(mod.getNextOpenDateKey('manhattan', '2026-12-06', false), '2026-12-07'); // Sun -> Mon
      assert.strictEqual(mod.getNextOpenDateKey('manhattan', '2026-12-07', false), '2026-12-08'); // Mon -> Tue
      assert.strictEqual(mod.getNextOpenDateKey('manhattan', '2026-12-08', false), '2026-12-09'); // Tue -> Wed
      assert.strictEqual(mod.getNextOpenDateKey('manhattan', '2026-12-12', false), '2026-12-13'); // Sat -> Sun
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
    }
  });

  await test('QA-57', 'Thanksgiving 2026-11-26 Override: All branches (Manhattan, Fort Lee, Norwood) closed all day, adjacent & regular days untouched', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    const realDateNow = Date.now;
    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';

      const fixedNowMs = Date.parse('2026-11-24T17:00:00Z'); // Tue 2026-11-24 12:00 PM ET
      Date.now = () => fixedNowMs;
      const tgDate = '2026-11-26';

      // 1. All 3 branches (Manhattan, Fort Lee, Norwood) closed all day on 2026-11-26
      for (const closedBranch of ['manhattan', 'fort-lee', 'norwood']) {
        const sampleSvc = mod.getServicesForBranch(closedBranch).find((s) => !s.isAddon && !s.isForTwo);
        assert.ok(sampleSvc, 'Missing sample service for ' + closedBranch);
        assert.strictEqual(mod.isBranchClosedOnDate(closedBranch, tgDate), true);
        assert.strictEqual(mod.getBranchHoursForDate(closedBranch, tgDate), null);
        assert.deepStrictEqual(mod.getBranchRoomsForDate(closedBranch, tgDate), []);

        for (const room of mod.getBranchRooms(closedBranch)) {
          assert.strictEqual(
            mod.isRoomClosedOnDate(closedBranch, room.id, tgDate),
            true,
            room.id + ' must be closed on Thanksgiving 2026-11-26'
          );
        }

        const notice = mod.getBranchHoursNoticeForDate(closedBranch, tgDate);
        assert.strictEqual(notice.isOverride, true);
        assert.ok(notice.labelEn.includes('Thanksgiving Day'), 'Missing Thanksgiving EN notice for ' + closedBranch);
        assert.ok(notice.labelKo.includes('추수감사절'), 'Missing Thanksgiving KO notice for ' + closedBranch);

        const avail = await mod.getAvailabilityForDate({
          branchId: closedBranch,
          dateKey: tgDate,
          durationMin: sampleSvc.durationMin,
          serviceIds: [sampleSvc.id],
          nowMs: fixedNowMs,
        });
        assert.strictEqual(avail.closed, true);
        assert.strictEqual(avail.activeRoomsCount, 0);
        assert.strictEqual(avail.slots.length, 0);

        const piRes = await mod.handleCreateBookingPaymentIntent({
          branchId: closedBranch,
          dateKey: tgDate,
          serviceIds: [sampleSvc.id],
          customerEmail: 'closed-tg@example.com',
          demoMode: true,
        });
        assert.strictEqual(piRes.status, 400);
        assert.strictEqual(piRes.body.code, 'BRANCH_CLOSED_DAY');

        const confirmRes = await mod.handleConfirmBooking({
          branchId: closedBranch,
          dateKey: tgDate,
          startMin: 600,
          serviceIds: [sampleSvc.id],
          customerName: 'Closed TG Guest',
          customerEmail: 'closed-tg@example.com',
          customerPhone: '5513054770',
        });
        assert.strictEqual(confirmRes.status, 400);
        assert.strictEqual(confirmRes.body.code, 'BRANCH_CLOSED_DAY');

        await assert.rejects(
          () =>
            mod.createConfirmedBooking({
              branchId: closedBranch,
              dateKey: tgDate,
              startMin: 600,
              serviceIds: [sampleSvc.id],
              customerName: 'Closed TG Direct',
              customerEmail: 'closed-tg-direct@example.com',
              customerPhone: '5513054771',
              emailVerified: true,
              intake: {
                formVersion: 'v2-10q',
                answers: {},
                consentElectronic: true,
                signatureDataUrl: 'data:image/png;base64,TGCLOSED',
                signedAtIso: '2026-11-24T17:00:00.000Z',
              },
              paymentMethod: 'card_on_file',
              paymentStatus: 'card_on_file',
              totalChargedCents: 0,
              idempotencyKey: 'qa57_closed_' + closedBranch + '_' + realDateNow(),
              policyAcceptedAtIso: '2026-11-24T17:00:00.000Z',
              nowMs: fixedNowMs,
            }),
          /휴무|BRANCH_CLOSED_DAY/i
        );

        const walkInRes = await mod.handleAdminBookings({
          method: 'POST',
          body: {
            type: 'manual_booking',
            branchId: closedBranch,
            dateKey: tgDate,
            startMin: 600,
            serviceIds: [sampleSvc.id],
            customerName: 'TG Closed Walk-in',
          },
        });
        assert.strictEqual(walkInRes.status, 400);
        assert.strictEqual(walkInRes.body.code, 'BRANCH_CLOSED_DAY');
      }

      // 2. Adjacent dates (11/25 Wed, 11/27 Fri Black Friday, 11/28 Sat) and regular weekdays match per-room weekly rules
      assert.strictEqual(mod.isBranchClosedOnDate('manhattan', '2026-11-25'), false); // Regular Wed open (Room 1 only)
      assert.deepStrictEqual(
        mod.getBranchRoomsForDate('manhattan', '2026-11-25').map((r) => r.id),
        ['manhattan-r1']
      );
      assert.strictEqual(mod.isBranchClosedOnDate('fort-lee', '2026-11-25'), false); // Wed open 9-6
      assert.strictEqual(mod.isBranchClosedOnDate('norwood', '2026-11-25'), false); // Wed open 9-6
      const flNov25 = await mod.getAvailabilityForDate({
        branchId: 'fort-lee',
        dateKey: '2026-11-25',
        durationMin: 60,
        nowMs: fixedNowMs,
      });
      assert.strictEqual(flNov25.closed, false);
      assert.ok(flNov25.slots.some((s) => s.available));

      assert.strictEqual(mod.isBranchClosedOnDate('manhattan', '2026-11-27'), false); // Fri Black Friday open
      assert.strictEqual(mod.isBranchClosedOnDate('fort-lee', '2026-11-27'), false);
      assert.strictEqual(mod.isBranchClosedOnDate('norwood', '2026-11-27'), false);
      assert.deepStrictEqual(
        mod.getBranchRoomsForDate('manhattan', '2026-11-27').map((r) => r.id),
        ['manhattan-r1', 'manhattan-r2']
      ); // Regular Fri: both rooms open
      assert.deepStrictEqual(mod.getBranchHoursForDate('manhattan', '2026-11-27'), {
        openMin: 600,
        closeMin: 1080,
      }); // Regular Fri: 10AM-6PM
      const mhNov27 = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: '2026-11-27',
        durationMin: 50,
        serviceIds: ['service-the-reset'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(mhNov27.closed, false);
      assert.strictEqual(mhNov27.activeRoomsCount, 2);
      assert.ok(mhNov27.slots.some((s) => s.available));

      assert.strictEqual(mod.isBranchClosedOnDate('manhattan', '2026-12-03'), false); // Regular Thu open (Room 1 only)
      assert.deepStrictEqual(
        mod.getBranchRoomsForDate('manhattan', '2026-12-03').map((r) => r.id),
        ['manhattan-r1']
      );
      assert.strictEqual(mod.isBranchClosedOnDate('fort-lee', '2026-12-03'), false); // Regular Thu open
      assert.strictEqual(mod.isBranchClosedOnDate('norwood', '2026-12-03'), false); // Regular Thu open
      assert.strictEqual(mod.getNextOpenDateKey('manhattan', '2026-11-24', false), '2026-11-25');
      assert.strictEqual(mod.getNextOpenDateKey('manhattan', '2026-11-25', false), '2026-11-27');
      assert.strictEqual(mod.getNextOpenDateKey('fort-lee', '2026-11-25', false), '2026-11-27');
      assert.strictEqual(mod.getNextOpenDateKey('norwood', '2026-11-25', false), '2026-11-27');
    } finally {
      Date.now = realDateNow;
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
    }
  });

  // QA-59: Admin Dynamic Schedule Overrides, Weekly Hours & Active Booking Conflict Guard (409)
  await test('QA-59', 'Admin schedule overrides (1-room open, holiday override, weekly hours) and 409 booking conflict guard', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';

    try {
      const fixedNowMs = Date.parse('2026-12-20T15:00:00Z');
      const targetMonday = '2026-12-28'; // Default Mon: Room 1 open 10-6, Room 2 closed

      // 1. Default Monday has 1 room (manhattan-r1) & for Two blocked; test date override closed/1-room open & conflict guard
      const defaultMonAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: targetMonday,
        durationMin: 50,
        serviceIds: ['service-the-reset'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(defaultMonAvail.closed, false);
      assert.strictEqual(defaultMonAvail.activeRoomsCount, 1);

      const closeMonRes = await mod.handleAdminBookings({
        method: 'POST',
        updatedBy: 'qa-manager@kheadspawellness.com',
        body: {
          type: 'schedule_override',
          branchId: 'manhattan',
          dateKey: targetMonday,
          mode: 'closed',
          labelEn: 'Year-End Monday Closure',
          labelKo: '연말 월요일 임시 휴무',
        },
      });
      assert.strictEqual(closeMonRes.status, 200);
      const closedMonAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: targetMonday,
        durationMin: 50,
        serviceIds: ['service-the-reset'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(closedMonAvail.closed, true);

      const openOneRoomRes = await mod.handleAdminBookings({
        method: 'POST',
        updatedBy: 'qa-manager@kheadspawellness.com',
        body: {
          type: 'schedule_override',
          branchId: 'manhattan',
          dateKey: targetMonday,
          mode: 'open',
          hours: { openMin: 600, closeMin: 1080 },
          allowedRoomIds: ['manhattan-r1'],
          labelEn: 'Year-End Special Open (Room 1)',
          labelKo: '연말 특별 오픈 (1룸)',
        },
      });
      assert.strictEqual(openOneRoomRes.status, 200);
      assert.strictEqual(openOneRoomRes.body.ok, true);

      const singleAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: targetMonday,
        durationMin: 50,
        serviceIds: ['service-the-reset'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(singleAvail.closed, false);
      assert.strictEqual(singleAvail.activeRoomsCount, 1);
      assert.ok(singleAvail.slots.some((s) => s.available));

      // 2-guest service blocked on 1-room override
      const duoAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: targetMonday,
        durationMin: 90,
        serviceIds: ['service-head-spa-for-two'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(duoAvail.closed, false);
      assert.strictEqual(duoAvail.activeRoomsCount, 1);
      assert.ok(duoAvail.slots.every((s) => !s.available));

      const duoIntent = await mod.handleCreateBookingPaymentIntent({
        branchId: 'manhattan',
        dateKey: targetMonday,
        serviceIds: ['service-head-spa-for-two'],
        customerEmail: 'qa59-duo@example.com',
      });
      assert.strictEqual(duoIntent.status, 400);
      assert.strictEqual(duoIntent.body.code, 'SLOT_UNAVAILABLE');

      // 2. Book 1-guest slot at 11:00 AM (660) in manhattan-r1, then verify 409 conflict guards
      const manualCreated = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'manual_booking',
          branchId: 'manhattan',
          dateKey: targetMonday,
          startMin: 660,
          serviceIds: ['service-the-reset'],
          customerName: 'QA59 Conflict Guest',
          customerEmail: 'qa59-guest@example.com',
        },
      });
      assert.strictEqual(manualCreated.status, 200);
      const createdBooking = manualCreated.body.booking;
      assert.strictEqual(createdBooking.roomId, 'manhattan-r1');

      // 2a. Attempt to close date -> 409 SCHEDULE_BOOKING_CONFLICT
      const conflictClose = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'manhattan',
          dateKey: targetMonday,
          mode: 'closed',
        },
      });
      assert.strictEqual(conflictClose.status, 409);
      assert.strictEqual(conflictClose.body.code, 'SCHEDULE_BOOKING_CONFLICT');
      assert.strictEqual(conflictClose.body.conflicts.length, 1);
      assert.strictEqual(conflictClose.body.conflicts[0].reason, 'branch_closed');

      // 2b. Attempt to shorten open hours to 12:00 PM (720) - 6:00 PM -> 409 outside_hours
      const conflictHours = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'manhattan',
          dateKey: targetMonday,
          mode: 'open',
          hours: { openMin: 720, closeMin: 1080 },
          allowedRoomIds: ['manhattan-r1'],
        },
      });
      assert.strictEqual(conflictHours.status, 409);
      assert.strictEqual(conflictHours.body.code, 'SCHEDULE_BOOKING_CONFLICT');
      assert.strictEqual(conflictHours.body.conflicts[0].reason, 'outside_hours');

      // 2c. Attempt to switch open room to manhattan-r2 only -> 409 room_closed
      const conflictRoom = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'manhattan',
          dateKey: targetMonday,
          mode: 'open',
          hours: { openMin: 600, closeMin: 1080 },
          allowedRoomIds: ['manhattan-r2'],
        },
      });
      assert.strictEqual(conflictRoom.status, 409);
      assert.strictEqual(conflictRoom.body.code, 'SCHEDULE_BOOKING_CONFLICT');
      assert.strictEqual(conflictRoom.body.conflicts[0].reason, 'room_closed');

      // 2d. Cancel booking -> reset succeeds and Monday returns to closed
      const cancelRes = await mod.handleAdminBookings({
        method: 'PATCH',
        body: { bookingId: createdBooking.id, newStatus: 'CANCELED' },
      });
      assert.strictEqual(cancelRes.status, 200);

      const resetMon = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'manhattan',
          dateKey: targetMonday,
          mode: 'reset',
        },
      });
      assert.strictEqual(resetMon.status, 200);

      const reopenedDefaultMon = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: targetMonday,
        durationMin: 50,
        serviceIds: ['service-the-reset'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(reopenedDefaultMon.closed, false);
      assert.strictEqual(reopenedDefaultMon.activeRoomsCount, 1);

      // 3. Hardcoded Thanksgiving (2026-11-26) override -> open, inherit_weekly, reset
      const openTgRes = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'fort-lee',
          dateKey: '2026-11-26',
          mode: 'open',
          hours: { openMin: 600, closeMin: 900 },
        },
      });
      assert.strictEqual(openTgRes.status, 200);
      const flTgOpen = await mod.getAvailabilityForDate({
        branchId: 'fort-lee',
        dateKey: '2026-11-26',
        durationMin: 60,
        nowMs: Date.parse('2026-11-20T15:00:00Z'),
      });
      assert.strictEqual(flTgOpen.closed, false);

      const inheritTgRes = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'fort-lee',
          dateKey: '2026-11-26',
          mode: 'inherit_weekly',
        },
      });
      assert.strictEqual(inheritTgRes.status, 200);
      const flTgInherit = await mod.getAvailabilityForDate({
        branchId: 'fort-lee',
        dateKey: '2026-11-26',
        durationMin: 60,
        nowMs: Date.parse('2026-11-20T15:00:00Z'),
      });
      assert.strictEqual(flTgInherit.closed, false); // Fort Lee Thu regular hours

      await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'fort-lee',
          dateKey: '2026-11-26',
          mode: 'reset',
        },
      });
      const flTgReset = await mod.getAvailabilityForDate({
        branchId: 'fort-lee',
        dateKey: '2026-11-26',
        durationMin: 60,
        nowMs: Date.parse('2026-11-20T15:00:00Z'),
      });
      assert.strictEqual(flTgReset.closed, true);

      // 4. Per-room weekly schedule change (open Room 2 on Wed) + public schedule API + 409 reset conflict + reset
      const newRoomWeekly = mod.getEffectiveRoomWeeklyHoursMap('manhattan');
      newRoomWeekly['manhattan-r2'][3] = { openMin: 600, closeMin: 1080 };
      const wkSaveRes = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'weekly_schedule',
          branchId: 'manhattan',
          roomWeeklyHours: newRoomWeekly,
        },
      });
      assert.strictEqual(wkSaveRes.status, 200);

      const pubSched = await mod.handleGetPublicSchedule({ branchId: 'manhattan' });
      assert.strictEqual(pubSched.status, 200);
      assert.ok(pubSched.body.branches.manhattan.hoursLabelEn.includes('Wed'));

      const wedAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: '2026-12-30', // Wednesday
        durationMin: 90,
        serviceIds: ['service-head-spa-for-two'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(wedAvail.closed, false);
      assert.strictEqual(wedAvail.activeRoomsCount, 2);
      assert.ok(wedAvail.slots.some((s) => s.available));

      // Book for Two on newly 2-room Wednesday -> reset_weekly_schedule must return 409 conflict on room_closed (Room 2) until canceled
      const wedManual = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'manual_booking',
          branchId: 'manhattan',
          dateKey: '2026-12-30',
          startMin: 660,
          serviceIds: ['service-head-spa-for-two'],
          customerName: 'QA59 Wed Duo Guest',
          customerEmail: 'qa59-wed@example.com',
        },
      });
      assert.strictEqual(wedManual.status, 200);

      const wkResetBlocked = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'reset_weekly_schedule',
          branchId: 'manhattan',
        },
      });
      assert.strictEqual(wkResetBlocked.status, 409);
      assert.strictEqual(wkResetBlocked.body.code, 'SCHEDULE_BOOKING_CONFLICT');
      assert.ok(wkResetBlocked.body.conflicts.some((c) => c.reason === 'room_closed'));

      await mod.handleAdminBookings({
        method: 'PATCH',
        body: { bookingId: wedManual.body.booking.id, newStatus: 'CANCELED' },
      });

      const wkResetRes = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'reset_weekly_schedule',
          branchId: 'manhattan',
        },
      });
      assert.strictEqual(wkResetRes.status, 200);

      const wedAfterReset = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: '2026-12-30',
        durationMin: 90,
        serviceIds: ['service-head-spa-for-two'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(wedAfterReset.closed, false);
      assert.strictEqual(wedAfterReset.activeRoomsCount, 1);
      assert.ok(wedAfterReset.slots.every((s) => !s.available));
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
    }
  });

  // QA-63: The Root Revival booking-catalog EN/KO copy, perfectFor & 4 processSteps
  await test('QA-63', 'The Root Revival catalog copy updated in EN/KO with perfectFor & 4 steps, zero stale oxygen-jet/LED wording, prices unchanged', async () => {
    const svc = mod.BOOKING_SERVICES.find((s) => s.id === 'service-root-revival');
    assert.ok(svc, 'Missing service-root-revival');
    assert.strictEqual(svc.nameEn, 'K Head Spa — The Root Revival');
    assert.strictEqual(svc.nameKo, 'K 헤드스파 — 루트 리바이벌 (100분)');
    assert.strictEqual(svc.durationMin, 100);
    assert.deepStrictEqual(svc.priceCentsByBranch, { manhattan: 33000, norwood: 28000 });
    assert.strictEqual(
      svc.descriptionEn,
      'A targeted scalp program for hair-thinning and root concerns, combining a scalp check, tailored scalp care for your hair and scalp type, ampoule application, and scalp stimulation.'
    );
    assert.strictEqual(
      svc.descriptionKo,
      '모발 가늘어짐과 모근 고민을 위한 집중 두피 프로그램으로, 두피 체크와 모발·두피 타입별 맞춤 케어, 앰플 도포, 두피 자극 케어를 함께 진행합니다.'
    );
    assert.strictEqual(
      svc.perfectForEn,
      'Targeted hair-thinning and root care combining a scalp check, tailored scalp care, ampoule application, and scalp stimulation.'
    );
    assert.strictEqual(
      svc.perfectForKo,
      '두피 체크, 맞춤 두피 케어, 앰플 도포, 두피 자극 케어로 모발 가늘어짐과 모근 고민을 집중 관리하고 싶은 분'
    );
    assert.deepStrictEqual(svc.processSteps, [
      'Scalp check',
      'Tailored scalp care for your hair and scalp type',
      'Ampoule application',
      'Scalp stimulation',
    ]);
    const staleRx = /oxygen[- ]jet|two-wavelength|device-led|산소 제트|두 가지 파장의 LED|옥시젠 젯|마이크로 갈바닉|듀얼 파장 LED/i;
    assert.ok(!staleRx.test(svc.descriptionEn));
    assert.ok(!staleRx.test(svc.descriptionKo));
    assert.ok(!staleRx.test(svc.perfectForEn));
    assert.ok(!staleRx.test(svc.perfectForKo));
  });

  // QA-64: Staff POS Gift Card Sales filtering, search, sorting, server pagination, masking & auth guard
  await test('QA-64', 'Staff POS Gift Card Sales query engine (date/status/search/sort/pagination/summary/masking) & PIN/admin auth rejection', async () => {
    assert.strictEqual(mod.maskGiftCardCode('KSPA-AB12-CD34-EF56'), 'KSPA-****-****-EF56');
    assert.strictEqual(mod.maskGiftCardCode('TEST-HOLIDAY-2026'), 'TEST-****-2026');

    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.STAFF_PORTAL_PIN = '0407';

      const sampleCards = [
        {
          id: 'c1',
          code: 'TEST-AAAA-1111-0001',
          initialBalance: 200,
          currentBalance: 200,
          paidAmount: 160,
          currency: 'USD',
          status: 'ACTIVE',
          buyerName: 'Alice Kim',
          buyerEmail: 'alice@example.com',
          recipientType: 'gift',
          recipientName: 'Grace Lee',
          recipientEmail: 'grace@example.com',
          scheduledDeliveryDate: '2026-12-01',
          deliveryStatus: 'PENDING_SCHEDULED',
          stripePaymentIntentId: 'pi_3TestLiveLike0001',
          createdAt: '2026-11-26T15:00:00Z',
          expiresAt: null,
        },
        {
          id: 'c2',
          code: 'TEST-BBBB-2222-0002',
          initialBalance: 330,
          currentBalance: 0,
          paidAmount: 264,
          currency: 'USD',
          status: 'EXHAUSTED',
          buyerName: 'Bob Park',
          buyerEmail: 'bob.park@example.com',
          recipientType: 'self',
          recipientName: 'Bob Park',
          recipientEmail: 'bob.park@example.com',
          deliveryStatus: 'SENT',
          stripePaymentIntentId: 'pi_demo_abc',
          createdAt: '2026-11-22T15:00:00Z',
          expiresAt: null,
        },
        {
          id: 'c3',
          code: 'TEST-CCCC-3333-0003',
          initialBalance: 100,
          currentBalance: 50,
          paidAmount: 100,
          currency: 'USD',
          status: 'CANCELLED',
          buyerName: 'Chloe Han',
          buyerEmail: 'chloe@example.com',
          recipientType: 'self',
          createdAt: '2026-10-15T15:00:00Z',
          expiresAt: null,
        },
        {
          id: 'c-prod-ignored',
          code: 'KSPA-PROD-9999-9999',
          initialBalance: 500,
          currentBalance: 500,
          paidAmount: 500,
          currency: 'USD',
          status: 'ACTIVE',
          buyerName: 'Prod Customer',
          buyerEmail: 'prod@example.com',
          recipientType: 'self',
          createdAt: '2026-11-26T15:00:00Z',
          expiresAt: null,
        },
      ];

      // 1. Staging ignores KSPA- prod card, sorts newest first, paginates 2 per page
      const page1 = mod.filterAndPaginateGiftCardSales(
        sampleCards,
        { page: 1, pageSize: 2, sortBy: 'createdAt', sortDir: 'desc' },
        '2026-11-26'
      );
      assert.strictEqual(page1.pagination.totalCount, 3);
      assert.strictEqual(page1.pagination.totalPages, 2);
      assert.strictEqual(page1.pagination.hasPrev, false);
      assert.strictEqual(page1.pagination.hasNext, true);
      assert.strictEqual(page1.items.length, 2);
      assert.strictEqual(page1.items[0].code, 'TEST-AAAA-1111-0001');
      assert.strictEqual(page1.items[0].maskedCode, 'TEST-****-****-0001');
      assert.ok(page1.items[0].stripeDashboardUrl && page1.items[0].stripeDashboardUrl.includes('/test/payments/'));
      assert.strictEqual(page1.items[1].stripeDashboardUrl, undefined); // pi_demo_* has no Stripe dashboard link
      assert.strictEqual(page1.summary.totalPaidAmount, 524);
      assert.strictEqual(page1.summary.totalRemainingBalance, 250);

      const page2 = mod.filterAndPaginateGiftCardSales(
        sampleCards,
        { page: 2, pageSize: 2, sortBy: 'createdAt', sortDir: 'desc' },
        '2026-11-26'
      );
      assert.strictEqual(page2.items.length, 1);
      assert.strictEqual(page2.items[0].code, 'TEST-CCCC-3333-0003');
      assert.strictEqual(page2.pagination.hasPrev, true);
      assert.strictEqual(page2.pagination.hasNext, false);

      // 2. Date presets (today, 7d, custom)
      const todayRes = mod.filterAndPaginateGiftCardSales(sampleCards, { datePreset: 'today' }, '2026-11-26');
      assert.strictEqual(todayRes.pagination.totalCount, 1);
      assert.strictEqual(todayRes.items[0].id, 'c1');

      const sevenDayRes = mod.filterAndPaginateGiftCardSales(sampleCards, { datePreset: '7d' }, '2026-11-26');
      assert.strictEqual(sevenDayRes.pagination.totalCount, 2);

      const customRes = mod.filterAndPaginateGiftCardSales(
        sampleCards,
        { datePreset: 'custom', dateFrom: '2026-10-01', dateTo: '2026-10-31' },
        '2026-11-26'
      );
      assert.strictEqual(customRes.pagination.totalCount, 1);
      assert.strictEqual(customRes.items[0].id, 'c3');

      // 3. Status, search (email & hyphenless code), and amount sorting
      const exhaustedRes = mod.filterAndPaginateGiftCardSales(sampleCards, { status: 'EXHAUSTED' }, '2026-11-26');
      assert.strictEqual(exhaustedRes.pagination.totalCount, 1);
      assert.strictEqual(exhaustedRes.items[0].id, 'c2');

      const emailSearch = mod.filterAndPaginateGiftCardSales(sampleCards, { search: 'bob.park@example.com' }, '2026-11-26');
      assert.strictEqual(emailSearch.pagination.totalCount, 1);
      assert.strictEqual(emailSearch.items[0].id, 'c2');

      const compactCodeSearch = mod.filterAndPaginateGiftCardSales(sampleCards, { search: 'TESTAAAA11110001' }, '2026-11-26');
      assert.strictEqual(compactCodeSearch.pagination.totalCount, 1);
      assert.strictEqual(compactCodeSearch.items[0].id, 'c1');

      const amountSorted = mod.filterAndPaginateGiftCardSales(
        sampleCards,
        { sortBy: 'paidAmount', sortDir: 'desc' },
        '2026-11-26'
      );
      assert.deepStrictEqual(
        amountSorted.items.map((x) => x.paidAmount),
        [264, 160, 100]
      );

      // 4. Auth checks: no PIN -> 401, wrong PIN -> 401, disallowed admin email -> 401, valid PIN -> authorized
      mod.resetPinRateLimitForTests('10.0.0.64');
      const noPinAuth = mod.verifyStaffPinHeaders({
        getHeader: (k) => (k === 'x-forwarded-for' ? '10.0.0.64' : undefined),
      });
      assert.strictEqual(noPinAuth.authorized, false);
      assert.strictEqual(noPinAuth.status, 401);

      const badPinAuth = mod.verifyStaffPinHeaders({
        getHeader: (k) => (k === 'x-forwarded-for' ? '10.0.0.64' : k === 'x-staff-pin' ? '9999' : undefined),
      });
      assert.strictEqual(badPinAuth.authorized, false);
      assert.strictEqual(badPinAuth.status, 401);

      const badAdminAuth = mod.verifyStaffPinHeaders({
        getHeader: (k) =>
          k === 'x-forwarded-for'
            ? '10.0.0.64'
            : k === 'x-staff-pin'
              ? '0407'
              : k === 'x-admin-email'
                ? 'intruder@example.com'
                : undefined,
      });
      assert.strictEqual(badAdminAuth.authorized, false);
      assert.strictEqual(badAdminAuth.status, 401);

      const okAuth = mod.verifyStaffPinHeaders({
        getHeader: (k) =>
          k === 'x-forwarded-for'
            ? '10.0.0.64'
            : k === 'x-staff-pin'
              ? '0407'
              : k === 'x-admin-email'
                ? 'kheadspawellness@gmail.com'
                : undefined,
      });
      assert.strictEqual(okAuth.authorized, true);
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
    }
  });

  // QA-66: Phase 1 RBAC & /api/admin/bootstrap role/tab/PII/rate-limit enforcement
  await test('QA-66', 'Phase 1 RBAC & /api/admin/bootstrap enforces roles, PII masking, zero pinHash leak, and 429 rate limit', async () => {
    const prevPin = process.env.STAFF_PORTAL_PIN;
    process.env.STAFF_PORTAL_PIN = '9090';
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      mod.setLocalStaffProfilesForTests([
        {
          id: 'hq-1',
          email: 'kheadspawellness@gmail.com',
          displayName: 'HQ Admin',
          globalRole: 'HQ_ADMIN',
          locationRole: 'BRANCH_MANAGER',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: ['kheadspa-corp'],
          canReadClientPii: false,
          maxDiscountPct: 100,
          pinHash: mod.hashStaffPin('1001'),
          isActive: true,
        },
        {
          id: 'desk-fl',
          email: 'desk.fortlee@kheadspawellness.com',
          displayName: 'Fort Lee Front Desk',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'fort-lee',
          canReadClientPii: true,
          maxDiscountPct: 15,
          pinHash: mod.hashStaffPin('5001'),
          isActive: true,
        },
        {
          id: 'tech-fl',
          email: 'mina.fortlee@kheadspawellness.com',
          displayName: 'Mina (Technician)',
          globalRole: 'STAFF',
          locationRole: 'TECHNICIAN',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'fort-lee',
          canReadClientPii: false,
          maxDiscountPct: 0,
          pinHash: mod.hashStaffPin('6001'),
          isActive: true,
        },
      ]);

      // 1. Unauthenticated -> 401
      const unauth = await mod.handleAdminBootstrap({
        getHeader: makeHeaders({ 'x-forwarded-for': '10.10.66.1' }),
      });
      assert.strictEqual(unauth.status, 401);

      // 2. HQ_ADMIN -> full tabs, all 3 studios, zero pinHash leak, PII masked by HQ policy
      const hqRes = await mod.handleAdminBootstrap({
        getHeader: makeHeaders({
          'x-staff-pin': '1001',
          'x-forwarded-for': '10.10.66.2',
        }),
      });
      assert.strictEqual(hqRes.status, 200);
      assert.strictEqual(hqRes.body.me.globalRole, 'HQ_ADMIN');
      assert.strictEqual(hqRes.body.me.canReadClientPii, false);
      assert.deepStrictEqual(hqRes.body.me.allowedTabs, [
        'calendar',
        'gift-cards',
        'sales',
        'clients',
        'franchise',
        'hq',
      ]);
      assert.strictEqual(hqRes.body.locations.length, 3);
      for (const s of hqRes.body.staffDirectory) {
        assert.strictEqual('pinHash' in s, false, 'staffDirectory must never leak pinHash');
      }

      // 3. TECHNICIAN -> restricted tabs ['clients', 'calendar'], single assigned studio, PII masked, ?tab=hq -> 403
      const techOk = await mod.handleAdminBootstrap({
        getHeader: makeHeaders({
          'x-staff-pin': '6001',
          'x-forwarded-for': '10.10.66.3',
        }),
      });
      assert.strictEqual(techOk.status, 200);
      assert.strictEqual(techOk.body.me.locationRole, 'TECHNICIAN');
      assert.strictEqual(techOk.body.me.canReadClientPii, false);
      assert.deepStrictEqual(techOk.body.me.allowedTabs, ['clients', 'calendar']);
      assert.strictEqual(techOk.body.locations.length, 1);
      assert.strictEqual(techOk.body.locations[0].id, 'fort-lee');

      const techHqDenied = await mod.handleAdminBootstrap({
        getHeader: makeHeaders({
          'x-staff-pin': '6001',
          'x-forwarded-for': '10.10.66.3',
        }),
        requestedTab: 'hq',
      });
      assert.strictEqual(techHqDenied.status, 403);
      assert.strictEqual(techHqDenied.body.code, 'FORBIDDEN_TAB');

      // 4. FRONT_DESK -> allowed on sales/calendar/clients, PII unmasked, blocked 403 on hq
      const deskOk = await mod.handleAdminBootstrap({
        getHeader: makeHeaders({
          'x-staff-pin': '5001',
          'x-forwarded-for': '10.10.66.4',
        }),
        requestedTab: 'sales',
      });
      assert.strictEqual(deskOk.status, 200);
      assert.strictEqual(deskOk.body.me.canReadClientPii, true);

      const deskHqDenied = await mod.handleAdminBootstrap({
        getHeader: makeHeaders({
          'x-staff-pin': '5001',
          'x-forwarded-for': '10.10.66.4',
        }),
        requestedTab: 'hq',
      });
      assert.strictEqual(deskHqDenied.status, 403);

      // 5. Brute-force 5x wrong PIN -> 6th attempt returns 429
      for (let i = 0; i < 5; i++) {
        const failRes = await mod.handleAdminBootstrap({
          getHeader: makeHeaders({
            'x-staff-pin': '0000',
            'x-forwarded-for': '10.10.66.99',
          }),
        });
        assert.strictEqual(failRes.status, 401);
      }
      const lockedRes = await mod.handleAdminBootstrap({
        getHeader: makeHeaders({
          'x-staff-pin': '1001',
          'x-forwarded-for': '10.10.66.99',
        }),
      });
      assert.strictEqual(lockedRes.status, 429);
      assert.ok((lockedRes.retryAfterSec || 0) > 0);
    } finally {
      mod.resetLocalStaffProfilesForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
    }
  });

  // QA-67: Phase 1 Fast POS Staff PIN Switch (/api/admin/pin/verify)
  await test('QA-67', 'Phase 1 /api/admin/pin/verify enforces location isolation, pinHash hiding, and 429 rate limit', async () => {
    const prevPin = process.env.STAFF_PORTAL_PIN;
    process.env.STAFF_PORTAL_PIN = '9090';
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      mod.setLocalStaffProfilesForTests([
        {
          id: 'hq-1',
          email: 'kheadspawellness@gmail.com',
          displayName: 'HQ Admin',
          globalRole: 'HQ_ADMIN',
          locationRole: 'BRANCH_MANAGER',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: ['kheadspa-corp'],
          canReadClientPii: false,
          maxDiscountPct: 100,
          pinHash: mod.hashStaffPin('1001'),
          isActive: true,
        },
        {
          id: 'desk-fl',
          email: 'desk.fortlee@kheadspawellness.com',
          displayName: 'Fort Lee Front Desk',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'fort-lee',
          canReadClientPii: true,
          maxDiscountPct: 15,
          pinHash: mod.hashStaffPin('5001'),
          isActive: true,
        },
      ]);

      // 1. Valid location-matching staff PIN -> 200
      const okSwitch = await mod.handleAdminPinVerify({
        getHeader: makeHeaders({
          'x-staff-pin': '1001',
          'x-forwarded-for': '10.10.67.1',
        }),
        body: { pin: '5001', locationId: 'fort-lee' },
      });
      assert.strictEqual(okSwitch.status, 200);
      assert.strictEqual(okSwitch.body.verified, true);
      assert.strictEqual(okSwitch.body.actedByStaff.id, 'desk-fl');
      assert.strictEqual('pinHash' in okSwitch.body.actedByStaff, false);

      // 2. Cross-branch PIN switch -> 403 FORBIDDEN_LOCATION
      const crossBranch = await mod.handleAdminPinVerify({
        getHeader: makeHeaders({
          'x-staff-pin': '1001',
          'x-forwarded-for': '10.10.67.2',
        }),
        body: { pin: '5001', locationId: 'manhattan' },
      });
      assert.strictEqual(crossBranch.status, 403);
      assert.strictEqual(crossBranch.body.code, 'FORBIDDEN_LOCATION');

      // 3. Repeated invalid switch PIN -> 429 rate limit
      for (let i = 0; i < 5; i++) {
        const bad = await mod.handleAdminPinVerify({
          getHeader: makeHeaders({
            'x-staff-pin': '1001',
            'x-forwarded-for': '10.10.67.99',
          }),
          body: { pin: '9999', locationId: 'fort-lee' },
        });
        assert.strictEqual(bad.status, 401);
      }
      const blocked = await mod.handleAdminPinVerify({
        getHeader: makeHeaders({
          'x-staff-pin': '1001',
          'x-forwarded-for': '10.10.67.99',
        }),
        body: { pin: '5001', locationId: 'fort-lee' },
      });
      assert.strictEqual(blocked.status, 429);
    } finally {
      mod.resetLocalStaffProfilesForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
    }
  });

  // QA-69: Unified RBAC auth for legacy POS/Sales/Calendar APIs
  await test('QA-69', 'Unified verifyStaffPinHeadersWithRbac enforces role tab/location/write isolation and legacy fallback', async () => {
    const prevPin = process.env.STAFF_PORTAL_PIN;
    process.env.STAFF_PORTAL_PIN = '9090';
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      mod.setLocalStaffProfilesForTests([
        {
          id: 'hq-1',
          email: 'kheadspawellness@gmail.com',
          displayName: 'HQ Admin',
          globalRole: 'HQ_ADMIN',
          locationRole: 'BRANCH_MANAGER',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: ['kheadspa-corp'],
          canReadClientPii: false,
          maxDiscountPct: 100,
          pinHash: mod.hashStaffPin('1001'),
          isActive: true,
        },
        {
          id: 'desk-mh',
          email: 'desk.mh@kheadspawellness.com',
          displayName: 'Manhattan Desk',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'manhattan',
          canReadClientPii: true,
          maxDiscountPct: 15,
          pinHash: mod.hashStaffPin('2001'),
          isActive: true,
        },
        {
          id: 'tech-mh',
          email: 'tech.mh@kheadspawellness.com',
          displayName: 'Manhattan Tech',
          globalRole: 'STAFF',
          locationRole: 'TECHNICIAN',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'manhattan',
          canReadClientPii: false,
          maxDiscountPct: 0,
          pinHash: mod.hashStaffPin('3003'),
          isActive: true,
        },
      ]);

      // 1. FRONT_DESK (2001 @ manhattan): allowed on gift-cards, sales, calendar(manhattan), blocked 403 on fort-lee
      for (const tab of ['gift-cards', 'sales']) {
        const res = await mod.verifyStaffPinHeadersWithRbac({
          getHeader: makeHeaders({ 'x-staff-pin': '2001', 'x-forwarded-for': '10.10.69.1' }),
          requiredTab: tab,
        });
        assert.strictEqual(res.authorized, true);
      }
      const deskCalOk = await mod.verifyStaffPinHeadersWithRbac({
        getHeader: makeHeaders({ 'x-staff-pin': '2001', 'x-forwarded-for': '10.10.69.1' }),
        requiredTab: 'calendar',
        requiredLocationId: 'manhattan',
        requireWriteAccess: true,
      });
      assert.strictEqual(deskCalOk.authorized, true);

      const deskOtherLoc = await mod.verifyStaffPinHeadersWithRbac({
        getHeader: makeHeaders({ 'x-staff-pin': '2001', 'x-forwarded-for': '10.10.69.1' }),
        requiredTab: 'calendar',
        requiredLocationId: 'fort-lee',
        requireWriteAccess: false,
      });
      assert.strictEqual(deskOtherLoc.authorized, false);
      assert.strictEqual(deskOtherLoc.status, 403);
      assert.strictEqual(deskOtherLoc.code, 'FORBIDDEN_LOCATION');

      // 2. TECHNICIAN (3003 @ manhattan): allowed on calendar read, blocked 403 FORBIDDEN_ROLE on calendar write, blocked 403 FORBIDDEN_TAB on gift-cards/sales
      const techCalRead = await mod.verifyStaffPinHeadersWithRbac({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.69.2' }),
        requiredTab: 'calendar',
        requiredLocationId: 'manhattan',
        requireWriteAccess: false,
      });
      assert.strictEqual(techCalRead.authorized, true);

      const techCalWrite = await mod.verifyStaffPinHeadersWithRbac({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.69.2' }),
        requiredTab: 'calendar',
        requiredLocationId: 'manhattan',
        requireWriteAccess: true,
      });
      assert.strictEqual(techCalWrite.authorized, false);
      assert.strictEqual(techCalWrite.status, 403);
      assert.strictEqual(techCalWrite.code, 'FORBIDDEN_ROLE');

      for (const tab of ['gift-cards', 'sales']) {
        const denied = await mod.verifyStaffPinHeadersWithRbac({
          getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.69.2' }),
          requiredTab: tab,
        });
        assert.strictEqual(denied.authorized, false);
        assert.strictEqual(denied.status, 403);
        assert.strictEqual(denied.code, 'FORBIDDEN_TAB');
      }

      // 3. HQ_ADMIN (1001) & legacy STAFF_PORTAL_PIN (9090): allowed across all tabs & branches
      const hqOk = await mod.verifyStaffPinHeadersWithRbac({
        getHeader: makeHeaders({ 'x-staff-pin': '1001', 'x-forwarded-for': '10.10.69.3' }),
        requiredTab: 'sales',
        requiredLocationId: 'fort-lee',
        requireWriteAccess: true,
      });
      assert.strictEqual(hqOk.authorized, true);

      const legacyOk = await mod.verifyStaffPinHeadersWithRbac({
        getHeader: makeHeaders({ 'x-staff-pin': '9090', 'x-forwarded-for': '10.10.69.4' }),
        requiredTab: 'gift-cards',
      });
      assert.strictEqual(legacyOk.authorized, true);

      // 4. Disallowed email with legacy PIN -> 401
      const badEmail = await mod.verifyStaffPinHeadersWithRbac({
        getHeader: makeHeaders({
          'x-staff-pin': '9090',
          'x-admin-email': 'intruder@example.com',
          'x-forwarded-for': '10.10.69.5',
        }),
        requiredTab: 'gift-cards',
      });
      assert.strictEqual(badEmail.authorized, false);
      assert.strictEqual(badEmail.status, 401);
    } finally {
      mod.resetLocalStaffProfilesForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
    }
  });

  // QA-71: Asymmetric Per-Room Weekly Schedule, Slot-Level Room Hours Enforcement & Date Override Precedence
  await test('QA-71', 'Asymmetric per-room weekly schedule enforces per-room hours per slot/booking and preserves date-override precedence', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';

      const fixedNowMs = Date.parse('2026-12-20T15:00:00Z');
      const targetWed = '2026-12-30';
      const targetSun = '2026-12-27';

      // 1. Set asymmetric Wed (dow=3): Room 1 = 10:00-18:00 (600-1080), Room 2 = 12:00-16:00 (720-960)
      const asymmetricMap = mod.getEffectiveRoomWeeklyHoursMap('manhattan');
      asymmetricMap['manhattan-r2'][3] = { openMin: 720, closeMin: 960 };
      const saveRes = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'weekly_schedule',
          branchId: 'manhattan',
          roomWeeklyHours: asymmetricMap,
        },
      });
      assert.strictEqual(saveRes.status, 200);

      // 2. Verify slot-level room availability for 90-min for Two on Wed 2026-12-30
      const duoWed = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: targetWed,
        durationMin: 90,
        serviceIds: ['service-head-spa-for-two'],
        nowMs: fixedNowMs,
      });
      const slot1000 = duoWed.slots.find((s) => s.startMin === 600);
      const slot1200 = duoWed.slots.find((s) => s.startMin === 720);
      const slot1500 = duoWed.slots.find((s) => s.startMin === 900);
      assert.ok(slot1000 && slot1200 && slot1500, 'Expected 10:00, 12:00, and 15:00 slots');
      assert.strictEqual(slot1000.availableRoomsCount, 1);
      assert.strictEqual(slot1000.available, false); // Room 2 not open yet at 10:00
      assert.strictEqual(slot1200.availableRoomsCount, 2);
      assert.strictEqual(slot1200.available, true); // Both rooms fit 12:00-13:30
      assert.strictEqual(slot1500.availableRoomsCount, 1); // Room 2 closes at 16:00 so 15:00+90m doesn't fit
      assert.strictEqual(slot1500.available, false);

      // 3. Single guest at 10:00 AM uses Room 1; second simultaneous single guest at 10:00 AM is blocked (Room 2 closed)
      const single1000First = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'manual_booking',
          branchId: 'manhattan',
          dateKey: targetWed,
          startMin: 600,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'QA66 Wed 10AM First',
          customerEmail: 'qa66-1@example.com',
        },
      });
      assert.strictEqual(single1000First.status, 200);
      assert.strictEqual(single1000First.body.booking.roomId, 'manhattan-r1');

      const single1000Second = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'manual_booking',
          branchId: 'manhattan',
          dateKey: targetWed,
          startMin: 600,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'QA66 Wed 10AM Second',
          customerEmail: 'qa66-2@example.com',
        },
      });
      assert.strictEqual(single1000Second.status, 409);
      assert.strictEqual(single1000Second.body.code, 'SLOT_UNAVAILABLE');

      // Moving 10:00 AM booking to manhattan-r2 (which opens at 12:00) must fail
      const moveR2At1000 = await mod.handleAdminBookings({
        method: 'PATCH',
        body: { bookingId: single1000First.body.booking.id, newRoomId: 'manhattan-r2' },
      });
      assert.strictEqual(moveR2At1000.status, 400);

      await mod.handleAdminBookings({
        method: 'PATCH',
        body: { bookingId: single1000First.body.booking.id, newStatus: 'CANCELED' },
      });

      // 4. Date Override precedence on Sunday (2026-12-27): opening 10-15 for BOTH rooms overrides regular Sun 1-room 13-19
      const sunOv = await mod.handleAdminBookings({
        method: 'POST',
        body: {
          type: 'schedule_override',
          branchId: 'manhattan',
          dateKey: targetSun,
          mode: 'open',
          hours: { openMin: 600, closeMin: 900 },
          allowedRoomIds: ['manhattan-r1', 'manhattan-r2'],
        },
      });
      assert.strictEqual(sunOv.status, 200);
      const sunOvAvail = await mod.getAvailabilityForDate({
        branchId: 'manhattan',
        dateKey: targetSun,
        durationMin: 90,
        serviceIds: ['service-head-spa-for-two'],
        nowMs: fixedNowMs,
      });
      assert.strictEqual(sunOvAvail.activeRoomsCount, 2);
      assert.strictEqual(sunOvAvail.slots[0].startMin, 600);
      assert.strictEqual(sunOvAvail.slots[0].available, true);

      // Clean up overrides and weekly custom schedule
      await mod.handleAdminBookings({
        method: 'POST',
        body: { type: 'schedule_override', branchId: 'manhattan', dateKey: targetSun, mode: 'reset' },
      });
      const resetRes = await mod.handleAdminBookings({
        method: 'POST',
        body: { type: 'reset_weekly_schedule', branchId: 'manhattan' },
      });
      assert.strictEqual(resetRes.status, 200);
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
    }
  });

  await test('QA-82', 'Code128B pure-JS PNG, Resend CID inline email (zero data:image/), and lastEmailId/lastEmailError logging', async () => {
    const png = mod.generateCode128PngBuffer('TEST-CID1-2345-ABCD');
    assert(Buffer.isBuffer(png.buffer) && png.buffer.length > 100, 'PNG buffer must be non-empty');
    assert.deepStrictEqual(
      Array.from(png.buffer.subarray(0, 8)),
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      'PNG magic signature mismatch'
    );
    assert(png.width > 400 && png.height >= 80, 'Unexpected PNG dimensions');

    const card = await mod.issueGiftCard({
      faceValue: 100,
      paidAmount: 80,
      designId: 'thanksgiving',
      buyerName: 'CID Buyer',
      buyerEmail: 'buyer.cid@example.com',
      recipientType: 'gift',
      recipientName: 'CID Recipient',
      recipientEmail: 'recipient.cid@example.com',
      message: 'Enjoy your spa day!',
      stripePaymentIntentId: 'pi_qa66_cid_email',
    });

    const payload = mod.buildRecipientEmailPayload(card);
    assert(!payload.html.includes('data:image/'), 'Email HTML must not contain any data:image/ URI');
    assert(payload.html.includes('src="cid:giftcard-barcode"'), 'Email HTML must reference cid:giftcard-barcode');
    assert(payload.html.includes('src="cid:giftcard-qr"'), 'Email HTML must reference cid:giftcard-qr');
    assert(payload.html.includes(card.code), 'Email HTML must retain readable card code text');
    assert(payload.html.includes('Open Barcode Voucher'), 'Email HTML must retain voucher link button');
    assert.strictEqual(payload.attachments.length, 2, 'Should attach barcode and QR PNGs');
    const barcodeAtt = payload.attachments.find((a) => a.content_id === 'giftcard-barcode');
    const qrAtt = payload.attachments.find((a) => a.content_id === 'giftcard-qr');
    assert(barcodeAtt && barcodeAtt.content_type === 'image/png' && barcodeAtt.filename === 'giftcard-barcode.png');
    assert(qrAtt && qrAtt.content_type === 'image/png' && qrAtt.filename === 'giftcard-qr.png');
    const qrBuf = Buffer.from(qrAtt.content, 'base64');
    assert.deepStrictEqual(Array.from(qrBuf.subarray(0, 4)), [0x89, 0x50, 0x4e, 0x47], 'QR CID attachment must be valid PNG');

    // Mock Resend API 200 -> lastEmailId recorded, then 500 -> lastEmailError recorded without leaking key
    const origFetch = global.fetch;
    const prevKey = process.env.RESEND_API_KEY;
    const sentBodies = [];
    try {
      process.env.RESEND_API_KEY = 're_qa66_secret_should_never_leak';
      global.fetch = async (url, init) => {
        if (String(url).includes('api.resend.com/emails')) {
          sentBodies.push(JSON.parse(init.body));
          return {
            ok: true,
            status: 200,
            json: async () => ({ id: 're_email_qa66_001' }),
            text: async () => '{"id":"re_email_qa66_001"}',
          };
        }
        throw new Error('Unexpected fetch url: ' + url);
      };

      const dispatchOk = await mod.dispatchGiftCardNotifications(card);
      assert.strictEqual(dispatchOk.deliveryStatus, 'SENT');
      assert.strictEqual(dispatchOk.email.messageId, 're_email_qa66_001');
      assert(sentBodies.length === 2, 'Gift card should send recipient email + buyer receipt');
      const recipientReq = sentBodies.find((b) => b.to[0] === 'recipient.cid@example.com');
      assert(recipientReq && Array.isArray(recipientReq.attachments) && recipientReq.attachments.length === 2);

      const storedAfterOk = (await mod.getGiftCardByCodeAsync(card.code)).card;
      assert.strictEqual(storedAfterOk.lastEmailId, 're_email_qa66_001');
      assert.strictEqual(storedAfterOk.lastEmailError, null);
      assert(Boolean(storedAfterOk.lastEmailAttemptAt));

      // Now simulate Resend 503 failure with secret echoed in error body
      global.fetch = async () => ({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        text: async () => 'upstream error Bearer re_qa66_secret_should_never_leak temporary outage',
      });
      const dispatchFail = await mod.dispatchGiftCardNotifications(card);
      assert.strictEqual(dispatchFail.deliveryStatus, 'FAILED');
      assert.strictEqual(dispatchFail.email.retryable, true);
      const storedAfterFail = (await mod.getGiftCardByCodeAsync(card.code)).card;
      assert(storedAfterFail.lastEmailError && storedAfterFail.lastEmailError.includes('503'));
      assert(!storedAfterFail.lastEmailError.includes('re_qa66_secret_should_never_leak'), 'API key must be redacted from lastEmailError');
    } finally {
      global.fetch = origFetch;
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
    }
  });

  await test('QA-83', 'Stripe webhook rawBody signature verification, livemode cross-env guard, and pending_gift_orders validation', async () => {
    const Stripe = require('stripe');
    const prevWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const prevAppEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevStripeKey = process.env.STRIPE_SECRET_KEY;

    const testSecret = 'whsec_qa67_test_signing_secret_12345';
    try {
      process.env.STRIPE_WEBHOOK_SECRET = testSecret;
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.STRIPE_SECRET_KEY = 'sk_test_sample';

      const makeSigned = (eventObj) => {
        const raw = JSON.stringify(eventObj);
        const sig = Stripe.webhooks.generateTestHeaderString({ payload: raw, secret: testSecret });
        return { raw, sig };
      };

      // 1. Missing or forged signature -> 400
      const noSigRes = await mod.handleStripeWebhookEvent('{}', '');
      assert.strictEqual(noSigRes.status, 400);
      const badSigRes = await mod.handleStripeWebhookEvent('{"id":"evt_bad"}', 't=123,v1=deadbeef');
      assert.strictEqual(badSigRes.status, 400);

      // 2. Cross-env guard: staging must reject livemode: true -> 400
      const liveEvt = makeSigned({
        id: 'evt_qa67_live_on_staging',
        object: 'event',
        type: 'payment_intent.succeeded',
        livemode: true,
        data: { object: { id: 'pi_qa67_live', status: 'succeeded', amount: 16000, amount_received: 16000, metadata: { orderType: 'gift_card' } } },
      });
      const liveOnStaging = await mod.handleStripeWebhookEvent(liveEvt.raw, liveEvt.sig);
      assert.strictEqual(liveOnStaging.status, 400);

      // 3. Non-succeeded event type -> 200 ignored
      const otherType = makeSigned({
        id: 'evt_qa67_other_type',
        object: 'event',
        type: 'payment_intent.created',
        livemode: false,
        data: { object: { id: 'pi_qa67_created' } },
      });
      const otherTypeRes = await mod.handleStripeWebhookEvent(otherType.raw, otherType.sig);
      assert.strictEqual(otherTypeRes.status, 200);
      assert.strictEqual(otherTypeRes.body.action, 'ignored_event_type');

      // 4. Non-giftcard PI -> 200 ignored
      const nonGift = makeSigned({
        id: 'evt_qa67_non_gift',
        object: 'event',
        type: 'payment_intent.succeeded',
        livemode: false,
        data: { object: { id: 'pi_qa67_booking', status: 'succeeded', amount: 5000, amount_received: 5000, metadata: { orderType: 'booking' } } },
      });
      const nonGiftRes = await mod.handleStripeWebhookEvent(nonGift.raw, nonGift.sig);
      assert.strictEqual(nonGiftRes.status, 200);
      assert.strictEqual(nonGiftRes.body.action, 'ignored_non_gift_card');

      // 5. Draft amount mismatch -> 400
      await mod.recordPendingGiftOrderDraft({
        paymentIntentId: 'pi_qa67_mismatch',
        faceValue: 200,
        expectedChargeAmount: 160,
        discountRate: 20,
        discountAmount: 40,
        designId: 'thanksgiving',
        buyerName: 'Draft Tester',
        buyerEmail: 'draft@example.com',
        recipientType: 'self',
      });
      const mismatchEvt = makeSigned({
        id: 'evt_qa67_mismatch',
        object: 'event',
        type: 'payment_intent.succeeded',
        livemode: false,
        data: { object: { id: 'pi_qa67_mismatch', status: 'succeeded', amount: 100, amount_received: 100, metadata: { orderType: 'gift_card' } } },
      });
      const mismatchRes = await mod.handleStripeWebhookEvent(mismatchEvt.raw, mismatchEvt.sig);
      assert.strictEqual(mismatchRes.status, 400);
    } finally {
      if (prevWebhookSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = prevWebhookSecret;
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevStripeKey;
    }
  });

  await test('QA-84', 'Shared idempotency across Webhook & Client issue (race winner/loser, 403 hijack block, 5xx email retry lock)', async () => {
    const Stripe = require('stripe');
    const origFetch = global.fetch;
    const prevWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const prevAppEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevResendKey = process.env.RESEND_API_KEY;
    const testSecret = 'whsec_qa68_idempotency_secret_98765';

    try {
      process.env.STRIPE_WEBHOOK_SECRET = testSecret;
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.RESEND_API_KEY = 're_qa68_mock_key';

      const makeSignedPi = (piId, amountCents) => {
        const raw = JSON.stringify({
          id: 'evt_' + piId,
          object: 'event',
          type: 'payment_intent.succeeded',
          livemode: false,
          data: {
            object: {
              id: piId,
              status: 'succeeded',
              amount: amountCents,
              amount_received: amountCents,
              metadata: { orderType: 'gift_card', appEnv: 'staging' },
            },
          },
        });
        const sig = Stripe.webhooks.generateTestHeaderString({ payload: raw, secret: testSecret });
        return { raw, sig };
      };

      let emailCalls = 0;
      global.fetch = async () => {
        emailCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 're_qa68_msg_' + emailCalls }),
          text: async () => '{}',
        };
      };

      // Case A: Webhook wins first (browser abandoned), then Client arrives later -> same card, 200 idempotent, 1 email total
      const piWebhookFirst = 'pi_qa68_webhook_first';
      await mod.recordPendingGiftOrderDraft({
        paymentIntentId: piWebhookFirst,
        faceValue: 200,
        expectedChargeAmount: 160,
        discountRate: 20,
        discountAmount: 40,
        designId: 'thanksgiving',
        buyerName: 'Browser Leaver',
        buyerEmail: 'leaver@example.com',
        recipientType: 'self',
        message: 'Private draft message',
      });

      const signedA = makeSignedPi(piWebhookFirst, 16000);
      const whResA = await mod.handleStripeWebhookEvent(signedA.raw, signedA.sig);
      assert.strictEqual(whResA.status, 200);
      assert.strictEqual(whResA.body.action, 'issued');
      assert.strictEqual(whResA.body.issuedVia, 'webhook');
      assert.strictEqual(emailCalls, 1);

      // Draft must be transitioned to ISSUED with PII stripped
      const draftAfterA = await mod.getPendingGiftOrderAsync(piWebhookFirst);
      assert.strictEqual(draftAfterA.status, 'ISSUED');
      assert.strictEqual(draftAfterA.giftCardCode, whResA.body.code);
      assert.strictEqual(draftAfterA.message, undefined);

      // Client arrives with matching buyerEmail & faceValue -> HTTP 200 idempotent, ZERO extra emails
      const clientAfterWh = await mod.fulfillVerifiedGiftCardFromClient({
        faceValue: 200,
        paidAmount: 160,
        designId: 'thanksgiving',
        buyerName: 'Browser Leaver',
        buyerEmail: 'leaver@example.com',
        recipientType: 'self',
        stripePaymentIntentId: piWebhookFirst,
      });
      assert.strictEqual(clientAfterWh.status, 200);
      assert.strictEqual(clientAfterWh.body.idempotent, true);
      assert.strictEqual(clientAfterWh.body.giftCard.code, whResA.body.code);
      assert.strictEqual(emailCalls, 1, 'Client loser must not resend email');

      // Hijack attempt with mismatched email -> HTTP 403
      const hijackRes = await mod.fulfillVerifiedGiftCardFromClient({
        faceValue: 200,
        paidAmount: 160,
        buyerName: 'Attacker',
        buyerEmail: 'attacker@example.com',
        recipientType: 'self',
        stripePaymentIntentId: piWebhookFirst,
      });
      assert.strictEqual(hijackRes.status, 403);

      // Case B: Client wins first, then Webhook arrives -> 200 already_processed, ZERO extra emails
      const piClientFirst = 'pi_qa68_client_first';
      await mod.recordPendingGiftOrderDraft({
        paymentIntentId: piClientFirst,
        faceValue: 150,
        expectedChargeAmount: 120,
        discountRate: 20,
        discountAmount: 30,
        buyerName: 'Fast Client',
        buyerEmail: 'fast@example.com',
        recipientType: 'self',
      });
      const clientResB = await mod.fulfillVerifiedGiftCardFromClient({
        faceValue: 150,
        paidAmount: 120,
        buyerName: 'Fast Client',
        buyerEmail: 'fast@example.com',
        recipientType: 'self',
        stripePaymentIntentId: piClientFirst,
      });
      assert.strictEqual(clientResB.status, 200);
      assert.strictEqual(clientResB.body.idempotent, false);
      assert.strictEqual(emailCalls, 2);

      const signedB = makeSignedPi(piClientFirst, 12000);
      const whResB = await mod.handleStripeWebhookEvent(signedB.raw, signedB.sig);
      assert.strictEqual(whResB.status, 200);
      assert.strictEqual(whResB.body.action, 'already_processed');
      assert.strictEqual(whResB.body.code, clientResB.body.giftCard.code);
      assert.strictEqual(emailCalls, 2, 'Webhook loser must not resend email');

      // Case C: Webhook issues card, Resend fails with 503 -> HTTP 500; Stripe retries -> email-only retry succeeds -> 200
      const piRetry = 'pi_qa68_email_retry';
      await mod.recordPendingGiftOrderDraft({
        paymentIntentId: piRetry,
        faceValue: 100,
        expectedChargeAmount: 80,
        discountRate: 20,
        discountAmount: 20,
        buyerName: 'Retry Buyer',
        buyerEmail: 'retry.buyer@example.com',
        recipientType: 'gift',
        recipientName: 'Retry Recip',
        recipientEmail: 'retry.recip@example.com',
      });

      let retryAttemptCalls = 0;
      global.fetch = async () => {
        retryAttemptCalls += 1;
        if (retryAttemptCalls <= 2) {
          return { ok: false, status: 503, statusText: 'Service Unavailable', text: async () => 'temp 503' };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 're_qa68_recovered_01' }),
          text: async () => '{}',
        };
      };

      const signedC = makeSignedPi(piRetry, 8000);
      const whFail500 = await mod.handleStripeWebhookEvent(signedC.raw, signedC.sig);
      assert.strictEqual(whFail500.status, 500, '5xx Resend failure should return HTTP 500 to trigger Stripe retry');
      const codeC = whFail500.body.code;

      const whRecover200 = await mod.handleStripeWebhookEvent(signedC.raw, signedC.sig);
      assert.strictEqual(whRecover200.status, 200);
      assert.strictEqual(whRecover200.body.action, 'notification_retried');
      assert.strictEqual(whRecover200.body.code, codeC);
      assert.strictEqual(retryAttemptCalls, 3, 'Retry should send recipient email only (1 call)');

      const cardAfterRecover = (await mod.getGiftCardByCodeAsync(codeC)).card;
      assert.strictEqual(cardAfterRecover.deliveryStatus, 'SENT');
      assert.strictEqual(cardAfterRecover.lastEmailId, 're_qa68_recovered_01');
      assert.strictEqual(cardAfterRecover.lastEmailError, null);

      // Third delivery must be a no-op
      const whNoop = await mod.handleStripeWebhookEvent(signedC.raw, signedC.sig);
      assert.strictEqual(whNoop.status, 200);
      assert.strictEqual(whNoop.body.action, 'already_processed');
      assert.strictEqual(retryAttemptCalls, 3);
    } finally {
      global.fetch = origFetch;
      if (prevWebhookSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = prevWebhookSecret;
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevResendKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResendKey;
    }
  });

  await test('QA-85', 'scheduledGiftCardDelivery pre-send SENDING claim lock, stale lock recovery, and failure retry handling', async () => {
    const origFetch = global.fetch;
    const prevResendKey = process.env.RESEND_API_KEY;
    const prevAppEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;

    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.RESEND_API_KEY = 're_qa69_mock_key';

      // Create a scheduled card due on 2026-12-25
      const schedCard = await mod.issueGiftCard({
        faceValue: 100,
        paidAmount: 100,
        buyerName: 'Sched Buyer',
        buyerEmail: 'sched.buyer@example.com',
        recipientType: 'self',
        scheduledDeliveryDate: '2026-12-25',
        stripePaymentIntentId: 'pi_qa69_sched_1',
      });
      await mod.updateGiftCardDeliveryAsync(schedCard.code, { deliveryStatus: 'PENDING_SCHEDULED' });

      // 1. Pre-send lock prevents concurrent duplicate claim
      const firstClaim = await mod.claimScheduledDeliveryCardAsync(schedCard.code, '2026-12-25');
      assert.strictEqual(firstClaim.acquired, true);
      assert.strictEqual(firstClaim.card.deliveryStatus, 'SENDING');
      const secondClaim = await mod.claimScheduledDeliveryCardAsync(schedCard.code, '2026-12-25');
      assert.strictEqual(secondClaim.acquired, false, 'Active SENDING lock must block concurrent second claim');

      // 2. Stale SENDING lock recovery + retryable 503 failure requeues to PENDING_SCHEDULED
      await mod.updateGiftCardDeliveryAsync(schedCard.code, {
        deliveryStatus: 'SENDING',
        scheduledLockUntil: new Date(Date.now() - 60_000).toISOString(),
        scheduledRetryCount: 0,
      });

      let cronCalls = 0;
      global.fetch = async () => {
        cronCalls += 1;
        if (cronCalls === 1) {
          return { ok: false, status: 503, statusText: 'Service Unavailable', text: async () => 'transient 503' };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 're_qa69_cron_ok' }),
          text: async () => '{}',
        };
      };

      const run1 = await mod.runScheduledGiftCardDelivery({ todayEst: '2026-12-25' });
      assert.strictEqual(run1.claimed, 1);
      assert.strictEqual(run1.requeuedForRetry, 1);
      const afterRun1 = (await mod.getGiftCardByCodeAsync(schedCard.code)).card;
      assert.strictEqual(afterRun1.deliveryStatus, 'PENDING_SCHEDULED');
      assert.strictEqual(afterRun1.scheduledRetryCount, 1);
      assert.strictEqual(afterRun1.scheduledLockUntil, null);

      // 3. Second run succeeds -> SENT, third run skips completely
      const run2 = await mod.runScheduledGiftCardDelivery({ todayEst: '2026-12-25' });
      assert.strictEqual(run2.sent, 1);
      const afterRun2 = (await mod.getGiftCardByCodeAsync(schedCard.code)).card;
      assert.strictEqual(afterRun2.deliveryStatus, 'SENT');
      assert.strictEqual(afterRun2.lastEmailId, 're_qa69_cron_ok');

      const run3 = await mod.runScheduledGiftCardDelivery({ todayEst: '2026-12-25' });
      assert.strictEqual(run3.claimed, 0);
      assert.strictEqual(cronCalls, 2);
    } finally {
      global.fetch = origFetch;
      if (prevResendKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResendKey;
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
    }
  });

  await test('QA-86', 'Quo SMS dispatch (no-Bearer auth, phoneNumberId, US +1 guard, 402/429 non-fatal, Twilio rollback switch, branch+message SMS, booking SMS, sales message)', async () => {
    const origFetch = global.fetch;
    const savedEnv = {
      APP_ENV: process.env.APP_ENV,
      NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
      SMS_PROVIDER: process.env.SMS_PROVIDER,
      GIFT_SMS_PROVIDER: process.env.GIFT_SMS_PROVIDER,
      BOOKING_SMS_PROVIDER: process.env.BOOKING_SMS_PROVIDER,
      SMS_INCLUDE_LINKS: process.env.SMS_INCLUDE_LINKS,
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      QUO_API_KEY: process.env.QUO_API_KEY,
      QUO_PHONE_NUMBER_ID: process.env.QUO_PHONE_NUMBER_ID,
      QUO_FROM_NUMBER: process.env.QUO_FROM_NUMBER,
      QUO_USER_ID: process.env.QUO_USER_ID,
      QUO_BASE_URL: process.env.QUO_BASE_URL,
      QUO_INBOX_STATUS: process.env.QUO_INBOX_STATUS,
      TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
      TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
      TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER,
    };

    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.SMS_PROVIDER = 'quo';
      process.env.GIFT_SMS_PROVIDER = '';
      process.env.BOOKING_SMS_PROVIDER = '';
      process.env.QUO_API_KEY = 'quo_mock_secret_key_for_qa71_only_1234567890';
      process.env.QUO_PHONE_NUMBER_ID = 'PNqXJGRwBp';
      process.env.QUO_FROM_NUMBER = '+15513054770';
      process.env.QUO_USER_ID = 'UST5DQnEhw';
      process.env.QUO_BASE_URL = 'https://api.quo.com/v1';
      process.env.QUO_INBOX_STATUS = 'done';
      process.env.TWILIO_ACCOUNT_SID = 'AC_mock_sid_qa71';
      process.env.TWILIO_AUTH_TOKEN = 'mock_twilio_token_qa71';
      process.env.TWILIO_FROM_NUMBER = '+15512641119';

      const capturedRequests = [];
      global.fetch = async (url, init) => {
        capturedRequests.push({ url: String(url), init });
        if (String(url).includes('api.quo.com')) {
          return {
            ok: true,
            status: 202,
            json: async () => ({ data: { id: 'AC_quo_qa71_msg_01', status: 'queued' } }),
            text: async () => '{}',
          };
        }
        return {
          ok: true,
          status: 201,
          json: async () => ({ sid: 'SM_twilio_qa71_fallback', status: 'queued' }),
          text: async () => '{}',
        };
      };

      // 1. Gift card SMS body includes branch guide, GSM-7 normalized personal message (no HTML escape), code & voucher link
      const sampleCard = {
        id: 'gc_qa71',
        code: 'TEST-QA71-QUO1-MSG1',
        initialBalance: 200,
        currentBalance: 200,
        paidAmount: 160,
        currency: 'USD',
        status: 'ACTIVE',
        buyerName: 'June',
        buyerEmail: 'june@example.com',
        recipientType: 'gift',
        recipientName: 'Minseo',
        recipientEmail: 'minseo@example.com',
        recipientPhone: '+12018991724',
        message: 'With heartfelt gratitude\\u2014enjoy & relax!\\nSee you soon.',
        createdAt: new Date().toISOString(),
        expiresAt: null,
      };
      const smsBody = mod.buildGiftCardSmsBody(sampleCard);
      assert(smsBody.includes('Manhattan, Norwood & Fort Lee'), 'Gift SMS must include branch guide');
      assert(smsBody.includes('TEST-QA71-QUO1-MSG1'), 'Gift SMS must include 16-char code');
      assert(smsBody.includes('With heartfelt gratitude-enjoy & relax! See you soon.'), 'Gift SMS must normalize em-dash/newline without HTML escaping &');
      assert(!smsBody.includes('&amp;'), 'Gift SMS must never HTML-escape characters');
      assert(smsBody.includes('?card=TEST-QA71-QUO1-MSG1'), 'Gift SMS must include voucher URL on brand domain');

      // 1b. Shared hosting domains (*.web.app / *.firebaseapp.com) and SMS_INCLUDE_LINKS=false must omit URLs to avoid US carrier 30007 filtering
      assert.strictEqual(mod.isCarrierSafeSmsUrl('https://gift.kheadspawellness.com/?card=1'), true);
      assert.strictEqual(mod.isCarrierSafeSmsUrl('https://kheadspa-giftcard-staging.web.app/?card=1'), false);
      assert.strictEqual(mod.isCarrierSafeSmsUrl('https://kheadspa-giftcard-staging.firebaseapp.com/book'), false);

      process.env.NEXT_PUBLIC_APP_URL = 'https://kheadspa-giftcard-staging.web.app';
      const stagingGiftSms = mod.buildGiftCardSmsBody(sampleCard);
      assert(!stagingGiftSms.includes('web.app'), 'Staging gift SMS must omit *.web.app shared hosting URL');
      assert(stagingGiftSms.includes('TEST-QA71-QUO1-MSG1'), 'Staging gift SMS must still include code');
      assert(stagingGiftSms.includes('Manhattan, Norwood & Fort Lee'), 'Staging gift SMS must still include branch guide');

      const stagingBkSms = mod.buildBookingConfirmationSmsBody({
        id: 'bk_qa71_stg',
        bookingCode: 'TEST-BK-URL01',
        branchId: 'fort-lee',
        dateKey: '2026-12-05',
        startMin: 600,
      });
      assert(!stagingBkSms.includes('web.app'), 'Staging booking SMS must omit *.web.app shared hosting URL');
      assert(stagingBkSms.includes('TEST-BK-URL01'), 'Staging booking SMS must include booking code');

      process.env.NEXT_PUBLIC_APP_URL = 'https://gift.kheadspawellness.com';
      process.env.SMS_INCLUDE_LINKS = 'false';
      assert.strictEqual(mod.isCarrierSafeSmsUrl('https://gift.kheadspawellness.com/?card=1'), false);
      assert(!mod.buildGiftCardSmsBody(sampleCard).includes('https://'), 'SMS_INCLUDE_LINKS=false must strip links');
      process.env.SMS_INCLUDE_LINKS = 'auto';

      // 2. Quo dispatch uses raw API key (NO Bearer), phoneNumberId, userId, setInboxStatus
      const quoRes = await mod.sendSms({ to: '(201) 899-1724', body: smsBody, channel: 'gift' });
      assert.strictEqual(quoRes.sent, true);
      assert.strictEqual(quoRes.provider, 'quo');
      assert.strictEqual(quoRes.messageId, 'AC_quo_qa71_msg_01');
      const req1 = capturedRequests[0];
      assert.strictEqual(req1.url, 'https://api.quo.com/v1/messages');
      assert.strictEqual(req1.init.headers.Authorization, process.env.QUO_API_KEY);
      assert(!String(req1.init.headers.Authorization).startsWith('Bearer '), 'Quo Authorization header must NOT include Bearer prefix');
      const parsed1 = JSON.parse(req1.init.body);
      assert.strictEqual(parsed1.from, 'PNqXJGRwBp');
      assert.deepStrictEqual(parsed1.to, ['+12018991724']);
      assert.strictEqual(parsed1.userId, 'UST5DQnEhw');
      assert.strictEqual(parsed1.setInboxStatus, 'done');

      // 3. International non-+1 number is cleanly skipped on Quo
      const intlRes = await mod.sendSms({ to: '+821012345678', body: 'Hello', channel: 'gift' });
      assert.strictEqual(intlRes.sent, false);
      assert.strictEqual(intlRes.skipped, true);
      assert.strictEqual(capturedRequests.length, 1, 'Intl number must not call Quo API');

      // 4. Booking confirmation & cancellation SMS route through Quo
      const mockBooking = {
        id: 'bk_qa71',
        bookingCode: 'KHS-QA71-0001',
        branchId: 'fort-lee',
        dateKey: '2026-12-05',
        startMin: 600,
        customerPhone: '+12018991724',
        notificationPrefs: { appointmentReminder: 'both' },
      };
      const bkConfirmRes = await mod.sendBookingConfirmationSms(mockBooking);
      assert.strictEqual(bkConfirmRes.sent, true);
      assert.strictEqual(bkConfirmRes.provider, 'quo');
      const bkCancelRes = await mod.sendBookingCancellationSms(mockBooking);
      assert.strictEqual(bkCancelRes.sent, true);
      assert.strictEqual(bkCancelRes.provider, 'quo');
      assert.strictEqual(capturedRequests.length, 3);

      // 5. Rollback switch: SMS_PROVIDER=twilio routes cleanly to Twilio without code change
      process.env.SMS_PROVIDER = 'twilio';
      const rbRes = await mod.sendSms({ to: '+12018991724', body: 'Rollback check', channel: 'booking' });
      assert.strictEqual(rbRes.sent, true);
      assert.strictEqual(rbRes.provider, 'twilio');
      assert.strictEqual(rbRes.messageId, 'SM_twilio_qa71_fallback');

      // 6. Non-fatal 402 Not Enough Credits + key redaction in error string
      process.env.SMS_PROVIDER = 'quo';
      global.fetch = async () => ({
        ok: false,
        status: 402,
        statusText: 'Payment Required',
        text: async () => JSON.stringify({ code: '0200402', message: 'Not enough credits for ' + process.env.QUO_API_KEY }),
      });
      const err402 = await mod.sendSms({ to: '+12018991724', body: 'Credit check', channel: 'gift' });
      assert.strictEqual(err402.sent, false);
      assert.strictEqual(err402.statusCode, 402);
      assert.strictEqual(err402.retryable, false);
      assert(!String(err402.error).includes(process.env.QUO_API_KEY), 'Quo API key must be redacted from error output');

      // 7. GiftCardSalesHistory backend item includes message & recipientPhone
      const salesRes = mod.filterAndPaginateGiftCardSales([sampleCard], { search: 'gratitude' });
      assert.strictEqual(salesRes.items.length, 1);
      assert.strictEqual(salesRes.items[0].message, sampleCard.message);
      assert.strictEqual(salesRes.items[0].recipientPhone, '+12018991724');
    } finally {
      global.fetch = origFetch;
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  // QA-87: Staff POS Gift Card Sales (phone search, usedAmount, Refund workflow & boundaries)
  await test('QA-87', 'Staff POS Gift Card Sales: buyer/recipient phone digits search, usedAmount calc, atomic Refund & double-refund block', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    process.env.APP_ENV = 'staging';
    process.env.ALLOW_DEMO_CHECKOUT = 'true';
    try {
      const pi = await mod.createStripePaymentIntent({
        amountInDollars: 160,
        faceValue: 200,
        buyerEmail: 'refund.buyer@example.com',
        demoMode: true,
      });
      const issued = await mod.issueGiftCardIdempotent({
        faceValue: 200,
        paidAmount: 160,
        buyerName: 'Refund Buyer',
        buyerEmail: 'refund.buyer@example.com',
        buyerPhone: '(201) 555-8899',
        recipientType: 'gift',
        recipientName: 'Refund Recipient',
        recipientEmail: 'refund.recipient@example.com',
        recipientPhone: '(917) 555-3344',
        message: 'Enjoy your relaxing head spa!',
        stripePaymentIntentId: pi.paymentIntentId,
      });
      const code = issued.card.code;

      // Partial redemption of $50 => usedAmount=$50, currentBalance=$150, maxRefundable=$120 (160 * 150/200)
      const redeemRes = await mod.redeemGiftCardAsync({
        code,
        redeemAmount: 50,
        location: 'Manhattan',
        staffName: 'QA Staff',
        staffNote: 'Partial test',
      });
      assert.strictEqual(redeemRes.success, true);

      // Search by formatted buyer phone (digits normalized) & recipient phone
      const salesByBuyerPhone = await mod.handleListGiftCardSales({ search: '201-555-8899' });
      assert.strictEqual(salesByBuyerPhone.status, 200);
      const found = salesByBuyerPhone.body.items.find((i) => i.code === code);
      assert(found, 'Must find card by formatted buyerPhone digits');
      assert.strictEqual(found.buyerPhone, '+12015558899');
      assert.strictEqual(found.recipientPhone, '+19175553344');
      assert.strictEqual(found.usedAmount, 50);
      assert.strictEqual(found.currentBalance, 150);
      assert.strictEqual(found.maxRefundableAmount, 120);
      assert.strictEqual(found.message, 'Enjoy your relaxing head spa!');

      const salesByRecipientPhone = await mod.handleListGiftCardSales({ search: '9175553344' });
      assert(salesByRecipientPhone.body.items.some((i) => i.code === code), 'Must find card by recipientPhone digits');

      // Over-max refund rejected
      const overMax = await mod.handleRefundGiftCard({
        code,
        refundAmount: 150,
        staffName: 'QA Manager',
      });
      assert.strictEqual(overMax.status, 400);

      // Valid refund of $120 succeeds, zeroes balance, cancels card, preserves usedAmount=$50
      const refundOk = await mod.handleRefundGiftCard({
        code,
        refundAmount: 120,
        staffName: 'QA Manager',
        reason: 'Customer requested partial unused refund',
      });
      assert.strictEqual(refundOk.status, 200);
      assert.strictEqual(refundOk.body.success, true);
      assert.strictEqual(refundOk.body.refundedAmount, 120);
      assert.strictEqual(refundOk.body.cancelledBalance, 150);
      assert.strictEqual(refundOk.body.card.status, 'CANCELLED');
      assert.strictEqual(refundOk.body.card.currentBalance, 0);
      assert.strictEqual(refundOk.body.card.usedAmount, 50);
      assert.strictEqual(refundOk.body.card.maxRefundableAmount, 0);
      assert(String(refundOk.body.refundId || '').startsWith('re_demo_'));

      // Double refund strictly blocked
      const doubleRef = await mod.handleRefundGiftCard({
        code,
        refundAmount: 10,
        staffName: 'QA Manager',
      });
      assert.strictEqual(doubleRef.status, 400);
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
    }
  });

  // QA-88: Staff POS Room Bookings Weekly Range API (Mon-Sun 7-day range, dailySummaries, branchId filter, validation)
  await test('QA-88', 'Staff POS Room Bookings Weekly range API returns 7-day Mon-Sun matrix, dailySummaries, branch filter, and rejects >14d range', async () => {
    const prevEnabled = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';
    try {
      const weekRes = await mod.handleAdminBookings({
        method: 'GET',
        startDateKey: '2026-12-07',
        endDateKey: '2026-12-13',
      });
      assert.strictEqual(weekRes.status, 200);
      assert.strictEqual(weekRes.body.dateKeys.length, 7);
      assert.strictEqual(weekRes.body.dateKeys[0], '2026-12-07');
      assert.strictEqual(weekRes.body.dateKeys[6], '2026-12-13');
      assert(weekRes.body.dailySummaries && Object.keys(weekRes.body.dailySummaries).length === 7);
      assert(typeof weekRes.body.summary.totalRevenueCents === 'number');

      const branchRes = await mod.handleAdminBookings({
        method: 'GET',
        startDateKey: '2026-12-07',
        endDateKey: '2026-12-13',
        branchId: 'manhattan',
      });
      assert.strictEqual(branchRes.status, 200);
      assert(branchRes.body.bookings.every((b) => b.branchId === 'manhattan'));

      const tooLongRes = await mod.handleAdminBookings({
        method: 'GET',
        startDateKey: '2026-12-01',
        endDateKey: '2026-12-20',
      });
      assert.strictEqual(tooLongRes.status, 400);
    } finally {
      if (prevEnabled === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevEnabled;
    }
  });

  // QA-89: Manhattan same-day online booking >= 3h lead time (Room 1 open daily Mon-Sun, Thanksgiving 2026-11-26 closed)
  await test('QA-89', 'Manhattan allows same-day online bookings >=3h from America/New_York now (hiding & rejecting <3h/past slots) while Fort Lee & Norwood stay blocked', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevFlag = process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    // 2026-11-28 is Saturday (EST = UTC-5): Manhattan open 10:00 AM-6:00 PM, Fort Lee & Norwood open 9:00 AM-6:00 PM
    const satOpenDate = '2026-11-28';
    const thanksgivingClosedDate = '2026-11-26';
    const at1000ExactMs = Date.parse('2026-11-28T15:00:00.000Z'); // 10:00:00.000 AM ET -> earliest = 780 (1:00 PM)
    const at100001Ms = Date.parse('2026-11-28T15:00:01.000Z');    // 10:00:01.000 AM ET -> earliest = 781 (1:00 PM blocked, 1:15 PM allowed)
    const at1401Ms = Date.parse('2026-11-28T19:01:00.000Z');      // 2:01:00 PM ET -> earliest = 1021 (> 1020 last 60m start -> 0 slots)
    const thanksgivingNoonMs = Date.parse('2026-11-26T17:00:00.000Z'); // Thanksgiving 12:00 PM ET (Manhattan closed all day)
    try {
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = 'true';
      process.env.ALLOW_DEMO_CHECKOUT = 'true';

      assert.strictEqual(mod.isSameDayOnlineBookingAllowed('manhattan'), true);
      assert.strictEqual(mod.getSameDayMinLeadMinutes('manhattan'), 180);
      assert.strictEqual(mod.isSameDayOnlineBookingAllowed('fort-lee'), false);
      assert.strictEqual(mod.isSameDayOnlineBookingAllowed('norwood'), false);

      // 1. Manhattan at 10:00:00 AM ET: 1:00 PM (780) is earliest exposed & bookable; 12:45 PM (765) & past slots omitted
      const mhAvailExact = await mod.handleGetAvailability(
        { branchId: 'manhattan', date: satOpenDate, durationMin: '60', serviceIds: 'service-stillness-ritual' },
        { nowMs: at1000ExactMs }
      );
      assert.strictEqual(mhAvailExact.status, 200);
      assert.strictEqual(mhAvailExact.body.closed, false);
      assert.strictEqual(mhAvailExact.body.sameDayBlocked, false);
      assert.strictEqual(mhAvailExact.body.sameDayMinLeadMin, 180);
      assert.strictEqual(mhAvailExact.body.sameDayEarliestStartMin, 780);
      assert.ok(mhAvailExact.body.slots.length > 0, 'Manhattan should expose >=3h slots at 10:00 AM ET');
      assert.strictEqual(mhAvailExact.body.slots[0].startMin, 780, 'First exposed slot at 10:00:00 AM ET must be 1:00 PM (780)');
      assert.strictEqual(mhAvailExact.body.slots[mhAvailExact.body.slots.length - 1].startMin, 1020, 'Last 60m slot before 6:00 PM close must be 5:00 PM (1020)');
      assert.ok(mhAvailExact.body.slots.every((s) => s.startMin >= 780), 'No slot < 3h may be exposed');

      // 2. Manhattan at 10:00:01 AM ET: 1:00 PM (780) is 2h59m59s away -> omitted & rejected; 1:15 PM (795) is first exposed
      const mhAvailPlus1s = await mod.handleGetAvailability(
        { branchId: 'manhattan', date: satOpenDate, durationMin: '60', serviceIds: 'service-stillness-ritual' },
        { nowMs: at100001Ms }
      );
      assert.strictEqual(mhAvailPlus1s.status, 200);
      assert.strictEqual(mhAvailPlus1s.body.sameDayEarliestStartMin, 781);
      assert.strictEqual(mhAvailPlus1s.body.slots[0].startMin, 795, 'At 10:00:01 AM ET, 1:00 PM (780) must be omitted and 1:15 PM (795) must be first');

      // 3. PaymentIntent & Confirm handler boundary enforcement at 10:00:00 AM ET (765 blocked, 780 allowed)
      const piUnder3h = await mod.handleCreateBookingPaymentIntent(
        {
          branchId: 'manhattan',
          dateKey: satOpenDate,
          startMin: 765,
          serviceIds: ['service-stillness-ritual'],
          customerEmail: 'mh-under3h@example.com',
          demoMode: true,
        },
        { nowMs: at1000ExactMs }
      );
      assert.strictEqual(piUnder3h.status, 400);
      assert.strictEqual(piUnder3h.body.code, 'SAME_DAY_LEAD_TIME_REQUIRED');

      const piAt3h = await mod.handleCreateBookingPaymentIntent(
        {
          branchId: 'manhattan',
          dateKey: satOpenDate,
          startMin: 780,
          serviceIds: ['service-stillness-ritual'],
          customerEmail: 'mh-at3h@example.com',
          demoMode: true,
        },
        { nowMs: at1000ExactMs }
      );
      assert.strictEqual(piAt3h.status, 200);
      assert.ok(piAt3h.body.setupIntentId);

      const confirmUnder3h = await mod.handleConfirmBooking(
        {
          branchId: 'manhattan',
          dateKey: satOpenDate,
          startMin: 765,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'MH Under 3h',
          customerEmail: 'mh-under3h@example.com',
          customerPhone: '5513054770',
        },
        '127.0.0.1',
        { nowMs: at1000ExactMs }
      );
      assert.strictEqual(confirmUnder3h.status, 400);
      assert.strictEqual(confirmUnder3h.body.code, 'SAME_DAY_LEAD_TIME_REQUIRED');

      // At 10:00:01 AM ET, startMin=780 (1:00 PM) is now 2h59m59s away -> rejected by handler and engine
      const confirmAt3hMinus1s = await mod.handleConfirmBooking(
        {
          branchId: 'manhattan',
          dateKey: satOpenDate,
          startMin: 780,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'MH 2h59m59s',
          customerEmail: 'mh-259@example.com',
          customerPhone: '5513054770',
        },
        '127.0.0.1',
        { nowMs: at100001Ms }
      );
      assert.strictEqual(confirmAt3hMinus1s.status, 400);
      assert.strictEqual(confirmAt3hMinus1s.body.code, 'SAME_DAY_LEAD_TIME_REQUIRED');

      // Engine createConfirmedBooking rejects 765 (<3h) and succeeds for 780 (exact 3h) at 10:00:00 AM ET
      let engineRejectedCode = '';
      try {
        await mod.createConfirmedBooking({
          branchId: 'manhattan',
          dateKey: satOpenDate,
          startMin: 765,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'MH Engine Under 3h',
          customerEmail: 'mh-eng-under@example.com',
          customerPhone: '5513054770',
          emailVerified: true,
          intake: {
            formVersion: 'v2-10q',
            answers: {},
            consentElectronic: true,
            signatureDataUrl: 'data:image/png;base64,TEST',
            signedAtIso: new Date().toISOString(),
          },
          paymentMethod: 'demo',
          totalChargedCents: 0,
          idempotencyKey: 'qa77_mh_under_' + Date.now(),
          policyAcceptedAtIso: new Date().toISOString(),
          nowMs: at1000ExactMs,
        });
      } catch (err) {
        engineRejectedCode = err.code || '';
      }
      assert.strictEqual(engineRejectedCode, 'SAME_DAY_LEAD_TIME_REQUIRED');

      const mhAllowedBooking = await mod.createConfirmedBooking({
        branchId: 'manhattan',
        dateKey: satOpenDate,
        startMin: 780,
        serviceIds: ['service-stillness-ritual'],
        customerName: 'MH Engine Exact 3h',
        customerEmail: 'mh-eng-ok@example.com',
        customerPhone: '5513054770',
        emailVerified: true,
        intake: {
          formVersion: 'v2-10q',
          answers: {},
          consentElectronic: true,
          signatureDataUrl: 'data:image/png;base64,TEST',
          signedAtIso: new Date().toISOString(),
        },
        paymentMethod: 'demo',
        totalChargedCents: 0,
        idempotencyKey: 'qa77_mh_ok_' + Date.now(),
        policyAcceptedAtIso: new Date().toISOString(),
        nowMs: at1000ExactMs,
      });
      assert.strictEqual(mhAllowedBooking.booking.branchId, 'manhattan');
      assert.strictEqual(mhAllowedBooking.booking.dateKey, satOpenDate);
      assert.strictEqual(mhAllowedBooking.booking.startMin, 780);

      // Admin walk-in (allowSameDay: true) on Manhattan <3h stays allowed
      const mhAdminWalkin = await mod.createConfirmedBooking({
        branchId: 'manhattan',
        dateKey: satOpenDate,
        startMin: 630,
        serviceIds: ['service-stillness-ritual'],
        customerName: 'MH Walk-in',
        customerEmail: 'mh-walkin@example.com',
        customerPhone: '5513054770',
        emailVerified: true,
        intake: {
          formVersion: 'v2-10q',
          answers: {},
          consentElectronic: true,
          signatureDataUrl: 'data:image/png;base64,TEST',
          signedAtIso: new Date().toISOString(),
        },
        paymentMethod: 'onsite',
        totalChargedCents: 0,
        idempotencyKey: 'qa77_mh_walkin_' + Date.now(),
        policyAcceptedAtIso: new Date().toISOString(),
        allowSameDay: true,
        nowMs: at1000ExactMs,
      });
      assert.strictEqual(mhAdminWalkin.booking.startMin, 630);

      // 4. Manhattan after same-day cutoff (2:01 PM ET for 60m service before 6:00 PM close -> 0 slots)
      const mhLateAvail = await mod.handleGetAvailability(
        { branchId: 'manhattan', date: satOpenDate, durationMin: '60', serviceIds: 'service-stillness-ritual' },
        { nowMs: at1401Ms }
      );
      assert.strictEqual(mhLateAvail.status, 200);
      assert.strictEqual(mhLateAvail.body.closed, false);
      assert.strictEqual(mhLateAvail.body.sameDayBlocked, false);
      assert.strictEqual(mhLateAvail.body.slots.length, 0);

      const piLate = await mod.handleCreateBookingPaymentIntent(
        {
          branchId: 'manhattan',
          dateKey: satOpenDate,
          serviceIds: ['service-stillness-ritual'],
          customerEmail: 'mh-late@example.com',
          demoMode: true,
        },
        { nowMs: at1401Ms }
      );
      assert.strictEqual(piLate.status, 400);
      assert.strictEqual(piLate.body.code, 'SAME_DAY_LEAD_TIME_REQUIRED');

      // 5. Manhattan on CLOSED day (Thanksgiving 2026-11-26) stays BRANCH_CLOSED_DAY
      const mhClosedAvail = await mod.handleGetAvailability(
        { branchId: 'manhattan', date: thanksgivingClosedDate, durationMin: '60' },
        { nowMs: thanksgivingNoonMs }
      );
      assert.strictEqual(mhClosedAvail.status, 200);
      assert.strictEqual(mhClosedAvail.body.closed, true);
      assert.strictEqual(mhClosedAvail.body.slots.length, 0);

      const mhClosedConfirm = await mod.handleConfirmBooking(
        {
          branchId: 'manhattan',
          dateKey: thanksgivingClosedDate,
          startMin: 900,
          serviceIds: ['service-stillness-ritual'],
          customerName: 'MH Closed TG',
          customerEmail: 'mh-tg@example.com',
          customerPhone: '5513054770',
        },
        '127.0.0.1',
        { nowMs: thanksgivingNoonMs }
      );
      assert.strictEqual(mhClosedConfirm.status, 400);
      assert.strictEqual(mhClosedConfirm.body.code, 'BRANCH_CLOSED_DAY');

      // 6. Fort Lee & Norwood remain strictly blocked on same-day even at 10:00 AM ET for 3:00 PM (5h away)
      for (const blockedBranch of ['fort-lee', 'norwood']) {
        const avail = await mod.handleGetAvailability(
          { branchId: blockedBranch, date: satOpenDate, durationMin: '60', serviceIds: 'service-stillness-ritual' },
          { nowMs: at1000ExactMs }
        );
        assert.strictEqual(avail.status, 200);
        assert.strictEqual(avail.body.sameDayBlocked, true, blockedBranch + ' must remain sameDayBlocked: true');
        assert.strictEqual(avail.body.slots.length, 0, blockedBranch + ' must return 0 same-day slots');

        const piBlocked = await mod.handleCreateBookingPaymentIntent(
          {
            branchId: blockedBranch,
            dateKey: satOpenDate,
            startMin: 900,
            serviceIds: ['service-stillness-ritual'],
            customerEmail: blockedBranch + '@example.com',
            demoMode: true,
          },
          { nowMs: at1000ExactMs }
        );
        assert.strictEqual(piBlocked.status, 400);
        assert.strictEqual(piBlocked.body.code, 'SAME_DAY_BOOKING_BLOCKED');

        const confirmBlocked = await mod.handleConfirmBooking(
          {
            branchId: blockedBranch,
            dateKey: satOpenDate,
            startMin: 900,
            serviceIds: ['service-stillness-ritual'],
            customerName: 'Blocked Guest',
            customerEmail: blockedBranch + '@example.com',
            customerPhone: '5513054770',
          },
          '127.0.0.1',
          { nowMs: at1000ExactMs }
        );
        assert.strictEqual(confirmBlocked.status, 400);
        assert.strictEqual(confirmBlocked.body.code, 'SAME_DAY_BOOKING_BLOCKED');
      }
    } finally {
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevFlag === undefined) delete process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED;
      else process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED = prevFlag;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
    }
  });

  // QA-72: Phase 2 CRM & Scalp SOAP Charts (privatePii isolation, TECHNICIAN PII masking & chart write, location boundary)
  await test('QA-72', 'Phase 2 CRM enforces privatePii isolation, TECHNICIAN/HQ PII masking, non-PII search, and technician SOAP chart creation', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.STAFF_PORTAL_PIN = '9090';
    mod.resetLocalCrmStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      mod.setLocalStaffProfilesForTests([
        {
          id: 'hq-72',
          email: 'kheadspawellness@gmail.com',
          displayName: 'HQ Admin',
          globalRole: 'HQ_ADMIN',
          locationRole: 'BRANCH_MANAGER',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: ['kheadspa-corp'],
          canReadClientPii: false,
          maxDiscountPct: 100,
          isActive: true,
        },
        {
          id: 'desk-mh-72',
          email: 'desk-mh@kheadspawellness.com',
          displayName: 'Manhattan Desk',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'manhattan',
          canReadClientPii: true,
          maxDiscountPct: 15,
          pinHash: mod.hashStaffPin('2001', 'salt-mh-72'),
          isActive: true,
        },
        {
          id: 'tech-mh-72',
          email: 'tech-mh@kheadspawellness.com',
          displayName: 'Manhattan Tech',
          globalRole: 'STAFF',
          locationRole: 'TECHNICIAN',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'manhattan',
          canReadClientPii: false,
          maxDiscountPct: 0,
          pinHash: mod.hashStaffPin('3003', 'salt-tmh-72'),
          isActive: true,
        },
        {
          id: 'desk-fl-72',
          email: 'desk-fl@kheadspawellness.com',
          displayName: 'Fort Lee Desk',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'fort-lee',
          canReadClientPii: true,
          maxDiscountPct: 15,
          pinHash: mod.hashStaffPin('2002', 'salt-fl-72'),
          isActive: true,
        },
      ]);

      // 1. FRONT_DESK (Manhattan) creates client with allergies & package credits -> receives unmasked contact
      const createRes = await mod.handleAdminCreateClient({
        getHeader: makeHeaders({ 'x-staff-pin': '2001', 'x-forwarded-for': '10.10.72.1' }),
        body: {
          fullName: 'Alice Sanctuary',
          email: 'alice.sanctuary@example.com',
          phone: '2125550199',
          homeLocationId: 'manhattan',
          allergies: ['Tea Tree', 'Peppermint'],
          scalpSummary: 'Dry crown with mild sensitivity',
          packageCredits: 3,
        },
      });
      assert.strictEqual(createRes.status, 201);
      assert.strictEqual(createRes.body.client.piiMasked, false);
      assert.strictEqual(createRes.body.client.contact.fullName, 'Alice Sanctuary');
      assert.strictEqual(createRes.body.client.contact.email, 'alice.sanctuary@example.com');
      const clientId = createRes.body.client.id;

      // 2. TECHNICIAN cannot create or edit client profile (403 FORBIDDEN_ROLE)
      const techCreateBlocked = await mod.handleAdminCreateClient({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.72.2' }),
        body: { fullName: 'Blocked Tech Create', homeLocationId: 'manhattan' },
      });
      assert.strictEqual(techCreateBlocked.status, 403);
      assert.strictEqual(techCreateBlocked.body.code, 'FORBIDDEN_ROLE');

      const techUpdateBlocked = await mod.handleAdminUpdateClient({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.72.2' }),
        clientId,
        body: { noShowCount: 1 },
      });
      assert.strictEqual(techUpdateBlocked.status, 403);

      // 3. TECHNICIAN & HQ_ADMIN list/detail mask PII and cannot search by raw email
      const techList = await mod.handleAdminListClients({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.72.3' }),
      });
      assert.strictEqual(techList.status, 200);
      assert.strictEqual(techList.body.piiMasked, true);
      assert.strictEqual(techList.body.clients.length, 1);
      assert.strictEqual(techList.body.clients[0].contact, undefined);
      assert.ok(techList.body.clients[0].maskedEmail.includes('***'));

      const techRawEmailSearch = await mod.handleAdminListClients({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.72.3' }),
        search: 'alice.sanctuary@example.com',
      });
      assert.strictEqual(techRawEmailSearch.body.clients.length, 0);

      const hqDetail = await mod.handleAdminGetClientDetail({
        getHeader: makeHeaders({
          'x-staff-pin': '9090',
          'x-admin-email': 'kheadspawellness@gmail.com',
          'x-forwarded-for': '10.10.72.4',
        }),
        clientId,
      });
      assert.strictEqual(hqDetail.status, 200);
      assert.strictEqual(hqDetail.body.client.piiMasked, true);
      assert.strictEqual(hqDetail.body.client.contact, undefined);

      // 4. Fort Lee Desk cannot access Manhattan client (403 FORBIDDEN_LOCATION)
      const flCrossLoc = await mod.handleAdminGetClientDetail({
        getHeader: makeHeaders({ 'x-staff-pin': '2002', 'x-forwarded-for': '10.10.72.5' }),
        clientId,
      });
      assert.strictEqual(flCrossLoc.status, 403);
      assert.strictEqual(flCrossLoc.body.code, 'FORBIDDEN_LOCATION');

      // 5. TECHNICIAN CAN create a Scalp SOAP Chart for same-location client (201)
      const soapRes = await mod.handleAdminCreateScalpChart({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.72.3' }),
        clientId,
        body: {
          scalpType: 'sensitive',
          rednessLevel: 1,
          subjective: 'Tight neck and mild scalp itchiness',
          objective: 'Slight crown flaking',
          assessment: 'Dry/sensitive scalp',
          plan: 'Botanical hydrating mist + gentle waterfall rinse',
          productRecommendations: ['PDRN Glass Skin Hydrating Mist'],
        },
      });
      assert.strictEqual(soapRes.status, 201);
      assert.strictEqual(soapRes.body.chart.technicianName, 'Manhattan Tech');

      const detailAfter = await mod.handleAdminGetClientDetail({
        getHeader: makeHeaders({ 'x-staff-pin': '2001', 'x-forwarded-for': '10.10.72.1' }),
        clientId,
      });
      assert.strictEqual(detailAfter.status, 200);
      assert.strictEqual(detailAfter.body.charts.length, 1);
      assert.strictEqual(detailAfter.body.client.totalVisits, 1);
      assert.strictEqual(detailAfter.body.client.contact.fullName, 'Alice Sanctuary');
    } finally {
      mod.resetLocalCrmStoreForTests();
      mod.resetLocalStaffProfilesForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
    }
  });

  // QA-73: Phase 2 POS Order Builder, NY vs NJ Tax Split, Discount Limit Guard & RBAC
  await test('QA-73', 'Phase 2 POS computes NY vs NJ split taxes cleanly and blocks discount overage (403) & TECHNICIAN (403)', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.STAFF_PORTAL_PIN = '9090';
    mod.resetLocalPosStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      mod.setLocalStaffProfilesForTests([
        {
          id: 'desk-mh-73',
          email: 'desk-mh73@kheadspawellness.com',
          displayName: 'MH Desk Cap15',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'manhattan',
          canReadClientPii: true,
          maxDiscountPct: 15,
          pinHash: mod.hashStaffPin('2001', 'salt-mh-73'),
          isActive: true,
        },
        {
          id: 'desk-fl-73',
          email: 'desk-fl73@kheadspawellness.com',
          displayName: 'FL Desk Cap20',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'fort-lee',
          canReadClientPii: true,
          maxDiscountPct: 20,
          pinHash: mod.hashStaffPin('2002', 'salt-fl-73'),
          isActive: true,
        },
        {
          id: 'tech-mh-73',
          email: 'tech-mh73@kheadspawellness.com',
          displayName: 'MH Tech',
          globalRole: 'STAFF',
          locationRole: 'TECHNICIAN',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'manhattan',
          canReadClientPii: false,
          maxDiscountPct: 0,
          pinHash: mod.hashStaffPin('3003', 'salt-tmh-73'),
          isActive: true,
        },
      ]);

      // 1. NY (Manhattan): Service ($180, 4.5% = 810c) + Retail ($48, 8.88% = 426c) + Tip ($20 = 2000c)
      const nyOrder = await mod.handleAdminCreatePosOrder({
        getHeader: makeHeaders({ 'x-staff-pin': '2001', 'x-forwarded-for': '10.10.73.1' }),
        body: {
          locationId: 'manhattan',
          serviceIds: ['service-stillness-ritual'], // 18000c
          retailItems: [{ productId: 'retail-botanical-scalp-shampoo', quantity: 1 }], // 4800c
          discountPct: 0,
          tipCents: 2000,
        },
      });
      assert.strictEqual(nyOrder.status, 201);
      assert.strictEqual(nyOrder.body.order.serviceSubtotalCents, 18000);
      assert.strictEqual(nyOrder.body.order.retailSubtotalCents, 4800);
      assert.strictEqual(nyOrder.body.order.serviceTaxCents, 810);
      assert.strictEqual(nyOrder.body.order.retailTaxCents, 426);
      assert.strictEqual(nyOrder.body.order.taxCents, 1236);
      assert.strictEqual(nyOrder.body.order.totalCents, 26036);

      // 2. NJ (Fort Lee): Service ($130, 0% tax) + Retail ($48, 6.63% = 318c)
      const njOrder = await mod.handleAdminCreatePosOrder({
        getHeader: makeHeaders({ 'x-staff-pin': '2002', 'x-forwarded-for': '10.10.73.2' }),
        body: {
          locationId: 'fort-lee',
          serviceIds: ['service-stillness-ritual'], // 13000c
          retailItems: [{ productId: 'retail-botanical-scalp-shampoo', quantity: 1 }], // 4800c
          discountPct: 0,
          tipCents: 0,
        },
      });
      assert.strictEqual(njOrder.status, 201);
      assert.strictEqual(njOrder.body.order.serviceTaxCents, 0);
      assert.strictEqual(njOrder.body.order.retailTaxCents, 318);
      assert.strictEqual(njOrder.body.order.totalCents, 18118);

      // 3. Exceeding maxDiscountPct (15%) -> 403 DISCOUNT_LIMIT_EXCEEDED
      const discountBlocked = await mod.handleAdminCreatePosOrder({
        getHeader: makeHeaders({ 'x-staff-pin': '2001', 'x-forwarded-for': '10.10.73.1' }),
        body: {
          locationId: 'manhattan',
          serviceIds: ['service-stillness-ritual'],
          discountPct: 25,
        },
      });
      assert.strictEqual(discountBlocked.status, 403);
      assert.strictEqual(discountBlocked.body.code, 'DISCOUNT_LIMIT_EXCEEDED');

      // 4. TECHNICIAN blocked from POS orders (403 FORBIDDEN_TAB)
      const techBlocked = await mod.handleAdminListPosOrders({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.73.3' }),
      });
      assert.strictEqual(techBlocked.status, 403);
      assert.strictEqual(techBlocked.body.code, 'FORBIDDEN_TAB');
    } finally {
      mod.resetLocalPosStoreForTests();
      mod.resetLocalStaffProfilesForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
    }
  });

  // QA-74: Phase 2 Split-Tender Checkout (Tap to Pay + Cash + Gift Card), Mismatch/Sub-Cent/Tamper Guards & Atomic Redeem
  await test('QA-74', 'Phase 2 Split-Tender settles Card+Cash+GiftCard atomically, deducts gift balance, and rejects mismatch/tamper/sub-cent/double-pay', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    const prevTapToPay = process.env.ENABLE_TAP_TO_PAY;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.STAFF_PORTAL_PIN = '9090';
    process.env.ALLOW_DEMO_CHECKOUT = 'true';
    process.env.ENABLE_TAP_TO_PAY = 'true';
    mod.resetLocalPosStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      const mgrHeaders = makeHeaders({
        'x-staff-pin': '9090',
        'x-admin-email': 'kheadspawellness@gmail.com',
        'x-forwarded-for': '10.10.74.1',
      });

      // 1. Issue a $100 staging gift card
      const card = await mod.issueGiftCard({
        faceValue: 100,
        paidAmount: 100,
        discountRate: 0,
        designId: 'general',
        buyerName: 'POS Split Buyer',
        buyerEmail: 'split-buyer@example.com',
        recipientType: 'self',
        recipientName: 'POS Split Buyer',
        recipientEmail: 'split-buyer@example.com',
        stripePaymentIntentId: 'pi_qa74_gift_' + Date.now(),
      });

      // 2. Create Fort Lee order: Dry Head Spa ($130 = 13000c, NJ 0% tax) + Tip ($20 = 2000c) = $150.00 (15000c)
      const orderRes = await mod.handleAdminCreatePosOrder({
        getHeader: mgrHeaders,
        body: {
          locationId: 'fort-lee',
          serviceIds: ['service-stillness-ritual'],
          tipCents: 2000,
          tipRecipientName: 'Fort Lee Tech',
        },
      });
      assert.strictEqual(orderRes.status, 201);
      const orderId = orderRes.body.order.id;
      assert.strictEqual(orderRes.body.order.totalCents, 15000);

      // 3. Create Tap to Pay card intent for $60.00 (6000c)
      const cardPiRes = await mod.handleAdminCreateTerminalPaymentIntent({
        getHeader: mgrHeaders,
        body: {
          orderId,
          amountCents: 6000,
          mode: 'card_tap_to_pay',
          demoMode: true,
        },
      });
      assert.strictEqual(cardPiRes.status, 200);
      assert.ok(String(cardPiRes.body.paymentIntentId).startsWith('pi_pos_demo_'));

      // 4a. Mismatch total must return 400 TENDER_TOTAL_MISMATCH
      const mismatchRes = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: {
          tenders: [{ method: 'cash', amountCents: 14999 }],
        },
      });
      assert.strictEqual(mismatchRes.status, 400);
      assert.strictEqual(mismatchRes.body.code, 'TENDER_TOTAL_MISMATCH');

      // 4b. Sub-cent amount (6000.5) must return 400 INVALID_TENDER_AMOUNT
      const subCentRes = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: {
          tenders: [{ method: 'cash', amountCents: 14999.5 }],
        },
      });
      assert.strictEqual(subCentRes.status, 400);
      assert.strictEqual(subCentRes.body.code, 'INVALID_TENDER_AMOUNT');

      // 4c. Tampered card PI must return 400 CARD_PAYMENT_VERIFICATION_FAILED
      const tamperedPiRes = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: {
          tenders: [
            {
              method: 'card_tap_to_pay',
              amountCents: 6000,
              stripePaymentIntentId: cardPiRes.body.paymentIntentId + 'tampered',
            },
            { method: 'giftcard', amountCents: 5000, giftCardCode: card.code },
            { method: 'cash', amountCents: 4000 },
          ],
        },
      });
      assert.strictEqual(tamperedPiRes.status, 400);
      assert.strictEqual(tamperedPiRes.body.code, 'CARD_PAYMENT_VERIFICATION_FAILED');

      // Ensure gift card balance was NOT prematurely deducted on tampered failure
      const cardBeforeSuccess = await mod.getGiftCardByCodeAsync(card.code);
      assert.strictEqual(cardBeforeSuccess.card.currentBalance, 100);

      // 5. Valid 3-way split checkout: Tap to Pay ($60) + Gift Card ($50) + Cash ($40) = $150
      const checkoutRes = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: {
          tenders: [
            {
              method: 'card_tap_to_pay',
              amountCents: 6000,
              stripePaymentIntentId: cardPiRes.body.paymentIntentId,
            },
            { method: 'giftcard', amountCents: 5000, giftCardCode: card.code },
            { method: 'cash', amountCents: 4000 },
          ],
        },
      });
      assert.strictEqual(checkoutRes.status, 200);
      assert.strictEqual(checkoutRes.body.order.status, 'PAID');
      assert.strictEqual(checkoutRes.body.payments.length, 3);

      const cardAfterSuccess = await mod.getGiftCardByCodeAsync(card.code);
      assert.strictEqual(cardAfterSuccess.card.currentBalance, 50);

      // 6. Double-checkout must return 409 ORDER_ALREADY_PAID
      const doublePayRes = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: { tenders: [{ method: 'cash', amountCents: 15000 }] },
      });
      assert.strictEqual(doublePayRes.status, 409);
      assert.strictEqual(doublePayRes.body.code, 'ORDER_ALREADY_PAID');
    } finally {
      mod.resetLocalPosStoreForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
      if (prevTapToPay === undefined) delete process.env.ENABLE_TAP_TO_PAY;
      else process.env.ENABLE_TAP_TO_PAY = prevTapToPay;
    }
  });

  // QA-75: Dual-Mode Stripe Terminal (Wi-Fi Readers + Mobile Tap to Pay Token) & Production Demo Lockout
  await test('QA-75', 'Dual-mode Stripe Terminal supports connection tokens & Wi-Fi readers in staging and strictly locks out demo mode in production', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    const prevTapToPay = process.env.ENABLE_TAP_TO_PAY;
    process.env.STAFF_PORTAL_PIN = '9090';
    process.env.ENABLE_TAP_TO_PAY = 'true';
    mod.resetLocalPosStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      const mgrHeaders = makeHeaders({
        'x-staff-pin': '9090',
        'x-admin-email': 'kheadspawellness@gmail.com',
        'x-forwarded-for': '10.10.75.1',
      });

      // 1. Staging + ALLOW_DEMO_CHECKOUT=true -> simulated readers + pst_demo_ connection token + reader PI succeed
      process.env.APP_ENV = 'staging';
      process.env.NEXT_PUBLIC_APP_ENV = 'staging';
      process.env.ALLOW_DEMO_CHECKOUT = 'true';

      const readersRes = await mod.handleAdminListTerminalReaders({
        getHeader: mgrHeaders,
        locationId: 'manhattan',
      });
      assert.strictEqual(readersRes.status, 200);
      assert.ok(readersRes.body.readers.length >= 2);
      assert.strictEqual(readersRes.body.readers[0].locationId, 'manhattan');

      const connTokenRes = await mod.handleAdminTerminalConnectionToken({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', demoMode: true },
      });
      assert.strictEqual(connTokenRes.status, 200);
      assert.ok(String(connTokenRes.body.secret).startsWith('pst_demo_'));

      const orderRes = await mod.handleAdminCreatePosOrder({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', serviceIds: ['service-stillness-ritual'] },
      });
      assert.strictEqual(orderRes.status, 201);

      const readerPi = await mod.handleAdminCreateTerminalPaymentIntent({
        getHeader: mgrHeaders,
        body: {
          orderId: orderRes.body.order.id,
          amountCents: orderRes.body.order.totalCents,
          mode: 'card_terminal',
          readerId: readersRes.body.readers[0].id,
          demoMode: true,
        },
      });
      assert.strictEqual(readerPi.status, 200);
      assert.strictEqual(readerPi.body.mode, 'card_terminal');
      assert.strictEqual(readerPi.body.readerId, readersRes.body.readers[0].id);

      // 2. Production lockout: APP_ENV=production MUST block demo connection token and demo POS card PI
      process.env.APP_ENV = 'production';
      process.env.NEXT_PUBLIC_APP_ENV = 'production';

      const prodOrderRes = await mod.handleAdminCreatePosOrder({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', serviceIds: ['service-stillness-ritual'] },
      });
      assert.strictEqual(prodOrderRes.status, 201);

      const prodTokenBlocked = await mod.handleAdminTerminalConnectionToken({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', demoMode: true },
      });
      assert.strictEqual(prodTokenBlocked.status, 400);

      const prodPiBlocked = await mod.handleAdminCreateTerminalPaymentIntent({
        getHeader: mgrHeaders,
        body: {
          orderId: prodOrderRes.body.order.id,
          amountCents: 1000,
          mode: 'card_tap_to_pay',
          demoMode: true,
        },
      });
      assert.strictEqual(prodPiBlocked.status, 400);
    } finally {
      mod.resetLocalPosStoreForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
      if (prevTapToPay === undefined) delete process.env.ENABLE_TAP_TO_PAY;
      else process.env.ENABLE_TAP_TO_PAY = prevTapToPay;
    }
  });

  // QA-77: Capacitor Tap to Pay WebView Bridge Lifecycle, Production Lockout & Branch Location Mapping
  await test('QA-77', 'Capacitor Tap-to-Pay WebView bridge lifecycle, production simulator lockout & branch tml_ location mapping', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    const prevMhLoc = process.env.STRIPE_TERMINAL_LOCATION_MANHATTAN;
    const prevTapToPay = process.env.ENABLE_TAP_TO_PAY;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.STAFF_PORTAL_PIN = '9090';
    process.env.ALLOW_DEMO_CHECKOUT = 'true';
    process.env.STRIPE_TERMINAL_LOCATION_MANHATTAN = 'tml_qa_manhattan_01';
    process.env.ENABLE_TAP_TO_PAY = 'true';

    mod.resetLocalPosStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      const mgrHeaders = makeHeaders({
        'x-staff-pin': '9090',
        'x-admin-email': 'kheadspawellness@gmail.com',
        'x-forwarded-for': '10.10.77.1',
      });

      // 1. Auto-resolve branch Terminal location (tml_...)
      assert.strictEqual(mod.resolveStripeTerminalLocationId('manhattan'), 'tml_qa_manhattan_01');
      assert.strictEqual(mod.resolveStripeTerminalLocationId('fort-lee'), undefined);

      const tokRes = await mod.handleAdminTerminalConnectionToken({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', demoMode: true },
      });
      assert.strictEqual(tokRes.status, 200);
      assert.strictEqual(tokRes.body.stripeTerminalLocationId, 'tml_qa_manhattan_01');
      assert.ok(String(tokRes.body.secret).startsWith('pst_demo_'));

      // Reject malformed non-tml_ explicit location ID
      const badLocRes = await mod.handleAdminTerminalConnectionToken({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', stripeTerminalLocationId: 'loc_invalid', demoMode: true },
      });
      assert.strictEqual(badLocRes.status, 400);

      // 2. Capacitor WebView Bridge lifecycle + reuse + cancel
      const trace = [];
      let connected = null;
      let tokenCb = null;
      const mockCapPlugin = {
        async addListener(evt, cb) {
          trace.push(['addListener', evt]);
          if (evt === 'terminalRequestedConnectionToken') tokenCb = cb;
          return { remove: async () => {} };
        },
        async initialize(opts) {
          trace.push(['initialize', opts.isTest]);
          if (tokenCb) await tokenCb();
        },
        async setConnectionToken(opts) {
          trace.push(['setConnectionToken', opts.token]);
        },
        async setTapToPayUxConfiguration() {
          trace.push(['setTapToPayUxConfiguration']);
        },
        async getConnectedReader() {
          return { reader: connected };
        },
        async discoverReaders(opts) {
          trace.push(['discoverReaders', opts.type, opts.locationId]);
          return {
            readers: [{ serialNumber: 'TTP-ANDROID-QA', simulated: false }],
          };
        },
        async connectReader(opts) {
          trace.push(['connectReader', opts.reader.serialNumber]);
          connected = opts.reader;
        },
        async collectPaymentMethod(opts) {
          trace.push(['collectPaymentMethod', opts.paymentIntent]);
        },
        async confirmPaymentIntent() {
          trace.push(['confirmPaymentIntent']);
        },
        async cancelCollectPaymentMethod() {
          trace.push(['cancelCollectPaymentMethod']);
        },
      };

      const bridge = mod.createCapacitorWebViewBridge(mockCapPlugin, 'android');
      assert.strictEqual(bridge.supportsTapToPay, true);

      const collected = await bridge.collectTapToPay({
        clientSecret: 'pi_qa_cap_1001_secret_xyz',
        connectionTokenSecret: String(tokRes.body.secret),
        stripeTerminalLocationId: String(tokRes.body.stripeTerminalLocationId),
        locationId: 'manhattan',
        amountCents: 18000,
        simulated: false,
        appEnv: 'staging',
      });
      assert.strictEqual(collected.paymentIntentId, 'pi_qa_cap_1001');
      assert.ok(trace.some((t) => t[0] === 'discoverReaders' && t[1] === 'tap-to-pay' && t[2] === 'tml_qa_manhattan_01'));
      assert.ok(trace.some((t) => t[0] === 'collectPaymentMethod' && t[1] === 'pi_qa_cap_1001_secret_xyz'));
      assert.ok(trace.some((t) => t[0] === 'confirmPaymentIntent'));

      // Production lockout for simulated Tap to Pay inside bridge
      await assert.rejects(
        () =>
          bridge.collectTapToPay({
            clientSecret: 'pi_qa_prod_secret_xyz',
            connectionTokenSecret: 'pst_live_123',
            amountCents: 5000,
            simulated: true,
            appEnv: 'production',
          }),
        /시뮬레이션 Tap to Pay/
      );

      await bridge.cancelCollect();
      assert.ok(trace.some((t) => t[0] === 'cancelCollectPaymentMethod'));
    } finally {
      mod.resetLocalPosStoreForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
      if (prevMhLoc === undefined) delete process.env.STRIPE_TERMINAL_LOCATION_MANHATTAN;
      else process.env.STRIPE_TERMINAL_LOCATION_MANHATTAN = prevMhLoc;
      if (prevTapToPay === undefined) delete process.env.ENABLE_TAP_TO_PAY;
      else process.env.ENABLE_TAP_TO_PAY = prevTapToPay;
    }
  });

  // QA-79: Mobile Tap to Pay Disabled by Default Behind ENABLE_TAP_TO_PAY While Wi-Fi Reader Remains Active
  await test('QA-79', 'Mobile Tap to Pay is blocked (403 TAP_TO_PAY_DISABLED) by default while Wi-Fi card reader & cash POS remain active', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    const prevTap = process.env.ENABLE_TAP_TO_PAY;
    const prevPubTap = process.env.NEXT_PUBLIC_TAP_TO_PAY_ENABLED;
    delete process.env.ENABLE_TAP_TO_PAY;
    delete process.env.NEXT_PUBLIC_TAP_TO_PAY_ENABLED;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.STAFF_PORTAL_PIN = '9090';
    process.env.ALLOW_DEMO_CHECKOUT = 'true';

    mod.resetLocalPosStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      assert.strictEqual(mod.isTapToPayEnabled(), false);

      const mgrHeaders = makeHeaders({
        'x-staff-pin': '9090',
        'x-admin-email': 'kheadspawellness@gmail.com',
        'x-forwarded-for': '10.10.79.1',
      });

      // 1. Unauthenticated connection-token still returns 401
      const unauthTok = await mod.handleAdminTerminalConnectionToken({
        getHeader: makeHeaders({ 'x-forwarded-for': '10.10.79.2' }),
        body: { locationId: 'manhattan' },
      });
      assert.strictEqual(unauthTok.status, 401);

      // 2. List POS orders reports supportsTapToPayBackend: false
      const listRes = await mod.handleAdminListPosOrders({
        getHeader: mgrHeaders,
        locationId: 'manhattan',
      });
      assert.strictEqual(listRes.status, 200);
      assert.strictEqual(listRes.body.terminalCapabilities.supportsTapToPayBackend, false);
      assert.strictEqual(listRes.body.terminalCapabilities.supportsServerDrivenReaders, true);

      // 3. Authenticated connection-token is blocked with 403 TAP_TO_PAY_DISABLED
      const blockedTok = await mod.handleAdminTerminalConnectionToken({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', demoMode: true },
      });
      assert.strictEqual(blockedTok.status, 403);
      assert.strictEqual(blockedTok.body.code, 'TAP_TO_PAY_DISABLED');

      // 4. Create OPEN Manhattan order
      const orderRes = await mod.handleAdminCreatePosOrder({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', serviceIds: ['service-stillness-ritual'] },
      });
      assert.strictEqual(orderRes.status, 201);
      const orderId = orderRes.body.order.id;
      const totalCents = orderRes.body.order.totalCents;

      // 5. card_tap_to_pay PaymentIntent is blocked with 403 TAP_TO_PAY_DISABLED
      const blockedPi = await mod.handleAdminCreateTerminalPaymentIntent({
        getHeader: mgrHeaders,
        body: {
          orderId,
          amountCents: totalCents,
          mode: 'card_tap_to_pay',
          demoMode: true,
        },
      });
      assert.strictEqual(blockedPi.status, 403);
      assert.strictEqual(blockedPi.body.code, 'TAP_TO_PAY_DISABLED');

      // 6. Wi-Fi Reader (card_terminal) PaymentIntent STILL succeeds (200)
      const readerPi = await mod.handleAdminCreateTerminalPaymentIntent({
        getHeader: mgrHeaders,
        body: {
          orderId,
          amountCents: 10000,
          mode: 'card_terminal',
          readerId: 'tmr_sim_manhattan_s700',
          demoMode: true,
        },
      });
      assert.strictEqual(readerPi.status, 200);

      // 7. Checkout with card_tap_to_pay tender is blocked with 403 TAP_TO_PAY_DISABLED
      const blockedCheckout = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: {
          tenders: [
            {
              method: 'card_tap_to_pay',
              amountCents: totalCents,
              stripePaymentIntentId: readerPi.body.paymentIntentId,
            },
          ],
        },
      });
      assert.strictEqual(blockedCheckout.status, 403);
      assert.strictEqual(blockedCheckout.body.code, 'TAP_TO_PAY_DISABLED');

      // 8. Checkout with Wi-Fi Reader + Cash STILL settles to PAID (200)
      const validCheckout = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: {
          tenders: [
            {
              method: 'card_terminal',
              amountCents: 10000,
              stripePaymentIntentId: readerPi.body.paymentIntentId,
              terminalReaderId: 'tmr_sim_manhattan_s700',
            },
            {
              method: 'cash',
              amountCents: totalCents - 10000,
            },
          ],
        },
      });
      assert.strictEqual(validCheckout.status, 200);
      assert.strictEqual(validCheckout.body.order.status, 'PAID');
    } finally {
      mod.resetLocalPosStoreForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
      if (prevTap === undefined) delete process.env.ENABLE_TAP_TO_PAY;
      else process.env.ENABLE_TAP_TO_PAY = prevTap;
      if (prevPubTap === undefined) delete process.env.NEXT_PUBLIC_TAP_TO_PAY_ENABLED;
      else process.env.NEXT_PUBLIC_TAP_TO_PAY_ENABLED = prevPubTap;
    }
  });

  // QA-80: Parallel External POS Recording, Split-Tender & Live Wi-Fi Reader Status/Cancel Handlers
  await test('QA-80', 'Parallel external_pos tender (solo & split w/ giftcard) and Wi-Fi reader PaymentIntent GET status / DELETE cancel handlers', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.STAFF_PORTAL_PIN = '9090';
    process.env.ALLOW_DEMO_CHECKOUT = 'true';

    mod.resetLocalPosStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      const mgrHeaders = makeHeaders({
        'x-staff-pin': '9090',
        'x-admin-email': 'kheadspawellness@gmail.com',
        'x-forwarded-for': '10.10.80.1',
      });

      // 1. Issue $100 test gift card & create Manhattan order ($188.10 = 18810c)
      const gc = await mod.issueGiftCard({
        faceValue: 100,
        paidAmount: 100,
        discountRate: 0,
        designId: 'general',
        buyerName: 'Parallel POS Buyer',
        buyerEmail: 'parallel@example.com',
        recipientType: 'self',
        recipientName: 'Parallel POS Buyer',
        recipientEmail: 'parallel@example.com',
        stripePaymentIntentId: 'pi_qa80_gc_' + Date.now(),
      });

      const orderRes = await mod.handleAdminCreatePosOrder({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', serviceIds: ['service-stillness-ritual'] },
      });
      assert.strictEqual(orderRes.status, 201);
      const orderId = orderRes.body.order.id;
      const totalCents = orderRes.body.order.totalCents;
      assert.strictEqual(totalCents, 18810);

      // 2. Split checkout using external_pos ($100) + giftcard ($50) + cash ($38.10) — zero Stripe charge needed
      const splitRes = await mod.handleAdminCheckoutPosOrder({
        getHeader: mgrHeaders,
        orderId,
        body: {
          tenders: [
            {
              method: 'external_pos',
              amountCents: 10000,
              referenceNote: 'GlossGenius #GG-8801',
            },
            {
              method: 'giftcard',
              amountCents: 5000,
              giftCardCode: gc.code,
            },
            {
              method: 'cash',
              amountCents: totalCents - 15000,
            },
          ],
        },
      });
      assert.strictEqual(splitRes.status, 200);
      assert.strictEqual(splitRes.body.order.status, 'PAID');
      assert.strictEqual(splitRes.body.payments[0].method, 'external_pos');
      assert.strictEqual(splitRes.body.payments[0].referenceNote, 'GlossGenius #GG-8801');

      const gcAfter = await mod.getGiftCardByCodeAsync(gc.code);
      assert.strictEqual(gcAfter.card.currentBalance, 50);

      // 3. Real Wi-Fi reader GET status & DELETE cancel handlers
      const unauthGet = await mod.handleAdminGetTerminalPaymentIntentStatus({
        getHeader: makeHeaders({ 'x-forwarded-for': '10.10.80.2' }),
        paymentIntentId: 'pi_pos_demo_test',
      });
      assert.strictEqual(unauthGet.status, 401);

      const badGet = await mod.handleAdminGetTerminalPaymentIntentStatus({
        getHeader: mgrHeaders,
        paymentIntentId: '',
      });
      assert.strictEqual(badGet.status, 400);

      const order2 = await mod.handleAdminCreatePosOrder({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', serviceIds: ['service-stillness-ritual'] },
      });
      assert.strictEqual(order2.status, 201);

      const readerPi = await mod.handleAdminCreateTerminalPaymentIntent({
        getHeader: mgrHeaders,
        body: {
          orderId: order2.body.order.id,
          amountCents: order2.body.order.totalCents,
          mode: 'card_terminal',
          readerId: 'tmr_sim_manhattan_s700',
          demoMode: true,
        },
      });
      assert.strictEqual(readerPi.status, 200);

      const statusRes = await mod.handleAdminGetTerminalPaymentIntentStatus({
        getHeader: mgrHeaders,
        paymentIntentId: readerPi.body.paymentIntentId,
      });
      assert.strictEqual(statusRes.status, 200);
      assert.strictEqual(statusRes.body.status, 'succeeded');
      assert.strictEqual(statusRes.body.cardBrand, 'visa');

      const cancelRes = await mod.handleAdminCancelTerminalPaymentIntent({
        getHeader: mgrHeaders,
        paymentIntentId: readerPi.body.paymentIntentId,
        readerId: 'tmr_sim_manhattan_s700',
      });
      assert.strictEqual(cancelRes.status, 200);
      assert.strictEqual(cancelRes.body.status, 'canceled');
      assert.strictEqual(cancelRes.body.readerCanceled, true);
    } finally {
      mod.resetLocalPosStoreForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
    }
  });

  // QA-81: Self-Service Wi-Fi Reader Registration & Removal (/api/admin/pos/terminal/readers POST/DELETE)
  await test('QA-81', 'Self-service Wi-Fi reader register/delete enforces RBAC, location scope, pairing format, and prod demo lockout', async () => {
    const prevEnv = process.env.APP_ENV;
    const prevPubEnv = process.env.NEXT_PUBLIC_APP_ENV;
    const prevPin = process.env.STAFF_PORTAL_PIN;
    const prevDemo = process.env.ALLOW_DEMO_CHECKOUT;
    process.env.APP_ENV = 'staging';
    process.env.NEXT_PUBLIC_APP_ENV = 'staging';
    process.env.STAFF_PORTAL_PIN = '9090';
    process.env.ALLOW_DEMO_CHECKOUT = 'true';

    mod.resetLocalPosStoreForTests();
    mod.resetAdminPinRateLimitForTests();
    mod.resetPinRateLimitForTests();

    const makeHeaders = (map) => (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(map)) {
        if (k.toLowerCase() === lower) return v;
      }
      return undefined;
    };

    try {
      mod.setLocalStaffProfilesForTests([
        {
          id: 'desk-fl-81',
          email: 'desk-fl81@kheadspawellness.com',
          displayName: 'FL Desk',
          globalRole: 'STAFF',
          locationRole: 'FRONT_DESK',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'fort-lee',
          canReadClientPii: true,
          maxDiscountPct: 15,
          pinHash: mod.hashStaffPin('2002', 'salt-fl-81'),
          isActive: true,
        },
        {
          id: 'tech-mh-81',
          email: 'tech-mh81@kheadspawellness.com',
          displayName: 'MH Tech',
          globalRole: 'STAFF',
          locationRole: 'TECHNICIAN',
          franchiseId: 'kheadspa-corp',
          ownedFranchiseIds: [],
          assignedLocationId: 'manhattan',
          canReadClientPii: false,
          maxDiscountPct: 0,
          pinHash: mod.hashStaffPin('3003', 'salt-tmh-81'),
          isActive: true,
        },
      ]);

      const mgrHeaders = makeHeaders({
        'x-staff-pin': '9090',
        'x-admin-email': 'kheadspawellness@gmail.com',
        'x-forwarded-for': '10.10.81.1',
      });

      // 1. Unauth -> 401
      const unauth = await mod.handleAdminRegisterTerminalReader({
        getHeader: makeHeaders({ 'x-forwarded-for': '10.10.81.2' }),
        body: { locationId: 'manhattan', registrationCode: 'apple-banana-cherry' },
      });
      assert.strictEqual(unauth.status, 401);

      // 2. TECHNICIAN -> 403 FORBIDDEN_TAB
      const techBlocked = await mod.handleAdminRegisterTerminalReader({
        getHeader: makeHeaders({ 'x-staff-pin': '3003', 'x-forwarded-for': '10.10.81.3' }),
        body: { locationId: 'manhattan', registrationCode: 'apple-banana-cherry' },
      });
      assert.strictEqual(techBlocked.status, 403);
      assert.strictEqual(techBlocked.body.code, 'FORBIDDEN_TAB');

      // 3. Cross-location FRONT_DESK -> 403 FORBIDDEN_LOCATION
      const crossLocBlocked = await mod.handleAdminRegisterTerminalReader({
        getHeader: makeHeaders({ 'x-staff-pin': '2002', 'x-forwarded-for': '10.10.81.4' }),
        body: { locationId: 'manhattan', registrationCode: 'apple-banana-cherry' },
      });
      assert.strictEqual(crossLocBlocked.status, 403);
      assert.strictEqual(crossLocBlocked.body.code, 'FORBIDDEN_LOCATION');

      // 4. Missing or invalid pairing code -> 400
      const emptyCode = await mod.handleAdminRegisterTerminalReader({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', registrationCode: '' },
      });
      assert.strictEqual(emptyCode.status, 400);

      // 5. Valid staging registration -> 201 + tmr_sim_ reader + delete -> 200
      const registered = await mod.handleAdminRegisterTerminalReader({
        getHeader: mgrHeaders,
        body: {
          locationId: 'manhattan',
          registrationCode: 'red-blue-green',
          label: 'Manhattan Front S700',
        },
      });
      assert.strictEqual(registered.status, 201);
      assert.ok(String(registered.body.reader.id).startsWith('tmr_sim_manhattan_'));
      assert.strictEqual(registered.body.reader.label, 'Manhattan Front S700');

      const deleted = await mod.handleAdminDeleteTerminalReader({
        getHeader: mgrHeaders,
        readerId: registered.body.reader.id,
        locationId: 'manhattan',
      });
      assert.strictEqual(deleted.status, 200);
      assert.strictEqual(deleted.body.deleted, true);

      // 6. Production without real Stripe key -> 400
      process.env.APP_ENV = 'production';
      process.env.NEXT_PUBLIC_APP_ENV = 'production';
      const prodBlocked = await mod.handleAdminRegisterTerminalReader({
        getHeader: mgrHeaders,
        body: { locationId: 'manhattan', registrationCode: 'red-blue-green' },
      });
      assert.strictEqual(prodBlocked.status, 400);
    } finally {
      mod.resetLocalStaffProfilesForTests();
      mod.resetLocalPosStoreForTests();
      mod.resetAdminPinRateLimitForTests();
      mod.resetPinRateLimitForTests();
      if (prevEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevEnv;
      if (prevPubEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = prevPubEnv;
      if (prevPin === undefined) delete process.env.STAFF_PORTAL_PIN;
      else process.env.STAFF_PORTAL_PIN = prevPin;
      if (prevDemo === undefined) delete process.env.ALLOW_DEMO_CHECKOUT;
      else process.env.ALLOW_DEMO_CHECKOUT = prevDemo;
    }
  });

  process.stdout.write(JSON.stringify(results));
}

runTests().catch((e) => {
  console.error(e);
  process.exit(1);
});
`;
}

function runStaticChecks(invariants) {
  const results = [];

  function check(id, name, fn) {
    const started = Date.now();
    try {
      fn();
      results.push({ id, name, status: 'PASS', durationMs: Date.now() - started });
    } catch (err) {
      results.push({
        id,
        name,
        status: 'FAIL',
        durationMs: Date.now() - started,
        error: err && err.message ? err.message : String(err),
      });
    }
  }

  // QA-16: Public /api/gift-cards/check PII exclusion check
  check('QA-16', 'Public check endpoint forbids exposing PII fields in safeCard', () => {
    const nextCheckSrc = readText('src/app/api/gift-cards/check/route.ts');
    const fnSrc = readText('functions/src/index.ts');

    const extractSafeCardBlock = (src, label) => {
      const match = src.match(/const\s+safeCard\s*=\s*\{([\s\S]*?)\};/);
      if (!match) {
        throw new Error(`Could not locate safeCard object in ${label}`);
      }
      return match[1];
    };

    const nextSafeCard = extractSafeCardBlock(nextCheckSrc, 'check/route.ts');
    const fnSafeCard = extractSafeCardBlock(fnSrc, 'functions/src/index.ts');

    for (const forbidden of invariants.forbiddenPublicCheckFields) {
      const keyRegex = new RegExp(`\\b${forbidden}\\s*:`);
      if (keyRegex.test(nextSafeCard)) {
        throw new Error(`Forbidden PII key "${forbidden}" returned in Next.js safeCard`);
      }
      if (keyRegex.test(fnSafeCard)) {
        throw new Error(`Forbidden PII key "${forbidden}" returned in Functions safeCard`);
      }
    }
  });

  // QA-17: Dual-backend route parity & Cache-Control: no-store
  check('QA-17', 'Dual-backend route parity and no-store cache headers across all 6 endpoints', () => {
    const fnSrc = readText('functions/src/index.ts');
    if (!fnSrc.includes('no-store')) {
      throw new Error('functions/src/index.ts is missing Cache-Control: no-store');
    }
    for (const route of invariants.requiredApiRoutes) {
      if (!fs.existsSync(path.join(ROOT_DIR, route.nextRouteFile))) {
        throw new Error(`Missing Next.js route file: ${route.nextRouteFile}`);
      }
      const routeSrc = readText(route.nextRouteFile);
      if (!routeSrc.includes('no-store')) {
        throw new Error(`${route.nextRouteFile} is missing Cache-Control: no-store`);
      }
      if (!fnSrc.includes(route.functionsPattern)) {
        throw new Error(`functions/src/index.ts is missing handler for ${route.path}`);
      }
    }
  });

  // QA-18: Next.js 16 prerender safety & Stripe pk_live_ support
  check('QA-18', 'Next.js 16 prerender safety (no render-time Date/useMemo) & pk_live_ support', () => {
    const formSrc = readText('src/components/GiftCardForm.tsx');
    if (!formSrc.includes("pk_live_") || !formSrc.includes("pk_test_")) {
      throw new Error('GiftCardForm.tsx must allow both pk_test_ and pk_live_ keys');
    }

    const uiFiles = [
      ...listFilesRecursive(path.join(ROOT_DIR, 'src', 'components'), ['.tsx']),
      path.join(ROOT_DIR, 'src', 'app', 'page.tsx'),
      path.join(ROOT_DIR, 'src', 'app', 'layout.tsx'),
    ];

    for (const file of uiFiles) {
      if (!fs.existsSync(file)) continue;
      const src = fs.readFileSync(file, 'utf-8');
      if (/useMemo\s*\([^)]*new\s+Date\s*\(/.test(src) || /useMemo\s*\(\s*\(\)\s*=>\s*getTomorrow/.test(src)) {
        throw new Error(`Unsafe new Date() inside useMemo in ${path.relative(ROOT_DIR, file)}`);
      }
    }
  });

  // QA-20: Promotion expiry & frontend-server price sync check
  check('QA-20', 'Frontend syncs live promotion discount from /api/promotions and server chargeAmount', () => {
    const pageSrc = readText('src/app/page.tsx');
    const formSrc = readText('src/components/GiftCardForm.tsx');

    if (/const\s+discountRate\s*=\s*20\b/.test(pageSrc)) {
      throw new Error('src/app/page.tsx still hardcodes const discountRate = 20');
    }
    if (!pageSrc.includes('/api/promotions')) {
      throw new Error('src/app/page.tsx must fetch /api/promotions to sync active promo status');
    }
    if (!formSrc.includes('discountRate > 0') || !formSrc.includes('intentData.chargeAmount')) {
      throw new Error('GiftCardForm.tsx must guard discount row with discountRate > 0 and sync intentData.chargeAmount');
    }
  });

  // QA-22: Server-side gift recipientEmail and $20~$2,000 cap parity
  check('QA-22', 'Dual backends enforce $20~$2000 range and gift recipientEmail validation', () => {
    const cpiSrc = readText('src/app/api/create-payment-intent/route.ts');
    const issueSrc = readText('src/app/api/gift-cards/issue/route.ts');
    const fnSrc = readText('functions/src/index.ts');

    for (const [label, src] of [
      ['create-payment-intent/route.ts', cpiSrc],
      ['gift-cards/issue/route.ts', issueSrc],
      ['functions/src/index.ts', fnSrc],
    ]) {
      if (!src.includes('isValidDollarCents(amount, 20, 2000)')) {
        throw new Error(`${label} missing isValidDollarCents(amount, 20, 2000)`);
      }
      if (!src.includes('isValidEmail(')) {
        throw new Error(`${label} missing isValidEmail validation`);
      }
    }
  });

  // QA-23: Repository-wide ESLint zero-error gate
  check('QA-23', 'Repository-wide ESLint check passes with 0 errors', () => {
    try {
      execSync('pnpm lint', { cwd: ROOT_DIR, stdio: 'pipe', encoding: 'utf-8' });
    } catch (err) {
      const out = (err && (err.stdout || err.stderr)) ? String(err.stdout || err.stderr) : 'ESLint failed';
      throw new Error(`pnpm lint failed:\n${out.slice(0, 1200)}`);
    }
  });

  // QA-24: Stitch UI design tokens, buy-section anchor, and zero external CDN script leakage
  check('QA-24', 'Stitch UI design tokens, buy-section anchor, and zero external CDN script leakage', () => {
    const cssSrc = readText('src/app/globals.css');
    if (!cssSrc.includes('--stitch-bg') || !cssSrc.includes('--stitch-primary')) {
      throw new Error('src/app/globals.css is missing --stitch-* design tokens');
    }

    const formSrc = readText('src/components/GiftCardForm.tsx');
    if (!formSrc.includes('id="buy-section"')) {
      throw new Error('src/components/GiftCardForm.tsx must preserve id="buy-section" anchor');
    }

    const uiFiles = [
      ...listFilesRecursive(path.join(ROOT_DIR, 'src', 'components'), ['.tsx']),
      path.join(ROOT_DIR, 'src', 'app', 'page.tsx'),
      path.join(ROOT_DIR, 'src', 'app', 'layout.tsx'),
    ];
    for (const file of uiFiles) {
      if (!fs.existsSync(file)) continue;
      const src = fs.readFileSync(file, 'utf-8');
      if (src.includes('cdn.tailwindcss.com') || src.includes('lh3.googleusercontent.com/aida')) {
        throw new Error(`External Stitch CDN script or mockup URL leaked into ${path.relative(ROOT_DIR, file)}`);
      }
    }
  });

  // QA-25: Unlimited gift card validity check (zero 2-year copy or new Date(expiresAt))
  check('QA-25', 'Zero leftover 2-year expiry copy or unsafe new Date(card.expiresAt) calls', () => {
    const tsFiles = [
      ...listFilesRecursive(path.join(ROOT_DIR, 'src'), ['.ts', '.tsx']),
      ...listFilesRecursive(path.join(ROOT_DIR, 'functions', 'src'), ['.ts']),
    ];
    const forbiddenPattern = /2-Year|2-year|2 years|24-month|24개월|2년|2년간|new Date\([^)]*expiresAt\)/;
    for (const file of tsFiles) {
      const src = fs.readFileSync(file, 'utf-8');
      if (forbiddenPattern.test(src)) {
        throw new Error(`Legacy 2-year expiry reference or new Date(expiresAt) found in ${path.relative(ROOT_DIR, file)}`);
      }
    }
  });

  // QA-28: Studio addresses in page.tsx and Footer.tsx match live kheadspawellness.com locations
  check('QA-28', 'Studio addresses in page.tsx and Footer.tsx match live kheadspawellness.com locations', () => {
    const pageSrc = readText('src/app/page.tsx');
    const footerSrc = readText('src/components/Footer.tsx');
    const requiredTokens = [
      '94 Gansevoort Street',
      '521 Livingston Street #14',
      '2175 Lemoine Avenue #103',
    ];
    const forbiddenLegacy = [
      '820 Washington St',
      '450 Livingston St',
      '204 Tom Hunter Rd',
    ];
    for (const [label, src] of [
      ['src/app/page.tsx', pageSrc],
      ['src/components/Footer.tsx', footerSrc],
    ]) {
      for (const reqTok of requiredTokens) {
        if (!src.includes(reqTok)) {
          throw new Error(`${label} missing live studio address token "${reqTok}"`);
        }
      }
      for (const oldTok of forbiddenLegacy) {
        if (src.includes(oldTok)) {
          throw new Error(`${label} still contains legacy placeholder address "${oldTok}"`);
        }
      }
    }
  });

  // QA-29: Main-site Fort Lee menu, sticky/anchor CSS, branded 404, copy polish, and TikTok/YouTube links
  check(
    'QA-29',
    'Cloned main-site Fort Lee menu, sticky/anchor CSS, branded 404, copy polish, and TikTok/YouTube links',
    () => {
      const mainSiteDir = path.join(ROOT_DIR, 'main-site');
      const extractedPath = path.join(mainSiteDir, 'src', 'data', 'extracted-data.json');
      const siteDataPath = path.join(mainSiteDir, 'src', 'data', 'site-data.ts');
      const headerPath = path.join(mainSiteDir, 'src', 'components', 'SiteHeader.tsx');
      const footerPath = path.join(mainSiteDir, 'src', 'components', 'SiteFooter.tsx');
      const servicesPath = path.join(mainSiteDir, 'src', 'components', 'ServicesSection.tsx');
      const cssPath = path.join(mainSiteDir, 'src', 'styles', 'site.css');
      const notFoundPath = path.join(mainSiteDir, 'src', 'app', 'not-found.tsx');

      const rawExtracted = fs.readFileSync(extractedPath, 'utf-8');
      const extracted = JSON.parse(rawExtracted);

      // 1. Fort Lee menu exact 11 priced treatments, no Wet Head Spa / Ask for price
      for (const locale of ['en', 'ko']) {
        const fl = extracted.menus[locale]['fort-lee'];
        if (fl.groups.some((g) => g.title === 'Wet Head Spa' || g.title === '워터 헤드스파')) {
          throw new Error(`Fort Lee (${locale}) still contains Wet Head Spa group`);
        }
        const services = fl.groups.flatMap((g) => g.services);
        if (services.length !== 11) {
          throw new Error(`Fort Lee (${locale}) expected 11 treatments, found ${services.length}`);
        }
        if (services.some((s) => s.priceIsInquiry || /Ask for price|가격 문의/.test(s.priceValue))) {
          throw new Error(`Fort Lee (${locale}) still contains Ask for price service`);
        }
      }

      // 2. Copy/spacing/naming normalization & 2-guest 180 min note
      if (/\b1 treatments\b/.test(rawExtracted)) {
        throw new Error('extracted-data.json still contains "1 treatments"');
      }
      if (/\d+\s+분/.test(rawExtracted)) {
        throw new Error('extracted-data.json still contains Korean "<digits> 분" spacing');
      }
      if (/\bellaB\b/.test(rawExtracted)) {
        throw new Error('extracted-data.json still contains lowercase "ellaB"');
      }
      if (/K Head Spa—|K Head Spa -|K Head Spa:/.test(rawExtracted)) {
        throw new Error('extracted-data.json still contains inconsistent K Head Spa dashes/colons');
      }
      if (!rawExtracted.includes('180')) {
        throw new Error('extracted-data.json missing 180 min GlossGenius booking clarification for 2-guest items');
      }

      // 3. TikTok & YouTube presence across site-data, Header, Footer, JSON-LD
      const siteData = fs.readFileSync(siteDataPath, 'utf-8');
      const headerSrc = fs.readFileSync(headerPath, 'utf-8');
      const footerSrc = fs.readFileSync(footerPath, 'utf-8');
      for (const [name, content] of [
        ['site-data.ts', siteData],
        ['SiteHeader.tsx', headerSrc],
        ['SiteFooter.tsx', footerSrc],
        ['extracted-data.json', rawExtracted],
      ]) {
        if (!content.includes('tiktok.com/@kheadspawellness.ny') && !content.includes('TIKTOK_URL')) {
          throw new Error(`${name} missing TikTok URL`);
        }
        if (!content.includes('youtube.com/@kheadspawellness') && !content.includes('YOUTUBE_URL')) {
          throw new Error(`${name} missing YouTube URL`);
        }
      }
      if (!siteData.includes('TIKTOK_URL') || !siteData.includes('YOUTUBE_URL')) {
        throw new Error('site-data.ts missing TIKTOK_URL / YOUTUBE_URL constants');
      }

      // 4. Sticky switcher opaque background + data-stuck + scroll-margin-top
      const servicesSrc = fs.readFileSync(servicesPath, 'utf-8');
      const cssSrc = fs.readFileSync(cssPath, 'utf-8');
      if (!servicesSrc.includes('data-stuck')) {
        throw new Error('ServicesSection.tsx missing data-stuck toggle on studio switcher');
      }
      if (!cssSrc.includes('.cs-price-region-switcher{background:var(--md-sys-color-surface)}')) {
        throw new Error('site.css missing non-transparent background rule for .cs-price-region-switcher');
      }
      if (!cssSrc.includes('#services,#locations,#contact,#policies') || !cssSrc.includes('scroll-margin-top')) {
        throw new Error('site.css missing scroll-margin-top rule for anchor headings');
      }

      // 5. Custom branded 404 source & built HTML (when main-site/out exists)
      if (!fs.existsSync(notFoundPath)) {
        throw new Error('main-site/src/app/not-found.tsx is missing');
      }
      const built404Path = path.join(mainSiteDir, 'out', '404.html');
      if (fs.existsSync(built404Path)) {
        const html404 = fs.readFileSync(built404Path, 'utf-8');
        if (html404.includes('This page could not be found.') && !html404.includes('We couldn')) {
          throw new Error('main-site/out/404.html still renders Next.js default white 404 screen');
        }
        if (!html404.includes('K-HEADSPA &amp; WELLNESS')) {
          throw new Error('main-site/out/404.html missing K-HEADSPA & WELLNESS branding');
        }
      }
    }
  );

  // QA-30: Zero utility-bar ResizeObserver feedback loop & 100% homepage/subpage/giftcard menu parity
  check(
    'QA-30',
    'Zero utility-bar ResizeObserver feedback loop & menu parity across main-site and gift card app',
    () => {
      const mainSiteDir = path.join(ROOT_DIR, 'main-site');
      const headerSrc = fs.readFileSync(
        path.join(mainSiteDir, 'src', 'components', 'SiteHeader.tsx'),
        'utf-8'
      );
      const cssSrc = fs.readFileSync(
        path.join(mainSiteDir, 'src', 'styles', 'site.css'),
        'utf-8'
      );
      const extracted = JSON.parse(
        fs.readFileSync(
          path.join(mainSiteDir, 'src', 'data', 'extracted-data.json'),
          'utf-8'
        )
      );

      // 1. Prevent ResizeObserver feedback loop on --k-sys-layout-utility-bar-height
      if (
        headerSrc.includes("setProperty('--k-sys-layout-utility-bar-height'") ||
        headerSrc.includes("setProperty('--k-sys-layout-header-sticky-offset'")
      ) {
        throw new Error(
          'SiteHeader.tsx must NOT write measured utility bar height back into --k-sys-layout-utility-bar-height (infinite growth bug)'
        );
      }
      if (!headerSrc.includes("setProperty('--k-measured-utility-height'")) {
        throw new Error('SiteHeader.tsx missing consumer-only --k-measured-utility-height');
      }
      if (/min-height:\s*var\(--k-measured-|height:\s*var\(--k-measured-/.test(cssSrc)) {
        throw new Error('site.css must never reference --k-measured-* in height or min-height');
      }

      // 2. Homepage === Subpage counts (MN 17, NW 14 [single-bed, no for Two], FL 11) and zero Ask-for-price ghost items
      const expected = { manhattan: 17, norwood: 14, 'fort-lee': 11 };
      for (const locale of ['en', 'ko']) {
        for (const studio of ['manhattan', 'norwood', 'fort-lee']) {
          const menuSvcs = extracted.menus[locale][studio].groups.flatMap((g) => g.services);
          const subItems = extracted.subpages[locale][studio].catalogGroups.flatMap(
            (g) => g.items
          );
          if (menuSvcs.length !== expected[studio] || subItems.length !== expected[studio]) {
            throw new Error(
              `Menu/subpage count mismatch for ${locale}/${studio}: menu=${menuSvcs.length}, sub=${subItems.length}, expected=${expected[studio]}`
            );
          }
          if (studio === 'norwood') {
            if (menuSvcs.some((s) => /for-two|for two|2인/i.test(`${s.id} ${s.name}`))) {
              throw new Error(`Norwood homepage menu (${locale}) must not include any for-Two service`);
            }
            if (subItems.some((i) => /for two|2인/i.test(i.name))) {
              throw new Error(`Norwood location subpage (${locale}) must not include any for-Two service`);
            }
          }
          if (menuSvcs.some((s) => s.id === 'service-calm-comfort-facial')) {
            throw new Error(`Removed ghost service-calm-comfort-facial found in ${locale}/${studio}`);
          }
          if (menuSvcs.some((s) => /Ask for price|가격 문의/.test(s.priceValue) || s.actionType !== 'link')) {
            throw new Error(`Unlinked or Ask-for-price service found in ${locale}/${studio}`);
          }
        }
      }

      // 3. Gift card app uses real K-headspa treatment names (no Stitch mockup rituals)
      const giftPageSrc = readText('src/app/page.tsx');
      const giftFormSrc = readText('src/components/GiftCardForm.tsx');
      for (const bad of ['Scalp Detox Express', 'Herbal Steam Ritual', '15-Step Waterfall Sanctuary']) {
        if (giftPageSrc.includes(bad) || giftFormSrc.includes(bad)) {
          throw new Error(`Legacy mockup ritual name "${bad}" still present in gift card UI`);
        }
      }
      for (const reqName of [
        'Korean Head Spa — The Reset',
        'Korean Head Spa — The Unwind',
        'Luxury Head Spa for Two',
      ]) {
        if (!giftPageSrc.includes(reqName)) {
          throw new Error(`src/app/page.tsx missing real ritual name "${reqName}"`);
        }
      }
    }
  );

  // QA-32: Responsive header overflow guard, US PaymentElement default, and dual-backend POS/location parity
  check(
    'QA-32',
    'Responsive header overflow guard, Stripe US country default, and dual-backend POS PIN & location checks',
    () => {
      const headerSrc = readText('src/components/Header.tsx');
      const formSrc = readText('src/components/GiftCardForm.tsx');
      const staffSrc = readText('src/components/StaffTerminal.tsx');
      const checkSrc = readText('src/app/api/gift-cards/check/route.ts');
      const redeemSrc = readText('src/app/api/gift-cards/redeem/route.ts');
      const fnSrc = readText('functions/src/index.ts');

      if (!headerSrc.includes('overflow-x-clip') || !headerSrc.includes('min-w-0') || !headerSrc.includes('truncate')) {
        throw new Error('Header.tsx missing mobile/tablet overflow protection classes');
      }
      if (!formSrc.includes("country: 'US'") || !formSrc.includes("setCustomAmount('')")) {
        throw new Error('GiftCardForm.tsx missing US billing default or custom amount reset on preset selection');
      }
      if (!staffSrc.includes('pos=1') || !staffSrc.includes("'x-staff-pin'")) {
        throw new Error('StaffTerminal.tsx missing PIN-protected POS lookup header/param');
      }
      if (!checkSrc.includes('verifyStaffAuth') || !fnSrc.includes("queryPos")) {
        throw new Error('Dual backends must both enforce Staff PIN on POS lookup (pos=1)');
      }
      if (!redeemSrc.includes('isAllowedLocation') || !fnSrc.includes('isAllowedLocation')) {
        throw new Error('Dual backends must both enforce strict isAllowedLocation whitelist with HTTP 400');
      }
      if (!fnSrc.includes('Retry-After') || !readText('src/app/api/gift-cards/resend/route.ts').includes('Retry-After')) {
        throw new Error('Dual backends must emit Retry-After header on PIN rate limit (429)');
      }
    }
  );

  // QA-33: Round 2 QA polish — EN/KO locale formatting, custom cap sync, email-only copy, and POS redeem masking parity
  check(
    'QA-33',
    'Locale-aware tx timestamps/plurals, custom cap hero reset, email-only static copy, and POS redeem masking parity',
    () => {
      const balanceSrc = readText('src/components/BalanceTracker.tsx');
      const voucherSrc = readText('src/components/GiftCardVoucher.tsx');
      const redeemSrc = readText('src/app/api/gift-cards/redeem/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      const formSrc = readText('src/components/GiftCardForm.tsx');
      const heroSrc = readText('src/components/GiftCardHero.tsx');
      const pageSrc = readText('src/app/page.tsx');

      for (const [name, src] of [
        ['BalanceTracker.tsx', balanceSrc],
        ['GiftCardVoucher.tsx', voucherSrc],
      ]) {
        if (!src.includes('formatTxTimestamp') || !src.includes('formatRecordCount')) {
          throw new Error(`${name} must use formatTxTimestamp and formatRecordCount helpers`);
        }
        if (/\.toLocaleString\(\)/.test(src)) {
          throw new Error(`${name} still contains locale-less toLocaleString() call`);
        }
      }

      for (const [name, src] of [
        ['redeem/route.ts', redeemSrc],
        ['functions/src/index.ts', fnSrc],
      ]) {
        if (!src.includes('recipientMaskedName: maskName(')) {
          throw new Error(`${name} redeem response must return recipientMaskedName: maskName(...)`);
        }
        if (src.includes('recipientName: result.card.recipientName')) {
          throw new Error(`${name} redeem response still exposes unmasked recipientName`);
        }
      }

      if (!formSrc.includes('setAmount(valid ? numeric : 0)')) {
        throw new Error('GiftCardForm.tsx missing setAmount(valid ? numeric : 0) cap reset');
      }
      if (
        heroSrc.includes('Delivered instantly via Email & SMS') ||
        pageSrc.includes('Sent via Email and SMS') ||
        pageSrc.includes('Delivered via Email and SMS')
      ) {
        throw new Error('Static marketing/voucher copy still promises unconfigured Email & SMS');
      }
    }
  );

  // QA-34: Direct Room-based Booking System dual-backend parity & prerender safety
  check(
    'QA-34',
    'Direct room-based booking dual-backend parity, no-store headers, and Next.js 16 prerender safety',
    () => {
      const fnSrc = readText('functions/src/index.ts');
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const adminCalSrc = readText('src/components/booking/AdminRoomCalendar.tsx');

      const requiredRoutes = [
        '/api/bookings/availability',
        '/api/bookings/email-otp',
        '/api/bookings/create-payment-intent',
        '/api/bookings/confirm',
        '/api/bookings/lookup',
        '/api/bookings/cancel',
        '/api/bookings/admin',
      ];
      for (const r of requiredRoutes) {
        if (!fnSrc.includes(`'${r}'`)) {
          throw new Error(`functions/src/index.ts missing booking route ${r}`);
        }
        const routeFile = `src/app${r}/route.ts`;
        const routeSrc = readText(routeFile);
        if (!routeSrc.includes('no-store')) {
          throw new Error(`${routeFile} missing Cache-Control: no-store header`);
        }
      }

      if (!readText('src/app/api/bookings/admin/route.ts').includes('verifyStaffPinHeaders')) {
        throw new Error('Admin booking route must enforce verifyStaffPinHeaders');
      }
      for (const [name, src] of [
        ['BookingClient.tsx', bookingClientSrc],
        ['AdminRoomCalendar.tsx', adminCalSrc],
      ]) {
        if (/useMemo\([\s\S]*new Date\(/.test(src)) {
          throw new Error(`${name} must not call new Date() inside useMemo`);
        }
      }
    }
  );

  // QA-36: Booking v2 UI & Intake Wording Invariants
  check(
    'QA-36',
    'Booking v2 UI single-branch deep link, AddonSelectModal, Google Sign-In, Notification Prefs, and v2-10q intake',
    () => {
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const modalSrc = readText('src/components/booking/AddonSelectModal.tsx');
      const intakeSrc = readText('src/lib/intake-schema.ts');

      if (!bookingClientSrc.includes('visibleBranchIds') || bookingClientSrc.includes('Switch Studio')) {
        throw new Error('BookingClient.tsx must lock to single studio via visibleBranchIds without Switch Studio button');
      }
      if (!bookingClientSrc.includes('Continue with Google') || !bookingClientSrc.includes('Appointment Reminders') || !bookingClientSrc.includes('Promotional Emails')) {
        throw new Error('BookingClient.tsx missing Google Sign-In or Appointment/Promotional notification prefs');
      }
      if (!bookingClientSrc.includes('CATEGORY_LABELS_KO') || !bookingClientSrc.includes('useState<string[]>([])')) {
        throw new Error('BookingClient.tsx missing CATEGORY_LABELS_KO or empty initial selectedServiceIds');
      }
      if (!readText('src/components/booking/BookingPaymentStep.tsx').includes('Regular Price')) {
        throw new Error('BookingPaymentStep.tsx missing Regular Price / discount summary display');
      }
      if (!modalSrc.includes('Select up to one option')) {
        throw new Error('AddonSelectModal.tsx missing "Select up to one option" constraint copy');
      }
      if (!intakeSrc.includes('K Head Spa & Wellness · Before Your Visit') || !intakeSrc.includes('Personal Belongings Acknowledgement')) {
        throw new Error('intake-schema.ts missing v2-10q header or preserved Personal Belongings Acknowledgement');
      }
    }
  );

  // QA-37: Mobile Google Sign-In Redirect State Persistence & iOS Chrome Popup Avoidance
  check(
    'QA-37',
    'Mobile Google Sign-In uses direct redirect + currentUser reuse and persists booking state in sessionStorage',
    () => {
      const fbClientSrc = readText('src/lib/firebase-client.ts');
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');

      if (!fbClientSrc.includes('isMobileOrIosBrowser') || !fbClientSrc.includes('auth.currentUser') || !fbClientSrc.includes('shouldHandoffToAuthDomainForRedirect')) {
        throw new Error('firebase-client.ts must detect mobile/iOS browsers, reuse auth.currentUser, and support same-origin authDomain handoff');
      }
      if (!fbClientSrc.includes('subscribeBookingAuthState')) {
        throw new Error('firebase-client.ts must export subscribeBookingAuthState');
      }
      if (!bookingClientSrc.includes('BOOKING_REDIRECT_STATE_KEY') || !bookingClientSrc.includes('saveBookingRedirectState') || !bookingClientSrc.includes('consumeBookingRedirectState') || !bookingClientSrc.includes('REDIRECT_HASH_PREFIX')) {
        throw new Error('BookingClient.tsx must persist and restore booking state across Google redirect via sessionStorage & hash handoff');
      }
      if (!bookingClientSrc.includes('subscribeBookingAuthState')) {
        throw new Error('BookingClient.tsx must subscribe to subscribeBookingAuthState for redirect hydration');
      }
    }
  );

  // QA-39: Intake Q1 DOB input wires formatIntakeDateInput and avoids maxLength=10 paste truncation
  check(
    'QA-39',
    'IntakeFormStep wires formatIntakeDateInput on date input without maxLength={10} truncation',
    () => {
      const intakeStepSrc = readText('src/components/booking/IntakeFormStep.tsx');
      if (!intakeStepSrc.includes('formatIntakeDateInput')) {
        throw new Error('IntakeFormStep.tsx must import and use formatIntakeDateInput for date fields');
      }
      if (/maxLength\s*=\s*\{?\s*10\s*\}?/.test(intakeStepSrc)) {
        throw new Error('IntakeFormStep.tsx must not set maxLength={10} on the date input (breaks pasting spaced dates)');
      }
    }
  );

  // QA-40: Appointment Reminders Email & Text default ON, Free Aroma Glow Add-On ($0), and Intake #9 error clear
  check(
    'QA-40',
    'Appointment Reminders Email/Text default ON, Aroma Glow Add-On $0 default, and Intake #9 error clearing',
    () => {
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const catalogSrc = readText('src/lib/booking-catalog.ts');
      const modalSrc = readText('src/components/booking/AddonSelectModal.tsx');

      if (!bookingClientSrc.includes('useState(true)') || !bookingClientSrc.includes('setReminderEmail') || !bookingClientSrc.includes('setReminderText')) {
        throw new Error('BookingClient.tsx must default both reminderEmail and reminderText to true');
      }
      if (!bookingClientSrc.includes('FREE_OPENING_ADDON_ID') || !catalogSrc.includes("FREE_OPENING_ADDON_ID = 'service-addon-aroma-glow-facial'")) {
        throw new Error('FREE_OPENING_ADDON_ID must be exported and pre-selected in BookingClient');
      }
      if (!modalSrc.includes('Opening Free')) {
        throw new Error('AddonSelectModal.tsx must display Opening Free badge for $0 add-ons');
      }
      if (!bookingClientSrc.includes("setBookingError('')")) {
        throw new Error('BookingClient.tsx must clear bookingError when intake answers change');
      }
    }
  );

  // QA-41: Production GlossGenius Isolation & Feature Flag Enforcement
  check(
    'QA-41',
    'Internal booking is gated behind isInternalBookingEnabled across UI, /book, StaffTerminal, handlers, and deploy scripts',
    () => {
      const pageSrc = readText('src/app/page.tsx');
      const bookPageSrc = readText('src/app/book/page.tsx');
      const staffSrc = readText('src/components/StaffTerminal.tsx');
      const handlersSrc = readText('src/lib/booking-handlers.ts');
      const prepareSrc = readText('scripts/prepare-firebase-deploy.mjs');

      if (!pageSrc.includes('getBookingHref') || pageSrc.includes("'/book?branch=")) {
        throw new Error('src/app/page.tsx must use getBookingHref() and never hardcode /book?branch= links');
      }
      if (!bookPageSrc.includes('isInternalBookingEnabled') || !bookPageSrc.includes('ExternalBookingRedirect')) {
        throw new Error('src/app/book/page.tsx must gate BookingClient behind isInternalBookingEnabled()');
      }
      if (!staffSrc.includes('isInternalBookingEnabled')) {
        throw new Error('StaffTerminal.tsx must gate Room Bookings tab behind isInternalBookingEnabled()');
      }
      if (!handlersSrc.includes('isInternalBookingEnabled') || !handlersSrc.includes('internalBookingDisabledResult')) {
        throw new Error('booking-handlers.ts must return 404 when isInternalBookingEnabled() is false');
      }
      if (!prepareSrc.includes('NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED')) {
        throw new Error('prepare-firebase-deploy.mjs must sync NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED to functions/.env');
      }
    }
  );

  // QA-42: Card on File (SetupIntent $0), Vertical Accordion PaymentElement, Apple Pay Domain File, 20% No-Show Policy, Studio Collapse & No Room Badge
  check(
    'QA-42',
    'Card on File SetupIntent ($0), vertical accordion layout, Apple Pay domain association, 20% policy, studio collapse, and no room count badge',
    () => {
      const stripeSrc = readText('src/lib/stripe.ts');
      const paymentStepSrc = readText('src/components/booking/BookingPaymentStep.tsx');
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const firebaseJsonSrc = readText('firebase.json');

      if (!stripeSrc.includes('createStripeSetupIntent') || !stripeSrc.includes('verifySucceededSetupIntent')) {
        throw new Error('stripe.ts must export createStripeSetupIntent and verifySucceededSetupIntent');
      }
      if (!paymentStepSrc.includes("type: 'accordion'") || !paymentStepSrc.includes('confirmSetup')) {
        throw new Error('BookingPaymentStep.tsx must use vertical accordion PaymentElement and confirmSetup');
      }
      if (paymentStepSrc.includes('50%') || !paymentStepSrc.includes('20%')) {
        throw new Error('BookingPaymentStep.tsx must state 20% no-show fee (not 50%)');
      }
      if (!bookingClientSrc.includes('hasSelectedBranch') || bookingClientSrc.includes('b.roomCount')) {
        throw new Error('BookingClient.tsx must collapse to selected studio and omit roomCount badge');
      }
      if (!fs.existsSync(path.join(ROOT_DIR, 'public/.well-known/apple-developer-merchantid-domain-association')) || !firebaseJsonSrc.includes('!.well-known/**')) {
        throw new Error('Apple Pay domain association file and firebase.json exception must exist');
      }
    }
  );

  // QA-43: Main Book Now Studio Picker Modal & Fixed Single-Studio Booking View
  check(
    'QA-43',
    'BookNowTrigger opens 3-studio selector linking to /book?branch= and BookingClient locks to selected studio without Switch Studio',
    () => {
      const triggerSrc = readText('src/components/BookNowTrigger.tsx');
      const headerSrc = readText('src/components/Header.tsx');
      const footerSrc = readText('src/components/Footer.tsx');
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');

      if (!triggerSrc.includes('getBookingHref(bId)') || !triggerSrc.includes('Choose a Studio to Book')) {
        throw new Error('BookNowTrigger.tsx must render studio picker modal linking to getBookingHref(bId)');
      }
      if (!headerSrc.includes('BookNowTrigger') || !footerSrc.includes('BookNowTrigger')) {
        throw new Error('Header.tsx and Footer.tsx must use BookNowTrigger');
      }
      if (bookingClientSrc.includes('Switch Studio') || bookingClientSrc.includes('showAllBranches')) {
        throw new Error('BookingClient.tsx must not render Switch Studio or showAllBranches');
      }
    }
  );

  // QA-44: Gift Card Seasonal/General Edition Order & Clean Value Display (No Stored Card Value / 20% OFF)
  check(
    'QA-44',
    'GiftCardHero omits Stored Card Value & 20% OFF, emphasizes message headline, and GiftCardForm orders Season Edition before General',
    () => {
      const heroSrc = readText('src/components/GiftCardHero.tsx');
      const formSrc = readText('src/components/GiftCardForm.tsx');
      const notifSrc = readText('src/lib/notifications.ts');

      if (heroSrc.includes('Stored Card Value') || heroSrc.includes('You Pay:') || heroSrc.includes('특별 할인')) {
        throw new Error('GiftCardHero.tsx must not render Stored Card Value, You Pay, or 20% OFF badge on the card');
      }
      if (!formSrc.includes('Season Edition') || !formSrc.includes('getOrderedVisibleCardDesigns')) {
        throw new Error('GiftCardForm.tsx must render Season Edition before Everyday Warm Wishes using getOrderedVisibleCardDesigns');
      }
      if (notifSrc.includes('Gift card value')) {
        throw new Error('notifications.ts must use clean Value label instead of Gift card value');
      }
    }
  );

  // QA-45: Google Popup Timeout Guard, GiftCard Bilingual Validation, POS Cancel Detail Sync & Translations
  check(
    'QA-45',
    'Google popup timeout guard, bilingual GiftCardForm/BalanceTracker errors, voucher light contrast, and POS cancel detail sync',
    () => {
      const fbClientSrc = readText('src/lib/firebase-client.ts');
      const formSrc = readText('src/components/GiftCardForm.tsx');
      const trackerSrc = readText('src/components/BalanceTracker.tsx');
      const voucherSrc = readText('src/components/GiftCardVoucher.tsx');
      const posSrc = readText('src/components/booking/AdminRoomCalendar.tsx');

      if (!fbClientSrc.includes('GOOGLE_POPUP_TIMEOUT')) {
        throw new Error('firebase-client.ts must guard signInWithPopup with GOOGLE_POPUP_TIMEOUT');
      }
      if (!formSrc.includes('isValidEmail(buyerEmail)') || !trackerSrc.includes('No matching gift card found')) {
        throw new Error('GiftCardForm.tsx and BalanceTracker.tsx must validate/localize errors in EN/KO');
      }
      if (voucherSrc.includes('In-Store Checkout Pass') && !voucherSrc.includes('매장 결제용 디지털 패스')) {
        throw new Error('GiftCardVoucher.tsx must localize In-Store Checkout Pass in KO');
      }
      if (!posSrc.includes("patch.newStatus === 'CANCELED' && !showCanceled") || !posSrc.includes('formatDateKeyUs')) {
        throw new Error('AdminRoomCalendar.tsx must clear selectedBooking on cancel and format dates consistently');
      }
    }
  );

  // QA-46: /book Direct Access Studio Modal & Thanksgiving Default Edition and Art
  check(
    'QA-46',
    '/book direct access studio modal, Thanksgiving default gift card edition, and warm botanical artwork',
    () => {
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const homeSrc = readText('src/app/page.tsx');
      const designsSrc = readText('src/lib/card-designs.ts');
      const artworkSrc = readText('src/components/GiftCardArtwork.tsx');

      if (!bookingClientSrc.includes('studioModalOpen') || !bookingClientSrc.includes('booking-studio-picker-title')) {
        throw new Error('BookingClient.tsx must render studio picker modal on direct /book access without ?branch=');
      }
      if (!homeSrc.includes("useState<GiftCardDesignId>('thanksgiving')")) {
        throw new Error("src/app/page.tsx must set default designId to 'thanksgiving'");
      }
      if (!designsSrc.includes('#52211A') || !artworkSrc.includes('amber-400/25')) {
        throw new Error('card-designs.ts and GiftCardArtwork.tsx must use warm harvest Thanksgiving palette and artwork');
      }
    }
  );

  // QA-47: Black Friday Special Promotion ($330 Total Value: Pay $160, Get $330 in Spa Care + Unified Free Korean Aroma Glow Facial ($100))
  check(
    'QA-47',
    'Black Friday Special Promotion $330 copy with unified Free Korean Aroma Glow Facial ($100), Order Summary spacing, and preserved Happy Thanksgiving seasonal card design',
    () => {
      const bannerSrc = readText('src/components/PromotionBanner.tsx');
      const formSrc = readText('src/components/GiftCardForm.tsx');
      const voucherSrc = readText('src/components/GiftCardVoucher.tsx');
      const designsSrc = readText('src/lib/card-designs.ts');

      if (!bannerSrc.includes('BLACK FRIDAY SPECIAL') || !bannerSrc.includes('블랙 프라이데이 스페셜')) {
        throw new Error('PromotionBanner.tsx must render BLACK FRIDAY SPECIAL / 블랙 프라이데이 스페셜 badge');
      }
      if (!bannerSrc.includes('Black Friday Special · Pay $160, Get $330 in Spa Care (Through Nov 30)')) {
        throw new Error('PromotionBanner.tsx must render exact $330 Black Friday Special promo banner title (EN)');
      }
      if (!bannerSrc.includes('블랙 프라이데이 스페셜 · $160 결제하고 $330 스파 케어 혜택 (11/30까지)')) {
        throw new Error('PromotionBanner.tsx must render exact $330 Black Friday Special promo banner title (KO)');
      }
      if (!bannerSrc.includes('(All Gift Cards 20% Off · Book by Nov 30 for 15% Off Service + Free Korean Aroma Glow Facial ($100) · Never Expires)')) {
        throw new Error('PromotionBanner.tsx must render exact $330 Black Friday Special promo banner subtitle (EN)');
      }
      if (!bannerSrc.includes('(기프트카드 전액 20% 할인 · 11/30까지 예약 시 시술 15% 할인 + Free Korean Aroma Glow Facial ($100) 증정 · 유효기간 무제한)')) {
        throw new Error('PromotionBanner.tsx must render exact $330 Black Friday Special promo banner subtitle (KO)');
      }
      if (/Thanksgiving|추수감사절|땡스기빙/i.test(bannerSrc)) {
        throw new Error('PromotionBanner.tsx must not contain legacy Thanksgiving promotion copy');
      }
      if (bannerSrc.includes('$136') || bannerSrc.includes('$300')) {
        throw new Error('PromotionBanner.tsx must not contain legacy $136 or $300 promo figures');
      }
      if (bannerSrc.includes('hidden lg:inline')) {
        throw new Error('PromotionBanner.tsx must show promo subtitle on both mobile and desktop (no hidden lg:inline)');
      }
      if (!formSrc.includes('Black Friday Special · Through Nov 30') ||
          !formSrc.includes('Black Friday Special (11월 30일까지 · Through Nov 30)')) {
        throw new Error('GiftCardForm.tsx must render Black Friday Special Select Stored Value callout title (EN+KO)');
      }
      if (!formSrc.includes('Black Friday Special (${discountRate}% OFF · Through Nov 30)') ||
          !formSrc.includes('블랙 프라이데이 스페셜 프로모션 (${discountRate}% 할인 · 11월 30일까지)')) {
        throw new Error('GiftCardForm.tsx must render Black Friday Special Order Summary discount label (EN+KO)');
      }
      if (/Thanksgiving Special|땡스기빙 스페셜/i.test(formSrc)) {
        throw new Error('GiftCardForm.tsx must not contain legacy Thanksgiving Special promotion copy');
      }
      if (!formSrc.includes('OFF GIFT CARD + 15% OFF SERVICE + Free Korean Aroma Glow Facial ($100)')) {
        throw new Error('GiftCardForm.tsx must render exact Select Stored Value promo subheading (EN)');
      }
      if (!formSrc.includes('기프트카드 ${discountRate}% 할인 + 시술 15% 할인 + Free Korean Aroma Glow Facial ($100)')) {
        throw new Error('GiftCardForm.tsx must render exact Select Stored Value promo subheading (KO)');
      }
      if (!formSrc.includes('Buy a $200 Gift Card for $160 + Book by Nov 30 for 15% Off Service & Free Korean Aroma Glow Facial ($100) ($330 Total Value)')) {
        throw new Error('GiftCardForm.tsx must render exact $330 Black Friday Special callout body copy (EN)');
      }
      if (!formSrc.includes('$200 기프트카드를 $160에 구매 + 11/30까지 예약 시 시술 15% 할인 & Free Korean Aroma Glow Facial ($100) 증정 ($330 상당 혜택)')) {
        throw new Error('GiftCardForm.tsx must render exact $330 Black Friday Special callout body copy (KO)');
      }
      if (!formSrc.includes('20% OFF + Gift')) {
        throw new Error('GiftCardForm.tsx must render exact 20% OFF + Gift callout pill');
      }
      for (const [label, src] of [
        ['PromotionBanner.tsx', bannerSrc],
        ['GiftCardForm.tsx', formSrc],
      ]) {
        if (/\$100 Glow Facial|FREE \$100 FACIAL|\$100 페이셜 무료/i.test(src)) {
          throw new Error(`${label} must use unified "Free Korean Aroma Glow Facial ($100)" instead of abbreviated $100 Glow Facial / FREE $100 FACIAL`);
        }
      }
      if (formSrc.includes('$136') || formSrc.includes('$300')) {
        throw new Error('GiftCardForm.tsx must not contain legacy $136 or $300 promo figures');
      }
      if (formSrc.includes('+ Free Facial') || formSrc.includes('Special Gift: Free Korean Aroma Glow Facial')) {
        throw new Error('GiftCardForm.tsx must remove + Free Facial card suffix and Special Gift Order Summary row');
      }
      if (!formSrc.includes('flex items-start justify-between gap-3 text-[#775a19] font-semibold') ||
          !formSrc.includes('shrink-0 whitespace-nowrap tabular-nums">-${formatUsd(discountAmount)}')) {
        throw new Error('GiftCardForm.tsx Order Summary discount row must keep gap-3 and non-wrapping amount spacing for mobile KO');
      }
      if (voucherSrc.includes('Korean Aroma Glow Facial') || voucherSrc.includes('Thanksgiving Special Privilege Included')) {
        throw new Error('GiftCardVoucher.tsx must not contain legacy Korean Aroma Glow Facial privilege banner');
      }
      if (!designsSrc.includes("labelEn: 'Happy Thanksgiving'") ||
          !designsSrc.includes('With Gratitude') ||
          !designsSrc.includes('Give the Gift of Pure Rest')) {
        throw new Error('card-designs.ts must preserve Happy Thanksgiving seasonal edition design');
      }
    }
  );

  // QA-48: Twilio SMS Integration (Gift + Booking Staging, Gift-only Production, Non-fatal A2P / carrier error handling)
  check(
    'QA-48',
    'Twilio SMS integration: Gift & Booking notifications, safe A2P error handling, env gating, and zero secret leakage in git',
    () => {
      const notifSrc = readText('src/lib/notifications.ts');
      const bookingEngineSrc = readText('src/lib/booking-engine.ts');
      const bookingHandlersSrc = readText('src/lib/booking-handlers.ts');
      const gitignoreSrc = readText('.gitignore');
      const prepDeploySrc = readText('scripts/prepare-firebase-deploy.mjs');

      // 1. notifications.ts must export sendTwilioSms and isTwilioConfigured
      if (!notifSrc.includes('export async function sendTwilioSms') || !notifSrc.includes('export function isTwilioConfigured')) {
        throw new Error('notifications.ts must export sendTwilioSms and isTwilioConfigured');
      }

      // 2. Twilio SMS must have safe error parsing (e.g. A2P 30034) and non-fatal logging
      if (!notifSrc.includes('Twilio API error') && !notifSrc.includes('[Twilio SMS] Non-fatal dispatch warning')) {
        throw new Error('notifications.ts must handle Twilio API error responses non-fatally');
      }

      // 3. booking-engine.ts must export sendBookingConfirmationSms and sendBookingCancellationSms
      if (!bookingEngineSrc.includes('export async function sendBookingConfirmationSms') ||
          !bookingEngineSrc.includes('export async function sendBookingCancellationSms')) {
        throw new Error('booking-engine.ts must export sendBookingConfirmationSms and sendBookingCancellationSms');
      }

      // 4. booking-handlers.ts must trigger SMS dispatch alongside email
      if (!bookingHandlersSrc.includes('sendBookingConfirmationSms') || !bookingHandlersSrc.includes('sendBookingCancellationSms')) {
        throw new Error('booking-handlers.ts must invoke sendBookingConfirmationSms and sendBookingCancellationSms');
      }

      // 5. Security: .gitignore must ignore .env* files and secrets
      if (!gitignoreSrc.includes('.env*')) {
        throw new Error('.gitignore must ignore .env* files to protect Twilio Auth Token from tracking');
      }

      // 6. prepare-firebase-deploy.mjs must sync TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER to functions/.env
      if (!prepDeploySrc.includes('TWILIO_ACCOUNT_SID') || !prepDeploySrc.includes('TWILIO_AUTH_TOKEN') || !prepDeploySrc.includes('TWILIO_FROM_NUMBER')) {
        throw new Error('prepare-firebase-deploy.mjs must sync Twilio configuration to functions/.env');
      }
    }
  );

  // QA-49: Intake Form Viewer UI in AdminRoomCalendar & Admin Account Restriction to kheadspawellness@gmail.com
  check(
    'QA-49',
    'AdminRoomCalendar intake modal with digital signature & admin account whitelist kheadspawellness@gmail.com',
    () => {
      const calendarSrc = readText('src/components/booking/AdminRoomCalendar.tsx');
      const terminalSrc = readText('src/components/StaffTerminal.tsx');
      const authSrc = readText('src/lib/auth.ts');
      const bookingConfigSrc = readText('src/lib/booking-config.ts');
      const fnSrc = readText('functions/src/index.ts');

      // 1. booking-config.ts must define and export ALLOWED_ADMIN_EMAILS and isAllowedAdminEmail
      if (!bookingConfigSrc.includes("ALLOWED_ADMIN_EMAILS = ['kheadspawellness@gmail.com']") ||
          !bookingConfigSrc.includes('export function isAllowedAdminEmail')) {
        throw new Error('booking-config.ts must export ALLOWED_ADMIN_EMAILS and isAllowedAdminEmail');
      }

      // 2. auth.ts and functions/src/index.ts must enforce isAllowedAdminEmail on x-admin-email header
      if (!authSrc.includes('isAllowedAdminEmail') || !authSrc.includes("params.getHeader('x-admin-email')")) {
        throw new Error('src/lib/auth.ts must check x-admin-email against isAllowedAdminEmail');
      }
      if (!fnSrc.includes('isAllowedAdminEmail') || !fnSrc.includes("getHeaderString(headers['x-admin-email'])")) {
        throw new Error('functions/src/index.ts must check x-admin-email against isAllowedAdminEmail');
      }

      // 3. AdminRoomCalendar.tsx must have intake modal, digital signature viewer, and intake questions iteration
      if (!calendarSrc.includes('viewingIntakeBooking') ||
          !calendarSrc.includes('INTAKE_QUESTIONS') ||
          !calendarSrc.includes('viewingIntakeBooking.intake.signatureDataUrl') ||
          !calendarSrc.includes('Intake Form')) {
        throw new Error('AdminRoomCalendar.tsx must render intake consultation answers and digital signature modal');
      }

      // 4. StaffTerminal.tsx must display authorized manager account and provide Google Sign-In verification
      if (!terminalSrc.includes('kheadspawellness@gmail.com') ||
          !terminalSrc.includes('signInWithGoogleForBooking') ||
          !terminalSrc.includes('isAllowedAdminEmail')) {
        throw new Error('StaffTerminal.tsx must display kheadspawellness@gmail.com and support manager Google verification');
      }
    }
  );

  // QA-51: Booking Email Sender Parity, Staging Dispatch, Cancellation Email & Admin Resend
  check(
    'QA-51',
    'Booking emails use EMAIL_FROM, work in both staging and production, send cancellation emails, and support admin resend',
    () => {
      const engineSrc = readText('src/lib/booking-engine.ts');
      const handlersSrc = readText('src/lib/booking-handlers.ts');

      if (engineSrc.includes('onboarding@resend.dev')) {
        throw new Error('booking-engine.ts must not fall back to unverified onboarding@resend.dev');
      }
      if (!engineSrc.includes('getBookingEmailFrom') || !engineSrc.includes('process.env.EMAIL_FROM')) {
        throw new Error('booking-engine.ts must use getBookingEmailFrom() reading process.env.EMAIL_FROM');
      }
      if (!engineSrc.includes('export async function sendBookingCancellationEmail') ||
          !engineSrc.includes('export async function getBookingById')) {
        throw new Error('booking-engine.ts must export sendBookingCancellationEmail and getBookingById');
      }
      if (/if\s*\([^)]*isTestEnvironment\(\)\s*\)\s*\{\s*return/.test(engineSrc) ||
          /hasRealResend\s*&&\s*!isTestEnvironment\(\)/.test(engineSrc)) {
        throw new Error('booking-engine.ts must not skip booking OTP/confirmation emails in staging when RESEND_API_KEY is configured');
      }
      if (!handlersSrc.includes('sendBookingCancellationEmail') ||
          !handlersSrc.includes('resend_confirmation_email')) {
        throw new Error('booking-handlers.ts must send cancellation emails and handle admin resend_confirmation_email');
      }
      if (!engineSrc.includes('export async function sendAdminBookingNotificationEmail')) {
        throw new Error('booking-engine.ts must export sendAdminBookingNotificationEmail');
      }
      if (!handlersSrc.includes('sendAdminBookingNotificationEmail')) {
        throw new Error('booking-handlers.ts must call sendAdminBookingNotificationEmail');
      }
      const configSrc = readText('src/lib/booking-config.ts');
      if (!configSrc.includes('getAdminNotificationEmails')) {
        throw new Error('booking-config.ts must export getAdminNotificationEmails');
      }
    }
  );

  // QA-54: Same-Day Phone/Text UI Notice, Dual-Backend Availability Sync & Companion Room Calendar UI
  check(
    'QA-54',
    'Step 2 same-day call/text UI, dual-backend availability requiredRooms sync, and AdminRoomCalendar companion UI/intake link',
    () => {
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const calendarSrc = readText('src/components/booking/AdminRoomCalendar.tsx');
      const nextAvailSrc = readText('src/app/api/bookings/availability/route.ts');
      const fnSrc = readText('functions/src/index.ts');

      if (
        !bookingClientSrc.includes('STUDIO_CONTACT_PHONE_E164') ||
        !bookingClientSrc.includes('tel:') ||
        !bookingClientSrc.includes('sms:') ||
        !bookingClientSrc.includes('same-day-booking-notice') ||
        !bookingClientSrc.includes('const activeDate = manualDate || nyToday;')
      ) {
        throw new Error('BookingClient.tsx must keep today selectable and render tel:/sms: notice for (551) 305-4770');
      }
      if (!nextAvailSrc.includes('requiredRooms') || !fnSrc.includes('requiredRooms')) {
        throw new Error('Both Next.js and Cloud Functions /api/bookings/availability routes must forward requiredRooms');
      }
      if (
        !calendarSrc.includes("bookingRole === 'companion'") ||
        !calendarSrc.includes('getRequiredRoomsForServices') ||
        !calendarSrc.includes('viewingIntakeFromCompanion')
      ) {
        throw new Error('AdminRoomCalendar.tsx must handle companion $0 cards, 2-room walk-in check, and linked primary intake');
      }
      for (const legacyNorwoodCopy of ['2인 전용 커플 룸', '노우드 2인 전용 룸', 'Norwood Duo Room']) {
        if (bookingClientSrc.includes(legacyNorwoodCopy)) {
          throw new Error(`BookingClient.tsx still contains removed Norwood couple-room copy: "${legacyNorwoodCopy}"`);
        }
      }
      for (const legacyAdminCopy of ['노우드 지점 2인', 'Norwood For Two', '2인 (커플룸)', 'For Two (1 Room)']) {
        if (calendarSrc.includes(legacyAdminCopy)) {
          throw new Error(`AdminRoomCalendar.tsx still contains removed Norwood couple-room copy: "${legacyAdminCopy}"`);
        }
      }
      if (readText('src/lib/booking-engine.ts').includes('Duo Couple Room')) {
        throw new Error('booking-engine.ts still contains legacy Duo Couple Room fallback label');
      }
    }
  );

  // QA-56: Zero AI scalp diagnostic copy across app & main-site + Step 2 / Admin closed-day & Sat 6PM UI parity
  check(
    'QA-56',
    'Zero AI scalp diagnostic copy across app/main-site & Manhattan Tue/Fri/Sat 10AM-6PM calendar + AdminRoomCalendar parity',
    () => {
      const filesToAudit = [
        'src/lib/booking-catalog.ts',
        'src/app/page.tsx',
        'src/components/Footer.tsx',
        'main-site/src/data/extracted-data.json',
      ];
      const banned = /AI scalp|scalp diagnostic|scalp analysis|scalp diagnosis|scalp microscopy|follicle mapping|AI 두피|두피 진단|두피 분석|모낭 매핑|두피 상태 확인|두피 상태를 살펴/i;
      for (const rel of filesToAudit) {
        const src = readText(rel);
        const match = src.match(banned);
        if (match) {
          throw new Error(`Banned scalp diagnostic/analysis phrase "${match[0]}" found in ${rel}`);
        }
      }

      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const calendarSrc = readText('src/components/booking/AdminRoomCalendar.tsx');
      const mainSiteData = readText('main-site/src/data/site-data.ts');
      const extractedData = readText('main-site/src/data/extracted-data.json');

      if (
        !bookingClientSrc.includes('isBranchClosedOnDate') ||
        !bookingClientSrc.includes('disabled={isClosedChip}') ||
        !bookingClientSrc.includes('data-testid="closed-day-notice"') ||
        !bookingClientSrc.includes('getNextOpenDateKey')
      ) {
        throw new Error('BookingClient.tsx Step 2 must disable closed days and render closed-day notice with next-open-day navigation');
      }
      if (
        !calendarSrc.includes('isBranchClosedOnDate') ||
        !calendarSrc.includes('data-room-closed') ||
        !calendarSrc.includes('roomWeeklyHours') ||
        !calendarSrc.includes('getRoomHoursForDate') ||
        !calendarSrc.includes('[9, 10, 11, 12, 13, 14, 15, 16, 17, 18]') ||
        calendarSrc.includes('19, 20')
      ) {
        throw new Error('AdminRoomCalendar.tsx must support per-room weeklyHours/date closures and block hours up to 6 PM (7 PM Sun close)');
      }
      if (!mainSiteData.includes('Mon–Sat · 10 AM–6 PM · Sun · 1 PM–7 PM') || mainSiteData.includes('10 AM–8 PM')) {
        throw new Error('main-site/src/data/site-data.ts must reflect Manhattan Mon-Sat 10 AM-6 PM & Sun 1 PM-7 PM schedule (no 8 PM)');
      }
      if (
        !extractedData.includes('Mon–Sat · 10 AM–6 PM · Sun · 1 PM–7 PM (Room 2 & Duo: Tue, Fri & Sat)') ||
        !extractedData.includes('월–토 오전 10시–오후 6시 · 일 오후 1시–오후 7시 (Room 2·2인 예약: 화·금·토)') ||
        !extractedData.includes('"closes": "19:00"') ||
        extractedData.includes('"closes": "20:00"') ||
        extractedData.includes('10 AM–8 PM')
      ) {
        throw new Error('main-site/src/data/extracted-data.json must reflect Manhattan Mon-Sat 10 AM-6 PM & Sun 1 PM-7 PM and JSON-LD closes 18:00/19:00');
      }
    }
  );

  // QA-58: Thanksgiving 2026-11-26 UI parity across BookingClient & AdminRoomCalendar
  check(
    'QA-58',
    'BookingClient & AdminRoomCalendar render date-override special hours, closed rooms, and 1-room for-Two guard',
    () => {
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const calendarSrc = readText('src/components/booking/AdminRoomCalendar.tsx');

      for (const token of [
        'getBranchDateOverride',
        'getBranchHoursNoticeForDate',
        'getBranchRoomsForDate',
        'data-testid="special-hours-notice"',
        'data-testid="holiday-closure-notice"',
        'insufficient-rooms-notice',
      ]) {
        if (!bookingClientSrc.includes(token)) {
          throw new Error(`BookingClient.tsx missing date-override UI token: ${token}`);
        }
      }

      for (const token of [
        'getBranchHoursForDate',
        'getBranchRoomsForDate',
        'isRoomClosedOnDate',
        'getBranchDateOverride',
      ]) {
        if (!calendarSrc.includes(token)) {
          throw new Error(`AdminRoomCalendar.tsx missing date-override UI token: ${token}`);
        }
      }
    }
  );

  // QA-60: Dual-backend /api/bookings/schedule parity, no-store headers, and dynamic schedule UI wiring
  check(
    'QA-60',
    'Dual-backend /api/bookings/schedule parity, no-store header, and admin/customer schedule UI wiring',
    () => {
      const scheduleRouteSrc = readText('src/app/api/bookings/schedule/route.ts');
      const adminRouteSrc = readText('src/app/api/bookings/admin/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const triggerSrc = readText('src/components/BookNowTrigger.tsx');
      const calendarSrc = readText('src/components/booking/AdminRoomCalendar.tsx');

      if (!scheduleRouteSrc.includes('handleGetPublicSchedule') || !scheduleRouteSrc.includes('no-store')) {
        throw new Error('src/app/api/bookings/schedule/route.ts must call handleGetPublicSchedule with no-store header');
      }
      if (!fnSrc.includes("'/api/bookings/schedule'") || !fnSrc.includes('handleGetPublicSchedule')) {
        throw new Error('functions/src/index.ts must expose /api/bookings/schedule via handleGetPublicSchedule');
      }
      if (!adminRouteSrc.includes('updatedBy') || !fnSrc.includes('updatedBy')) {
        throw new Error('Both admin/route.ts and functions/src/index.ts must forward updatedBy for audit trail');
      }
      if (!bookingClientSrc.includes('/api/bookings/schedule') || !bookingClientSrc.includes('dynamicSchedules')) {
        throw new Error('BookingClient.tsx must load /api/bookings/schedule into dynamicSchedules');
      }
      if (!triggerSrc.includes('/api/bookings/schedule') || !triggerSrc.includes('getEffectiveBranchConfig')) {
        throw new Error('BookNowTrigger.tsx must load /api/bookings/schedule and use getEffectiveBranchConfig');
      }
      if (
        !calendarSrc.includes('schedule_override') ||
        !calendarSrc.includes('weekly_schedule') ||
        !calendarSrc.includes('admin-schedule-drawer')
      ) {
        throw new Error('AdminRoomCalendar.tsx must include schedule_override, weekly_schedule, and admin-schedule-drawer UI');
      }
    }
  );

  // QA-61: BookingClient resets stale sameDayBlocked/closedDay/slots on date switch and scopes server flags by availabilityDateKey
  check(
    'QA-61',
    'BookingClient clears stale sameDayBlocked/closedDay on date switch and scopes flags to activeDate during loading',
    () => {
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');

      for (const token of [
        'const [availabilityDateKey, setAvailabilityDateKey]',
        'const resetAvailabilityForReload = () => {',
        'setSameDayBlocked(false);',
        'setClosedDay(false);',
        'const isAvailabilityForActiveDate = !slotsLoading && availabilityDateKey === activeDate;',
        'const effectiveSameDayBlocked = isAvailabilityForActiveDate && sameDayBlocked;',
        'const effectiveClosedDay = isAvailabilityForActiveDate && closedDay;',
        'isSameDayBlockedForBranch || effectiveSameDayBlocked',
        'if (isClosedChip || dk === activeDate) return;',
      ]) {
        if (!bookingClientSrc.includes(token)) {
          throw new Error(`BookingClient.tsx missing stale-date-state guard token: ${token}`);
        }
      }
      if (
        bookingClientSrc.includes('isSameDaySelected || sameDayBlocked') ||
        bookingClientSrc.includes('isSameDayBlockedForBranch || sameDayBlocked')
      ) {
        throw new Error('BookingClient.tsx must use effectiveSameDayBlocked instead of unguarded sameDayBlocked');
      }
    }
  );

  // QA-62: Main-site mobile top header always-visible Gift Card button left of hamburger menu
  check(
    'QA-62',
    'Main-site mobile top header Gift Card button placement, link policy, 44px target, responsive CSS & all-route parity',
    () => {
      const mainSiteDir = path.join(ROOT_DIR, 'main-site');
      const headerSrc = fs.readFileSync(path.join(mainSiteDir, 'src/components/SiteHeader.tsx'), 'utf-8');
      const notFoundSrc = fs.readFileSync(path.join(mainSiteDir, 'src/app/not-found.tsx'), 'utf-8');
      const cssSrc = fs.readFileSync(path.join(mainSiteDir, 'src/styles/site.css'), 'utf-8');
      const siteDataSrc = fs.readFileSync(path.join(mainSiteDir, 'src/data/site-data.ts'), 'utf-8');

      if (!siteDataSrc.includes("export const GIFT_CARD_URL = 'https://gift.kheadspawellness.com';")) {
        throw new Error('main-site/src/data/site-data.ts GIFT_CARD_URL must be https://gift.kheadspawellness.com');
      }

      // 1. SiteHeader places .cs-mobile-gift-card-button directly before .cs-mobile-nav-trigger inside .cs-mobile-nav
      const mobileNavIdx = headerSrc.indexOf('className="cs-mobile-nav"');
      const giftBtnIdx = headerSrc.indexOf('className="cs-mobile-gift-card-button"');
      const menuTriggerIdx = headerSrc.indexOf('className="cs-mobile-nav-trigger"');
      if (mobileNavIdx === -1 || giftBtnIdx === -1 || menuTriggerIdx === -1) {
        throw new Error('SiteHeader.tsx missing .cs-mobile-nav, .cs-mobile-gift-card-button, or .cs-mobile-nav-trigger');
      }
      if (!(mobileNavIdx < giftBtnIdx && giftBtnIdx < menuTriggerIdx)) {
        throw new Error('SiteHeader.tsx must place .cs-mobile-gift-card-button inside .cs-mobile-nav before .cs-mobile-nav-trigger');
      }
      const giftBlock = headerSrc.slice(giftBtnIdx, menuTriggerIdx);
      if (!giftBlock.includes('href={GIFT_CARD_URL}') || !giftBlock.includes('>Gift Card<')) {
        throw new Error('SiteHeader.tsx mobile Gift Card button must link to GIFT_CARD_URL with exact label "Gift Card"');
      }
      if (giftBlock.includes('target=') || giftBlock.includes('rel=')) {
        throw new Error('SiteHeader.tsx mobile Gift Card button must follow existing same-tab link policy (no target/rel)');
      }

      // 2. Branded 404 header also exposes mobile Gift Card button
      if (!notFoundSrc.includes('className="cs-mobile-gift-card-button"') || !notFoundSrc.includes('href={GIFT_CARD_URL}')) {
        throw new Error('main-site/src/app/not-found.tsx header must also include .cs-mobile-gift-card-button');
      }

      // 3. CSS enforces 44x44px touch target, single-line pill, mobile flex alignment, and narrow breakpoints
      for (const token of [
        '.cs-mobile-gift-card-button',
        'min-height:var(--k-ref-dim-44px)',
        'min-width:var(--k-ref-dim-44px)',
        'white-space:nowrap',
        '@media (max-width:430px)',
        '@media (max-width:375px)',
        '@media (max-width:340px)',
      ]) {
        if (!cssSrc.includes(token)) {
          throw new Error(`main-site/src/styles/site.css missing mobile Gift Card token: ${token}`);
        }
      }

      // 4. Built static export routes all include the mobile Gift Card link with exact URL & label
      const outDir = path.join(mainSiteDir, 'out');
      if (fs.existsSync(outDir)) {
        const expectedRoutes = [
          'en/index.html',
          'ko/index.html',
          'en/locations/manhattan/index.html',
          'en/locations/norwood/index.html',
          'en/locations/fort-lee/index.html',
          'ko/locations/manhattan/index.html',
          'ko/locations/norwood/index.html',
          'ko/locations/fort-lee/index.html',
          '404.html',
        ];
        for (const rel of expectedRoutes) {
          const full = path.join(outDir, rel);
          if (!fs.existsSync(full)) {
            throw new Error(`Built main-site route missing: ${rel}`);
          }
          const html = fs.readFileSync(full, 'utf-8');
          if (!html.includes('cs-mobile-gift-card-button') || !html.includes('href="https://gift.kheadspawellness.com"') || !html.includes('Gift Card')) {
            throw new Error(`Built main-site route ${rel} missing mobile Gift Card button markup`);
          }
        }
      }
    }
  );

  // QA-65: Main-site 12-place Root Revival EN/KO parity (zero stale copy) + Staff POS Sales dual-backend & UI parity
  check(
    'QA-65',
    'Main-site 12-place Root Revival EN/KO parity (zero stale oxygen-jet/LED copy) + Staff POS Sales dual-backend auth/no-store/UI parity',
    () => {
      const extractedRaw = readText('main-site/src/data/extracted-data.json');
      const catalogRaw = readText('src/lib/booking-catalog.ts');
      const staleRx = /oxygen[- ]jet|two-wavelength LED|device-led|산소 제트|두 가지 파장의 LED/i;
      if (staleRx.test(extractedRaw)) {
        throw new Error(`Stale Root Revival copy still found in main-site/src/data/extracted-data.json: ${extractedRaw.match(staleRx)[0]}`);
      }
      if (staleRx.test(catalogRaw)) {
        throw new Error(`Stale Root Revival copy still found in src/lib/booking-catalog.ts: ${catalogRaw.match(staleRx)[0]}`);
      }

      const data = JSON.parse(extractedRaw);
      const EXPECTED = {
        en: {
          description:
            'A targeted scalp program for hair-thinning and root concerns, combining a scalp check, tailored scalp care for your hair and scalp type, ampoule application, and scalp stimulation.',
          included: [
            'Scalp check & tailored scalp care',
            'Ampoule application',
            'Scalp stimulation',
          ],
          bestFor:
            'Targeted hair-thinning and root care combining a scalp check, tailored scalp care, ampoule application, and scalp stimulation.',
          flow: [
            'Scalp check',
            'Tailored scalp care for your hair and scalp type',
            'Ampoule application',
            'Scalp stimulation',
          ],
        },
        ko: {
          description:
            '모발 가늘어짐과 모근 고민을 위한 집중 두피 프로그램으로, 두피 체크와 모발·두피 타입별 맞춤 케어, 앰플 도포, 두피 자극 케어를 함께 진행합니다.',
          included: ['두피 체크 및 맞춤 두피 케어', '앰플 도포', '두피 자극 케어'],
          bestFor:
            '두피 체크, 맞춤 두피 케어, 앰플 도포, 두피 자극 케어로 모발 가늘어짐과 모근 고민을 집중 관리하고 싶은 분',
          flow: ['두피 체크', '모발·두피 타입별 맞춤 케어', '앰플 도포', '두피 자극 케어'],
        },
      };

      const expectedPrices = { manhattan: '$330', norwood: '$280' };
      for (const locale of ['en', 'ko']) {
        const exp = EXPECTED[locale];
        for (const branch of ['manhattan', 'norwood']) {
          const menuItem = data.menus[locale][branch].groups[0].services[3];
          const subItem = data.subpages[locale][branch].catalogGroups[0].items[3];
          const ldItem =
            data.jsonLd[`${locale}-${branch}`]['@graph'][1].hasOfferCatalog.itemListElement[0]
              .itemListElement[3].itemOffered;

          for (const [label, item] of [
            [`menus.${locale}.${branch}`, menuItem],
            [`subpages.${locale}.${branch}`, subItem],
          ]) {
            if (item.priceValue !== expectedPrices[branch]) {
              throw new Error(`${label} price mutated: expected ${expectedPrices[branch]}, got ${item.priceValue}`);
            }
            if (item.description !== exp.description) {
              throw new Error(`${label} description mismatch`);
            }
            if (JSON.stringify(item.included) !== JSON.stringify(exp.included)) {
              throw new Error(`${label} included mismatch`);
            }
            if (item.bestFor !== exp.bestFor) {
              throw new Error(`${label} bestFor mismatch`);
            }
            if (JSON.stringify(item.flow) !== JSON.stringify(exp.flow)) {
              throw new Error(`${label} flow mismatch`);
            }
            if (item.flow.some((step) => /^\d+\.\s*/.test(step))) {
              throw new Error(`${label} flow must not contain numeric prefixes`);
            }
          }

          if (ldItem.description !== exp.description) {
            throw new Error(`jsonLd.${locale}-${branch} description mismatch`);
          }
        }
      }

      // Dual-backend /api/gift-cards/sales auth + no-store + UI parity
      const nextSalesRoute = readText('src/app/api/gift-cards/sales/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      const staffTerminalSrc = readText('src/components/StaffTerminal.tsx');
      const salesCompSrc = readText('src/components/GiftCardSalesHistory.tsx');

      for (const token of ['verifyStaffAuth', 'no-store', 'handleListGiftCardSales', 'export async function GET', 'export async function POST']) {
        if (!nextSalesRoute.includes(token)) {
          throw new Error(`src/app/api/gift-cards/sales/route.ts missing required token: ${token}`);
        }
      }
      for (const token of ["'/api/gift-cards/sales'", 'verifyStaffPin', 'handleListGiftCardSales']) {
        if (!fnSrc.includes(token)) {
          throw new Error(`functions/src/index.ts missing required sales token: ${token}`);
        }
      }
      if (!staffTerminalSrc.includes('GiftCardSalesHistory') || !staffTerminalSrc.includes('staff-sales-tab')) {
        throw new Error('StaffTerminal.tsx must wire GiftCardSalesHistory tab (staff-sales-tab)');
      }
      for (const token of [
        "fetch('/api/gift-cards/sales'",
        "method: 'POST'",
        'item.maskedCode',
        'sales-toggle-code',
        'sales-pagination',
        'lg:hidden',
      ]) {
        if (!salesCompSrc.includes(token)) {
          throw new Error(`GiftCardSalesHistory.tsx missing required token: ${token}`);
        }
      }
      if (/export.*csv|text\/csv|\.xlsx|excel/i.test(salesCompSrc)) {
        throw new Error('GiftCardSalesHistory.tsx must not include out-of-scope CSV/Excel export');
      }
    }
  );

  // QA-68: Phase 1 /admin dual-backend parity, static export, noindex, and PITFALL-001/011 checks
  check(
    'QA-68',
    'Phase 1 /admin dual-backend parity, admin.html export, noindex, and prerender/React 19 safety',
    () => {
      const rbacSrc = readText('src/lib/rbac.ts');
      const bootstrapRoute = readText('src/app/api/admin/bootstrap/route.ts');
      const pinVerifyRoute = readText('src/app/api/admin/pin/verify/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      const adminLayout = readText('src/app/admin/layout.tsx');
      const adminShell = readText('src/components/admin/AdminShell.tsx');
      const staffTerminal = readText('src/components/StaffTerminal.tsx');
      const prepScript = readText('scripts/prepare-firebase-deploy.mjs');
      const firebaseJson = readText('firebase.json');

      if (!rbacSrc.includes('timingSafeEqual')) {
        throw new Error('src/lib/rbac.ts must use crypto.timingSafeEqual');
      }
      for (const [label, src, tokens] of [
        ['api/admin/bootstrap/route.ts', bootstrapRoute, ['handleAdminBootstrap', 'no-store', 'export async function GET']],
        ['api/admin/pin/verify/route.ts', pinVerifyRoute, ['handleAdminPinVerify', 'no-store', 'export async function POST']],
        ['functions/src/index.ts', fnSrc, ["'/api/admin/bootstrap'", "'/api/admin/pin/verify'", 'handleAdminBootstrap', 'handleAdminPinVerify']],
      ]) {
        for (const tok of tokens) {
          if (!src.includes(tok)) {
            throw new Error(`${label} missing required token: ${tok}`);
          }
        }
      }

      if (!adminLayout.includes('index: false') || !adminLayout.includes('follow: false')) {
        throw new Error('src/app/admin/layout.tsx must enforce robots noindex/nofollow');
      }
      if (!firebaseJson.includes('"/admin"') || !firebaseJson.includes('X-Robots-Tag') || !firebaseJson.includes('noindex, nofollow')) {
        throw new Error('firebase.json missing /admin no-store/noindex headers or redirects');
      }
      if (!prepScript.includes('admin.html')) {
        throw new Error('scripts/prepare-firebase-deploy.mjs must copy admin.html to .firebase-public');
      }
      if (!staffTerminal.includes('href="/admin"') || !staffTerminal.includes('open-full-admin-link')) {
        throw new Error('StaffTerminal.tsx must expose /admin link when hideModeTabs is false');
      }
      if (/useMemo\s*\([^)]*new\s+Date\s*\(/.test(adminShell) || /useEffect\s*\(\s*\(\)\s*=>\s*\{\s*set[A-Z]/.test(adminShell)) {
        throw new Error('AdminShell.tsx violates PITFALL-001 or PITFALL-011');
      }
      for (const testId of [
        'admin-pin-input',
        'admin-login-btn',
        'admin-open-pin-switcher',
        'admin-pin-switch-modal',
      ]) {
        if (!adminShell.includes(testId)) {
          throw new Error(`AdminShell.tsx missing required data-testid: ${testId}`);
        }
      }
    }
  );

  // QA-70: Unified RBAC wiring across 5 legacy staff/admin API routes & AdminShell counterPin preservation
  check(
    'QA-70',
    'Dual-backend unified RBAC wiring across check/redeem/resend/sales/bookings-admin and AdminShell PIN preservation',
    () => {
      const fnSrc = readText('functions/src/index.ts');
      const adminShell = readText('src/components/admin/AdminShell.tsx');

      for (const rel of [
        'src/app/api/gift-cards/check/route.ts',
        'src/app/api/gift-cards/redeem/route.ts',
        'src/app/api/gift-cards/resend/route.ts',
        'src/app/api/gift-cards/sales/route.ts',
      ]) {
        const src = readText(rel);
        if (!src.includes('verifyStaffAuthWithRbac') || !src.includes('no-store')) {
          throw new Error(`${rel} must wire verifyStaffAuthWithRbac and no-store header`);
        }
      }

      const bookingAdminSrc = readText('src/app/api/bookings/admin/route.ts');
      if (!bookingAdminSrc.includes('verifyStaffPinHeadersWithRbac') || !bookingAdminSrc.includes('requireWriteAccess')) {
        throw new Error('src/app/api/bookings/admin/route.ts must enforce verifyStaffPinHeadersWithRbac with requireWriteAccess');
      }

      if (!fnSrc.includes('verifyStaffPinHeadersWithRbac') || !fnSrc.includes('timingSafeEqual')) {
        throw new Error('functions/src/index.ts must wire verifyStaffPinHeadersWithRbac and keep timingSafeEqual');
      }

      if (!adminShell.includes('if (!counterPin) {\n        setCounterPin(cleanPin);') &&
          !adminShell.includes('if (!counterPin) {\r\n        setCounterPin(cleanPin);')) {
        throw new Error('AdminShell.tsx must guard setCounterPin(cleanPin) with if (!counterPin) so operator PIN switch preserves session PIN');
      }
    }
  );

  // QA-90: Static parity for Stripe Webhook rawBody, CID email zero data:image/, cron timeoutSeconds: 300, and draft fields
  check(
    'QA-90',
    'Dual-backend Stripe Webhook rawBody parity, CID email guard, cron timeoutSeconds: 300, and draft field wiring',
    () => {
      const nextWebhookSrc = readText('src/app/api/webhooks/stripe/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      const notifSrc = readText('src/lib/notifications.ts');
      const formSrc = readText('src/components/GiftCardForm.tsx');
      const prepSrc = readText('scripts/prepare-firebase-deploy.mjs');

      if (!nextWebhookSrc.includes('req.text()') || !nextWebhookSrc.includes('handleStripeWebhookEvent') || !nextWebhookSrc.includes('no-store')) {
        throw new Error('src/app/api/webhooks/stripe/route.ts must read raw body via req.text(), call handleStripeWebhookEvent, and set no-store');
      }
      if (!fnSrc.includes("'/api/webhooks/stripe'") || !fnSrc.includes('req.rawBody') || !fnSrc.includes('handleStripeWebhookEvent')) {
        throw new Error('functions/src/index.ts must handle /api/webhooks/stripe with req.rawBody and handleStripeWebhookEvent');
      }
      if (!fnSrc.includes('timeoutSeconds: 300') || !fnSrc.includes('runScheduledGiftCardDelivery')) {
        throw new Error('functions/src/index.ts scheduledGiftCardDelivery must set timeoutSeconds: 300 and call runScheduledGiftCardDelivery');
      }
      if (!notifSrc.includes('cid:${BARCODE_CONTENT_ID}') || !notifSrc.includes('cid:${QR_CONTENT_ID}') || !notifSrc.includes('content_id:')) {
        throw new Error('src/lib/notifications.ts must use Resend CID attachments for barcode and QR');
      }
      for (const field of ['designId,', 'buyerPhone:', 'recipientPhone:', 'message:', 'scheduledDeliveryDate:']) {
        if (!formSrc.includes(field)) {
          throw new Error(`GiftCardForm.tsx missing draft field in create-payment-intent payload: ${field}`);
        }
      }
      if (!prepSrc.includes('STRIPE_WEBHOOK_SECRET')) {
        throw new Error('scripts/prepare-firebase-deploy.mjs must sync STRIPE_WEBHOOK_SECRET to functions/.env');
      }
    }
  );

  // QA-76: Phase 2 Dual-Backend Parity (8 CRM/POS routes in Next.js & Functions, no-store, React 19 / Next 16 safety)
  check(
    'QA-76',
    'Phase 2 CRM, Unified POS, and Dual-Mode Terminal routes synced across Next.js & Functions with no-store & React 19/Next 16 safety',
    () => {
      const fnSrc = readText('functions/src/index.ts');
      const adminShell = readText('src/components/admin/AdminShell.tsx');
      const clientsPanel = readText('src/components/admin/ClientsChartPanel.tsx');
      const posPanel = readText('src/components/admin/CalendarPosPanel.tsx');

      const nextRoutes = [
        'src/app/api/admin/clients/route.ts',
        'src/app/api/admin/clients/[id]/route.ts',
        'src/app/api/admin/clients/[id]/charts/route.ts',
        'src/app/api/admin/pos/orders/route.ts',
        'src/app/api/admin/pos/orders/[id]/checkout/route.ts',
        'src/app/api/admin/pos/terminal/connection-token/route.ts',
        'src/app/api/admin/pos/terminal/readers/route.ts',
        'src/app/api/admin/pos/terminal/payment-intent/route.ts',
      ];
      for (const rel of nextRoutes) {
        const src = readText(rel);
        if (!src.includes('no-store')) {
          throw new Error(`${rel} missing Cache-Control: no-store`);
        }
      }

      for (const fnToken of [
        '/api/admin/clients',
        'handleAdminCreateScalpChart',
        '/api/admin/pos/orders',
        'handleAdminCheckoutPosOrder',
        '/api/admin/pos/terminal/connection-token',
        '/api/admin/pos/terminal/readers',
        '/api/admin/pos/terminal/payment-intent',
      ]) {
        if (!fnSrc.includes(fnToken)) {
          throw new Error(`functions/src/index.ts missing Phase 2 route/handler: ${fnToken}`);
        }
      }

      if (!adminShell.includes('ClientsChartPanel') || !adminShell.includes('CalendarPosPanel')) {
        throw new Error('AdminShell.tsx must mount ClientsChartPanel and CalendarPosPanel');
      }
      for (const [label, src] of [
        ['ClientsChartPanel.tsx', clientsPanel],
        ['CalendarPosPanel.tsx', posPanel],
      ]) {
        if (/useMemo\s*\([^)]*new\s+Date\s*\(/.test(src) || /useEffect\s*\(\s*\(\)\s*=>\s*\{\s*set[A-Z]/.test(src)) {
          throw new Error(`${label} violates PITFALL-001 or PITFALL-011`);
        }
      }
      const bridgeSrc = readText('src/lib/native-terminal-bridge.ts');
      if (
        !bridgeSrc.includes('KHeadSpaNativeTerminal') ||
        !posPanel.includes('resolveActiveNativeTerminalBridge') ||
        !posPanel.includes('card_tap_to_pay') ||
        !posPanel.includes('card_terminal')
      ) {
        throw new Error('CalendarPosPanel.tsx & native-terminal-bridge.ts must support Wi-Fi reader (card_terminal) and mobile Tap to Pay (card_tap_to_pay + KHeadSpaNativeTerminal)');
      }
    }
  );

  // QA-78: Mobile Tap to Pay Capacitor Wrapper Isolation, Config, Entitlements & SSR Safety
  check(
    'QA-78',
    'mobile-pos Capacitor 8 wrapper isolation (PITFALL-013), native entitlements/manifest templates, and CalendarPosPanel SSR-safe bridge',
    () => {
      const rootTsconfig = JSON.parse(readText('tsconfig.json'));
      const rootEslint = readText('eslint.config.mjs');
      if (!Array.isArray(rootTsconfig.exclude) || !rootTsconfig.exclude.includes('mobile-pos')) {
        throw new Error('Root tsconfig.json must exclude mobile-pos (PITFALL-013)');
      }
      if (!rootEslint.includes('"mobile-pos/**"') && !rootEslint.includes("'mobile-pos/**'")) {
        throw new Error('Root eslint.config.mjs must ignore mobile-pos/** (PITFALL-013)');
      }

      const mobilePkg = JSON.parse(readText('mobile-pos/package.json'));
      if (!mobilePkg.dependencies?.['@capacitor/core'] || !mobilePkg.dependencies?.['@capacitor-community/stripe-terminal']) {
        throw new Error('mobile-pos/package.json must depend on @capacitor/core and @capacitor-community/stripe-terminal');
      }

      const capCfg = readText('mobile-pos/capacitor.config.ts');
      if (
        !capCfg.includes('com.kheadspawellness.pos') ||
        !capCfg.includes('kheadspa-giftcard-staging.web.app/admin') ||
        !capCfg.includes('gift.kheadspawellness.com/admin') ||
        !capCfg.includes('cleartext: false')
      ) {
        throw new Error('mobile-pos/capacitor.config.ts missing appId, HTTPS URLs, or cleartext: false');
      }

      const iosEntitlements = readText('mobile-pos/native-templates/ios/App.entitlements');
      if (!iosEntitlements.includes('com.apple.developer.proximity-reader.payment.acceptance')) {
        throw new Error('iOS App.entitlements missing Apple Tap to Pay proximity-reader entitlement');
      }

      const androidManifest = readText('mobile-pos/native-templates/android/AndroidManifest.permissions.xml');
      if (!androidManifest.includes('android.permission.NFC') || !androidManifest.includes('ACCESS_FINE_LOCATION')) {
        throw new Error('AndroidManifest.permissions.xml missing NFC or ACCESS_FINE_LOCATION permission');
      }

      const posPanel = readText('src/components/admin/CalendarPosPanel.tsx');
      if (
        !posPanel.includes('getNativeTerminalServerSnapshot') ||
        !posPanel.includes('pos-native-bridge-badge') ||
        !posPanel.includes('tapToPayEnabled') ||
        !posPanel.includes('pos-tap-to-pay-disabled-note')
      ) {
        throw new Error('CalendarPosPanel.tsx must wire getNativeTerminalServerSnapshot, pos-native-bridge-badge, tapToPayEnabled, and pos-tap-to-pay-disabled-note');
      }

      const deployPrep = readText('scripts/prepare-firebase-deploy.mjs');
      if (!deployPrep.includes('STRIPE_TERMINAL_LOCATION_MANHATTAN') || !deployPrep.includes('ENABLE_TAP_TO_PAY')) {
        throw new Error('scripts/prepare-firebase-deploy.mjs must sync STRIPE_TERMINAL_LOCATION_* and ENABLE_TAP_TO_PAY keys');
      }

      // Parallel Operation + Hidden Unlaunched Org Tabs + Reader Polling/Cancel Parity Checks
      const adminShellSrc = readText('src/components/admin/AdminShell.tsx');
      const piRouteSrc = readText('src/app/api/admin/pos/terminal/payment-intent/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      if (
        !adminShellSrc.includes('SHOW_UNLAUNCHED_ORG_TABS') ||
        !adminShellSrc.includes('visibleTabs')
      ) {
        throw new Error('AdminShell.tsx must gate franchise/hq tabs behind SHOW_UNLAUNCHED_ORG_TABS');
      }
      if (
        !piRouteSrc.includes('export async function GET') ||
        !piRouteSrc.includes('export async function DELETE') ||
        !fnSrc.includes('handleAdminGetTerminalPaymentIntentStatus') ||
        !fnSrc.includes('handleAdminCancelTerminalPaymentIntent')
      ) {
        throw new Error('Next.js & Functions must both expose GET/DELETE /api/admin/pos/terminal/payment-intent');
      }
      if (
        !posPanel.includes('pos-add-external-btn') ||
        !posPanel.includes('pos-reader-waiting-banner') ||
        !posPanel.includes('pos-cancel-reader-btn')
      ) {
        throw new Error('CalendarPosPanel.tsx must render external POS recording & Wi-Fi reader waiting/cancel banner');
      }

      // Self-service Wi-Fi Reader Registration route parity & UI modal checks
      const readersRouteSrc = readText('src/app/api/admin/pos/terminal/readers/route.ts');
      if (
        !readersRouteSrc.includes('export async function POST') ||
        !readersRouteSrc.includes('export async function DELETE') ||
        !fnSrc.includes('handleAdminRegisterTerminalReader') ||
        !fnSrc.includes('handleAdminDeleteTerminalReader')
      ) {
        throw new Error('Next.js & Functions must both expose POST/DELETE /api/admin/pos/terminal/readers');
      }
      if (
        !posPanel.includes('pos-open-register-reader-btn') ||
        !posPanel.includes('pos-register-reader-modal') ||
        !posPanel.includes('pos-register-reader-submit')
      ) {
        throw new Error('CalendarPosPanel.tsx must render self-service Wi-Fi reader registration modal');
      }
    }
  );

  // QA-91: Static parity for Quo SMS provider switch, env sync, personal message in Sales/POS, and zero secret leakage
  check(
    'QA-91',
    'Quo SMS env sync, dual-backend staffMeta parity, Sales/POS personal message UI, and zero tracked secrets',
    () => {
      const notifSrc = readText('src/lib/notifications.ts');
      const engineSrc = readText('src/lib/booking-engine.ts');
      const prepSrc = readText('scripts/prepare-firebase-deploy.mjs');
      const nextCheckSrc = readText('src/app/api/gift-cards/check/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      const salesUiSrc = readText('src/components/GiftCardSalesHistory.tsx');
      const staffUiSrc = readText('src/components/StaffTerminal.tsx');

      for (const fnName of ['export async function sendQuoSms', 'export async function sendSms', 'export function buildGiftCardSmsBody', 'export function isQuoConfigured']) {
        if (!notifSrc.includes(fnName)) {
          throw new Error(`notifications.ts missing ${fnName}`);
        }
      }
      if (!engineSrc.includes("channel: 'booking'")) {
        throw new Error('booking-engine.ts must route booking SMS through sendSms with channel: booking');
      }
      for (const envKey of ['SMS_PROVIDER', 'SMS_INCLUDE_LINKS', 'QUO_API_KEY', 'QUO_PHONE_NUMBER_ID', 'QUO_FROM_NUMBER', 'QUO_USER_ID', 'QUO_BASE_URL', 'QUO_INBOX_STATUS']) {
        if (!prepSrc.includes(envKey)) {
          throw new Error(`prepare-firebase-deploy.mjs missing ${envKey}`);
        }
      }
      if (!nextCheckSrc.includes('staffMeta') || !fnSrc.includes('staffMeta')) {
        throw new Error('Both check/route.ts and functions/src/index.ts must sync authenticated staffMeta');
      }
      if (!salesUiSrc.includes('sales-personal-message') || !staffUiSrc.includes('pos-personal-message')) {
        throw new Error('GiftCardSalesHistory.tsx and StaffTerminal.tsx must render personal message');
      }
      for (const trackedEnv of ['.env.example', '.env.staging.example', '.env.production.example']) {
        const txt = readText(trackedEnv);
        if (/QUO_API_KEY=\S+/.test(txt)) {
          throw new Error(`Tracked file ${trackedEnv} must not contain a real QUO_API_KEY value`);
        }
      }
    }
  );

  // QA-92: Unified Free Korean Aroma Glow Facial ($100) copy & Option-A remnant guard + Google/Apple Sign-In + Stripe ExpressCheckout wallets guard & dynamic title + Apple Pay domain file
  check(
    'QA-92',
    'Unified Free Korean Aroma Glow Facial ($100) copy (zero Option-A remnants), Gift Card Step 3 Google/Apple login, ExpressCheckout no deprecated wallets + dynamic title + PaymentElement dedupe, and Apple Pay domain file',
    () => {
      const bannerSrc = readText('src/components/PromotionBanner.tsx');
      const formSrc = readText('src/components/GiftCardForm.tsx');

      // Ensure Option-A stripped promo copy remnants do not reappear in banner/form, while allowing unified Free Korean Aroma Glow Facial ($100)
      for (const [rel, src] of [
        ['src/components/PromotionBanner.tsx', bannerSrc],
        ['src/components/GiftCardForm.tsx', formSrc],
      ]) {
        if (!src.includes('Free Korean Aroma Glow Facial ($100)')) {
          throw new Error(`${rel} must include unified "Free Korean Aroma Glow Facial ($100)" promo naming`);
        }
        if (/Valid Through Nov 30|OFF ALL GIFT CARDS · NEVER EXPIRES|20% Off All Gift Cards through Nov 30|기프트카드 전액 20% 할인 · 11\/30까지 · 유효기간 무제한|기프트카드 전액 \$\{discountRate\}% 할인 · 유효기간 무제한/.test(src)) {
          throw new Error(`${rel} still contains Option-A stripped promo copy remnant`);
        }
      }

      const firebaseClientSrc = readText('src/lib/firebase-client.ts');
      for (const tok of ["new OAuthProvider('apple.com')", 'signInWithAppleForAuth', 'signInWithGoogleForBooking']) {
        if (!firebaseClientSrc.includes(tok)) {
          throw new Error(`src/lib/firebase-client.ts missing ${tok}`);
        }
      }

      for (const tok of [
        'giftcard-google-signin',
        'giftcard-apple-signin',
        'signInWithAppleForAuth',
        'ExpressCheckoutElement',
        'availableExpressLabels',
        'expressMethodSummary',
        "paymentMethodOrder: ['apple_pay', 'google_pay', 'amazon_pay', 'card']",
        "link: 'never'",
      ]) {
        if (!formSrc.includes(tok)) {
          throw new Error(`src/components/GiftCardForm.tsx missing ${tok}`);
        }
      }
      if (formSrc.includes('Express Checkout (Apple Pay · Google Pay · Amazon Pay)') || formSrc.includes('간편 결제 (Apple Pay · Google Pay · Amazon Pay)')) {
        throw new Error('src/components/GiftCardForm.tsx must use dynamic Express Checkout title instead of hardcoded method list');
      }

      const bookingPaySrc = readText('src/components/booking/BookingPaymentStep.tsx');
      for (const tok of [
        'ExpressCheckoutElement',
        'availableExpressLabels',
        'expressMethodSummary',
        "paymentMethodOrder: ['apple_pay', 'google_pay', 'amazon_pay', 'card']",
        "link: 'never'",
        "klarna: 'never'",
      ]) {
        if (!bookingPaySrc.includes(tok)) {
          throw new Error(`src/components/booking/BookingPaymentStep.tsx missing ${tok}`);
        }
      }
      if (bookingPaySrc.includes('Express Card on File (Apple Pay · Google Pay · Amazon Pay)') || bookingPaySrc.includes('간편 결제 수단 등록 (Apple Pay · Google Pay · Amazon Pay)')) {
        throw new Error('src/components/booking/BookingPaymentStep.tsx must use dynamic Express Card on File title instead of hardcoded method list');
      }

      // Prevent deprecated `wallets` option in ExpressCheckoutElement (Stripe v3 overwrites paymentMethods & drops link: 'never')
      // and ensure lower PaymentElement hides duplicate wallets (applePay/googlePay/link: 'never').
      for (const [rel, src] of [
        ['src/components/GiftCardForm.tsx', formSrc],
        ['src/components/booking/BookingPaymentStep.tsx', bookingPaySrc],
      ]) {
        const expressMatch = src.match(/<ExpressCheckoutElement[\s\S]*?\/>/);
        if (!expressMatch) {
          throw new Error(`${rel} missing <ExpressCheckoutElement ... /> block`);
        }
        if (/\bwallets\s*:/.test(expressMatch[0])) {
          throw new Error(`${rel} ExpressCheckoutElement must NOT pass deprecated wallets option (overwrites paymentMethods and drops link:'never')`);
        }
        if (!expressMatch[0].includes("link: 'never'") || !expressMatch[0].includes("paypal: 'never'") || !expressMatch[0].includes("klarna: 'never'")) {
          throw new Error(`${rel} ExpressCheckoutElement must explicitly set link/paypal/klarna: 'never' in paymentMethods`);
        }
        const payElMatch = src.match(/<PaymentElement[\s\S]*?\/>/);
        if (!payElMatch) {
          throw new Error(`${rel} missing <PaymentElement ... /> block`);
        }
        if (!payElMatch[0].includes("applePay: 'never'") || !payElMatch[0].includes("googlePay: 'never'") || !payElMatch[0].includes("link: 'never'")) {
          throw new Error(`${rel} PaymentElement must hide duplicate wallets with applePay:'never', googlePay:'never', link:'never'`);
        }
      }

      const stripeSrc = readText('src/lib/stripe.ts');
      if (stripeSrc.includes('automatic_payment_methods')) {
        throw new Error('src/lib/stripe.ts must not use automatic_payment_methods (must explicitly restrict to card + amazon_pay)');
      }
      if (!stripeSrc.includes("ALLOWED_STRIPE_PAYMENT_METHOD_TYPES = ['card', 'amazon_pay']") || !stripeSrc.includes('createStripeRefund')) {
        throw new Error('src/lib/stripe.ts must define ALLOWED_STRIPE_PAYMENT_METHOD_TYPES and createStripeRefund');
      }

      const appleAssocPath = path.join(ROOT_DIR, 'public', '.well-known', 'apple-developer-merchantid-domain-association');
      if (!fs.existsSync(appleAssocPath) || fs.statSync(appleAssocPath).size < 100) {
        throw new Error('Apple Pay domain association file missing or empty for Mobile Safari');
      }
    }
  );

  // QA-93: Dual-backend Refund & Weekly Room Bookings parity + Staff POS UI elements
  check(
    'QA-93',
    'Dual-backend /api/gift-cards/refund & /api/bookings/admin range parity, Sales 4 items UI, and Weekly 5-Room x 7-Day calendar UI',
    () => {
      const nextRefundRoute = readText('src/app/api/gift-cards/refund/route.ts');
      const nextAdminRoute = readText('src/app/api/bookings/admin/route.ts');
      const fnSrc = readText('functions/src/index.ts');
      const salesUiSrc = readText('src/components/GiftCardSalesHistory.tsx');
      const calUiSrc = readText('src/components/booking/AdminRoomCalendar.tsx');
      const engineSrc = readText('src/lib/booking-engine.ts');

      for (const tok of ['verifyStaffAuth', 'no-store', 'handleRefundGiftCard']) {
        if (!nextRefundRoute.includes(tok)) {
          throw new Error(`src/app/api/gift-cards/refund/route.ts missing ${tok}`);
        }
      }
      for (const tok of ["'/api/gift-cards/refund'", 'handleRefundGiftCard', 'startDateKey:', 'endDateKey:']) {
        if (!fnSrc.includes(tok)) {
          throw new Error(`functions/src/index.ts missing ${tok}`);
        }
      }
      if (!nextAdminRoute.includes("searchParams.get('startDate')") || !nextAdminRoute.includes("searchParams.get('endDate')")) {
        throw new Error('src/app/api/bookings/admin/route.ts must forward startDate and endDate');
      }
      if (!engineSrc.includes('export async function getAdminBookingsForDateRange')) {
        throw new Error('src/lib/booking-engine.ts missing getAdminBookingsForDateRange');
      }
      for (const tok of [
        'sales-buyer-phone',
        'sales-used-amount',
        'sales-refund-btn',
        'sales-refund-modal',
        'sales-personal-message',
        '/api/gift-cards/refund',
      ]) {
        if (!salesUiSrc.includes(tok)) {
          throw new Error(`src/components/GiftCardSalesHistory.tsx missing ${tok}`);
        }
      }
      for (const tok of [
        'room-view-day',
        'room-view-week',
        'weekly-room-calendar',
        'weekly-summary-bar',
        'weekly-totals-row',
        'room-branch-filter',
        'getMondayWeekDateKeys',
      ]) {
        if (!calUiSrc.includes(tok)) {
          throw new Error(`src/components/booking/AdminRoomCalendar.tsx missing ${tok}`);
        }
      }
    }
  );

  // QA-94: Manhattan 3h Same-Day UI & PaymentIntent startMin parity
  check(
    'QA-94',
    'Manhattan 3h same-day Step 2 UI, lead-time/no-slots notices, and PaymentIntent startMin forwarding parity',
    () => {
      const bookingClientSrc = readText('src/components/booking/BookingClient.tsx');
      const paymentStepSrc = readText('src/components/booking/BookingPaymentStep.tsx');
      const catalogSrc = readText('src/lib/booking-catalog.ts');
      const handlersSrc = readText('src/lib/booking-handlers.ts');

      for (const tok of [
        'SAME_DAY_MIN_LEAD_MINUTES_BY_BRANCH',
        'manhattan: 180',
        'getSameDayEarliestStartMin',
        'isSameDayOnlineBookingAllowed',
      ]) {
        if (!catalogSrc.includes(tok)) {
          throw new Error(`src/lib/booking-catalog.ts missing ${tok}`);
        }
      }
      for (const tok of [
        'isSameDayOnlineBookingAllowed',
        'same-day-lead-notice',
        'same-day-no-slots-notice',
        'SAME_DAY_LEAD_TIME_REQUIRED',
        'startMin={selectedStartMin ?? undefined}',
      ]) {
        if (!bookingClientSrc.includes(tok)) {
          throw new Error(`src/components/booking/BookingClient.tsx missing ${tok}`);
        }
      }
      if (!paymentStepSrc.includes('startMin?: number;') || !paymentStepSrc.includes('startMin,')) {
        throw new Error('src/components/booking/BookingPaymentStep.tsx must forward startMin to /api/bookings/create-payment-intent');
      }
      if (!handlersSrc.includes('SAME_DAY_LEAD_TIME_REQUIRED')) {
        throw new Error('src/lib/booking-handlers.ts must enforce SAME_DAY_LEAD_TIME_REQUIRED');
      }
    }
  );

  // QA-95: Gift card header links to official homepage (https://kheadspawellness.com) across mobile & desktop
  check(
    'QA-95',
    'Gift card Header brand logo & desktop Main Site button link to https://kheadspawellness.com with mobile overflow protection',
    () => {
      const headerSrc = readText('src/components/Header.tsx');
      for (const tok of [
        "const OFFICIAL_HOME_URL = 'https://kheadspawellness.com';",
        'href={OFFICIAL_HOME_URL}',
        'data-testid="header-home-logo"',
        'data-testid="header-home-link"',
        '← Main Site',
        '← 공식 홈페이지',
        'Main Site',
        '공식 홈',
        'overflow-x-clip',
        'min-w-0',
        'truncate',
      ]) {
        if (!headerSrc.includes(tok)) {
          throw new Error(`src/components/Header.tsx missing ${tok}`);
        }
      }
      const hrefMatches = headerSrc.match(/href=\{OFFICIAL_HOME_URL\}/g) || [];
      if (hrefMatches.length < 2) {
        throw new Error('src/components/Header.tsx must bind OFFICIAL_HOME_URL to both brand logo and Main Site button');
      }
    }
  );

  return results;
}

async function main() {
  const invariants = JSON.parse(fs.readFileSync(INVARIANTS_PATH, 'utf-8'));
  const tmpWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kheadspa-qa-'));

  let runtimeResults = [];
  let staticResults = [];

  try {
    const entryTs = path.join(tmpWorkDir, 'entry.ts');
    const bundleCjs = path.join(tmpWorkDir, 'bundle.cjs');
    const runnerJs = path.join(tmpWorkDir, 'runner.js');

    const entryContent = [
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/barcode.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/barcode-png.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/card-designs.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/storage.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/gift-card-sales.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/gift-card-fulfillment.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/notifications.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/auth.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/stripe.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/booking-catalog.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/booking-config.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/booking-engine.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/booking-handlers.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/intake-schema.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/rbac.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/crm-handlers.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/pos-handlers.ts').replace(/\\/g, '/'))};`,
      `export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/lib/native-terminal-bridge.ts').replace(/\\/g, '/'))};`,
    ].join('\n');

    fs.writeFileSync(entryTs, entryContent, 'utf-8');

    await esbuild.build({
      entryPoints: [entryTs],
      outfile: bundleCjs,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      tsconfig: path.join(ROOT_DIR, 'tsconfig.json'),
      external: ['firebase-admin', 'firebase-admin/*', 'qrcode', 'stripe'],
    });

    fs.writeFileSync(runnerJs, buildIsolatedRunnerScript(), 'utf-8');

    const cleanEnv = {
      ...process.env,
      APP_ENV: 'production',
      NEXT_PUBLIC_APP_ENV: 'production',
      NODE_PATH: path.join(ROOT_DIR, 'node_modules'),
      NEXT_PUBLIC_APP_URL: 'https://gift.kheadspawellness.com',
      NEXT_PUBLIC_BOOKING_URL: 'https://kheadspawellness.glossgenius.com',
      RESEND_API_KEY: '',
      SMS_PROVIDER: '',
      GIFT_SMS_PROVIDER: '',
      BOOKING_SMS_PROVIDER: '',
      QUO_API_KEY: '',
      QUO_PHONE_NUMBER_ID: '',
      QUO_FROM_NUMBER: '',
      QUO_USER_ID: '',
      QUO_BASE_URL: '',
      QUO_INBOX_STATUS: '',
      TWILIO_ACCOUNT_SID: '',
      TWILIO_AUTH_TOKEN: '',
      TWILIO_FROM_NUMBER: '',
      FIREBASE_PROJECT_ID: '',
      FIREBASE_CLIENT_EMAIL: '',
      FIREBASE_PRIVATE_KEY: '',
      FUNCTION_TARGET: '',
      K_SERVICE: '',
      FIREBASE_CONFIG: '',
    };

    const stdout = execFileSync(process.execPath, [runnerJs], {
      cwd: tmpWorkDir,
      env: cleanEnv,
      encoding: 'utf-8',
    });

    runtimeResults = JSON.parse(stdout);
    staticResults = runStaticChecks(invariants);
  } finally {
    fs.rmSync(tmpWorkDir, { recursive: true, force: true });
  }

  const allResults = [...runtimeResults, ...staticResults];
  const passed = allResults.filter((r) => r.status === 'PASS').length;
  const failed = allResults.filter((r) => r.status === 'FAIL').length;

  const summary = {
    generatedAt: new Date().toISOString(),
    total: allResults.length,
    passed,
    failed,
    results: allResults,
  };

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(REPORTS_DIR, 'qa-report.json'),
    JSON.stringify(summary, null, 2),
    'utf-8'
  );

  const mdLines = [
    '# K-HeadSpa QA Test Report',
    '',
    `- **Generated At**: ${summary.generatedAt}`,
    `- **Total**: ${summary.total} | **Passed**: ${passed} | **Failed**: ${failed}`,
    '',
    '| ID | Status | Duration | Scenario |',
    '| :--- | :---: | :---: | :--- |',
    ...allResults.map(
      (r) => `| ${r.id} | ${r.status === 'PASS' ? 'PASS' : 'FAIL'} | ${r.durationMs}ms | ${r.name} |`
    ),
  ];

  const failures = allResults.filter((r) => r.status === 'FAIL');
  if (failures.length > 0) {
    mdLines.push('', '## Failures');
    for (const f of failures) {
      mdLines.push(`### ${f.id}: ${f.name}`, '```text', f.error || 'Unknown error', '```');
    }
  }

  fs.writeFileSync(path.join(REPORTS_DIR, 'qa-report.md'), `${mdLines.join('\n')}\n`, 'utf-8');

  console.log(`\n[QA SUITE] Total: ${summary.total}, Passed: ${passed}, Failed: ${failed}`);
  for (const r of allResults) {
    console.log(`  [${r.status}] ${r.id} - ${r.name} (${r.durationMs}ms)`);
    if (r.status === 'FAIL') {
      console.error(`    -> ${r.error}`);
    }
  }

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[QA SUITE ERROR]', err);
  process.exit(1);
});
