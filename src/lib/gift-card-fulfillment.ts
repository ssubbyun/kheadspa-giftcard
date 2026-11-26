import Stripe from 'stripe';
import { GiftCard, GiftCardDesignId } from '@/types/gift-card';
import {
  getAppEnv,
  getErrorMessage,
  isValidDollarCents,
  isValidEmail,
  normalizeUsPhone,
} from './barcode';
import {
  calculatePromotionDiscount,
  claimNotificationRetryLockAsync,
  claimScheduledDeliveryCardAsync,
  getDueScheduledGiftCardsAsync,
  getGiftCardByPaymentIntentIdAsync,
  getPendingGiftOrderAsync,
  getTodayEstDateString,
  issueGiftCardIdempotent,
  savePendingGiftOrderAsync,
  updateGiftCardDeliveryAsync,
} from './storage';
import {
  dispatchGiftCardNotifications,
  NotificationDispatchSummary,
} from './notifications';
import { verifyStripeWebhookEvent } from './stripe';

const MAX_MESSAGE_LENGTH = 2000;
const MAX_EMAIL_RETRIES = 3;
const MAX_SCHEDULED_RETRIES = 3;

export interface CreateIntentDraftInput {
  paymentIntentId: string;
  faceValue: number;
  expectedChargeAmount: number;
  discountRate: number;
  discountAmount: number;
  promotionId?: string;
  designId?: GiftCardDesignId;
  buyerName: string;
  buyerEmail: string;
  buyerPhone?: string;
  recipientType: 'self' | 'gift';
  recipientName?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  message?: string;
  scheduledDeliveryDate?: string;
}

export function sanitizeGiftMessage(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_MESSAGE_LENGTH);
}

export function sanitizeScheduledDate(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined;
}

export async function recordPendingGiftOrderDraft(input: CreateIntentDraftInput): Promise<void> {
  const recipientType: 'self' | 'gift' = input.recipientType === 'gift' ? 'gift' : 'self';
  const buyerName = input.buyerName.trim();
  const buyerEmail = input.buyerEmail.trim();
  const buyerPhone = normalizeUsPhone(input.buyerPhone);
  const recipientName =
    recipientType === 'gift' ? (input.recipientName || '').trim() || buyerName : buyerName;
  const recipientEmail =
    recipientType === 'gift' ? (input.recipientEmail || '').trim() || buyerEmail : buyerEmail;
  const recipientPhone =
    recipientType === 'gift' ? normalizeUsPhone(input.recipientPhone) : buyerPhone;

  await savePendingGiftOrderAsync({
    paymentIntentId: input.paymentIntentId,
    appEnv: getAppEnv(),
    faceValue: input.faceValue,
    expectedChargeAmount: input.expectedChargeAmount,
    expectedChargeCents: Math.round(input.expectedChargeAmount * 100),
    discountRate: input.discountRate,
    discountAmount: input.discountAmount,
    promotionId: input.promotionId,
    designId: input.designId || 'signature-gold',
    buyerName,
    buyerEmail,
    buyerPhone,
    recipientType,
    recipientName,
    recipientEmail,
    recipientPhone,
    message: sanitizeGiftMessage(input.message),
    scheduledDeliveryDate: sanitizeScheduledDate(input.scheduledDeliveryDate),
  });
}

export interface ClientIssueInput {
  faceValue: number;
  paidAmount: number;
  promotionId?: string;
  designId?: GiftCardDesignId;
  buyerName: string;
  buyerEmail: string;
  buyerPhone?: string;
  recipientType: 'self' | 'gift';
  recipientName?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  message?: string;
  scheduledDeliveryDate?: string;
  stripePaymentIntentId: string;
}

export interface ClientIssueResult {
  status: number;
  body: Record<string, unknown>;
}

