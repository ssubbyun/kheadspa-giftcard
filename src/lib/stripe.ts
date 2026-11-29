import crypto from 'crypto';
import Stripe from 'stripe';
import type { PosTerminalReaderSummary } from '@/types/admin';
import type { BranchId } from '@/types/booking';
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

/**
 * Issue a Stripe Terminal ConnectionToken for native mobile Tap to Pay / Bluetooth SDKs.
 */
export async function createStripeTerminalConnectionToken(params?: {
  locationId?: string;
  demoMode?: boolean;
}): Promise<{ secret: string; demoMode: boolean }> {
  const wantDemo = Boolean(params?.demoMode) || !hasRealStripeSecretKey();
  if (wantDemo) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error(
        '프로덕션 또는 실결제(sk_live_) 환경에서는 데모 Terminal 토큰을 발급할 수 없습니다.'
      );
    }
    return {
      secret: `pst_demo_${crypto.randomBytes(16).toString('hex')}`,
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  const token = await stripeClient.terminal.connectionTokens.create(
    params?.locationId ? { location: params.locationId } : {}
  );
  if (!token.secret) {
    throw new Error('Stripe Terminal ConnectionToken 생성에 실패했습니다.');
  }
  return {
    secret: token.secret,
    demoMode: false,
  };
}

function buildSimulatedReadersForBranch(branchId?: BranchId): PosTerminalReaderSummary[] {
  const targets: BranchId[] = branchId ? [branchId] : ['manhattan', 'fort-lee', 'norwood'];
  return targets.flatMap((id) => [
    {
      id: `tmr_sim_${id}_s700`,
      label: `Stripe Reader S700 (${id.toUpperCase()} Counter)`,
      deviceType: 'stripe_s700',
      status: 'online' as const,
      locationId: id,
      simulated: true,
    },
    {
      id: `tmr_sim_${id}_wisepos`,
      label: `BBPOS WisePOS E (${id.toUpperCase()} Backup)`,
      deviceType: 'bbpos_wisepos_e',
      status: 'online' as const,
      locationId: id,
      simulated: true,
    },
  ]);
}

/**
 * List available Stripe Terminal Wi-Fi readers (with staging simulator fallback when allowed).
 */
