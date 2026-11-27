import crypto from 'crypto';
import Stripe from 'stripe';
import { getAppEnv } from './barcode';

export function hasRealStripeSecretKey(): boolean {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  return (
    (key.startsWith('sk_test_') || key.startsWith('sk_live_')) &&
    !key.includes('sample') &&
    !key.includes('placeholder')
  );
}

export function hasLiveStripeSecretKey(): boolean {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  return (
    key.startsWith('sk_live_') &&
    !key.includes('sample') &&
    !key.includes('placeholder')
  );
}

export function isDemoCheckoutAllowed(): boolean {
  if (getAppEnv() === 'production' || hasLiveStripeSecretKey()) {
    return false;
  }
  return (process.env.ALLOW_DEMO_CHECKOUT || '').trim().toLowerCase() === 'true';
}

function getDemoSigningSecret(): string {
  return (process.env.STAFF_PORTAL_PIN || '').trim() || 'kheadspa-demo-hmac';
}

function computeDemoSig(
  ts: string,
  nonce: string,
  faceCents: number,
  chargeCents: number
): string {
  return crypto
    .createHmac('sha256', getDemoSigningSecret())
    .update(`${ts}.${nonce}.${faceCents}.${chargeCents}`)
    .digest('hex')
    .slice(0, 16);
}

export function getStripeClient(): Stripe | null {
  const stripeSecretKey = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!stripeSecretKey) return null;
  return new Stripe(stripeSecretKey, {
    apiVersion: '2025-02-24.acacia' as Stripe.StripeConfig['apiVersion'],
    typescript: true,
  });
}

export function requireStripe(): Stripe {
  const stripeSecretKey = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!hasRealStripeSecretKey()) {
    throw new Error(
      'Stripe API 키(STRIPE_SECRET_KEY)가 설정되지 않았습니다. 환경 변수에 유효한 Stripe Secret Key(sk_test_... 또는 sk_live_...)를 설정해 주세요.'
    );
  }
  const client = getStripeClient();
  if (!client || !stripeSecretKey) {
    throw new Error('Stripe 클라이언트 초기화에 실패했습니다.');
  }
  return client;
}

export async function createStripeSetupIntent(params: {
  customerEmail: string;
  customerName?: string;
  metadata?: Record<string, string>;
  demoMode?: boolean;
}): Promise<{
  clientSecret: string;
  setupIntentId: string;
  customerId?: string;
  demoMode: boolean;
}> {
  if (params.demoMode) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error(
        '데모 결제 시뮬레이션 모드가 비활성화되어 있거나 실제 Stripe 키가 이미 설정되어 있습니다.'
      );
    }

    const ts = Date.now().toString(36);
    const nonce = crypto.randomBytes(6).toString('hex');
    const sig = computeDemoSig(ts, nonce, 0, 0);
    const setupIntentId = `seti_demo_${ts}_${nonce}_${sig}`;

    return {
      clientSecret: `demo_secret_${setupIntentId}`,
      setupIntentId,
      customerId: 'cus_demo',
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  const email = params.customerEmail.trim().toLowerCase();
  const existingCustomers = await stripeClient.customers.list({ email, limit: 1 });
  const customer =
    existingCustomers.data[0] ||
    (await stripeClient.customers.create({
      email,
      name: params.customerName?.trim() || undefined,
    }));

  let setupIntent;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setupIntent = await (stripeClient.setupIntents.create as any)({
      customer: customer.id,
      payment_method_types: ['card', 'amazon_pay'],
      usage: 'off_session',
      metadata: {
        mode: 'card_on_file',
        ...params.metadata,
      },
    });
  } catch (err: unknown) {
    const msg = String((err as { message?: string })?.message || err || '');
    if (msg.includes('amazon_pay') || msg.includes('payment_method_type') || msg.includes('payment_method_types')) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setupIntent = await (stripeClient.setupIntents.create as any)({
        customer: customer.id,
        payment_method_types: ['card'],
        usage: 'off_session',
        metadata: {
          mode: 'card_on_file',
          ...params.metadata,
        },
      });
    } else {
      throw err;
    }
  }

  if (!setupIntent.client_secret) {
    throw new Error('Stripe SetupIntent client_secret 생성에 실패했습니다.');
  }

  return {
    clientSecret: setupIntent.client_secret,
    setupIntentId: setupIntent.id,
    customerId: customer.id,
    demoMode: false,
  };
}