export function formatClientGiftCardPayload(
  giftCard: GiftCard,
  delivery?: NotificationDispatchSummary | null
) {
  return {
    code: giftCard.code,
    initialBalance: giftCard.initialBalance,
    currentBalance: giftCard.currentBalance,
    paidAmount: giftCard.paidAmount,
    currency: giftCard.currency,
    status: giftCard.status,
    designId: giftCard.designId || 'signature-gold',
    recipientName: giftCard.recipientName,
    ...(giftCard.message ? { message: giftCard.message } : {}),
    qrCodeDataUrl: giftCard.qrCodeDataUrl,
    barcodeDataUrl: giftCard.barcodeDataUrl,
    scheduledDeliveryDate: giftCard.scheduledDeliveryDate,
    deliveryStatus: delivery?.deliveryStatus || giftCard.deliveryStatus,
    createdAt: giftCard.createdAt,
    expiresAt: null,
  };
}

/**
 * 클라이언트 POST /api/gift-cards/issue 경로에서 이미 Stripe 검증을 통과한 주문을 멱등 발급합니다.
 * Webhook이 먼저 발급한 경우에도 요청 주문 정보(이메일/액면가)가 일치하면 200으로 기존 카드를 반환하고
 * 중복 메일을 발송하지 않습니다.
 */
export async function fulfillVerifiedGiftCardFromClient(
  input: ClientIssueInput
): Promise<ClientIssueResult> {
  const buyerEmailClean = input.buyerEmail.trim();
  const recipientType: 'self' | 'gift' = input.recipientType === 'gift' ? 'gift' : 'self';

  const { card: giftCard, created } = await issueGiftCardIdempotent({
    faceValue: input.faceValue,
    paidAmount: input.paidAmount,
    promotionId: input.promotionId,
    designId: input.designId,
    buyerName: input.buyerName.trim(),
    buyerEmail: buyerEmailClean,
    buyerPhone: normalizeUsPhone(input.buyerPhone),
    recipientType,
    recipientName: input.recipientName ? input.recipientName.trim() : undefined,
    recipientEmail: input.recipientEmail ? input.recipientEmail.trim() : undefined,
    recipientPhone: normalizeUsPhone(input.recipientPhone),
    message: sanitizeGiftMessage(input.message),
    scheduledDeliveryDate: sanitizeScheduledDate(input.scheduledDeliveryDate),
    stripePaymentIntentId: input.stripePaymentIntentId,
    issuedVia: 'client',
  });

  if (!created) {
    const emailMatches =
      (giftCard.buyerEmail || '').trim().toLowerCase() === buyerEmailClean.toLowerCase();
    const faceValueMatches =
      Math.round(giftCard.initialBalance * 100) === Math.round(input.faceValue * 100);

    if (!emailMatches || !faceValueMatches) {
      return {
        status: 403,
        body: {
          error: '이미 다른 주문으로 처리된 결제건(PaymentIntent)입니다.',
        },
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        idempotent: true,
        giftCard: formatClientGiftCardPayload(giftCard, null),
        delivery: null,
        message: '기프트 카드가 성공적으로 발급되었습니다. (유효기간: 무제한)',
      },
    };
  }

  let delivery: NotificationDispatchSummary | null = null;
  try {
    delivery = await dispatchGiftCardNotifications(giftCard);
  } catch (dispatchErr) {
    console.error('[GiftCard Client Issue] Non-fatal notification dispatch error:', dispatchErr);
  }

  return {
    status: 200,
    body: {
      success: true,
      idempotent: false,
      giftCard: formatClientGiftCardPayload(giftCard, delivery),
      delivery,
      message: '기프트 카드가 성공적으로 발급되었습니다. (유효기간: 무제한)',
    },
  };
}

/**
 * 프로모션 경계 시각(11/30 23:59 -> 12/01 00:01)에도 결제 생성 시점의 초안 금액을 일관되게 적용하기 위해
 * pending_gift_orders 초안이 존재하고 액면가가 일치하면 초안의 expectedChargeAmount를 우선 사용합니다.
 */
