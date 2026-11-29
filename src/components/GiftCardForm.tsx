'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  CreditCard,
  Gift,
  User,
  Sparkles,
  Check,
  Copy,
  Loader2,
  AlertCircle,
  Lock,
  CalendarClock,
  ExternalLink,
  Smartphone,
  Palette,
  Receipt,
  CheckCircle2,
  FlaskConical,
  LogOut,
} from 'lucide-react';
import { loadStripe } from '@stripe/stripe-js';
import {
  Elements,
  ExpressCheckoutElement,
  PaymentElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import confetti from 'canvas-confetti';
import { GiftCard, GiftCardDesignId } from '@/types/gift-card';
import { CardDesign, getCardDesign, getOrderedVisibleCardDesigns } from '@/lib/card-designs';
import { getNyTodayDateKey } from '@/lib/booking-catalog';
import { formatUsd, getErrorMessage, isValidEmail } from '@/lib/barcode';
import {
  SocialAuthProviderType,
  SocialSignInResult,
  consumeGoogleRedirectResult,
  isFirebaseClientAuthConfigured,
  mapFirebaseAuthError,
  signInWithAppleForAuth,
  signInWithGoogleForBooking,
  signOutBookingAuth,
  subscribeBookingAuthState,
} from '@/lib/firebase-client';

const GIFTCARD_AUTH_STATE_KEY = 'kheadspa_giftcard_auth_state_v1';
const GIFTCARD_AUTH_STATE_TTL_MS = 15 * 60 * 1000;

interface PersistedGiftCardAuthState {
  amount: number;
  customAmount: string;
  isCustom: boolean;
  designId: GiftCardDesignId;
  recipientType: 'self' | 'gift';
  recipientName: string;
  recipientEmail: string;
  recipientPhone: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  message: string;
  deliveryMode: 'immediate' | 'scheduled';
  scheduledDate: string;
  savedAt: number;
}

function saveGiftCardAuthState(state: PersistedGiftCardAuthState): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(GIFTCARD_AUTH_STATE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore private-mode / storage quota restrictions
  }
}

function consumeGiftCardAuthState(): PersistedGiftCardAuthState | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(GIFTCARD_AUTH_STATE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(GIFTCARD_AUTH_STATE_KEY);
    const parsed = JSON.parse(raw) as Partial<PersistedGiftCardAuthState>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > GIFTCARD_AUTH_STATE_TTL_MS) return null;
    return parsed as PersistedGiftCardAuthState;
  } catch {
    return null;
  }
}

const emptySubscribe = () => () => {};
function getTodayKeySnapshot(): string {
  return typeof window !== 'undefined' ? getNyTodayDateKey() : '2026-01-01';
}

import BookNowTrigger from './BookNowTrigger';

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
const isValidPublishableKey =
  (publishableKey.startsWith('pk_test_') || publishableKey.startsWith('pk_live_')) &&
  !publishableKey.includes('placeholder') &&
  !publishableKey.includes('sample');
const isLivePublishableKey =
  publishableKey.startsWith('pk_live_') &&
  !publishableKey.includes('placeholder') &&
  !publishableKey.includes('sample');

const stripePromise = isValidPublishableKey ? loadStripe(publishableKey) : null;

const AMOUNT_PRESETS: Array<{ value: number; tagEn: string; tagKo: string; popular?: boolean }> = [
  { value: 100, tagEn: 'Any Treatment Credit', tagKo: '전 지점 시술 금액권' },
  { value: 150, tagEn: 'The Reset · Stillness', tagKo: '리셋 · 드라이 헤드스파' },
  { value: 200, tagEn: 'The Unwind Head Spa', tagKo: '편안한 휴식 · 헤드스파', popular: true },
  { value: 500, tagEn: 'Luxury Head Spa for Two', tagKo: '2인 럭셔리 헤드스파' },
];

const MESSAGE_INSPIRATIONS: Array<{ labelEn: string; labelKo: string; textEn: string; textKo: string }> = [
  {
    labelEn: 'Deep Rest',
    labelKo: '깊은 휴식',
    textEn: 'Wishing you moments of quiet restoration and pure relaxation at K-headspa.',
    textKo: '바쁜 일상 속에서 잠시 멈추어, 따뜻하고 깊은 힐링의 시간을 보내시길 바랍니다.',
  },
  {
    labelEn: 'Birthday',
    labelKo: '생일 축하',
    textEn: 'Happy Birthday! Treat yourself to a rejuvenating Korean head spa ritual.',
    textKo: '생일을 진심으로 축하합니다! 특별한 하루, 편안한 두피 스파로 선물을 누려보세요.',
  },
  {
    labelEn: 'Thank You',
    labelKo: '감사 인사',
    textEn: 'With heartfelt gratitude - enjoy a serene sanctuary session on me.',
    textKo: '늘 감사한 마음을 담아, 지친 몸과 마음을 다독이는 스파 시간을 선물합니다.',
  },
];

interface GiftCardFormProps {
  amount: number;
  setAmount: (amt: number) => void;
  discountRate: number;
  recipientName: string;
  setRecipientName: (name: string) => void;
  designId: GiftCardDesignId;
  setDesignId: (id: GiftCardDesignId) => void;
  lang: 'ko' | 'en';
  demoCheckoutAvailable?: boolean;
  onOpenVoucher?: (code: string) => void;
}

function getTomorrowEstDate(): string {
  const now = new Date();
  const estNowStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
  const [y, m, d] = estNowStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

interface DeliveryChannelInfo {
  email?: { sent?: boolean };
  sms?: { sent?: boolean };
}

interface IssuedCheckoutResult {
  giftCard: GiftCard;
  delivery?: DeliveryChannelInfo | null;
}

interface CheckoutStepProps {
  paymentIntentId: string;
  finalChargeAmount: number;
  currentFaceValue: number;
  designId: GiftCardDesignId;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  recipientType: 'self' | 'gift';
  recipientName: string;
  recipientEmail: string;
  recipientPhone: string;
  message: string;
  scheduledDeliveryDate: string;
  lang: 'ko' | 'en';
  onSuccess: (result: IssuedCheckoutResult) => void;
  onCancel: () => void;
}

async function issueGiftCardFromCheckout(
  props: Omit<CheckoutStepProps, 'finalChargeAmount' | 'lang' | 'onSuccess' | 'onCancel'>,
  resolvedPaymentIntentId: string
): Promise<IssuedCheckoutResult> {
  const issueRes = await fetch('/api/gift-cards/issue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      faceValue: props.currentFaceValue,
      designId: props.designId,
      buyerName: props.buyerName,
      buyerEmail: props.buyerEmail,
      buyerPhone: props.buyerPhone,
      recipientType: props.recipientType,
      recipientName: props.recipientType === 'gift' ? props.recipientName : props.buyerName,
      recipientEmail: props.recipientType === 'gift' ? props.recipientEmail : props.buyerEmail,
      recipientPhone: props.recipientType === 'gift' ? props.recipientPhone : props.buyerPhone,
      message: props.message,
      scheduledDeliveryDate: props.scheduledDeliveryDate || undefined,
      stripePaymentIntentId: resolvedPaymentIntentId,
    }),
  });

  const issueData = await issueRes.json();
  if (!issueRes.ok) {
    throw new Error(issueData.error || 'Gift card issuance verification failed.');
  }

  return {
    giftCard: issueData.giftCard as GiftCard,
    delivery: (issueData.delivery as DeliveryChannelInfo | null | undefined) ?? null,
  };
}