export async function verifySucceededSetupIntent(params: {
  setupIntentId: string;
}): Promise<{
  setupIntentId: string;
  customerId?: string;
  paymentMethodId?: string;
  demoMode: boolean;
}> {
  const id = (params.setupIntentId || '').trim();
  if (id.startsWith('seti_demo_')) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error('데모 결제 모드가 비활성화되어 있어 데모 카드 등록을 승인할 수 없습니다.');
    }
    const match = /^seti_demo_([a-z0-9]+)_([a-f0-9]{12})_([a-f0-9]{16})$/.exec(id);
    if (!match) {
      throw new Error('유효하지 않은 데모 SetupIntent 형식입니다.');
    }
    const [, ts, nonce, providedSig] = match;
    const expectedSig = computeDemoSig(ts, nonce, 0, 0);
    const expectedBuf = Buffer.from(expectedSig, 'utf-8');
    const providedBuf = Buffer.from(providedSig, 'utf-8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new Error('데모 SetupIntent 서명 검증에 실패했습니다.');
    }
    return {
      setupIntentId: id,
      customerId: 'cus_demo',
      paymentMethodId: 'pm_demo',
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  const intent = await stripeClient.setupIntents.retrieve(id);
  if (intent.status !== 'succeeded') {
    throw new Error(`카드 등록이 완료되지 않았습니다. (현재 상태: ${intent.status})`);
  }
  return {
    setupIntentId: intent.id,
    customerId: typeof intent.customer === 'string' ? intent.customer : intent.customer?.id,
    paymentMethodId:
      typeof intent.payment_method === 'string'
        ? intent.payment_method
        : intent.payment_method?.id,
    demoMode: false,
  };
}

// 허용된 결제 수단: Card (Apple Pay & Google Pay 월렛 포함) + Amazon Pay
// Bank (us_bank_account), Affirm, Klarna, Cash App, Link 등은 명시적으로 제외
export const ALLOWED_STRIPE_PAYMENT_METHOD_TYPES = ['card', 'amazon_pay'] as const;

// 결제 인텐트 생성 (데모 모드 허용 조건 미충족 시 실제 Stripe API만 사용)
export async function createStripePaymentIntent(params: {
  amountInDollars: number; // e.g. 160.00
  faceValue: number; // e.g. 200.00
  buyerEmail: string;
  metadata?: Record<string, string>;
  demoMode?: boolean;
}): Promise<{ clientSecret: string; paymentIntentId: string; demoMode: boolean }> {
  if (params.demoMode) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error(
        '데모 결제 시뮬레이션 모드가 비활성화되어 있거나 실제 Stripe 키가 이미 설정되어 있습니다.'
      );
    }

    const faceCents = Math.round(params.faceValue * 100);
    const chargeCents = Math.round(params.amountInDollars * 100);
    const ts = Date.now().toString(36);
    const nonce = crypto.randomBytes(6).toString('hex');
    const sig = computeDemoSig(ts, nonce, faceCents, chargeCents);
    const paymentIntentId = `pi_demo_${ts}_${nonce}_${faceCents}_${chargeCents}_${sig}`;

    return {
      clientSecret: `demo_secret_${paymentIntentId}`,
      paymentIntentId,
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  const amountCents = Math.round(params.amountInDollars * 100);

  const basePayload = {
    amount: amountCents,
    currency: 'usd',
    receipt_email: params.buyerEmail,
    metadata: {
      orderType: 'gift_card',
      appEnv: getAppEnv(),
      faceValue: params.faceValue.toString(),
      chargedAmount: params.amountInDollars.toString(),
      ...params.metadata,
    },
  };

  let intent: Stripe.PaymentIntent;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    intent = await (stripeClient.paymentIntents.create as any)({
      ...basePayload,
      payment_method_types: [...ALLOWED_STRIPE_PAYMENT_METHOD_TYPES],
    });
  } catch (err: unknown) {
    const msg = String((err as { message?: string })?.message || err || '');
    if (
      msg.includes('amazon_pay') ||
      msg.includes('payment_method_type') ||
      msg.includes('payment_method_types')
    ) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      intent = await (stripeClient.paymentIntents.create as any)({
        ...basePayload,
        payment_method_types: ['card'],
      });
    } else {
      throw err;
    }
  }

  if (!intent.client_secret) {
    throw new Error('Stripe PaymentIntent client_secret 생성에 실패했습니다.');
  }

  return {
    clientSecret: intent.client_secret,
    paymentIntentId: intent.id,
    demoMode: false,
  };
}