export async function resolveExpectedChargeForClientIssue(
  paymentIntentId: string,
  faceValue: number
): Promise<{ expectedChargeDollars: number; promotionId?: string }> {
  try {
    const draft = await getPendingGiftOrderAsync(paymentIntentId);
    if (draft && Math.round(draft.faceValue * 100) === Math.round(faceValue * 100)) {
      return {
        expectedChargeDollars: draft.expectedChargeAmount,
        promotionId: draft.promotionId,
      };
    }
  } catch (err) {
    console.warn(
      '[GiftCard Client Issue] Draft lookup skipped:',
      getErrorMessage(err, 'draft lookup error')
    );
  }

  const calc = calculatePromotionDiscount(faceValue);
  return {
    expectedChargeDollars: calc.chargeAmount,
    promotionId: calc.isPromoActive ? calc.promotion.id : undefined,
  };
}

export interface StripeWebhookResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Stripe Webhook(POST /api/webhooks/stripe) 처리기:
 * 1. rawBody 서명 및 livemode/APP_ENV 교차 오염 검증
 * 2. payment_intent.succeeded + gift_card 필터링
 * 3. pending_gift_orders/{pi} 조회 및 금액/환경 교차 검증
 * 4. processed_payment_intents/{pi} 공유 멱등 발급 (클라이언트와 동시 도착해도 1회만 발급)
 * 5. Resend 5xx/네트워크 실패 시 HTTP 500 반환해 Stripe 재시도로 메일 1회 자동 복구 (4xx는 200)
 */
