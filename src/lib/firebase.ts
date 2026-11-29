import { initializeApp, getApps, getApp, cert, App } from 'firebase-admin/app';
import {
  getFirestore,
  FieldValue,
  Firestore,
  Transaction,
  QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { GiftCard, GiftCardIssuedVia, GiftCardTransaction, PendingGiftOrder } from '@/types/gift-card';
import { getErrorMessage, isValidDollarCents } from './barcode';

// Firebase Admin 모듈러 초기화
function initFirebase(): Firestore | null {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY;

  const hasExplicitCert = Boolean(projectId && clientEmail && privateKey);
  const isCloudRuntime = Boolean(
    process.env.FUNCTION_TARGET || process.env.K_SERVICE || process.env.FIREBASE_CONFIG
  );

  if (!hasExplicitCert && !isCloudRuntime) {
    return null;
  }

  if (getApps().length > 0) {
    return getFirestore(getApp());
  }

  let app: App;
  if (hasExplicitCert && privateKey) {
    privateKey = privateKey.replace(/\\n/g, '\n');
    app = initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
  } else {
    // Cloud Functions / Cloud Run 런타임에서는 Application Default Credentials 사용
    app = initializeApp();
  }

  const firestore = getFirestore(app);
  firestore.settings({ ignoreUndefinedProperties: true });
  return firestore;
}

export const db: Firestore | null = initFirebase();

export function isFirebaseConfigured(): boolean {
  return Boolean(db);
}

// 1. 기프트 카드 원자적 발급 (동일 Stripe PaymentIntent 중복 발급 원천 차단)
export async function issueGiftCardInFirebase(
  card: GiftCard,
  initialTx: GiftCardTransaction
): Promise<GiftCard> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  if (!card.stripePaymentIntentId) {
    throw new Error('유효한 Stripe PaymentIntent ID가 누락되었습니다.');
  }

  const cardRef = db.collection('gift_cards').doc(card.code);
  const txRef = db.collection('gift_card_transactions').doc(initialTx.id);
  const piLockRef = db.collection('processed_payment_intents').doc(card.stripePaymentIntentId);

  await db.runTransaction(async (t: Transaction) => {
    const piDoc = await t.get(piLockRef);
    if (piDoc.exists) {
      throw new Error('이미 처리되어 카드가 발급된 결제건(PaymentIntent)입니다.');
    }

    const existingCard = await t.get(cardRef);
    if (existingCard.exists) {
      throw new Error('동일한 기프트 카드 코드가 이미 존재합니다. 다시 시도해 주세요.');
    }

    t.set(piLockRef, {
      paymentIntentId: card.stripePaymentIntentId,
      giftCardCode: card.code,
      giftCardId: card.id,
      issuedVia: card.issuedVia || 'client',
      createdAt: FieldValue.serverTimestamp(),
    });

    t.set(cardRef, {
      ...card,
      updatedAt: FieldValue.serverTimestamp(),
    });

    t.set(txRef, {
      ...initialTx,
      createdAtServer: FieldValue.serverTimestamp(),
    });
  });

  return card;
}

const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ISSUED_ORDER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NOTIFICATION_LOCK_MS = 30 * 1000;
const SCHEDULED_LOCK_MS = 30 * 60 * 1000;

// 1-B. 사전 주문 초안(pending_gift_orders/{paymentIntentId}) 저장
export async function savePendingGiftOrderInFirebase(
  order: PendingGiftOrder
): Promise<PendingGiftOrder> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  const orderRef = db.collection('pending_gift_orders').doc(order.paymentIntentId);
  const expireAtDate = new Date(Date.now() + DRAFT_TTL_MS);

  await orderRef.set({
    ...order,
    expireAt: expireAtDate,
    updatedAtServer: FieldValue.serverTimestamp(),
  });

  return { ...order, expireAt: expireAtDate };
}

// 1-C. 사전 주문 초안 조회 (문서 ID 직접 조회 — 복합 인덱스 불필요)
export async function getPendingGiftOrderFromFirebase(
  paymentIntentId: string
): Promise<PendingGiftOrder | null> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }
  const cleanId = (paymentIntentId || '').trim();
  if (!cleanId) return null;

  const snap = await db.collection('pending_gift_orders').doc(cleanId).get();
  if (!snap.exists) return null;
  return snap.data() as PendingGiftOrder;
}