// 기프트 카드 환불 (실제 Stripe PaymentIntent는 Stripe Refunds API 호출, 데모/로컬 카드는 시뮬레이션 환불 ID 반환)
export async function createStripeRefund(params: {
  paymentIntentId?: string;
  amountInDollars: number;
  giftCardCode: string;
  staffName?: string;
  reason?: string;
}): Promise<{ refundId: string; status: string; demoMode: boolean }> {
  const pi = (params.paymentIntentId || '').trim();
  const isDemoOrLocalPi =
    !pi || pi.startsWith('pi_demo_') || pi.startsWith('pi_test_demo_') || !hasRealStripeSecretKey();

  if (isDemoOrLocalPi) {
    const ts = Date.now().toString(36);
    const nonce = crypto.randomBytes(4).toString('hex');
    return {
      refundId: `re_demo_${ts}_${nonce}`,
      status: 'succeeded',
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  const amountCents = Math.round(params.amountInDollars * 100);
  const idempotencyKey = `gc_refund_${params.giftCardCode}_${amountCents}`;

  try {
    const refund = await stripeClient.refunds.create(
      {
        payment_intent: pi,
        amount: amountCents,
        reason: 'requested_by_customer',
        metadata: {
          giftCardCode: params.giftCardCode,
          appEnv: getAppEnv(),
          staffName: (params.staffName || 'Authorized Staff').slice(0, 80),
          ...(params.reason ? { staffReason: params.reason.slice(0, 200) } : {}),
        },
      },
      { idempotencyKey }
    );

    return {
      refundId: refund.id,
      status: refund.status || 'succeeded',
      demoMode: false,
    };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'charge_already_refunded') {
      return {
        refundId: `re_already_refunded_${pi.slice(-8)}`,
        status: 'succeeded',
        demoMode: false,
      };
    }
    throw err;
  }
}

// 결제 인텐트 서버 사이드 검증 (실제 Stripe API 또는 HMAC 서명된 데모 인텐트 검증)
export async function verifySucceededPaymentIntent(params: {
  paymentIntentId: string;
  expectedChargeDollars: number;
  expectedFaceValue: number;
}): Promise<Stripe.PaymentIntent> {
  if (params.paymentIntentId && params.paymentIntentId.startsWith('pi_demo_')) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error('데모 결제 모드가 비활성화되어 있어 데모 결제를 승인할 수 없습니다.');
    }

    const match =
      /^pi_demo_([a-z0-9]+)_([a-f0-9]{12})_(\d+)_(\d+)_([a-f0-9]{16})$/.exec(
        params.paymentIntentId
      );
    if (!match) {
      throw new Error('유효하지 않은 데모 결제 식별자(PaymentIntent) 형식입니다.');
    }

    const [, ts, nonce, faceCentsStr, chargeCentsStr, providedSig] = match;
    const faceCents = Number(faceCentsStr);
    const chargeCents = Number(chargeCentsStr);
    const expectedSig = computeDemoSig(ts, nonce, faceCents, chargeCents);

    const expectedBuf = Buffer.from(expectedSig, 'utf-8');
    const providedBuf = Buffer.from(providedSig, 'utf-8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new Error('데모 결제 서명 검증에 실패했습니다.');
    }

    const expectedFaceCents = Math.round(params.expectedFaceValue * 100);
    const expectedChargeCents = Math.round(params.expectedChargeDollars * 100);

    if (chargeCents !== expectedChargeCents) {
      throw new Error(
        `결제 금액이 일치하지 않습니다. (기대 금액: $${params.expectedChargeDollars.toFixed(2)}, 실제 승인 금액: $${(
          chargeCents / 100
        ).toFixed(2)})`
      );
    }

    if (faceCents !== expectedFaceCents) {
      throw new Error('요청된 액면가가 결제 인텐트의 액면가와 일치하지 않습니다.');
    }

    return {
      id: params.paymentIntentId,
      status: 'succeeded',
      amount: chargeCents,
      amount_received: chargeCents,
    } as Stripe.PaymentIntent;
  }

  const stripeClient = requireStripe();

  if (!params.paymentIntentId || !params.paymentIntentId.startsWith('pi_')) {
    throw new Error('유효하지 않은 Stripe PaymentIntent ID입니다.');
  }

  const intent = await stripeClient.paymentIntents.retrieve(params.paymentIntentId);

  if (intent.status !== 'succeeded') {
    throw new Error(`결제가 완료되지 않았습니다. (현재 결제 상태: ${intent.status})`);
  }

  const expectedCents = Math.round(params.expectedChargeDollars * 100);
  if (intent.amount_received < expectedCents || intent.amount !== expectedCents) {
    throw new Error(
      `결제 금액이 일치하지 않습니다. (기대 금액: $${params.expectedChargeDollars.toFixed(2)}, 실제 승인 금액: $${(
        intent.amount_received / 100
      ).toFixed(2)})`
    );
  }

  const metaFaceValue = Number(intent.metadata?.faceValue);
  if (metaFaceValue && metaFaceValue !== params.expectedFaceValue) {
    throw new Error('요청된 액면가가 결제 인텐트의 액면가와 일치하지 않습니다.');
  }

  return intent;
}