export async function handleStripeWebhookEvent(
  rawBody: Buffer | string,
  signatureHeader: string
): Promise<StripeWebhookResult> {
  let event: Stripe.Event;
  try {
    event = verifyStripeWebhookEvent(rawBody, signatureHeader);
  } catch (err: unknown) {
    const safeMsg = getErrorMessage(err, 'Invalid Stripe webhook signature.');
    console.warn('[Stripe Webhook] Signature or environment verification failed:', safeMsg);
    return {
      status: 400,
      body: { error: safeMsg },
    };
  }

  if (event.type !== 'payment_intent.succeeded') {
    return {
      status: 200,
      body: {
        received: true,
        action: 'ignored_event_type',
        eventType: event.type,
      },
    };
  }

  const pi = event.data.object as Stripe.PaymentIntent;
  const paymentIntentId = (pi?.id || '').trim();
  if (!paymentIntentId) {
    return {
      status: 400,
      body: { error: 'Missing PaymentIntent ID in webhook event.' },
    };
  }

  try {
    const draft = await getPendingGiftOrderAsync(paymentIntentId);
    const isGiftOrder = pi.metadata?.orderType === 'gift_card' || Boolean(draft);

    if (!isGiftOrder) {
      return {
        status: 200,
        body: {
          received: true,
          action: 'ignored_non_gift_card',
          paymentIntentId,
        },
      };
    }

    if (!draft) {
      const existingCard = await getGiftCardByPaymentIntentIdAsync(paymentIntentId);
      if (existingCard) {
        return {
          status: 200,
          body: {
            received: true,
            action: 'already_processed',
            code: existingCard.code,
            deliveryStatus: existingCard.deliveryStatus,
          },
        };
      }

      console.warn(
        '[Stripe Webhook] Missing pending_gift_orders draft for paymentIntentId:',
        paymentIntentId,
        'eventId:',
        event.id
      );
      return {
        status: 200,
        body: {
          received: true,
          action: 'missing_draft',
          paymentIntentId,
        },
      };
    }

    // 환경 교차 검증
    const currentEnv = getAppEnv();
    if (draft.appEnv && draft.appEnv !== currentEnv) {
      console.warn(
        '[Stripe Webhook] Draft appEnv mismatch:',
        draft.appEnv,
        'vs',
        currentEnv,
        'pi:',
        paymentIntentId
      );
      return {
        status: 400,
        body: { error: 'Draft environment does not match server environment.' },
      };
    }

    // 금액·필드 위변조 교차 검증
    if (!isValidDollarCents(draft.faceValue, 20, 2000) || !isValidEmail(draft.buyerEmail)) {
      console.warn('[Stripe Webhook] Invalid draft payload for pi:', paymentIntentId);
      return {
        status: 400,
        body: { error: 'Invalid pending gift order draft.' },
      };
    }

    const expectedChargeCents =
      typeof draft.expectedChargeCents === 'number' && Number.isFinite(draft.expectedChargeCents)
        ? draft.expectedChargeCents
        : Math.round(draft.expectedChargeAmount * 100);
    const amountReceived =
      typeof pi.amount_received === 'number' && pi.amount_received > 0
        ? pi.amount_received
        : pi.amount;

    if (pi.status !== 'succeeded' || amountReceived < expectedChargeCents || pi.amount !== expectedChargeCents) {
      console.error(
        '[Stripe Webhook] Payment amount mismatch for pi:',
        paymentIntentId,
        'expectedCents:',
        expectedChargeCents,
        'received:',
        amountReceived
      );
      return {
        status: 400,
        body: { error: 'PaymentIntent amount does not match pending gift order.' },
      };
    }

    const { card, created } = await issueGiftCardIdempotent({
      faceValue: draft.faceValue,
      paidAmount: draft.expectedChargeAmount,
      promotionId: draft.promotionId,
      designId: draft.designId || 'signature-gold',
      buyerName: draft.buyerName,
      buyerEmail: draft.buyerEmail,
      buyerPhone: draft.buyerPhone,
      recipientType: draft.recipientType,
      recipientName: draft.recipientName,
      recipientEmail: draft.recipientEmail,
      recipientPhone: draft.recipientPhone,
      message: draft.message,
      scheduledDeliveryDate: draft.scheduledDeliveryDate,
      stripePaymentIntentId: paymentIntentId,
      issuedVia: 'webhook',
    });

    if (created) {
      const delivery = await dispatchGiftCardNotifications(card);
      if (delivery.deliveryStatus === 'FAILED' && delivery.email.retryable) {
        return {
          status: 500,
          body: {
            received: false,
            action: 'notification_retry_requested',
            code: card.code,
            deliveryStatus: delivery.deliveryStatus,
          },
        };
      }

      return {
        status: 200,
        body: {
          received: true,
          action: 'issued',
          code: card.code,
          issuedVia: 'webhook',
          deliveryStatus: delivery.deliveryStatus,
        },
      };
    }

    // 이미 발급된 카드 (클라이언트 선착 또는 Stripe 재시도)
    if (
      card.deliveryStatus === 'FAILED' &&
      !card.emailSentAt &&
      (card.emailRetryCount ?? 0) < MAX_EMAIL_RETRIES
    ) {
      const claim = await claimNotificationRetryLockAsync(card.code, MAX_EMAIL_RETRIES);
      if (claim.acquired && claim.card) {
        const retryDelivery = await dispatchGiftCardNotifications(claim.card, {
          emailOnlyRetry: true,
        });
        if (retryDelivery.deliveryStatus === 'FAILED' && retryDelivery.email.retryable) {
          return {
            status: 500,
            body: {
              received: false,
              action: 'notification_retry_failed',
              code: card.code,
              deliveryStatus: retryDelivery.deliveryStatus,
            },
          };
        }
        return {
          status: 200,
          body: {
            received: true,
            action: 'notification_retried',
            code: card.code,
            deliveryStatus: retryDelivery.deliveryStatus,
          },
        };
      }
    }

    return {
      status: 200,
      body: {
        received: true,
        action: 'already_processed',
        code: card.code,
        deliveryStatus: card.deliveryStatus,
      },
    };
  } catch (err: unknown) {
    console.error(
      '[Stripe Webhook] Transient processing error for event:',
      event.id,
      'pi:',
      paymentIntentId,
      getErrorMessage(err, 'Unknown webhook error')
    );
    return {
      status: 500,
      body: {
        received: false,
        error: 'Internal webhook processing error.',
      },
    };
  }
}