// 1-C2. processed_payment_intents/{pi} 문서 ID 직접 조회
export async function getProcessedPaymentIntentCodeFromFirebase(
  paymentIntentId: string
): Promise<string | null> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }
  const cleanId = (paymentIntentId || '').trim();
  if (!cleanId) return null;

  const snap = await db.collection('processed_payment_intents').doc(cleanId).get();
  if (!snap.exists) return null;
  const data = snap.data() as { giftCardCode?: string } | undefined;
  return data?.giftCardCode || null;
}

// 1-D. 클라이언트/Webhook 공유 원자적 멱등 발급 트랜잭션
// processed_payment_intents/{pi}가 이미 존재하면 신규 발급 없이 기존 카드를 반환합니다.
export async function issueGiftCardIdempotentInFirebase(
  card: GiftCard,
  initialTx: GiftCardTransaction
): Promise<{ card: GiftCard; created: boolean }> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  if (!card.stripePaymentIntentId) {
    throw new Error('유효한 Stripe PaymentIntent ID가 누락되었습니다.');
  }

  const cardRef = db.collection('gift_cards').doc(card.code);
  const txRef = db.collection('gift_card_transactions').doc(initialTx.id);
  const piLockRef = db.collection('processed_payment_intents').doc(card.stripePaymentIntentId);
  const draftRef = db.collection('pending_gift_orders').doc(card.stripePaymentIntentId);

  return await db.runTransaction(async (t: Transaction) => {
    const piDoc = await t.get(piLockRef);
    if (piDoc.exists) {
      const piData = piDoc.data() as { giftCardCode?: string } | undefined;
      const existingCode = piData?.giftCardCode;
      if (!existingCode) {
        throw new Error('이미 처리된 결제건이나 기프트 카드 코드를 확인할 수 없습니다.');
      }
      const existingCardSnap = await t.get(db!.collection('gift_cards').doc(existingCode));
      if (!existingCardSnap.exists) {
        throw new Error('이미 처리된 결제건의 기프트 카드 문서를 찾을 수 없습니다.');
      }
      return { card: existingCardSnap.data() as GiftCard, created: false };
    }

    const existingCard = await t.get(cardRef);
    if (existingCard.exists) {
      throw new Error('동일한 기프트 카드 코드가 이미 존재합니다. 다시 시도해 주세요.');
    }

    const draftSnap = await t.get(draftRef);
    const issuedVia: GiftCardIssuedVia = card.issuedVia || 'client';

    t.set(piLockRef, {
      paymentIntentId: card.stripePaymentIntentId,
      giftCardCode: card.code,
      giftCardId: card.id,
      issuedVia,
      createdAt: FieldValue.serverTimestamp(),
    });

    t.set(cardRef, {
      ...card,
      issuedVia,
      updatedAt: FieldValue.serverTimestamp(),
    });

    t.set(txRef, {
      ...initialTx,
      createdAtServer: FieldValue.serverTimestamp(),
    });

    if (draftSnap.exists) {
      t.update(draftRef, {
        status: 'ISSUED',
        giftCardCode: card.code,
        issuedVia,
        buyerPhone: FieldValue.delete(),
        recipientPhone: FieldValue.delete(),
        message: FieldValue.delete(),
        updatedAt: new Date().toISOString(),
        expireAt: new Date(Date.now() + ISSUED_ORDER_TTL_MS),
        updatedAtServer: FieldValue.serverTimestamp(),
      });
    }

    return { card, created: true };
  });
}

// 1-E. 메일 5xx 실패 후 Webhook 재시도 시 알림 중복 발송 방지 트랜잭션 선점 락
export async function claimNotificationRetryLockInFirebase(
  code: string,
  maxRetries = 3
): Promise<{ acquired: boolean; card?: GiftCard }> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }
  const cardRef = db.collection('gift_cards').doc(code.trim().toUpperCase());

  return await db.runTransaction(async (t: Transaction) => {
    const snap = await t.get(cardRef);
    if (!snap.exists) return { acquired: false };

    const card = snap.data() as GiftCard;
    const nowMs = Date.now();
    const retryCount = typeof card.emailRetryCount === 'number' ? card.emailRetryCount : 0;
    const lockUntilMs = card.notificationLockUntil
      ? new Date(card.notificationLockUntil).getTime()
      : 0;
    const lockActive = Number.isFinite(lockUntilMs) && lockUntilMs > nowMs;

    if (
      card.emailSentAt ||
      card.deliveryStatus !== 'FAILED' ||
      retryCount >= maxRetries ||
      lockActive
    ) {
      return { acquired: false, card };
    }

    const nextLockUntil = new Date(nowMs + NOTIFICATION_LOCK_MS).toISOString();
    const nextRetryCount = retryCount + 1;

    t.update(cardRef, {
      deliveryStatus: 'DISPATCHING',
      notificationLockUntil: nextLockUntil,
      emailRetryCount: nextRetryCount,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      acquired: true,
      card: {
        ...card,
        deliveryStatus: 'DISPATCHING',
        notificationLockUntil: nextLockUntil,
        emailRetryCount: nextRetryCount,
      },
    };
  });
}

