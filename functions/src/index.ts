import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import crypto from 'crypto';
import {
  ACTIVE_PROMOTION,
  calculatePromotionDiscount,
  getGiftCardByCodeAsync,
  redeemGiftCardAsync,
  updateGiftCardDeliveryAsync,
} from '../../src/lib/storage';
import {
  createStripePaymentIntent,
  isDemoCheckoutAllowed,
  verifySucceededPaymentIntent,
} from '../../src/lib/stripe';
import {
  generateCode128DataUrl,
  getAppEnv,
  getErrorMessage,
  getGiftCardCodePrefix,
  isAllowedLocation,
  isValidDollarCents,
  isValidEmail,
  localizeTxSummary,
  maskName,
  normalizeGiftCardCode,
  validateCodeEnvironmentMatch,
  validateResendContacts,
} from '../../src/lib/barcode';
import { dispatchGiftCardNotifications } from '../../src/lib/notifications';
import {
  fulfillVerifiedGiftCardFromClient,
  handleStripeWebhookEvent,
  recordPendingGiftOrderDraft,
  resolveExpectedChargeForClientIssue,
  runScheduledGiftCardDelivery,
  sanitizeGiftMessage,
  sanitizeScheduledDate,
} from '../../src/lib/gift-card-fulfillment';
import { handleListGiftCardSales, handleRefundGiftCard } from '../../src/lib/gift-card-sales';
import {
  handleAdminBookings,
  handleCancelBookingCustomer,
  handleConfirmBooking,
  handleCreateBookingPaymentIntent,
  handleEmailOtp,
  handleGetAvailability,
  handleLookupBooking,
} from '../../src/lib/booking-handlers';
import { GiftCardDesignId } from '../../src/types/gift-card';

const PIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_PIN_FAILURES = 5;
const fnPinFailuresByIp = new Map<string, { count: number; resetAt: number }>();

const ALLOWED_ADMIN_EMAILS = ['kheadspawellness@gmail.com'];
function isAllowedAdminEmail(email?: string | null): boolean {
  if (!email || typeof email !== 'string') return false;
  const custom = (process.env.ADMIN_ALLOWED_EMAILS || '').trim();
  const allowed = custom
    ? Array.from(
        new Set([
          ...ALLOWED_ADMIN_EMAILS,
          ...custom
            .split(',')
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean),
        ])
      )
    : ALLOWED_ADMIN_EMAILS;
  return allowed.includes(email.trim().toLowerCase());
}

interface ApiBody {
  faceValue?: unknown;
  designId?: GiftCardDesignId;
  buyerName?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  recipientType?: 'self' | 'gift';
  recipientName?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  message?: string;
  scheduledDeliveryDate?: string;
  stripePaymentIntentId?: string;
  demoMode?: boolean;
  code?: string;
  redeemAmount?: unknown;
  location?: string;
  staffName?: string;
  staffNote?: string;
}

function getHeaderString(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return val[0] || '';
  return val || '';
}