export interface ScheduledDeliveryRunSummary {
  todayEst: string;
  scanned: number;
  claimed: number;
  sent: number;
  requeuedForRetry: number;
  failedPermanent: number;
  skippedLocked: number;
}

/**
 * 예약 발송 크론(scheduledGiftCardDelivery) 실행기:
 * 1. 도래한 PENDING_SCHEDULED 및 락 만료된 SENDING 카드 조회
 * 2. 카드별 원자적 선점 락(SENDING, 30분 만료, scheduledRetryCount++)으로 중복 발송 차단
 * 3. 실패 시 재시도 가능(attempt < 3 & retryable)이면 PENDING_SCHEDULED로 복귀해 자동 재시도,
 *    한도 초과 또는 영구 오류(4xx)는 FAILED로 확정
 */
export async function runScheduledGiftCardDelivery(opts?: {
  todayEst?: string;
  concurrency?: number;
  maxRetries?: number;
}): Promise<ScheduledDeliveryRunSummary> {
  const todayEst = opts?.todayEst || getTodayEstDateString();
  const maxRetries = opts?.maxRetries ?? MAX_SCHEDULED_RETRIES;
  const concurrency = Math.max(1, Math.min(8, opts?.concurrency ?? 4));

  const dueCards = await getDueScheduledGiftCardsAsync(todayEst, maxRetries);
  const summary: ScheduledDeliveryRunSummary = {
    todayEst,
    scanned: dueCards.length,
    claimed: 0,
    sent: 0,
    requeuedForRetry: 0,
    failedPermanent: 0,
    skippedLocked: 0,
  };

  let cursor = 0;

  async function worker() {
    while (cursor < dueCards.length) {
      const idx = cursor++;
      const candidate = dueCards[idx];
      if (!candidate?.code) continue;

      const claim = await claimScheduledDeliveryCardAsync(candidate.code, todayEst, maxRetries);
      if (!claim.acquired || !claim.card) {
        summary.skippedLocked += 1;
        continue;
      }

      summary.claimed += 1;
      const attempt = claim.attempt ?? 1;

      try {
        const result = await dispatchGiftCardNotifications(claim.card, { forceImmediate: true });

        if (result.deliveryStatus === 'FAILED') {
          const canRetry = attempt < maxRetries && result.email.retryable !== false;
          if (canRetry) {
            await updateGiftCardDeliveryAsync(claim.card.code, {
              deliveryStatus: 'PENDING_SCHEDULED',
              scheduledLockUntil: null,
            });
            summary.requeuedForRetry += 1;
          } else {
            await updateGiftCardDeliveryAsync(claim.card.code, {
              deliveryStatus: 'FAILED',
              scheduledLockUntil: null,
            });
            summary.failedPermanent += 1;
          }
        } else {
          summary.sent += 1;
        }
      } catch (err: unknown) {
        const safeErr = getErrorMessage(err, 'Scheduled delivery dispatch error').slice(0, 300);
        console.error(`[Scheduled Delivery] Error for ${claim.card.code} (attempt ${attempt}):`, safeErr);
        const canRetry = attempt < maxRetries;
        await updateGiftCardDeliveryAsync(claim.card.code, {
          deliveryStatus: canRetry ? 'PENDING_SCHEDULED' : 'FAILED',
          scheduledLockUntil: null,
          lastEmailError: safeErr,
        });
        if (canRetry) {
          summary.requeuedForRetry += 1;
        } else {
          summary.failedPermanent += 1;
        }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, dueCards.length)) }, () => worker()));
  return summary;
}