// 2. 기프트 카드 조회 (무제한 유효기간 정규화 및 잔액 상태 반영)
export async function getGiftCardFromFirebase(code: string): Promise<GiftCard | null> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  const docRef = db.collection('gift_cards').doc(code.toUpperCase());
  const snap = await docRef.get();
  if (!snap.exists) return null;

  const card = snap.data() as GiftCard;
  const firestoreUpdates: Record<string, unknown> = {};

  if (card.expiresAt !== null) {
    card.expiresAt = null;
    firestoreUpdates.expiresAt = null;
  }

  if (card.status === 'EXPIRED' && card.currentBalance > 0) {
    card.status = 'ACTIVE';
    firestoreUpdates.status = 'ACTIVE';
  } else if (card.status === 'ACTIVE' && card.currentBalance <= 0) {
    card.status = 'EXHAUSTED';
    firestoreUpdates.status = 'EXHAUSTED';
  }

  if (Object.keys(firestoreUpdates).length > 0) {
    await docRef.update({
      ...firestoreUpdates,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  return card;
}

// 3. 특정 카드의 트랜잭션 내역 조회
export async function getTransactionsFromFirebase(cardId: string): Promise<GiftCardTransaction[]> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  const snap = await db
    .collection('gift_card_transactions')
    .where('giftCardId', '==', cardId)
    .get();

  return snap.docs
    .map((doc: QueryDocumentSnapshot) => doc.data() as GiftCardTransaction)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// 4. 원자적 차감 트랜잭션 (무제한 유효기간 정책 반영 및 에러 시 로컬 Fallback 없이 즉시 반환)
export async function redeemInFirebase(params: {
  code: string;
  redeemAmount: number;
  location: 'Manhattan' | 'Norwood' | 'Fort Lee';
  staffName: string;
  staffNote?: string;
}): Promise<{ success: boolean; message: string; card?: GiftCard; remainingBalance?: number }> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  if (!isValidDollarCents(params.redeemAmount, 0.01, 10000)) {
    return {
      success: false,
      message: '올바른 차감 금액을 입력해 주세요 (최소 $0.01, 소수점 둘째 자리까지).',
    };
  }

  const cardRef = db.collection('gift_cards').doc(params.code.toUpperCase());
  const txRef = db.collection('gift_card_transactions').doc(`tx-${Date.now()}`);

  try {
    const result = await db.runTransaction(async (t: Transaction) => {
      const doc = await t.get(cardRef);
      if (!doc.exists) {
        throw new Error('기프트 카드를 찾을 수 없습니다.');
      }

      const card = doc.data() as GiftCard;
      const now = new Date();
      const cardUpdates: Record<string, unknown> = {};

      if (card.expiresAt !== null) {
        card.expiresAt = null;
        cardUpdates.expiresAt = null;
      }

      if (card.status === 'EXPIRED' && card.currentBalance > 0) {
        card.status = 'ACTIVE';
      }

      if (card.status !== 'ACTIVE' || card.currentBalance <= 0) {
        throw new Error('잔액이 소진되었거나 비활성 상태인 카드입니다.');
      }

      if (params.redeemAmount > card.currentBalance) {
        throw new Error(`잔액이 부족합니다. (현재 잔액: $${card.currentBalance.toFixed(2)})`);
      }

      const balanceBefore = card.currentBalance;
      const balanceAfter = Math.round((balanceBefore - params.redeemAmount) * 100) / 100;

      card.currentBalance = balanceAfter;
      if (balanceAfter <= 0) {
        card.status = 'EXHAUSTED';
      }

      const newTx: GiftCardTransaction = {
        id: txRef.id,
        giftCardId: card.id,
        transactionType: 'REDEEM',
        amount: -params.redeemAmount,
        balanceBefore,
        balanceAfter,
        location: params.location,
        staffName: params.staffName,
        staffNote: params.staffNote || '현장 시술 차감',
        createdAt: now.toISOString(),
      };

      t.update(cardRef, {
        ...cardUpdates,
        currentBalance: balanceAfter,
        status: card.status,
        updatedAt: FieldValue.serverTimestamp(),
      });

      t.set(txRef, newTx);

      return { card, remainingBalance: balanceAfter };
    });

    return {
      success: true,
      message: `성공적으로 $${params.redeemAmount.toFixed(2)} 차감되었습니다.`,
      card: result.card,
      remainingBalance: result.remainingBalance,
    };
  } catch (err: unknown) {
    return {
      success: false,
      message: getErrorMessage(err, '차감 처리 중 오류가 발생했습니다.'),
    };
  }
}

// 4-B. 원자적 환불 트랜잭션 (잔액 0 처리, 상태 CANCELLED 전환 및 REFUND 트랜잭션 기록)
export async function refundInFirebase(params: {
  code: string;
  refundAmount: number;
  staffName: string;
  reason?: string;
  stripeRefundId?: string;
}): Promise<{
  success: boolean;
  message: string;
  card?: GiftCard;
  refundedAmount?: number;
  cancelledBalance?: number;
}> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  if (!isValidDollarCents(params.refundAmount, 0.01, 10000)) {
    return {
      success: false,
      message: '올바른 환불 금액을 입력해 주세요 (최소 $0.01, 소수점 둘째 자리까지).',
    };
  }

  const cardRef = db.collection('gift_cards').doc(params.code.toUpperCase());
  const txRef = db.collection('gift_card_transactions').doc(`tx-ref-${Date.now()}`);

  try {
    const result = await db.runTransaction(async (t: Transaction) => {
      const doc = await t.get(cardRef);
      if (!doc.exists) {
        throw new Error('기프트 카드를 찾을 수 없습니다.');
      }

      const card = doc.data() as GiftCard;
      if (card.status === 'CANCELLED' || card.refundedAt) {
        throw new Error('이미 환불 또는 취소 처리된 기프트 카드입니다.');
      }
      if (card.currentBalance <= 0) {
        throw new Error('잔액이 $0.00인 기프트 카드는 환불할 수 없습니다.');
      }

      const nowIso = new Date().toISOString();
      const cancelledBalance = Math.round(card.currentBalance * 100) / 100;
      const refundAmount = Math.round(params.refundAmount * 100) / 100;
      const cleanReason = (params.reason || '').trim().slice(0, 200) || undefined;
      const cleanStaff = (params.staffName || '').trim() || 'Authorized Staff';

      const updatedCard: GiftCard = {
        ...card,
        currentBalance: 0,
        status: 'CANCELLED',
        cancelledBalance,
        refundedAmount: refundAmount,
        refundedAt: nowIso,
        refundReason: cleanReason,
        refundedBy: cleanStaff,
        stripeRefundId: params.stripeRefundId,
        expiresAt: null,
      };

      const refundTx: GiftCardTransaction = {
        id: txRef.id,
        giftCardId: card.id,
        transactionType: 'REFUND',
        amount: -cancelledBalance,
        balanceBefore: cancelledBalance,
        balanceAfter: 0,
        staffName: cleanStaff,
        staffNote: cleanReason
          ? `Gift Card Refund ($${refundAmount.toFixed(2)}) — ${cleanReason}`
          : `Gift Card Refund ($${refundAmount.toFixed(2)})`,
        createdAt: nowIso,
      };

      t.update(cardRef, {
        currentBalance: 0,
        status: 'CANCELLED',
        cancelledBalance,
        refundedAmount: refundAmount,
        refundedAt: nowIso,
        refundReason: cleanReason ?? FieldValue.delete(),
        refundedBy: cleanStaff,
        stripeRefundId: params.stripeRefundId ?? FieldValue.delete(),
        expiresAt: null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      t.set(txRef, refundTx);

      return { card: updatedCard, refundedAmount: refundAmount, cancelledBalance };
    });

    return {
      success: true,
      message: `성공적으로 $${result.refundedAmount.toFixed(2)} 환불 처리되었습니다.`,
      card: result.card,
      refundedAmount: result.refundedAmount,
      cancelledBalance: result.cancelledBalance,
    };
  } catch (err: unknown) {
    return {
      success: false,
      message: getErrorMessage(err, '환불 처리 중 오류가 발생했습니다.'),
    };
  }
}

// 5. 기프트 카드 발송 상태 및 연락처 메타데이터 업데이트
export async function updateGiftCardMetadataInFirebase(
  code: string,
  updates: Partial<GiftCard>
): Promise<GiftCard | null> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  const cardRef = db.collection('gift_cards').doc(code.trim().toUpperCase());
  const snap = await cardRef.get();
  if (!snap.exists) return null;

  const cleanUpdates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(updates)) {
    if (v !== undefined) {
      cleanUpdates[k] = v;
    }
  }

  await cardRef.update({
    ...cleanUpdates,
    updatedAt: FieldValue.serverTimestamp(),
  });

  const updatedSnap = await cardRef.get();
  return updatedSnap.exists ? (updatedSnap.data() as GiftCard) : null;
}