export function getStripeWebhookSecret(): string | null {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!secret || secret.includes('sample') || secret.includes('placeholder')) {
    return null;
  }
  return secret;
}

/**
 * Stripe Webhook 원문 바디(rawBody) 서명 및 실행 환경(livemode <-> APP_ENV) 일치를 검증합니다.
 * 시크릿/서명 헤더/원문 바디는 절대 에러 메시지나 로그에 노출하지 않습니다.
 */
export function verifyStripeWebhookEvent(
  rawBody: Buffer | string,
  signatureHeader: string
): Stripe.Event {
  const webhookSecret = getStripeWebhookSecret();
  if (!webhookSecret) {
    throw new Error('Stripe webhook secret is not configured.');
  }

  const signature = (signatureHeader || '').trim();
  if (!signature) {
    throw new Error('Missing stripe-signature header.');
  }

  const isEmptyBody =
    typeof rawBody === 'string'
      ? rawBody.length === 0
      : !Buffer.isBuffer(rawBody) || rawBody.length === 0;
  if (isEmptyBody) {
    throw new Error('Empty webhook request body.');
  }

  const event = Stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);

  const appEnv = getAppEnv();
  if (appEnv === 'production' && !event.livemode) {
    throw new Error('Webhook mode mismatch: production rejects test-mode Stripe events.');
  }
  if (appEnv === 'staging' && event.livemode) {
    throw new Error('Webhook mode mismatch: staging rejects live-mode Stripe events.');
  }

  if (hasRealStripeSecretKey()) {
    const isLiveKey = hasLiveStripeSecretKey();
    if (isLiveKey && !event.livemode) {
      throw new Error('Webhook mode mismatch: live Stripe key rejects test-mode events.');
    }
    if (!isLiveKey && event.livemode) {
      throw new Error('Webhook mode mismatch: test Stripe key rejects live-mode events.');
    }
  }

  return event;
}