export async function listStripeTerminalReaders(params?: {
  branchId?: BranchId;
}): Promise<{ readers: PosTerminalReaderSummary[]; demoMode: boolean }> {
  if (!hasRealStripeSecretKey()) {
    if (!isDemoCheckoutAllowed()) {
      return { readers: [], demoMode: false };
    }
    return {
      readers: buildSimulatedReadersForBranch(params?.branchId),
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  const listed = await stripeClient.terminal.readers.list({ limit: 20 });
  const mapped: PosTerminalReaderSummary[] = listed.data.map((r) => ({
    id: r.id,
    label: r.label || r.device_type || r.id,
    deviceType: r.device_type || 'unknown',
    status: r.status === 'online' ? 'online' : 'offline',
    locationId:
      r.metadata?.branchId === 'manhattan' ||
      r.metadata?.branchId === 'fort-lee' ||
      r.metadata?.branchId === 'norwood'
        ? (r.metadata.branchId as BranchId)
        : undefined,
    simulated: false,
  }));

  const scoped = params?.branchId
    ? mapped.filter((r) => !r.locationId || r.locationId === params.branchId)
    : mapped;

  if (scoped.length === 0 && isDemoCheckoutAllowed()) {
    return {
      readers: buildSimulatedReadersForBranch(params?.branchId),
      demoMode: true,
    };
  }

  return {
    readers: scoped,
    demoMode: false,
  };
}

/**
 * Create a POS card PaymentIntent for Wi-Fi Terminal, mobile Tap to Pay, or Card on File.
 */
export async function createPosCardPaymentIntent(params: {
  orderId: string;
  amountCents: number;
  mode: 'card_terminal' | 'card_tap_to_pay' | 'card_on_file';
  readerId?: string;
  stripeCustomerId?: string;
  stripePaymentMethodId?: string;
  metadata?: Record<string, string>;
  demoMode?: boolean;
}): Promise<{
  paymentIntentId: string;
  clientSecret: string;
  amountCents: number;
  status: string;
  mode: 'card_terminal' | 'card_tap_to_pay' | 'card_on_file';
  readerId?: string;
  demoMode: boolean;
}> {
  if (!Number.isInteger(params.amountCents) || params.amountCents < 1) {
    throw new Error('유효한 카드 결제 금액(정수 센트 >= 1)을 입력해 주세요.');
  }

  const wantDemo = Boolean(params.demoMode) || !hasRealStripeSecretKey();
  if (wantDemo) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error(
        '프로덕션 또는 실결제(sk_live_) 환경에서는 데모 POS 카드 결제를 사용할 수 없습니다.'
      );
    }
    const ts = Date.now().toString(36);
    const nonce = crypto.randomBytes(6).toString('hex');
    const sig = computeDemoSig(ts, nonce, params.amountCents, params.amountCents);
    const paymentIntentId = `pi_pos_demo_${ts}_${nonce}_${params.amountCents}_${sig}`;
    return {
      paymentIntentId,
      clientSecret: `demo_secret_${paymentIntentId}`,
      amountCents: params.amountCents,
      status: 'succeeded',
      mode: params.mode,
      readerId: params.readerId,
      demoMode: true,
    };
  }

  if (params.amountCents < 50) {
    throw new Error('실시간 Stripe 카드 결제는 최소 $0.50 (50센트) 이상이어야 합니다.');
  }

  const stripeClient = requireStripe();
  const baseMetadata: Record<string, string> = {
    type: 'admin_pos_order',
    orderId: params.orderId,
    posMode: params.mode,
    ...params.metadata,
  };

  if (params.mode === 'card_on_file') {
    if (!params.stripeCustomerId || !params.stripePaymentMethodId) {
      throw new Error('저장된 카드(Card on File) 결제를 위한 고객/결제수단 ID가 없습니다.');
    }
    const intent = await stripeClient.paymentIntents.create({
      amount: params.amountCents,
      currency: 'usd',
      customer: params.stripeCustomerId,
      payment_method: params.stripePaymentMethodId,
      off_session: true,
      confirm: true,
      metadata: baseMetadata,
    });
    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret || '',
      amountCents: params.amountCents,
      status: intent.status,
      mode: params.mode,
      demoMode: false,
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const intent = await (stripeClient.paymentIntents.create as any)({
    amount: params.amountCents,
    currency: 'usd',
    payment_method_types: ['card_present'],
    capture_method: 'automatic',
    metadata: baseMetadata,
  });

  if (params.mode === 'card_terminal' && params.readerId && !params.readerId.startsWith('tmr_sim_')) {
    await stripeClient.terminal.readers.processPaymentIntent(params.readerId, {
      payment_intent: intent.id,
    });
  }

  return {
    paymentIntentId: intent.id,
    clientSecret: intent.client_secret || '',
    amountCents: params.amountCents,
    status: intent.status,
    mode: params.mode,
    readerId: params.readerId,
    demoMode: false,
  };
}

/**
 * Verify a succeeded POS card PaymentIntent (real Stripe API or timing-safe demo HMAC).
 */
export async function verifySucceededPosCardPaymentIntent(params: {
  paymentIntentId: string;
  expectedAmountCents: number;
}): Promise<{
  paymentIntentId: string;
  amountCents: number;
  cardBrand?: string;
  cardLast4?: string;
  demoMode: boolean;
}> {
  const id = (params.paymentIntentId || '').trim();
  if (!id) {
    throw new Error('카드 결제 검증을 위한 Stripe PaymentIntent ID가 필요합니다.');
  }
  if (!Number.isInteger(params.expectedAmountCents) || params.expectedAmountCents < 1) {
    throw new Error('검증 대상 카드 금액(센트)이 올바르지 않습니다.');
  }

  if (id.startsWith('pi_pos_demo_')) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error('데모 결제가 비활성화된 환경에서는 데모 POS 결제를 승인할 수 없습니다.');
    }
    const match = /^pi_pos_demo_([a-z0-9]+)_([a-f0-9]{12})_(\d+)_([a-f0-9]{16})$/.exec(id);
    if (!match) {
      throw new Error('유효하지 않은 데모 POS PaymentIntent 형식입니다.');
    }
    const [, ts, nonce, amountStr, providedSig] = match;
    const amountCents = Number(amountStr);
    const expectedSig = computeDemoSig(ts, nonce, amountCents, amountCents);
    const expectedBuf = Buffer.from(expectedSig, 'utf-8');
    const providedBuf = Buffer.from(providedSig, 'utf-8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new Error('데모 POS PaymentIntent 서명 검증에 실패했습니다.');
    }
    if (amountCents !== params.expectedAmountCents) {
      throw new Error(
        `POS 카드 결제 금액이 일치하지 않습니다. (기대: ${params.expectedAmountCents}¢, 실제: ${amountCents}¢)`
      );
    }
    return {
      paymentIntentId: id,
      amountCents,
      cardBrand: 'visa',
      cardLast4: '4242',
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  if (!id.startsWith('pi_')) {
    throw new Error('유효하지 않은 Stripe PaymentIntent ID 형식입니다.');
  }
  const intent = await stripeClient.paymentIntents.retrieve(id, {
    expand: ['latest_charge'],
  });
  if (intent.status !== 'succeeded') {
    throw new Error(`POS 카드 결제가 아직 완료되지 않았습니다. (상태: ${intent.status})`);
  }
  if (intent.amount !== params.expectedAmountCents || intent.amount_received < params.expectedAmountCents) {
    throw new Error(
      `POS 카드 결제 금액이 일치하지 않습니다. (기대: ${params.expectedAmountCents}¢, 실제: ${intent.amount_received}¢)`
    );
  }
  const latestCharge =
    intent.latest_charge && typeof intent.latest_charge !== 'string'
      ? intent.latest_charge
      : null;
  const pmDetails = latestCharge?.payment_method_details;
  const cardDetails = pmDetails?.card_present || pmDetails?.card;

  return {
    paymentIntentId: intent.id,
    amountCents: intent.amount_received,
    cardBrand: cardDetails?.brand || undefined,
    cardLast4: cardDetails?.last4 || undefined,
    demoMode: false,
  };
}

/**
 * Poll current status of a POS card PaymentIntent (used while Wi-Fi reader S700/WisePOS E awaits card tap).
 */
export async function getPosCardPaymentIntentStatus(paymentIntentId: string): Promise<{
  paymentIntentId: string;
  status: string;
  amountCents: number;
  amountReceivedCents: number;
  cardBrand?: string;
  cardLast4?: string;
  demoMode: boolean;
}> {
  const id = (paymentIntentId || '').trim();
  if (!id) {
    throw new Error('Stripe PaymentIntent ID가 필요합니다.');
  }

  if (id.startsWith('pi_pos_demo_')) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error('데모 결제가 비활성화된 환경에서는 데모 POS 결제를 조회할 수 없습니다.');
    }
    const match = /^pi_pos_demo_([a-z0-9]+)_([a-f0-9]{12})_(\d+)_([a-f0-9]{16})$/.exec(id);
    if (!match) {
      throw new Error('유효하지 않은 데모 POS PaymentIntent 형식입니다.');
    }
    const [, ts, nonce, amountStr, providedSig] = match;
    const amountCents = Number(amountStr);
    const expectedSig = computeDemoSig(ts, nonce, amountCents, amountCents);
    const expectedBuf = Buffer.from(expectedSig, 'utf-8');
    const providedBuf = Buffer.from(providedSig, 'utf-8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new Error('데모 POS PaymentIntent 서명 검증에 실패했습니다.');
    }
    return {
      paymentIntentId: id,
      status: 'succeeded',
      amountCents,
      amountReceivedCents: amountCents,
      cardBrand: 'visa',
      cardLast4: '4242',
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  if (!id.startsWith('pi_')) {
    throw new Error('유효하지 않은 Stripe PaymentIntent ID 형식입니다.');
  }
  const intent = await stripeClient.paymentIntents.retrieve(id, {
    expand: ['latest_charge'],
  });
  const latestCharge =
    intent.latest_charge && typeof intent.latest_charge !== 'string'
      ? intent.latest_charge
      : null;
  const pmDetails = latestCharge?.payment_method_details;
  const cardDetails = pmDetails?.card_present || pmDetails?.card;

  return {
    paymentIntentId: intent.id,
    status: intent.status,
    amountCents: intent.amount,
    amountReceivedCents: intent.amount_received,
    cardBrand: cardDetails?.brand || undefined,
    cardLast4: cardDetails?.last4 || undefined,
    demoMode: false,
  };
}

/**
 * Cancel an in-flight POS card PaymentIntent and clear the Wi-Fi reader action if still waiting.
 */
export async function cancelPosCardPaymentIntent(params: {
  paymentIntentId: string;
  readerId?: string;
}): Promise<{
  paymentIntentId: string;
  status: string;
  readerCanceled: boolean;
  demoMode: boolean;
}> {
  const id = (params.paymentIntentId || '').trim();
  if (!id) {
    throw new Error('취소할 Stripe PaymentIntent ID가 필요합니다.');
  }

  if (id.startsWith('pi_pos_demo_')) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error('데모 결제가 비활성화된 환경에서는 데모 POS 결제를 취소할 수 없습니다.');
    }
    return {
      paymentIntentId: id,
      status: 'canceled',
      readerCanceled: Boolean(params.readerId),
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  if (!id.startsWith('pi_')) {
    throw new Error('유효하지 않은 Stripe PaymentIntent ID 형식입니다.');
  }

  let readerCanceled = false;
  if (params.readerId && !params.readerId.startsWith('tmr_sim_')) {
    try {
      await stripeClient.terminal.readers.cancelAction(params.readerId);
      readerCanceled = true;
    } catch {
      // Non-fatal if reader already finished/timed out
    }
  }

  const existing = await stripeClient.paymentIntents.retrieve(id);
  if (existing.status === 'succeeded' || existing.status === 'canceled') {
    return {
      paymentIntentId: existing.id,
      status: existing.status,
      readerCanceled,
      demoMode: false,
    };
  }

  const canceled = await stripeClient.paymentIntents.cancel(id);
  return {
    paymentIntentId: canceled.id,
    status: canceled.status,
    readerCanceled,
    demoMode: false,
  };
}

const BRANCH_TERMINAL_ADDRESSES: Record<
  BranchId,
  {
    displayName: string;
    address: {
      line1: string;
      line2?: string;
      city: string;
      state: string;
      postal_code: string;
      country: 'US';
    };
  }
> = {
  manhattan: {
    displayName: 'K-headspa & wellness - Manhattan',
    address: {
      line1: '94 Gansevoort St',
      line2: 'Suite 16 & 25',
      city: 'New York',
      state: 'NY',
      postal_code: '10014',
      country: 'US',
    },
  },
  'fort-lee': {
    displayName: 'K-headspa & wellness - Fort Lee',
    address: {
      line1: '2175 Lemoine Ave',
      line2: '#103',
      city: 'Fort Lee',
      state: 'NJ',
      postal_code: '07024',
      country: 'US',
    },
  },
  norwood: {
    displayName: 'K-headspa & wellness - Norwood',
    address: {
      line1: '521 Livingston St',
      line2: '#14',
      city: 'Norwood',
      state: 'NJ',
      postal_code: '07648',
      country: 'US',
    },
  },
};

async function ensureStripeTerminalLocationForBranch(
  stripeClient: Stripe,
  branchId: BranchId,
  explicitLocationId?: string
): Promise<string> {
  const cleanExplicit = (explicitLocationId || '').trim();
  if (cleanExplicit.startsWith('tml_')) {
    return cleanExplicit;
  }

  const branchSpec = BRANCH_TERMINAL_ADDRESSES[branchId];
  const existingList = await stripeClient.terminal.locations.list({ limit: 50 });
  const matched = existingList.data.find(
    (loc) =>
      loc.metadata?.branchId === branchId ||
      loc.display_name.toLowerCase() === branchSpec.displayName.toLowerCase()
  );
  if (matched?.id) {
    return matched.id;
  }

  const created = await stripeClient.terminal.locations.create({
    display_name: branchSpec.displayName,
    address: branchSpec.address,
    metadata: { branchId },
  });
  return created.id;
}

/**
 * Register a new Stripe Terminal Wi-Fi reader (S700 / WisePOS E) via 3-word pairing code.
 */
export async function registerStripeTerminalReader(params: {
  branchId: BranchId;
  registrationCode: string;
  label?: string;
  stripeTerminalLocationId?: string;
}): Promise<{
  reader: PosTerminalReaderSummary;
  stripeTerminalLocationId: string;
  demoMode: boolean;
}> {
  const cleanCode = (params.registrationCode || '').trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,63}$/.test(cleanCode)) {
    throw new Error(
      '단말기 화면의 페어링 코드 형식이 올바르지 않습니다. (예: apple-banana-cherry)'
    );
  }

  const branchSpec = BRANCH_TERMINAL_ADDRESSES[params.branchId];
  const cleanLabel =
    (params.label || '').trim().slice(0, 60) ||
    `${branchSpec.displayName.split(' - ')[1] || params.branchId.toUpperCase()} Wi-Fi Reader`;

  if (!hasRealStripeSecretKey()) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error(
        '프로덕션 환경에서 단말기를 등록하려면 실제 Stripe API 키(sk_live_)가 필요합니다.'
      );
    }
    const simLocId = `tml_sim_${params.branchId}`;
    const simReader: PosTerminalReaderSummary = {
      id: `tmr_sim_${params.branchId}_reg_${crypto.randomBytes(4).toString('hex')}`,
      label: cleanLabel,
      deviceType: 'stripe_s700',
      status: 'online',
      locationId: params.branchId,
      simulated: true,
    };
    return {
      reader: simReader,
      stripeTerminalLocationId: simLocId,
      demoMode: true,
    };
  }

  const stripeClient = requireStripe();
  const locationId = await ensureStripeTerminalLocationForBranch(
    stripeClient,
    params.branchId,
    params.stripeTerminalLocationId
  );

  const created = await stripeClient.terminal.readers.create({
    registration_code: cleanCode,
    location: locationId,
    label: cleanLabel,
    metadata: { branchId: params.branchId },
  });

  return {
    reader: {
      id: created.id,
      label: created.label || cleanLabel,
      deviceType: created.device_type || 'unknown',
      status: created.status === 'online' ? 'online' : 'offline',
      locationId: params.branchId,
      simulated: false,
    },
    stripeTerminalLocationId: locationId,
    demoMode: false,
  };
}

/**
 * Unregister / delete a Stripe Terminal Wi-Fi reader from the Stripe Dashboard.
 */
export async function deleteStripeTerminalReader(readerId: string): Promise<{
  id: string;
  deleted: boolean;
  demoMode: boolean;
}> {
  const cleanId = (readerId || '').trim();
  if (!cleanId.startsWith('tmr_')) {
    throw new Error('유효하지 않은 단말기 ID(tmr_...)입니다.');
  }

  if (cleanId.startsWith('tmr_sim_')) {
    if (!isDemoCheckoutAllowed()) {
      throw new Error('프로덕션 환경에서는 시뮬레이터 단말기를 삭제할 수 없습니다.');
    }
    return { id: cleanId, deleted: true, demoMode: true };
  }

  const stripeClient = requireStripe();
  const res = await stripeClient.terminal.readers.del(cleanId);
  return {
    id: res.id,
    deleted: Boolean(res.deleted),
    demoMode: false,
  };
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