// 6. 예약 발송 대기 중(PENDING_SCHEDULED) 및 락 만료된 SENDING 카드 목록 조회 (단일 필드 where 2회 — 복합 인덱스 미의존)
export async function getPendingScheduledCardsFromFirebase(
  maxDateEst: string,
  maxRetries = 3
): Promise<GiftCard[]> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  const [pendingSnap, sendingSnap] = await Promise.all([
    db.collection('gift_cards').where('deliveryStatus', '==', 'PENDING_SCHEDULED').get(),
    db.collection('gift_cards').where('deliveryStatus', '==', 'SENDING').get(),
  ]);

  const nowMs = Date.now();
  const byCode = new Map<string, GiftCard>();

  for (const doc of [...pendingSnap.docs, ...sendingSnap.docs]) {
    const card = doc.data() as GiftCard;
    if (!card?.code || card.status !== 'ACTIVE') continue;
    if (!card.scheduledDeliveryDate || card.scheduledDeliveryDate > maxDateEst) continue;

    const retryCount = typeof card.scheduledRetryCount === 'number' ? card.scheduledRetryCount : 0;
    if (retryCount >= maxRetries) continue;

    if (card.deliveryStatus === 'SENDING') {
      const lockMs = card.scheduledLockUntil ? new Date(card.scheduledLockUntil).getTime() : 0;
      if (Number.isFinite(lockMs) && lockMs > nowMs) continue;
    }

    byCode.set(card.code, card);
  }

  return Array.from(byCode.values());
}