function verifyStaffPin(headers: Record<string, string | string[] | undefined>): {
  authorized: boolean;
  status?: 401 | 429;
  retryAfterSec?: number;
  error?: string;
} {
  const configuredPin = process.env.STAFF_PORTAL_PIN;
  if (!configuredPin || configuredPin.trim().length < 4) {
    return {
      authorized: false,
      status: 401,
      error: '서버에 직원용 보안 PIN(STAFF_PORTAL_PIN)이 설정되어 있지 않습니다.',
    };
  }

  const fwd = getHeaderString(headers['x-forwarded-for']);
  const realIp = getHeaderString(headers['x-real-ip']);
  const clientIp = (fwd.split(',')[0] || realIp || 'local').trim() || 'local';
  const now = Date.now();
  const entry = fnPinFailuresByIp.get(clientIp);
  if (entry && now < entry.resetAt && entry.count >= MAX_PIN_FAILURES) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return {
      authorized: false,
      status: 429,
      retryAfterSec,
      error: `PIN 입력 시도가 너무 많습니다. ${retryAfterSec}초 후 다시 시도해 주세요.`,
    };
  }
  if (entry && now >= entry.resetAt) {
    fnPinFailuresByIp.delete(clientIp);
  }

  const adminEmail = getHeaderString(headers['x-admin-email']);
  if (adminEmail && !isAllowedAdminEmail(adminEmail)) {
    return {
      authorized: false,
      status: 401,
      error:
        '관리자 접근 권한이 없는 이메일 계정입니다. 허용된 계정(kheadspawellness@gmail.com)만 접속할 수 있습니다.',
    };
  }

  const xStaffPin = getHeaderString(headers['x-staff-pin']);
  const authHeader = getHeaderString(headers['authorization']);
  const headerPin = xStaffPin || authHeader.replace(/^Bearer\s+/i, '') || '';

  if (!headerPin) {
    return {
      authorized: false,
      status: 401,
      error: '직원 인증 PIN이 필요합니다. 매장 관리자 인증 후 다시 시도해 주세요.',
    };
  }

  const expectedBuf = Buffer.from(configuredPin.trim(), 'utf-8');
  const providedBuf = Buffer.from(headerPin.trim(), 'utf-8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    const cur = fnPinFailuresByIp.get(clientIp);
    if (!cur || now >= cur.resetAt) {
      fnPinFailuresByIp.set(clientIp, { count: 1, resetAt: now + PIN_WINDOW_MS });
    } else {
      cur.count += 1;
    }
    return {
      authorized: false,
      status: 401,
      error: '직원 인증 PIN 번호가 올바르지 않습니다.',
    };
  }

  fnPinFailuresByIp.delete(clientIp);
  return { authorized: true };
}

function parseJsonBody(rawBody: unknown): ApiBody {
  if (typeof rawBody === 'string') {
    return JSON.parse(rawBody || '{}') as ApiBody;
  }
  if (Buffer.isBuffer(rawBody)) {
    return JSON.parse(rawBody.toString('utf-8') || '{}') as ApiBody;
  }
  return (rawBody as ApiBody) || {};
}