// Stripe Elements 내부 결제 승인 및 발급 서브 컴포넌트
function StripeCheckoutStep({
  paymentIntentId,
  finalChargeAmount,
  currentFaceValue,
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
  lang,
  onSuccess,
  onCancel,
}: CheckoutStepProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [availableExpressLabels, setAvailableExpressLabels] = useState<string[]>([]);
  const expressAvailable = availableExpressLabels.length > 0;
  const expressMethodSummary = availableExpressLabels.join(' · ');

  const finalizePaymentAndIssue = async (resolvedPaymentIntentId: string) => {
    const issued = await issueGiftCardFromCheckout(
      {
        paymentIntentId,
        currentFaceValue,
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
      },
      resolvedPaymentIntentId
    );
    onSuccess(issued);
  };

  const handleExpressConfirm = async () => {
    if (!stripe || !elements || isConfirming) return;
    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        throw new Error(
          submitError.message ||
            (lang === 'ko' ? '간편 결제 검증에 실패했습니다.' : 'Express checkout validation failed.')
        );
      }

      const returnUrl =
        typeof window !== 'undefined'
          ? window.location.href
          : 'https://gift.kheadspawellness.com';

      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: returnUrl,
        },
        redirect: 'if_required',
      });

      if (error) {
        throw new Error(
          error.message ||
            (lang === 'ko' ? '간편 결제 승인에 실패했습니다.' : 'Express payment authorization failed.')
        );
      }

      if (!paymentIntent || paymentIntent.status !== 'succeeded') {
        throw new Error(
          lang === 'ko'
            ? `결제가 완료되지 않았습니다. (상태: ${paymentIntent?.status || 'unknown'})`
            : `Payment not completed. (Status: ${paymentIntent?.status || 'unknown'})`
        );
      }

      await finalizePaymentAndIssue(paymentIntent.id || paymentIntentId);
    } catch (err: unknown) {
      setErrorMsg(
        getErrorMessage(
          err,
          lang === 'ko' ? '간편 결제 처리 중 오류가 발생했습니다.' : 'An error occurred during express checkout.'
        )
      );
    } finally {
      setIsConfirming(false);
    }
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;

    setIsConfirming(true);
    setErrorMsg(null);

    try {
      const returnUrl =
        typeof window !== 'undefined'
          ? window.location.href
          : 'https://gift.kheadspawellness.com';

      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: returnUrl,
        },
        redirect: 'if_required',
      });

      if (error) {
        throw new Error(error.message || (lang === 'ko' ? '카드 결제 승인에 실패했습니다.' : 'Payment authorization failed.'));
      }

      if (!paymentIntent || paymentIntent.status !== 'succeeded') {
        throw new Error(
          lang === 'ko'
            ? `결제가 완료되지 않았습니다. (상태: ${paymentIntent?.status || 'unknown'})`
            : `Payment not completed. (Status: ${paymentIntent?.status || 'unknown'})`
        );
      }

      await finalizePaymentAndIssue(paymentIntent.id || paymentIntentId);
    } catch (err: unknown) {
      setErrorMsg(
        getErrorMessage(
          err,
          lang === 'ko' ? '결제 처리 중 오류가 발생했습니다.' : 'An error occurred during payment.'
        )
      );
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <form onSubmit={handleConfirmPayment} className="space-y-4 pt-4 border-t border-[#ece0d8]">
      {/* Apple Pay · Google Pay · Amazon Pay 원클릭 간편 결제 (가용 월렛이 있는 브라우저/모바일 Safari에서 표시) */}
      <div
        className={
          expressAvailable
            ? 'p-4 rounded-2xl border border-[#ece0d8] bg-white space-y-2'
            : 'sr-only h-0 overflow-hidden'
        }
      >
        {expressAvailable && (
          <div className="text-[11px] font-semibold text-[#5c6560]">
            {lang === 'ko'
              ? `간편 결제 (${expressMethodSummary})`
              : `Express Checkout (${expressMethodSummary})`}
          </div>
        )}
        <ExpressCheckoutElement
          onReady={({ availablePaymentMethods }) => {
            const labels: string[] = [];
            if (availablePaymentMethods?.applePay) labels.push('Apple Pay');
            if (availablePaymentMethods?.googlePay) labels.push('Google Pay');
            if (availablePaymentMethods?.amazonPay) labels.push('Amazon Pay');
            setAvailableExpressLabels(labels);
          }}
          onConfirm={handleExpressConfirm}
          options={{
            paymentMethodOrder: ['apple_pay', 'google_pay', 'amazon_pay'],
            paymentMethods: {
              applePay: 'auto',
              googlePay: 'auto',
              amazonPay: 'auto',
              link: 'never',
              paypal: 'never',
              klarna: 'never',
            },
          }}
        />
      </div>

      {expressAvailable && (
        <div className="relative flex py-0.5 items-center">
          <div className="flex-grow border-t border-[#ece0d8]" />
          <span className="shrink mx-3 text-[11px] font-medium text-[#737874]">
            {lang === 'ko' ? '또는 카드 · Amazon Pay로 결제' : 'Or pay with Card or Amazon Pay'}
          </span>
          <div className="flex-grow border-t border-[#ece0d8]" />
        </div>
      )}

      <div className="p-4 rounded-2xl border border-[#ece0d8] bg-[#fff8f5]">
        <PaymentElement
          options={{
            layout: {
              type: 'accordion',
              defaultCollapsed: false,
              radios: 'always',
              spacedAccordionItems: true,
            },
            paymentMethodOrder: ['apple_pay', 'google_pay', 'amazon_pay', 'card'],
            wallets: {
              applePay: 'never',
              googlePay: 'never',
              link: 'never',
            },
            defaultValues: {
              billingDetails: {
                name: buyerName || undefined,
                email: buyerEmail || undefined,
                phone: buyerPhone || undefined,
                address: { country: 'US' },
              },
            },
          }}
        />
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isConfirming}
          className="px-4 py-3.5 rounded-xl border border-[#c2c8c2] text-[#424844] text-xs font-semibold hover:bg-[#fef1e9] transition cursor-pointer"
        >
          {lang === 'ko' ? '이전 단계' : 'Back'}
        </button>

        <button
          type="submit"
          disabled={!stripe || isConfirming}
          className="flex-1 py-3.5 rounded-xl bg-[#1b2e24] hover:bg-[#061910] text-white font-semibold text-sm tracking-wide transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {isConfirming ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{lang === 'ko' ? 'Stripe 결제 승인 확인 중...' : 'Confirming Payment...'}</span>
            </>
          ) : (
            <>
              <Lock className="w-4 h-4 text-[#ffdea5]" />
              <span>
                ${formatUsd(finalChargeAmount)}{' '}
                {lang === 'ko' ? '결제 승인 및 카드 발급' : 'Confirm & Issue Card'}
              </span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}