// 6-B. 예약 발송 크론 처리 전 원자적 선점 락 (PENDING_SCHEDULED / 만료된 SENDING → SENDING)
export async function claimScheduledDeliveryCardInFirebase(
  code: string,
  maxDateEst: string,
  maxRetries = 3
): Promise<{ acquired: boolean; card?: GiftCard; attempt?: number }> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  const cardRef = db.collection('gift_cards').doc(code.trim().toUpperCase());

  return await db.runTransaction(async (t: Transaction) => {
    const snap = await t.get(cardRef);
    if (!snap.exists) return { acquired: false };

    const card = snap.data() as GiftCard;
    const nowMs = Date.now();
    const retryCount = typeof card.scheduledRetryCount === 'number' ? card.scheduledRetryCount : 0;

    if (
      card.status !== 'ACTIVE' ||
      !card.scheduledDeliveryDate ||
      card.scheduledDeliveryDate > maxDateEst ||
      retryCount >= maxRetries
    ) {
      return { acquired: false, card };
    }

    const isPending = card.deliveryStatus === 'PENDING_SCHEDULED';
    const lockMs = card.scheduledLockUntil ? new Date(card.scheduledLockUntil).getTime() : 0;
    const isStaleSending =
      card.deliveryStatus === 'SENDING' && (!Number.isFinite(lockMs) || lockMs <= nowMs);

    if (!isPending && !isStaleSending) {
      return { acquired: false, card };
    }

    const attempt = retryCount + 1;
    const nextLockUntil = new Date(nowMs + SCHEDULED_LOCK_MS).toISOString();

    t.update(cardRef, {
      deliveryStatus: 'SENDING',
      scheduledLockUntil: nextLockUntil,
      scheduledRetryCount: attempt,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      acquired: true,
      attempt,
      card: {
        ...card,
        deliveryStatus: 'SENDING',
        scheduledLockUntil: nextLockUntil,
        scheduledRetryCount: attempt,
      },
    };
  });
}

// 7. 관리자/POS용 기프트 카드 판매 내역 전체 조회 (단일 컬렉션 읽기, 복합 인덱스 미의존)
export async function listGiftCardsFromFirebase(): Promise<GiftCard[]> {
  if (!db) {
    throw new Error('Firebase 데이터베이스가 연결되어 있지 않습니다.');
  }

  const snap = await db.collection('gift_cards').get();
  return snap.docs.map((doc: QueryDocumentSnapshot) => {
    const raw = doc.data() as GiftCard;
    const currentBalance =
      typeof raw.currentBalance === 'number' && Number.isFinite(raw.currentBalance)
        ? raw.currentBalance
        : 0;
    let status = raw.status || 'ACTIVE';
    if (status === 'EXPIRED' && currentBalance > 0) {
      status = 'ACTIVE';
    } else if (status === 'ACTIVE' && currentBalance <= 0) {
      status = 'EXHAUSTED';
    }
    return {
      ...raw,
      status,
      expiresAt: null,
    };
  });
}