export const api = onRequest({ region: 'us-central1', invoker: 'public' }, async (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');

  const rawPath = (req.path || req.url.split('?')[0] || '').replace(/\/+$/, '');
  const route = rawPath.startsWith('/api') ? rawPath : `/api${rawPath}`;
  const method = (req.method || 'GET').toUpperCase();

  // 1. GET /api/promotions
  if (route === '/api/promotions' && method === 'GET') {
    const calc200 = calculatePromotionDiscount(200);
    res.status(200).json({
      promotion: ACTIVE_PROMOTION,
      serverTime: new Date().toISOString(),
      isPromoActive: calc200.isPromoActive,
      demoCheckoutAvailable: isDemoCheckoutAllowed(),
      appEnv: getAppEnv(),
      cardCodePrefix: getGiftCardCodePrefix(),
      sampleCalculation: {
        faceValue: 200,
        chargeAmount: calc200.chargeAmount,
        discountAmount: calc200.discountAmount,
        discountRate: calc200.discountRate,
      },
    });
    return;
  }

  // 2. POST /api/create-payment-intent
  if (route === '/api/create-payment-intent' && method === 'POST') {
    try {
      const body = parseJsonBody(req.body);
      const {
        faceValue,
        designId,
        buyerEmail,
        buyerName,
        buyerPhone,
        recipientType,
        recipientName,
        recipientEmail,
        recipientPhone,
        message,
        scheduledDeliveryDate,
        demoMode,
      } = body;

      const amount = Number(faceValue);
      if (!isValidDollarCents(amount, 20, 2000)) {
        res.status(400).json({ error: '유효한 금액을 입력해 주세요 ($20 ~ $2,000)' });
        return;
      }

      if (!buyerName || !String(buyerName).trim() || !isValidEmail(buyerEmail)) {
        res.status(400).json({ error: '구매자 성함과 유효한 이메일은 필수 입력 항목입니다.' });
        return;
      }

      if (
        recipientType === 'gift' &&
        (!recipientName || !String(recipientName).trim() || !isValidEmail(recipientEmail))
      ) {
        res.status(400).json({ error: '선물 받을 분의 성함과 유효한 이메일을 입력해 주세요.' });
        return;
      }

      const calculation = calculatePromotionDiscount(amount);
      const requestedDemoMode = Boolean(demoMode);
      const cleanRecipientType: 'self' | 'gift' = recipientType === 'gift' ? 'gift' : 'self';

      const paymentIntent = await createStripePaymentIntent({
        amountInDollars: calculation.chargeAmount,
        faceValue: calculation.faceValue,
        buyerEmail: String(buyerEmail).trim(),
        demoMode: requestedDemoMode,
        metadata: {
          recipientType: cleanRecipientType,
          discountRate: `${calculation.discountRate}%`,
          discountAmount: `$${calculation.discountAmount}`,
        },
      });

      await recordPendingGiftOrderDraft({
        paymentIntentId: paymentIntent.paymentIntentId,
        faceValue: calculation.faceValue,
        expectedChargeAmount: calculation.chargeAmount,
        discountRate: calculation.discountRate,
        discountAmount: calculation.discountAmount,
        promotionId: calculation.isPromoActive ? calculation.promotion.id : undefined,
        designId,
        buyerName: String(buyerName).trim(),
        buyerEmail: String(buyerEmail).trim(),
        buyerPhone: typeof buyerPhone === 'string' ? buyerPhone : undefined,
        recipientType: cleanRecipientType,
        recipientName: typeof recipientName === 'string' ? recipientName : undefined,
        recipientEmail: typeof recipientEmail === 'string' ? recipientEmail : undefined,
        recipientPhone: typeof recipientPhone === 'string' ? recipientPhone : undefined,
        message: sanitizeGiftMessage(message),
        scheduledDeliveryDate: sanitizeScheduledDate(scheduledDeliveryDate),
      });

      res.status(200).json({
        clientSecret: paymentIntent.clientSecret,
        paymentIntentId: paymentIntent.paymentIntentId,
        demoMode: Boolean(paymentIntent.demoMode),
        faceValue: calculation.faceValue,
        chargeAmount: calculation.chargeAmount,
        discountAmount: calculation.discountAmount,
        discountRate: calculation.discountRate,
        isPromoActive: calculation.isPromoActive,
      });
    } catch (error: unknown) {
      console.error('Error creating payment intent:', error);
      res.status(500).json({
        error: getErrorMessage(error, 'Stripe 결제 인텐트 생성에 실패했습니다.'),
      });
    }
    return;
  }

  // 2.5. POST /api/webhooks/stripe (원문 rawBody 서명 검증 + 멱등 백업 발급)
  if (route === '/api/webhooks/stripe' && method === 'POST') {
    const rawBody = req.rawBody;
    const signature = getHeaderString(req.headers['stripe-signature']);
    if (!rawBody || !Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      res.status(400).json({ error: 'Missing raw webhook request body.' });
      return;
    }

    const result = await handleStripeWebhookEvent(rawBody, signature);
    res.status(result.status).json(result.body);
    return;
  }

  // 3. GET /api/gift-cards/check
  if (route === '/api/gift-cards/check' && method === 'GET') {
    const queryPos = req.query?.pos;
    const isPosLookup =
      (Array.isArray(queryPos) ? queryPos[0] : queryPos) === '1' ||
      Boolean(getHeaderString(req.headers['x-staff-pin']));

    if (isPosLookup) {
      const auth = verifyStaffPin(req.headers);
      if (!auth.authorized) {
        if (auth.retryAfterSec) {
          res.set('Retry-After', String(auth.retryAfterSec));
        }
        res.status(auth.status || 401).json({
          error: auth.error || '직원 인증에 실패했습니다.',
        });
        return;
      }
    }

    const queryLang = req.query?.lang;
    const lang = (Array.isArray(queryLang) ? queryLang[0] : queryLang) === 'ko' ? 'ko' : 'en';

    const queryCode = req.query?.code;
    const rawCode = Array.isArray(queryCode)
      ? String(queryCode[0] || '')
      : typeof queryCode === 'string'
        ? queryCode
        : '';
    const code = normalizeGiftCardCode(rawCode);

    if (!code) {
      res.status(400).json({ error: '기프트 카드 코드를 입력해 주세요.' });
      return;
    }

    const envCheck = validateCodeEnvironmentMatch(code);
    if (!envCheck.allowed) {
      res.status(400).json({ error: envCheck.reason });
      return;
    }

    try {
      const { card, transactions } = await getGiftCardByCodeAsync(code);

      if (!card) {
        res.status(404).json({
          error: '일치하는 기프트 카드를 찾을 수 없습니다. 16자리 번호를 다시 확인해 주세요.',
        });
        return;
      }

      const safeCard = {
        code: card.code,
        initialBalance: card.initialBalance,
        currentBalance: card.currentBalance,
        currency: card.currency,
        status: card.status,
        designId: card.designId || 'signature-gold',
        recipientMaskedName: maskName(card.recipientName),
        senderMaskedName: maskName(card.buyerName),
        qrCodeDataUrl: card.qrCodeDataUrl,
        barcodeDataUrl: card.barcodeDataUrl || generateCode128DataUrl(card.code),
        deliveryStatus: card.deliveryStatus,
        scheduledDeliveryDate: card.scheduledDeliveryDate,
        createdAt: card.createdAt,
        expiresAt: null,
      };

      const safeTransactions = transactions.map((tx) => ({
        id: tx.id,
        transactionType: tx.transactionType,
        amount: tx.amount,
        balanceBefore: tx.balanceBefore,
        balanceAfter: tx.balanceAfter,
        location: tx.location,
        summary: localizeTxSummary(tx.staffNote || '', tx.transactionType, lang),
        createdAt: tx.createdAt,
      }));

      res.status(200).json({
        card: safeCard,
        transactions: safeTransactions,
        ...(isPosLookup
          ? {
              staffMeta: {
                message: card.message || null,
                recipientPhone: card.recipientPhone || null,
              },
            }
          : {}),
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: getErrorMessage(err, '잔액 조회 중 오류가 발생했습니다.'),
      });
    }
    return;
  }

  // 4. POST /api/gift-cards/issue
  if (route === '/api/gift-cards/issue' && method === 'POST') {
    try {
      const body = parseJsonBody(req.body);
      const {
        faceValue,
        designId,
        buyerName,
        buyerEmail,
        buyerPhone,
        recipientType,
        recipientName,
        recipientEmail,
        recipientPhone,
        message,
        scheduledDeliveryDate,
        stripePaymentIntentId,
      } = body;

      const amount = Number(faceValue);
      if (!isValidDollarCents(amount, 20, 2000)) {
        res.status(400).json({ error: '유효한 금액이 아닙니다 ($20 ~ $2,000).' });
        return;
      }

      if (!buyerName || !String(buyerName).trim() || !isValidEmail(buyerEmail)) {
        res.status(400).json({ error: '구매자 정보가 누락되었거나 이메일 형식이 올바르지 않습니다.' });
        return;
      }

      if (
        recipientType === 'gift' &&
        (!recipientName || !String(recipientName).trim() || !isValidEmail(recipientEmail))
      ) {
        res.status(400).json({ error: '선물 받을 분의 성함과 유효한 이메일을 입력해 주세요.' });
        return;
      }

      if (!stripePaymentIntentId) {
        res.status(400).json({
          error: 'Stripe 결제 식별자(stripePaymentIntentId)가 누락되었습니다. 결제를 먼저 완료해 주세요.',
        });
        return;
      }

      const { expectedChargeDollars, promotionId } = await resolveExpectedChargeForClientIssue(
        String(stripePaymentIntentId),
        amount
      );

      await verifySucceededPaymentIntent({
        paymentIntentId: stripePaymentIntentId,
        expectedChargeDollars,
        expectedFaceValue: amount,
      });

      const result = await fulfillVerifiedGiftCardFromClient({
        faceValue: amount,
        paidAmount: expectedChargeDollars,
        promotionId,
        designId,
        buyerName: String(buyerName).trim(),
        buyerEmail: String(buyerEmail).trim(),
        buyerPhone: typeof buyerPhone === 'string' ? buyerPhone : undefined,
        recipientType: recipientType === 'gift' ? 'gift' : 'self',
        recipientName: recipientName ? String(recipientName).trim() : undefined,
        recipientEmail: recipientEmail ? String(recipientEmail).trim() : undefined,
        recipientPhone: typeof recipientPhone === 'string' ? recipientPhone : undefined,
        message: typeof message === 'string' ? message : undefined,
        scheduledDeliveryDate:
          typeof scheduledDeliveryDate === 'string' ? scheduledDeliveryDate : undefined,
        stripePaymentIntentId: String(stripePaymentIntentId),
      });

      res.status(result.status).json(result.body);
    } catch (error: unknown) {
      console.error('Error issuing gift card:', error);
      res.status(400).json({
        error: getErrorMessage(error, '기프트 카드 발급 중 오류가 발생했습니다.'),
      });
    }
    return;
  }

  // 5. POST /api/gift-cards/redeem
  if (route === '/api/gift-cards/redeem' && method === 'POST') {
    try {
      const auth = verifyStaffPin(req.headers);
      if (!auth.authorized) {
        if (auth.retryAfterSec) {
          res.set('Retry-After', String(auth.retryAfterSec));
        }
        res.status(auth.status || 401).json({
          error: auth.error || '직원 인증에 실패했습니다.',
        });
        return;
      }

      const body = parseJsonBody(req.body);
      const { code, redeemAmount, location, staffName, staffNote } = body;

      if (!code) {
        res.status(400).json({ error: '카드 번호를 입력해 주세요.' });
        return;
      }

      if (!isAllowedLocation(location)) {
        res.status(400).json({
          error: '유효하지 않은 매장 지점입니다. (허용 지점: Manhattan, Norwood, Fort Lee)',
        });
        return;
      }

      const amount = Number(redeemAmount);
      if (!isValidDollarCents(amount, 0.01, 10000)) {
        res.status(400).json({
          error: '올바른 차감 금액을 입력해 주세요 (최소 $0.01, 소수점 둘째 자리까지).',
        });
        return;
      }

      const sanitizedStaffName = (staffName || '').trim() || 'Authorized Staff';

      const result = await redeemGiftCardAsync({
        code,
        redeemAmount: amount,
        location,
        staffName: sanitizedStaffName,
        staffNote,
      });

      if (!result.success) {
        res.status(400).json({
          error: result.message,
          remainingBalance: result.remainingBalance,
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: result.message,
        card: result.card
          ? {
              code: result.card.code,
              initialBalance: result.card.initialBalance,
              currentBalance: result.card.currentBalance,
              status: result.card.status,
              designId: result.card.designId || 'signature-gold',
              recipientMaskedName: maskName(result.card.recipientName),
              expiresAt: null,
            }
          : undefined,
        remainingBalance: result.remainingBalance,
      });
    } catch (error: unknown) {
      console.error('Error redeeming gift card:', error);
      res.status(500).json({
        error: getErrorMessage(error, '차감 처리 중 오류가 발생했습니다.'),
      });
    }
    return;
  }

  // 6. POST /api/gift-cards/resend
  if (route === '/api/gift-cards/resend' && method === 'POST') {
    try {
      const auth = verifyStaffPin(req.headers);
      if (!auth.authorized) {
        if (auth.retryAfterSec) {
          res.set('Retry-After', String(auth.retryAfterSec));
        }
        res.status(auth.status || 401).json({
          error: auth.error || '직원 인증에 실패했습니다.',
        });
        return;
      }

      const body = parseJsonBody(req.body);
      const code = normalizeGiftCardCode(body?.code || '');

      if (!code) {
        res.status(400).json({ error: '기프트 카드 코드를 입력해 주세요.' });
        return;
      }

      const contactCheck = validateResendContacts(
        typeof body?.recipientEmail === 'string' ? body.recipientEmail : undefined,
        typeof body?.recipientPhone === 'string' ? body.recipientPhone : undefined
      );
      if (!contactCheck.valid) {
        res.status(400).json({ error: contactCheck.error });
        return;
      }

      const { card } = await getGiftCardByCodeAsync(code);
      if (!card) {
        res.status(404).json({ error: '일치하는 기프트 카드를 찾을 수 없습니다.' });
        return;
      }

      let targetCard = card;
      if (contactCheck.recipientEmail || contactCheck.recipientPhone) {
        const updated = await updateGiftCardDeliveryAsync(code, {
          ...(contactCheck.recipientEmail ? { recipientEmail: contactCheck.recipientEmail } : {}),
          ...(contactCheck.recipientPhone ? { recipientPhone: contactCheck.recipientPhone } : {}),
        });
        if (updated) {
          targetCard = updated;
        }
      }

      const delivery = await dispatchGiftCardNotifications(targetCard, { forceImmediate: true });

      res.status(200).json({
        success: true,
        code: targetCard.code,
        delivery,
      });
    } catch (error: unknown) {
      console.error('Error resending gift card notifications:', error);
      res.status(500).json({
        error: getErrorMessage(error, '바우처 재발송 중 오류가 발생했습니다.'),
      });
    }
    return;
  }

  // 6.5. GET/POST /api/gift-cards/sales (Staff POS Gift Card Sales History)
  if (route === '/api/gift-cards/sales' && (method === 'GET' || method === 'POST')) {
    const auth = verifyStaffPin(req.headers);
    if (!auth.authorized) {
      if (auth.retryAfterSec) {
        res.set('Retry-After', String(auth.retryAfterSec));
      }
      res.status(auth.status || 401).json({
        error: auth.error || '직원 인증에 실패했습니다.',
      });
      return;
    }

    const queryPayload =
      method === 'POST'
        ? ((parseJsonBody(req.body) || {}) as Record<string, unknown>)
        : {
            datePreset: typeof req.query.datePreset === 'string' ? req.query.datePreset : undefined,
            dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
            dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
            sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : undefined,
            page: typeof req.query.page === 'string' ? req.query.page : undefined,
            pageSize: typeof req.query.pageSize === 'string' ? req.query.pageSize : undefined,
          };

    const result = await handleListGiftCardSales({
      datePreset: queryPayload.datePreset,
      dateFrom: queryPayload.dateFrom,
      dateTo: queryPayload.dateTo,
      status: queryPayload.status,
      search: method === 'POST' ? queryPayload.search : undefined,
      sortBy: queryPayload.sortBy,
      sortDir: queryPayload.sortDir,
      page: queryPayload.page,
      pageSize: queryPayload.pageSize,
    });
    res.status(result.status).json(result.body);
    return;
  }

  // 6.6. POST /api/gift-cards/refund (Staff POS Gift Card Refund)
  if (route === '/api/gift-cards/refund' && method === 'POST') {
    const auth = verifyStaffPin(req.headers);
    if (!auth.authorized) {
      if (auth.retryAfterSec) {
        res.set('Retry-After', String(auth.retryAfterSec));
      }
      res.status(auth.status || 401).json({
        error: auth.error || '직원 인증에 실패했습니다.',
      });
      return;
    }

    const payload = (parseJsonBody(req.body) || {}) as Record<string, unknown>;
    const result = await handleRefundGiftCard({
      code: payload.code,
      refundAmount: payload.refundAmount,
      staffName: payload.staffName,
      reason: payload.reason,
    });
    res.status(result.status).json(result.body);
    return;
  }

  // 7. Booking System Endpoints (/api/bookings/**)
  if (route === '/api/bookings/availability' && method === 'GET') {
    const result = await handleGetAvailability({
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : null,
      date: typeof req.query.date === 'string' ? req.query.date : null,
      durationMin: typeof req.query.durationMin === 'string' ? req.query.durationMin : null,
      requiredRooms: typeof req.query.requiredRooms === 'string' ? req.query.requiredRooms : null,
      serviceIds: typeof req.query.serviceIds === 'string' ? req.query.serviceIds : null,
    });
    res.status(result.status).json(result.body);
    return;
  }

  if (route === '/api/bookings/email-otp' && method === 'POST') {
    const body = parseJsonBody(req.body) as Record<string, unknown>;
    const result = await handleEmailOtp(body as { action?: string; email?: string; code?: string });
    res.status(result.status).json(result.body);
    return;
  }

  if (route === '/api/bookings/create-payment-intent' && method === 'POST') {
    const body = parseJsonBody(req.body) as Record<string, unknown>;
    const result = await handleCreateBookingPaymentIntent(body);
    res.status(result.status).json(result.body);
    return;
  }

  if (route === '/api/bookings/confirm' && method === 'POST') {
    const body = parseJsonBody(req.body) as Record<string, unknown>;
    const fwd = getHeaderString(req.headers['x-forwarded-for']);
    const clientIp = (fwd.split(',')[0] || getHeaderString(req.headers['x-real-ip']) || 'local').trim();
    const result = await handleConfirmBooking(body, clientIp);
    res.status(result.status).json(result.body);
    return;
  }

  if (route === '/api/bookings/lookup' && method === 'GET') {
    const result = await handleLookupBooking({
      code: typeof req.query.code === 'string' ? req.query.code : null,
      email: typeof req.query.email === 'string' ? req.query.email : null,
    });
    res.status(result.status).json(result.body);
    return;
  }

  if (route === '/api/bookings/cancel' && method === 'POST') {
    const body = parseJsonBody(req.body) as Record<string, unknown>;
    const result = await handleCancelBookingCustomer(
      body as { code?: string; email?: string; reason?: string }
    );
    res.status(result.status).json(result.body);
    return;
  }

  if (route === '/api/bookings/admin') {
    const auth = verifyStaffPin(req.headers);
    if (!auth.authorized) {
      if (auth.retryAfterSec) {
        res.set('Retry-After', String(auth.retryAfterSec));
      }
      res.status(auth.status || 401).json({
        error: auth.error || '직원 인증에 실패했습니다.',
      });
      return;
    }

    const body = (parseJsonBody(req.body) || {}) as Record<string, unknown>;
    const result = await handleAdminBookings({
      method: method as 'GET' | 'POST' | 'PATCH' | 'DELETE',
      dateKey: typeof req.query.date === 'string' ? req.query.date : null,
      startDateKey: typeof req.query.startDate === 'string' ? req.query.startDate : null,
      endDateKey: typeof req.query.endDate === 'string' ? req.query.endDate : null,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : null,
      body,
    });
    res.status(result.status).json(result.body);
    return;
  }

  res.status(404).json({ error: 'Not Found' });
});

export const scheduledGiftCardDelivery = onSchedule(
  {
    schedule: '0 8 * * *',
    timeZone: 'America/New_York',
    region: 'us-central1',
    timeoutSeconds: 300,
  },
  async () => {
    const summary = await runScheduledGiftCardDelivery();
    console.log('[scheduledGiftCardDelivery] Completed:', JSON.stringify(summary));
  }
);