// 데모 시뮬레이션 체크아웃 단계 컴포넌트 (Stripe 키 연결 전 E2E 체험용)
function DemoCheckoutStep({
  paymentIntentId,
  finalChargeAmount,
  currentFaceValue,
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
  lang,
  onSuccess,
  onCancel,
}: CheckoutStepProps) {
  const [simOutcome, setSimOutcome] = useState<'approve' | 'decline'>('approve');
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirmDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsConfirming(true);
    setErrorMsg(null);

    try {
      await new Promise((r) => setTimeout(r, 450));

      if (simOutcome === 'decline') {
        throw new Error(
          lang === 'ko'
            ? '[데모 시뮬레이션] 테스트 카드 승인이 거절되었습니다 (Simulated Card Declined).'
            : '[Demo Simulation] Your simulated test card was declined.'
        );
      }

      const issued = await issueGiftCardFromCheckout(
        {
          paymentIntentId,
          currentFaceValue,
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
        },
        paymentIntentId
      );

      onSuccess(issued);
    } catch (err: unknown) {
      setErrorMsg(
        getErrorMessage(
          err,
          lang === 'ko' ? '데모 결제 처리 중 오류가 발생했습니다.' : 'Error during demo checkout.'
        )
      );
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <form onSubmit={handleConfirmDemo} className="space-y-4 pt-4 border-t border-[#ece0d8]">
      <div className="p-4 rounded-2xl border border-[#c5a059]/60 bg-[#fff8f5] space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ffdea5] text-[#261900] text-[10px] font-bold uppercase tracking-wider">
            <FlaskConical className="w-3 h-3 text-[#775a19]" />
            {lang === 'ko' ? '데모 시뮬레이션 · 실제 청구 $0.00' : 'SANDBOX SIMULATION · $0.00 REAL CHARGE'}
          </span>
          <span className="font-mono text-[11px] text-[#737874]">
            Test Visa •••• 4242 · 12/28
          </span>
        </div>

        <p className="text-[11px] text-[#424844] leading-relaxed">
          {lang === 'ko'
            ? '실제 카드 청구 없이 결제 승인 → HMAC 서버 검증 → 실물 바코드/QR 발급 및 잔액 등록 과정을 테스트합니다.'
            : 'Simulates Stripe approval, triggers server HMAC verification, and issues a live scannable barcode & QR gift card.'}
        </p>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            disabled={isConfirming}
            onClick={() => {
              setSimOutcome('approve');
              setErrorMsg(null);
            }}
            className={`py-2.5 px-3 rounded-xl font-semibold transition cursor-pointer ${
              simOutcome === 'approve'
                ? 'bg-[#1b2e24] text-white shadow-sm'
                : 'bg-[#fef1e9] text-[#424844] border border-[#ece0d8]'
            }`}
          >
            {lang === 'ko' ? '결제 승인 시뮬레이션' : 'Approve Payment'}
          </button>
          <button
            type="button"
            disabled={isConfirming}
            onClick={() => {
              setSimOutcome('decline');
              setErrorMsg(null);
            }}
            className={`py-2.5 px-3 rounded-xl font-semibold transition cursor-pointer ${
              simOutcome === 'decline'
                ? 'bg-rose-700 text-white shadow-sm'
                : 'bg-[#fef1e9] text-[#424844] border border-[#ece0d8]'
            }`}
          >
            {lang === 'ko' ? '카드 거절 시뮬레이션' : 'Simulate Card Decline'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isConfirming}
          className="px-4 py-3.5 rounded-xl border border-[#c2c8c2] text-[#424844] text-xs font-semibold hover:bg-[#fef1e9] transition cursor-pointer"
        >
          {lang === 'ko' ? '이전 단계' : 'Back'}
        </button>

        <button
          type="submit"
          disabled={isConfirming}
          className="flex-1 py-3.5 rounded-xl bg-[#775a19] hover:bg-[#5d4201] text-white font-semibold text-sm tracking-wide transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {isConfirming ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{lang === 'ko' ? '데모 결제 확인 및 발급 중...' : 'Simulating & Issuing Card...'}</span>
            </>
          ) : (
            <>
              <FlaskConical className="w-4 h-4 text-[#ffdea5]" />
              <span>
                ${formatUsd(finalChargeAmount)}{' '}
                {lang === 'ko' ? '데모 결제 승인 및 카드 발급' : 'Confirm Demo Payment & Issue'}
              </span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}

export default function GiftCardForm({
  amount,
  setAmount,
  discountRate,
  recipientName,
  setRecipientName,
  designId,
  setDesignId,
  lang,
  demoCheckoutAvailable = false,
  onOpenVoucher,
}: GiftCardFormProps) {
  const [recipientType, setRecipientType] = useState<'self' | 'gift'>('gift');
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [message, setMessage] = useState('');
  const [customAmount, setCustomAmount] = useState('');
  const [isCustom, setIsCustom] = useState(false);

  // 예약 발송 옵션
  const [deliveryMode, setDeliveryMode] = useState<'immediate' | 'scheduled'>('immediate');
  const [scheduledDate, setScheduledDate] = useState('');
  const tomorrowEst = useSyncExternalStore(emptySubscribe, getTomorrowEstDate, () => '');

  // 데모 결제 시뮬레이션 모드 스위치 (스테이징 전용: production/pk_live_에서는 항상 비활성)
  const canUseDemoMode = !isLivePublishableKey && Boolean(demoCheckoutAvailable);
  const [demoModeEnabled, setDemoModeEnabled] = useState<boolean>(true);
  const [isDemoIntent, setIsDemoIntent] = useState<boolean>(false);

  // 간편 로그인 (Google · Apple) 상태
  const [socialUser, setSocialUser] = useState<{
    email: string;
    displayName: string;
    provider: SocialAuthProviderType;
  } | null>(null);
  const [socialLoading, setSocialLoading] = useState<SocialAuthProviderType | null>(null);
  const [socialError, setSocialError] = useState<string | null>(null);
  const authConfigured = isFirebaseClientAuthConfigured();

  // PaymentIntent 단계 상태
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [paymentIntentId, setPaymentIntentId] = useState<string | null>(null);
  const [authorizedCharge, setAuthorizedCharge] = useState<number | null>(null);
  const [isCreatingIntent, setIsCreatingIntent] = useState(false);
  const [formError, setFormError] = useState<{ ko: string; en: string } | string | null>(null);

  // 발급 완료 모달 상태
  const [issuedCard, setIssuedCard] = useState<GiftCard | null>(null);
  const [issuedDelivery, setIssuedDelivery] = useState<DeliveryChannelInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // 모바일 OAuth 리다이렉트 복귀 시 입력 상태 및 로그인 계정 자동 복원 (PITFALL-011 & PITFALL-018 준수)
  useEffect(() => {
    if (!authConfigured) return;
    let cancelled = false;

    const applySignedInUser = (
      user: SocialSignInResult,
      restored: PersistedGiftCardAuthState | null
    ) => {
      if (cancelled) return;
      const resolvedProvider: SocialAuthProviderType = user.provider === 'apple' ? 'apple' : 'google';
      setSocialUser({
        email: user.email,
        displayName: user.displayName,
        provider: resolvedProvider,
      });
      setSocialError(null);
      if (restored) {
        if (restored.isCustom) {
          setIsCustom(true);
          setCustomAmount(restored.customAmount || '');
        }
        if (typeof restored.amount === 'number' && restored.amount >= 20 && restored.amount <= 2000) {
          setAmount(restored.amount);
        }
        if (restored.designId) setDesignId(restored.designId);
        if (restored.recipientType === 'self' || restored.recipientType === 'gift') {
          setRecipientType(restored.recipientType);
        }
        if (restored.recipientName) setRecipientName(restored.recipientName);
        if (restored.recipientEmail) setRecipientEmail(restored.recipientEmail);
        if (restored.recipientPhone) setRecipientPhone(restored.recipientPhone);
        if (restored.buyerPhone) setBuyerPhone(restored.buyerPhone);
        if (restored.message) setMessage(restored.message);
        if (restored.deliveryMode === 'scheduled' || restored.deliveryMode === 'immediate') {
          setDeliveryMode(restored.deliveryMode);
        }
        if (restored.scheduledDate) setScheduledDate(restored.scheduledDate);
        const nextBuyerName = restored.buyerName || user.displayName || '';
        const nextBuyerEmail = user.email || restored.buyerEmail || '';
        setBuyerName(nextBuyerName);
        setBuyerEmail(nextBuyerEmail);
        if (restored.recipientType === 'self' && nextBuyerName) {
          setRecipientName(nextBuyerName);
        }
      } else {
        setBuyerEmail((prev) => prev || user.email);
        if (user.displayName) {
          setBuyerName((prev) => prev || user.displayName);
        }
      }
    };

    consumeGoogleRedirectResult()
      .then((res) => {
        if (cancelled) return;
        const restored = consumeGiftCardAuthState();
        if (res) {
          applySignedInUser(res, restored);
        } else if (restored) {
          // Restore form state even if redirect was cancelled
          if (restored.buyerName) setBuyerName(restored.buyerName);
          if (restored.buyerEmail) setBuyerEmail(restored.buyerEmail);
          if (restored.recipientName) setRecipientName(restored.recipientName);
          if (restored.recipientEmail) setRecipientEmail(restored.recipientEmail);
          if (restored.message) setMessage(restored.message);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSocialError(mapFirebaseAuthError(err, lang, 'google'));
        }
      });

    const unsub = subscribeBookingAuthState((user) => {
      if (cancelled || !user) return;
      const resolvedProvider: SocialAuthProviderType = user.provider === 'apple' ? 'apple' : 'google';
      setSocialUser({
        email: user.email,
        displayName: user.displayName,
        provider: resolvedProvider,
      });
      setBuyerEmail((prev) => prev || user.email);
      if (user.displayName) {
        setBuyerName((prev) => prev || user.displayName);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [authConfigured, lang, setAmount, setDesignId, setRecipientName]);

  const handleSocialSignIn = async (providerType: SocialAuthProviderType) => {
    setSocialLoading(providerType);
    setSocialError(null);
    saveGiftCardAuthState({
      amount,
      customAmount,
      isCustom,
      designId,
      recipientType,
      recipientName,
      recipientEmail,
      recipientPhone,
      buyerName,
      buyerEmail,
      buyerPhone,
      message,
      deliveryMode,
      scheduledDate,
      savedAt: Date.now(),
    });
    try {
      const res =
        providerType === 'apple'
          ? await signInWithAppleForAuth()
          : await signInWithGoogleForBooking();

      if (res.redirected) {
        return;
      }
      if (res.handoffToAuthDomain && typeof window !== 'undefined') {
        window.location.assign(`https://${res.handoffToAuthDomain}${window.location.pathname}${window.location.search}`);
        return;
      }

      const resolvedProvider: SocialAuthProviderType = res.provider || providerType;
      setSocialUser({
        email: res.email,
        displayName: res.displayName,
        provider: resolvedProvider,
      });
      setBuyerEmail(res.email);
      if (res.displayName) {
        setBuyerName((prev) => prev.trim() || res.displayName);
        if (recipientType === 'self') {
          setRecipientName(res.displayName);
        }
      }
    } catch (err: unknown) {
      setSocialError(mapFirebaseAuthError(err, lang, providerType));
    } finally {
      setSocialLoading(null);
    }
  };

  const handleSocialSignOut = async () => {
    try {
      await signOutBookingAuth();
    } catch {
      // Ignore sign-out errors
    }
    setSocialUser(null);
    setSocialError(null);
  };

  const rawCustomNumber = Number(customAmount) || 0;
  const isCustomValid = rawCustomNumber >= 20 && rawCustomNumber <= 2000;
  const currentFaceValue = isCustom ? (isCustomValid ? rawCustomNumber : 0) : amount;
  const discountAmount = Math.round(currentFaceValue * (discountRate / 100) * 100) / 100;
  const finalChargeAmount = Math.round((currentFaceValue - discountAmount) * 100) / 100;
  const todayDateKey = useSyncExternalStore(
    emptySubscribe,
    getTodayKeySnapshot,
    () => '2026-01-01'
  );
  const { seasonal: seasonalDesigns, general: generalDesigns } =
    getOrderedVisibleCardDesigns(todayDateKey);
  const currentDesign = getCardDesign(designId);

  const handleCheckoutCancel = () => {
    setClientSecret(null);
    setPaymentIntentId(null);
    setAuthorizedCharge(null);
    setIsDemoIntent(false);
  };

  const handleCheckoutSuccess = (result: IssuedCheckoutResult) => {
    setIssuedCard(result.giftCard);
    setIssuedDelivery(result.delivery ?? null);
    handleCheckoutCancel();
    confetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 },
    });
  };

  const buildCheckoutProps = (intentId: string): CheckoutStepProps => ({
    paymentIntentId: intentId,
    finalChargeAmount: authorizedCharge ?? finalChargeAmount,
    currentFaceValue,
    designId,
    buyerName: buyerName.trim(),
    buyerEmail: buyerEmail.trim(),
    buyerPhone: buyerPhone.trim(),
    recipientType,
    recipientName: recipientType === 'gift' ? recipientName.trim() : buyerName.trim(),
    recipientEmail: recipientType === 'gift' ? recipientEmail.trim() : buyerEmail.trim(),
    recipientPhone: recipientType === 'gift' ? recipientPhone.trim() : buyerPhone.trim(),
    message: message.trim(),
    scheduledDeliveryDate: deliveryMode === 'scheduled' ? scheduledDate : '',
    lang,
    onCancel: handleCheckoutCancel,
    onSuccess: handleCheckoutSuccess,
  });

  const handleSelectPreset = (val: number) => {
    setIsCustom(false);
    setCustomAmount('');
    setFormError(null);
    setAmount(val);
    setClientSecret(null);
    setAuthorizedCharge(null);
    setIsDemoIntent(false);
  };

  const handleCustomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
    setCustomAmount(val);
    setIsCustom(true);
    const numeric = Number(val);
    const valid = val !== '' && numeric >= 20 && numeric <= 2000;
    setAmount(valid ? numeric : 0);
    setFormError(
      val !== '' && !valid
        ? {
            ko: '금액은 $20 ~ $2,000 사이로 입력해 주세요.',
            en: 'Please choose an amount between $20 and $2,000.',
          }
        : null
    );
    setClientSecret(null);
    setAuthorizedCharge(null);
    setIsDemoIntent(false);
  };

  // 1단계: 서버에 실제 Stripe PaymentIntent(또는 데모 인텐트) 생성 요청
  const handlePrepareCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (currentFaceValue < 20 || currentFaceValue > 2000) {
      setFormError({
        ko: '금액은 $20 ~ $2,000 사이로 입력해 주세요.',
        en: 'Please choose an amount between $20 and $2,000.',
      });
      return;
    }

    if (!buyerName.trim() || !isValidEmail(buyerEmail)) {
      setFormError({
        ko: '구매자 성함과 유효한 이메일 주소를 입력해 주세요.',
        en: 'Please enter your name and a valid email address.',
      });
      return;
    }

    if (recipientType === 'gift' && (!recipientName.trim() || !isValidEmail(recipientEmail))) {
      setFormError({
        ko: '받는 분 성함과 유효한 이메일 주소를 입력해 주세요.',
        en: 'Please enter the recipient name and a valid email address.',
      });
      return;
    }

    if (deliveryMode === 'scheduled' && !scheduledDate) {
      setFormError({
        ko: '예약 발송 날짜를 선택해 주세요.',
        en: 'Please select a scheduled delivery date.',
      });
      return;
    }

    const useDemo = canUseDemoMode && demoModeEnabled;

    if (!stripePromise && !useDemo) {
      setFormError(
        canUseDemoMode
          ? {
              ko: '유효한 Stripe 공개키(NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: pk_test_ 또는 pk_live_)가 설정되지 않았습니다. 테스트하려면 아래 데모 시뮬레이션 스위치를 켜 주세요.',
              en: 'Stripe Publishable Key (pk_test_ or pk_live_) is not configured yet. Enable the Demo Simulation switch below to test.',
            }
          : {
              ko: '온라인 카드 결제 준비 중입니다 (Stripe Live Key 연결 대기 중).',
              en: 'Online card checkout will open once live Stripe keys are connected.',
            }
      );
      return;
    }

    setIsCreatingIntent(true);

    try {
      const intentRes = await fetch('/api/create-payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          faceValue: currentFaceValue,
          designId,
          buyerName: buyerName.trim(),
          buyerEmail: buyerEmail.trim(),
          buyerPhone: buyerPhone.trim(),
          recipientType,
          recipientName: recipientType === 'gift' ? recipientName.trim() : buyerName.trim(),
          recipientEmail: recipientType === 'gift' ? recipientEmail.trim() : buyerEmail.trim(),
          recipientPhone: recipientType === 'gift' ? recipientPhone.trim() : buyerPhone.trim(),
          message: message.trim(),
          scheduledDeliveryDate: deliveryMode === 'scheduled' ? scheduledDate : '',
          demoMode: useDemo,
        }),
      });

      const intentData = await intentRes.json();
      if (!intentRes.ok) {
        throw new Error(intentData.error || 'Failed to initialize Stripe payment.');
      }

      setClientSecret(intentData.clientSecret);
      setPaymentIntentId(intentData.paymentIntentId);
      setIsDemoIntent(Boolean(intentData.demoMode));
      setAuthorizedCharge(
        typeof intentData.chargeAmount === 'number' ? intentData.chargeAmount : finalChargeAmount
      );
    } catch (err: unknown) {
      setFormError(
        getErrorMessage(
          err,
          lang === 'ko' ? '결제 초기화 중 오류가 발생했습니다.' : 'Error initializing payment.'
        )
      );
    } finally {
      setIsCreatingIntent(false);
    }
  };

  const copyCode = () => {
    if (!issuedCard) return;
    navigator.clipboard.writeText(issuedCard.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const copyVoucherLink = () => {
    if (!issuedCard || typeof window === 'undefined') return;
    const url = `${window.location.origin}/?card=${encodeURIComponent(issuedCard.code)}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const issuedDesign = getCardDesign(issuedCard?.designId);

  return (
    <div
      id="buy-section"
      className="bg-white rounded-3xl p-6 sm:p-8 lg:p-9 border border-[#ece0d8] luxury-card-shadow space-y-8 scroll-mt-32"
    >
      <div className="space-y-8">
        {/* STEP 1: 금액 선택 */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[#061910] text-white flex items-center justify-center text-[11px] font-bold">
                1
              </span>
              <h2 className="font-serif-luxury text-xl sm:text-2xl font-medium text-[#061910]">
                {lang === 'ko' ? '기프트 카드 금액 선택' : 'Select Stored Value'}
              </h2>
            </div>
            {discountRate > 0 && (
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#775a19]">
                {lang === 'ko'
                  ? `기프트카드 ${discountRate}% 할인 + 시술 15% 할인 + Free Korean Aroma Glow Facial ($100)`
                  : `${discountRate}% OFF GIFT CARD + 15% OFF SERVICE + Free Korean Aroma Glow Facial ($100)`}
              </span>
            )}
          </div>

          {/* Black Friday Special Promotion Callout */}
          <div className="p-3.5 rounded-2xl bg-[#fff8f5] border border-[#e5c9a8] flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-[#775a19]">
              <Sparkles className="w-4 h-4 text-[#e9c176] shrink-0" />
              <div>
                <span className="font-bold">
                  {lang === 'ko'
                    ? 'Black Friday Special (11월 30일까지 · Through Nov 30)'
                    : 'Black Friday Special · Through Nov 30'}
                </span>
                <p className="text-[11px] text-[#424844] mt-0.5">
                  {lang === 'ko'
                    ? '$200 기프트카드를 $160에 구매 + 11/30까지 예약 시 시술 15% 할인 & Free Korean Aroma Glow Facial ($100) 증정 ($330 상당 혜택)'
                    : 'Buy a $200 Gift Card for $160 + Book by Nov 30 for 15% Off Service & Free Korean Aroma Glow Facial ($100) ($330 Total Value)'}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#ffdea5] text-[#261900] text-[10px] font-bold uppercase tracking-wider shrink-0 hidden sm:inline-block">
              20% OFF + Gift
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {AMOUNT_PRESETS.map((preset) => {
              const val = preset.value;
              const discounted = Math.round(val * (1 - discountRate / 100) * 100) / 100;
              const savings = Math.round((val - discounted) * 100) / 100;
              const isSelected = !isCustom && amount === val;

              return (
                <button
                  key={val}
                  type="button"
                  disabled={Boolean(clientSecret)}
                  onClick={() => handleSelectPreset(val)}
                  className={`relative text-left p-4 rounded-2xl transition-all flex flex-col justify-between gap-2.5 cursor-pointer disabled:opacity-60 ${
                    isSelected
                      ? 'bg-[#f8ece4] ring-2 ring-[#775a19] shadow-sm'
                      : 'bg-[#fef1e9]/70 hover:bg-[#f8ece4] border border-[#ece0d8]'
                  }`}
                >
                  {preset.popular && (
                    <span className="absolute -top-2.5 right-4 px-2.5 py-0.5 rounded-full bg-[#775a19] text-[#fff8f5] text-[10px] font-bold uppercase tracking-wider shadow-sm">
                      {lang === 'ko' ? '인기 선택' : 'Most Gifted'}
                    </span>
                  )}

                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-serif-luxury text-2xl font-semibold text-[#061910] block leading-tight">
                        ${val}{' '}
                        <span className="font-sans text-xs font-normal text-[#424844]">
                          {lang === 'ko' ? '액면가' : 'Value'}
                        </span>
                      </span>
                      {discountRate > 0 && (
                        <span className="text-xs font-semibold text-[#775a19] block mt-0.5">
                          {lang === 'ko' ? `실제 결제 $${discounted}` : `Pay $${discounted.toFixed(0)}`}
                        </span>
                      )}
                    </div>
                    {discountRate > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#ffdea5] text-[#261900] text-[10px] font-bold uppercase tracking-wide shrink-0">
                        {lang === 'ko' ? `-$${savings} 할인` : `Save $${savings}`}
                      </span>
                    ) : (
                      <CheckCircle2
                        className={`w-4 h-4 transition-opacity ${
                          isSelected ? 'text-[#1b2e24] opacity-100' : 'opacity-20 text-[#737874]'
                        }`}
                      />
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#c2c8c2]/40 flex items-center justify-between text-[11px] text-[#424844]">
                    <span>{lang === 'ko' ? preset.tagKo : preset.tagEn}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#775a19] shrink-0" />}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Custom Denomination */}
          <div className="p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#061910]">
                {lang === 'ko' ? '직접 금액 입력 ($20 ~ $2,000)' : 'Or Enter Custom Amount ($20 ~ $2,000)'}
              </label>
              {isCustom && currentFaceValue >= 20 && (
                <span className="text-[11px] font-semibold text-[#775a19]">
                  {discountRate > 0
                    ? `$${formatUsd(currentFaceValue, 0)} → $${formatUsd(finalChargeAmount)}`
                    : `$${formatUsd(currentFaceValue)}`}
                </span>
              )}
            </div>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-serif-luxury text-lg font-semibold text-[#737874]">
                $
              </span>
              <input
                type="text"
                disabled={Boolean(clientSecret)}
                placeholder={lang === 'ko' ? '원하시는 금액 입력 (예: 250)' : 'e.g. 250'}
                value={customAmount}
                onChange={handleCustomChange}
                className={`w-full pl-8 pr-4 py-2.5 rounded-xl bg-white text-sm text-[#061910] font-medium transition focus:outline-none focus:ring-2 focus:ring-[#c5a059] disabled:opacity-60 ${
                  isCustom ? 'ring-2 ring-[#775a19]' : 'border border-[#c2c8c2]/70'
                }`}
              />
            </div>
          </div>
        </div>

        {/* STEP 2: 카드 디자인 선택 */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[#061910] text-white flex items-center justify-center text-[11px] font-bold">
                2
              </span>
              <h2 className="font-serif-luxury text-xl sm:text-2xl font-medium text-[#061910] flex items-center gap-2">
                <span>{lang === 'ko' ? '기프트 카드 디자인' : 'Choose Card Edition'}</span>
                <Palette className="w-4 h-4 text-[#775a19]" />
              </h2>
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#775a19]">
              {lang === 'ko' ? currentDesign.labelKo : currentDesign.labelEn}
            </span>
          </div>

          <div className="space-y-4">
            {seasonalDesigns.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#775a19]">
                    {lang === 'ko' ? '시즌 스페셜 에디션' : 'Season Edition'}
                  </span>
                  <span className="text-[10px] text-[#737874]">
                    {lang === 'ko' ? '다가오는 절기 (+60일)' : 'Upcoming Seasons (+60 days)'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {seasonalDesigns.map((design: CardDesign) => {
                    const selected = design.id === designId;
                    return (
                      <button
                        key={design.id}
                        type="button"
                        disabled={Boolean(clientSecret)}
                        onClick={() => setDesignId(design.id)}
                        className={`group relative rounded-2xl p-2.5 text-left transition-all cursor-pointer disabled:opacity-60 ${
                          selected
                            ? 'bg-[#f8ece4] ring-2 ring-[#775a19] shadow-sm'
                            : 'bg-[#fef1e9]/75 hover:bg-[#f8ece4] border border-[#ece0d8]'
                        }`}
                      >
                        <div
                          className={`relative h-14 rounded-xl bg-gradient-to-br ${design.gradientClass} p-2 flex flex-col justify-between mb-2 border ${design.borderClass} overflow-hidden`}
                        >
                          <div className="absolute inset-1 rounded-lg border border-white/15 pointer-events-none" />
                          <span className={`relative z-10 text-[11px] font-serif-luxury font-semibold truncate ${design.headlineTextClass}`}>
                            {lang === 'ko' ? design.headlineKo : design.headlineEn}
                          </span>
                          <span className={`relative z-10 text-[7px] uppercase tracking-[0.16em] font-semibold ${design.accentTextClass}`}>
                            K-headspa &amp; wellness
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-semibold text-[#061910] leading-snug break-words">
                            {lang === 'ko' ? design.labelKo : design.labelEn}
                          </span>
                          {selected && <Check className="w-3 h-3 text-[#775a19] shrink-0" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#424844]">
                  {lang === 'ko' ? '일반 기프트 카드' : 'Everyday Warm Wishes'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {generalDesigns.map((design: CardDesign) => {
                  const selected = design.id === designId;
                  return (
                    <button
                      key={design.id}
                      type="button"
                      disabled={Boolean(clientSecret)}
                      onClick={() => setDesignId(design.id)}
                      className={`group relative rounded-2xl p-2.5 text-left transition-all cursor-pointer disabled:opacity-60 ${
                        selected
                          ? 'bg-[#f8ece4] ring-2 ring-[#775a19] shadow-sm'
                          : 'bg-[#fef1e9]/75 hover:bg-[#f8ece4] border border-[#ece0d8]'
                      }`}
                    >
                      <div
                        className={`relative h-14 rounded-xl bg-gradient-to-br ${design.gradientClass} p-2 flex flex-col justify-between mb-2 border ${design.borderClass} overflow-hidden`}
                      >
                        <div
                          className={`absolute inset-1 rounded-lg border pointer-events-none ${
                            design.isLightSurface ? 'border-[#8c6229]/20' : 'border-white/15'
                          }`}
                        />
                        <span className={`relative z-10 text-[11px] font-serif-luxury font-semibold truncate ${design.headlineTextClass}`}>
                          {lang === 'ko' ? design.headlineKo : design.headlineEn}
                        </span>
                        <span className={`relative z-10 text-[7px] uppercase tracking-[0.16em] font-semibold ${design.accentTextClass}`}>
                          K-headspa &amp; wellness
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-[#061910] leading-snug break-words">
                          {lang === 'ko' ? design.labelKo : design.labelEn}
                        </span>
                        {selected && <Check className="w-3 h-3 text-[#775a19] shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* STEP 3: 수신자 및 연락처 설정 */}
        <div className="space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[#061910] text-white flex items-center justify-center text-[11px] font-bold">
              3
            </span>
            <h2 className="font-serif-luxury text-xl sm:text-2xl font-medium text-[#061910]">
              {lang === 'ko' ? '받는 분 정보 및 선물 메시지' : 'Recipient & Personal Note'}
            </h2>
          </div>

          {/* 간편 로그인 (Google · Apple) — 구매자 성함·이메일 자동 입력 */}
          <div
            data-testid="giftcard-social-signin"
            className="p-3.5 sm:p-4 rounded-2xl bg-[#fff8f5] border border-[#ece0d8] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#775a19]">
                {lang === 'ko' ? '간편 로그인 (선택)' : 'Quick Sign-In (Optional)'}
              </span>
              <span className="text-[11px] text-[#5c6560]">
                {lang === 'ko'
                  ? 'Google 또는 Apple 계정으로 구매자 정보를 자동 입력합니다'
                  : 'Autofill your name & receipt email with Google or Apple'}
              </span>
            </div>

            {socialUser ? (
              <div className="p-3 rounded-xl bg-[#f4f8f5] border border-[#1b2e24]/25 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#061910] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      {socialUser.provider === 'apple'
                        ? lang === 'ko'
                          ? 'Apple 계정 연결됨'
                          : 'Signed in with Apple'
                        : lang === 'ko'
                          ? 'Google 계정 연결됨'
                          : 'Signed in with Google'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#424844] truncate mt-0.5">
                    {socialUser.displayName ? `${socialUser.displayName} · ` : ''}
                    {socialUser.email}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={Boolean(clientSecret)}
                  onClick={handleSocialSignOut}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white text-[11px] font-semibold text-[#424844] hover:text-[#061910] cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <LogOut className="w-3 h-3" />
                  <span>{lang === 'ko' ? '로그아웃' : 'Sign out'}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="giftcard-google-signin"
                  disabled={Boolean(clientSecret) || socialLoading !== null || !authConfigured}
                  onClick={() => handleSocialSignIn('google')}
                  className="w-full py-2.5 px-3.5 rounded-xl border border-[#d6c9bf] bg-white hover:bg-[#fef1e9] text-xs font-semibold text-[#061910] flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>
                    {socialLoading === 'google'
                      ? lang === 'ko'
                        ? 'Google 연결 중...'
                        : 'Connecting Google...'
                      : lang === 'ko'
                        ? 'Google로 계속하기'
                        : 'Continue with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="giftcard-apple-signin"
                  disabled={Boolean(clientSecret) || socialLoading !== null || !authConfigured}
                  onClick={() => handleSocialSignIn('apple')}
                  className="w-full py-2.5 px-3.5 rounded-xl border border-[#061910] bg-[#061910] hover:bg-[#1b2e24] text-xs font-semibold text-white flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45Z" />
                  </svg>
                  <span>
                    {socialLoading === 'apple'
                      ? lang === 'ko'
                        ? 'Apple 연결 중...'
                        : 'Connecting Apple...'
                      : lang === 'ko'
                        ? 'Apple로 계속하기'
                        : 'Continue with Apple'}
                  </span>
                </button>
              </div>
            )}

            {socialError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-700 font-medium">
                {socialError}
              </div>
            )}
          </div>

          <div className="inline-flex p-1 rounded-full bg-[#fef1e9] border border-[#ece0d8] text-xs font-semibold">
            <button
              type="button"
              disabled={Boolean(clientSecret)}
              onClick={() => {
                setRecipientType('gift');
                setRecipientName('');
              }}
              className={`flex items-center gap-2 py-2 px-5 rounded-full transition cursor-pointer disabled:opacity-60 ${
                recipientType === 'gift'
                  ? 'bg-[#061910] text-white shadow-sm'
                  : 'text-[#424844] hover:text-[#061910]'
              }`}
            >
              <Gift className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '선물하기 (타인)' : 'Someone else'}</span>
            </button>

            <button
              type="button"
              disabled={Boolean(clientSecret)}
              onClick={() => {
                setRecipientType('self');
                setRecipientName(buyerName);
              }}
              className={`flex items-center gap-2 py-2 px-5 rounded-full transition cursor-pointer disabled:opacity-60 ${
                recipientType === 'self'
                  ? 'bg-[#061910] text-white shadow-sm'
                  : 'text-[#424844] hover:text-[#061910]'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '나에게 보내기 (본인)' : 'For Myself'}</span>
            </button>
          </div>

          {recipientType === 'gift' ? (
            <div className="space-y-3 text-xs">
              <div className="p-4 sm:p-5 bg-[#fef1e9] rounded-2xl border border-[#ece0d8] space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#775a19] block">
                  {lang === 'ko' ? '받는 분 정보 (이메일 바우처 발송)' : 'Recipient Details (Email Voucher Delivery)'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#424844] font-medium mb-1">
                      {lang === 'ko' ? '받는 분 성함 *' : 'Recipient Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      disabled={Boolean(clientSecret)}
                      placeholder={lang === 'ko' ? '받으실 분 성함' : 'e.g. Jane Doe'}
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-white text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] disabled:bg-[#f2e6de]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#424844] font-medium mb-1">
                      {lang === 'ko' ? '받는 분 이메일 *' : 'Recipient Email *'}
                    </label>
                    <input
                      type="email"
                      required
                      disabled={Boolean(clientSecret)}
                      placeholder="recipient@example.com"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-white text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] disabled:bg-[#f2e6de]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[#424844] font-medium mb-1 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#775a19]" />
                    <span>
                      {lang === 'ko'
                        ? '받는 분 연락처 (선택 — 문자 바우처 발송)'
                        : 'Recipient Phone Number (Optional — SMS Voucher)'}
                    </span>
                  </label>
                  <input
                    type="tel"
                    disabled={Boolean(clientSecret)}
                    placeholder="+1 (201) 555-0123"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-white text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] disabled:bg-[#f2e6de]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#424844] font-medium mb-1">
                    {lang === 'ko' ? '보내는 분 성함 *' : 'Sender Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(clientSecret)}
                    placeholder={lang === 'ko' ? '보내시는 분 성함' : 'Your full name'}
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-[#fef1e9]/60 text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] focus:bg-white disabled:bg-[#f2e6de]"
                  />
                </div>
                <div>
                  <label className="block text-[#424844] font-medium mb-1">
                    {lang === 'ko' ? '구매자 이메일 (결제 영수증 수령) *' : 'Your Email (Receipt) *'}
                  </label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(clientSecret)}
                    placeholder="you@example.com"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-[#fef1e9]/60 text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] focus:bg-white disabled:bg-[#f2e6de]"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 sm:p-5 bg-[#fef1e9] rounded-2xl border border-[#ece0d8] space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#424844] font-medium mb-1">
                    {lang === 'ko' ? '성함 *' : 'Your Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(clientSecret)}
                    placeholder={lang === 'ko' ? '성함 입력' : 'Full name'}
                    value={buyerName}
                    onChange={(e) => {
                      setBuyerName(e.target.value);
                      setRecipientName(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-white text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] disabled:bg-[#f2e6de]"
                  />
                </div>
                <div>
                  <label className="block text-[#424844] font-medium mb-1">
                    {lang === 'ko' ? '이메일 (바우처 및 영수증 수신) *' : 'Email (Voucher & Receipt) *'}
                  </label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(clientSecret)}
                    placeholder="you@example.com"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-white text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] disabled:bg-[#f2e6de]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#424844] font-medium mb-1 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#775a19]" />
                  <span>
                    {lang === 'ko'
                      ? '휴대폰 번호 (선택 입력)'
                      : 'Mobile Phone (Optional)'}
                  </span>
                </label>
                <input
                  type="tel"
                  disabled={Boolean(clientSecret)}
                  placeholder="+1 (201) 555-0123"
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-white text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] disabled:bg-[#f2e6de]"
                />
              </div>
            </div>
          )}

          {/* 선물 메시지 + 영감 칩 */}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-[#424844] font-medium">
                {lang === 'ko' ? '개인 메시지 (선택)' : 'Personal Message (Optional)'}
              </label>
              <span className="text-[10px] text-[#737874] tabular-nums">
                {message.length}/250
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={250}
              disabled={Boolean(clientSecret)}
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, 250))}
              placeholder={
                lang === 'ko'
                  ? '따뜻한 헤드스파 힐링을 선물합니다.'
                  : 'Thank you! Enjoy a relaxing head spa session.'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2]/80 bg-[#fef1e9]/60 text-[#201b16] focus:outline-none focus:ring-2 focus:ring-[#c5a059] focus:bg-white disabled:bg-[#f2e6de]"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737874] mr-1">
                {lang === 'ko' ? '추천 문구:' : 'Quick notes:'}
              </span>
              {MESSAGE_INSPIRATIONS.map((item) => (
                <button
                  key={item.labelEn}
                  type="button"
                  disabled={Boolean(clientSecret)}
                  onClick={() => setMessage(lang === 'ko' ? item.textKo : item.textEn)}
                  className="px-2.5 py-1 rounded-full bg-[#f8ece4] hover:bg-[#ffdea5] text-[11px] font-medium text-[#424844] hover:text-[#061910] transition cursor-pointer disabled:opacity-50"
                >
                  {lang === 'ko' ? item.labelKo : item.labelEn}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* STEP 4: 발송 시점 선택 */}
        <div className="space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[#061910] text-white flex items-center justify-center text-[11px] font-bold">
              4
            </span>
            <h2 className="font-serif-luxury text-xl sm:text-2xl font-medium text-[#061910] flex items-center gap-2">
              <span>{lang === 'ko' ? '발송 시점 선택' : 'Dispatch Schedule'}</span>
              <CalendarClock className="w-4 h-4 text-[#775a19]" />
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <button
              type="button"
              disabled={Boolean(clientSecret)}
              onClick={() => {
                setDeliveryMode('immediate');
                setScheduledDate('');
              }}
              className={`p-4 rounded-2xl text-left transition cursor-pointer disabled:opacity-60 ${
                deliveryMode === 'immediate'
                  ? 'bg-[#f8ece4] ring-2 ring-[#775a19] shadow-sm'
                  : 'bg-[#fef1e9]/75 hover:bg-[#f8ece4] border border-[#ece0d8]'
              }`}
            >
              <span className="font-bold text-[#061910] block">
                {lang === 'ko' ? '결제 즉시 발송' : 'Send Immediately'}
              </span>
              <span className="text-[11px] text-[#424844] block mt-0.5">
                {lang === 'ko' ? '결제 확인 직후 이메일로 즉시 전달' : 'Emailed right after payment confirmation'}
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(clientSecret)}
              onClick={() => {
                setDeliveryMode('scheduled');
                if (!scheduledDate) setScheduledDate(tomorrowEst);
              }}
              className={`p-4 rounded-2xl text-left transition cursor-pointer disabled:opacity-60 ${
                deliveryMode === 'scheduled'
                  ? 'bg-[#f8ece4] ring-2 ring-[#775a19] shadow-sm'
                  : 'bg-[#fef1e9]/75 hover:bg-[#f8ece4] border border-[#ece0d8]'
              }`}
            >
              <span className="font-bold text-[#061910] block">
                {lang === 'ko' ? '발송 날짜 예약' : 'Schedule for Later'}
              </span>
              <span className="text-[11px] text-[#424844] block mt-0.5">
                {lang === 'ko' ? '기념일 오전 8:00 EST 자동 발송' : 'Auto-delivered 8:00 AM EST on chosen date'}
              </span>
            </button>
          </div>

          {deliveryMode === 'scheduled' && (
            <div className="p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] space-y-1.5 text-xs">
              <label className="block text-[#061910] font-semibold">
                {lang === 'ko' ? '예약 발송일' : 'Scheduled delivery date'}
              </label>
              <input
                type="date"
                min={tomorrowEst}
                disabled={Boolean(clientSecret)}
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-[#c2c8c2] bg-white focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
              />
              <p className="text-[11px] text-[#775a19]">
                {lang === 'ko'
                  ? '예약일 오전 8:00 AM EST에 이메일로 자동 발송됩니다.'
                  : 'Delivered via Email at 8:00 AM EST on the scheduled date.'}
              </p>
            </div>
          )}
        </div>

        {/* Atelier Order Summary Receipt Card */}
        <div className="p-5 sm:p-6 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#c2c8c2]/50">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#061910]">
              <Receipt className="w-4 h-4 text-[#775a19]" />
              {lang === 'ko' ? '주문 요약 영수증' : 'Atelier Order Summary'}
            </span>
            <span className="text-[11px] text-[#737874] font-medium">
              {lang === 'ko' ? '유효기간 무제한' : 'No Expiration · Zero Fees'}
            </span>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-start justify-between gap-3 text-[#424844]">
              <span className="min-w-0">{lang === 'ko' ? '기프트 카드 충전 액면가' : 'Card Stored Value'}</span>
              <span className="font-semibold text-[#061910] shrink-0 whitespace-nowrap tabular-nums">
                ${formatUsd(currentFaceValue)}
              </span>
            </div>

            {discountRate > 0 && (
              <div className="flex items-start justify-between gap-3 text-[#775a19] font-semibold">
                <span className="flex items-start gap-1.5 min-w-0 flex-1 leading-snug">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">
                    {lang === 'ko'
                      ? `블랙 프라이데이 스페셜 프로모션 (${discountRate}% 할인 · 11월 30일까지)`
                      : `Black Friday Special (${discountRate}% OFF · Through Nov 30)`}
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums">-${formatUsd(discountAmount)}</span>
              </div>
            )}

            <div className="flex items-start justify-between gap-3 text-[#424844]">
              <span className="min-w-0">
                {lang === 'ko' ? '이메일 디지털 바코드 · QR 바우처 발급' : 'Email Digital Barcode & QR Pass'}
              </span>
              <span className="font-medium text-[#1b2e24] shrink-0 whitespace-nowrap">
                {lang === 'ko' ? '무료 ($0.00)' : 'Complimentary'}
              </span>
            </div>

            <div className="flex justify-between items-baseline pt-3 border-t border-dashed border-[#c2c8c2]">
              <div>
                <span className="text-sm font-bold text-[#061910] block">
                  {lang === 'ko' ? '최종 Stripe 결제 금액' : 'Total Stripe Charge'}
                </span>
                <span className="text-[11px] text-[#737874]">
                  {lang === 'ko' ? 'Manhattan · Norwood · Fort Lee 공통' : 'Redeemable across all 3 studios'}
                </span>
              </div>
              <span className="font-serif-luxury text-3xl sm:text-4xl font-semibold text-[#061910]">
                ${formatUsd(finalChargeAmount)}
              </span>
            </div>
          </div>

          {/* 데모 시뮬레이션 모드 스위치 (스테이징 테스트용: production에서는 미노출) */}
          {canUseDemoMode && !clientSecret && (
            <div className="p-3.5 rounded-2xl bg-white border border-[#c5a059]/50 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#ffdea5] text-[#261900] flex items-center justify-center shrink-0 mt-0.5">
                  <FlaskConical className="w-4 h-4 text-[#775a19]" />
                </div>
                <div className="text-xs">
                  <span className="font-bold text-[#061910] block">
                    {lang === 'ko' ? '데모 결제 시뮬레이션 모드' : 'Demo Simulation Mode'}
                  </span>
                  <span className="text-[11px] text-[#424844] block">
                    {lang === 'ko'
                      ? 'ON: 카드 입력 없이 $0 즉시 발급 테스트 · OFF: Stripe 테스트 카드 결제창 사용'
                      : 'ON: Instant $0 simulated issuance · OFF: Use Stripe Test Card checkout'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={demoModeEnabled}
                onClick={() => {
                  setDemoModeEnabled((prev) => !prev);
                  setFormError(null);
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  demoModeEnabled ? 'bg-[#1b2e24]' : 'bg-[#c2c8c2]'
                }`}
                title="Toggle Demo Simulation Mode"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    demoModeEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          {formError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{typeof formError === 'string' ? formError : formError[lang]}</span>
            </div>
          )}

          {/* Stripe Elements / 데모 결제창 또는 결제 준비 버튼 */}
          {!clientSecret ? (
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={handlePrepareCheckout}
                disabled={isCreatingIntent || currentFaceValue < 20 || currentFaceValue > 2000}
                className={`w-full py-4 rounded-xl text-white font-semibold text-sm tracking-wide transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer ${
                  canUseDemoMode && demoModeEnabled
                    ? 'bg-[#775a19] hover:bg-[#5d4201]'
                    : 'bg-[#1b2e24] hover:bg-[#061910]'
                }`}
              >
                {isCreatingIntent ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {canUseDemoMode && demoModeEnabled
                        ? lang === 'ko'
                          ? '데모 결제 시뮬레이터 준비 중...'
                          : 'Initializing Demo Sandbox...'
                        : lang === 'ko'
                          ? 'Stripe 보안 결제창 불러오는 중...'
                          : 'Initializing Stripe...'}
                    </span>
                  </>
                ) : (
                  <>
                    {canUseDemoMode && demoModeEnabled ? (
                      <FlaskConical className="w-4 h-4 text-[#ffdea5]" />
                    ) : (
                      <CreditCard className="w-4 h-4 text-[#ffdea5]" />
                    )}
                    <span>
                      ${formatUsd(finalChargeAmount)}{' '}
                      {canUseDemoMode && demoModeEnabled
                        ? lang === 'ko'
                          ? '데모 결제 시뮬레이션 진행하기'
                          : 'Proceed with Demo Checkout'
                        : lang === 'ko'
                          ? 'Stripe 카드 결제 진행하기'
                          : 'Proceed to Secure Checkout'}
                    </span>
                  </>
                )}
              </button>
              <p className="text-center text-[11px] text-[#737874]">
                {canUseDemoMode && demoModeEnabled
                  ? lang === 'ko'
                    ? '데모 모드 활성 상태 · 실제 카드 청구가 발생하지 않으며 실운영(Live) 환경에서는 자동 비활성화됩니다.'
                    : 'Demo sandbox active · $0.00 real charge · Automatically disabled in live production.'
                  : lang === 'ko'
                    ? '256-bit 암호화 결제 · 기프트 카드는 구매 확정 후 환불이 불가합니다.'
                    : '256-bit SSL via Stripe · Gift card sales are final and non-refundable.'}
              </p>
            </div>
          ) : paymentIntentId && isDemoIntent ? (
            <DemoCheckoutStep {...buildCheckoutProps(paymentIntentId)} />
          ) : (
            stripePromise &&
            paymentIntentId && (
              <Elements
                stripe={stripePromise}
                options={{ clientSecret, locale: lang === 'ko' ? 'ko' : 'en' }}
              >
                <StripeCheckoutStep {...buildCheckoutProps(paymentIntentId)} />
              </Elements>
            )
          )}
        </div>
      </div>

      {/* 발급 완료 모달 */}
      {issuedCard && (
        <div className="fixed inset-0 bg-[#061910]/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#fff8f5] rounded-3xl max-w-lg w-full p-6 sm:p-8 text-center space-y-5 shadow-2xl border border-[#ece0d8] my-auto">
            <div className="w-14 h-14 rounded-full bg-[#d1e8d9] text-[#061910] mx-auto flex items-center justify-center">
              <Check className="w-7 h-7 stroke-[2.5]" />
            </div>

            <div>
              <span className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#775a19]">
                {lang === 'ko' ? issuedDesign.badgeKo : issuedDesign.badgeEn} · Payment Confirmed
              </span>
              <h3 className="font-serif-luxury text-2xl sm:text-3xl font-medium text-[#061910] mt-1">
                {lang === 'ko' ? '기프트 카드가 발급되었습니다!' : 'Your Gift Card is Ready!'}
              </h3>
              <p className="text-xs text-[#424844] mt-1">
                {issuedCard.deliveryStatus === 'PENDING_SCHEDULED'
                  ? lang === 'ko'
                    ? `${issuedCard.scheduledDeliveryDate} 오전 8:00(EST)에 예약 발송됩니다.`
                    : `Scheduled for delivery on ${issuedCard.scheduledDeliveryDate} at 8:00 AM EST.`
                  : issuedDelivery?.email?.sent && issuedDelivery?.sms?.sent
                    ? lang === 'ko'
                      ? '이메일과 문자(SMS)로 바코드 바우처가 발송되었습니다.'
                      : 'Delivered via Email and SMS.'
                    : issuedDelivery?.email?.sent || issuedCard.deliveryStatus === 'SENT'
                      ? lang === 'ko'
                        ? '이메일로 바코드 바우처가 발송되었습니다.'
                        : 'Delivered via Email.'
                      : issuedDelivery?.sms?.sent
                        ? lang === 'ko'
                          ? '문자(SMS)로 바코드 바우처가 발송되었습니다.'
                          : 'Delivered via SMS.'
                        : issuedCard.deliveryStatus === 'DISPATCHING' ||
                            issuedCard.deliveryStatus === 'SENDING'
                          ? lang === 'ko'
                            ? '이메일로 바코드 바우처가 발송 처리 중입니다.'
                            : 'Your barcode voucher email is being delivered.'
                          : issuedCard.deliveryStatus === 'PARTIAL'
                            ? lang === 'ko'
                              ? '일부 연락처 채널(이메일 또는 SMS)로 발송되었습니다.'
                              : 'Delivered to available contact channel.'
                            : lang === 'ko'
                              ? '자동 발송 API 키 연결 전 상태입니다. 아래 바우처 링크를 복사해 바로 전달하세요.'
                              : 'Auto-delivery keys not connected yet. Share the voucher link below.'}
              </p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-[#ece0d8] text-left space-y-4">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div>
                  <span className="text-[10px] text-[#737874] uppercase font-bold block mb-1">
                    Redemption Code
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base sm:text-lg font-bold text-[#061910] tracking-wider">
                      {issuedCard.code}
                    </span>
                    <button
                      type="button"
                      onClick={copyCode}
                      className="p-1.5 rounded-lg border border-[#c2c8c2] hover:bg-[#fef1e9] text-[#424844] transition cursor-pointer"
                      title="Copy code"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {issuedCard.qrCodeDataUrl && (
                  <div className="bg-white p-2 rounded-xl border border-[#ece0d8] shadow-sm shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={issuedCard.qrCodeDataUrl} alt="Gift card QR" className="w-20 h-20" />
                  </div>
                )}
              </div>

              {issuedCard.barcodeDataUrl && (
                <div className="bg-white p-3 rounded-xl border border-[#ece0d8] text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={issuedCard.barcodeDataUrl}
                    alt={`Barcode ${issuedCard.code}`}
                    className="mx-auto max-w-full h-auto"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs border-t border-[#ece0d8] pt-3">
                <div>
                  <span className="text-[#737874] block">
                    {lang === 'ko' ? '카드 액면가:' : 'Value:'}
                  </span>
                  <strong className="text-[#061910] text-sm">${formatUsd(issuedCard.initialBalance)}</strong>
                </div>
                <div>
                  <span className="text-[#737874] block">
                    {lang === 'ko' ? '실제 결제액:' : 'Amount Paid:'}
                  </span>
                  <strong className="text-[#775a19] text-sm">${formatUsd(issuedCard.paidAmount)}</strong>
                </div>
                <div>
                  <span className="text-[#737874] block">{lang === 'ko' ? '받는 분:' : 'Recipient:'}</span>
                  <strong className="text-[#061910]">{issuedCard.recipientName}</strong>
                </div>
                <div>
                  <span className="text-[#737874] block">{lang === 'ko' ? '유효기간:' : 'Validity:'}</span>
                  <strong className="text-[#1b2e24] font-mono text-[11px]">
                    {lang === 'ko' ? '무제한 (만료 없음)' : 'No Expiration'}
                  </strong>
                </div>
              </div>

              {issuedCard.message && (
                <div className="border-t border-[#ece0d8] pt-3 text-xs">
                  <span className="text-[#737874] block mb-1">
                    {lang === 'ko' ? '개인 메시지:' : 'Personal Message:'}
                  </span>
                  <p className="text-[#061910] bg-[#fef1e9] p-2.5 rounded-xl border border-[#ece0d8] whitespace-pre-line break-words">
                    {issuedCard.message}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const code = issuedCard.code;
                    setIssuedCard(null);
                    onOpenVoucher?.(code);
                  }}
                  className="py-3 px-4 rounded-xl border border-[#061910] text-[#061910] font-semibold text-xs hover:bg-[#fef1e9] transition cursor-pointer"
                >
                  {lang === 'ko' ? '모바일 바우처 열기' : 'Open Mobile Voucher'}
                </button>
                <button
                  type="button"
                  onClick={copyVoucherLink}
                  className="py-3 px-4 rounded-xl border border-[#c2c8c2] text-[#424844] font-semibold text-xs hover:bg-[#fef1e9] transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? (lang === 'ko' ? '링크 복사됨' : 'Link Copied') : (lang === 'ko' ? '바우처 링크 복사' : 'Copy Voucher Link')}</span>
                </button>
              </div>

              <BookNowTrigger
                lang={lang}
                className="w-full py-3.5 px-4 rounded-xl bg-[#1b2e24] hover:bg-[#061910] text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
              >
                <span>{lang === 'ko' ? '온라인 시술 예약' : 'Book a Service'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </BookNowTrigger>

              <button
                type="button"
                onClick={() => setIssuedCard(null)}
                className="w-full py-2.5 text-[#737874] hover:text-[#061910] text-xs font-medium cursor-pointer"
              >
                {lang === 'ko' ? '닫기' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
