'use client';

import React, { useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import {
  Elements,
  ExpressCheckoutElement,
  PaymentElement,
  useElements,
  useStripe,
} from '@stripe/react-stripe-js';
import { CreditCard, Gift, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { formatCentsUsd } from '@/lib/booking-catalog';

const rawPublishableKey = (process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '').trim();
const isValidPublishableKey =
  (rawPublishableKey.startsWith('pk_test_') || rawPublishableKey.startsWith('pk_live_')) &&
  !rawPublishableKey.includes('sample') &&
  !rawPublishableKey.includes('placeholder');

const stripePromise = isValidPublishableKey ? loadStripe(rawPublishableKey) : null;

interface StripeInnerFormProps {
  lang: 'ko' | 'en';
  estimatedTotalCents: number;
  customerEmail: string;
  onSuccess: (setupIntentId: string) => void;
  onError: (msg: string) => void;
  disabled?: boolean;
}

function StripeInnerForm({
  lang,
  estimatedTotalCents,
  customerEmail,
  onSuccess,
  onError,
  disabled,
}: StripeInnerFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [availableExpressLabels, setAvailableExpressLabels] = useState<string[]>([]);
  const expressAvailable = availableExpressLabels.length > 0;
  const expressMethodSummary = availableExpressLabels.join(' · ');

  const handleExpressConfirm = async () => {
    if (!stripe || !elements || disabled) return;
    setSubmitting(true);
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        onError(submitError.message || 'Express checkout validation failed.');
        return;
      }
      const returnUrl =
        typeof window !== 'undefined' ? window.location.href : 'https://kheadspawellness.com/book';
      const result = await stripe.confirmSetup({
        elements,
        confirmParams: {
          return_url: returnUrl,
        },
        redirect: 'if_required',
      });
      if (result.error) {
        onError(result.error.message || 'Payment method setup failed.');
      } else if (result.setupIntent && (result.setupIntent.status === 'succeeded' || result.setupIntent.status === 'processing')) {
        onSuccess(result.setupIntent.id);
      } else {
        onError('Payment setup was not completed. Please try again.');
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Express checkout error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveCard = async () => {
    if (!stripe || !elements) return;
    setSubmitting(true);
    try {
      const returnUrl =
        typeof window !== 'undefined' ? window.location.href : 'https://kheadspawellness.com/book';
      const result = await stripe.confirmSetup({
        elements,
        confirmParams: {
          return_url: returnUrl,
          payment_method_data: {
            billing_details: {
              email: customerEmail,
              address: { country: 'US' },
            },
          },
        },
        redirect: 'if_required',
      });

      if (result.error) {
        onError(result.error.message || 'Card verification failed.');
      } else if (result.setupIntent && result.setupIntent.status === 'succeeded') {
        onSuccess(result.setupIntent.id);
      } else {
        onError('Card setup was not completed. Please try again.');
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Card setup error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1순위 Apple Pay / 2순위 Google Pay / 3순위 Amazon Pay 원클릭 월렛 상단 배치 (가용 월렛 없을 때 빈 박스 숨김) */}
      <div
        className={
          expressAvailable
            ? 'p-3.5 rounded-2xl border border-[#e2d7ce] bg-white'
            : 'sr-only h-0 overflow-hidden'
        }
      >
        {expressAvailable && (
          <div className="text-[11px] font-medium text-stone-500 mb-2 px-0.5">
            {lang === 'ko'
              ? `간편 결제 수단 등록 (${expressMethodSummary})`
              : `Express Card on File (${expressMethodSummary})`}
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
          <div className="flex-grow border-t border-stone-200"></div>
          <span className="flex-shrink mx-3 text-xs text-stone-400 font-medium">
            {lang === 'ko' ? '또는 직접 카드 입력' : 'Or pay with card'}
          </span>
          <div className="flex-grow border-t border-stone-200"></div>
        </div>
      )}

      <div className="p-4 rounded-2xl border border-[#e2d7ce] bg-white">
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
          }}
        />
      </div>
      <button
        type="button"
        disabled={!stripe || submitting || disabled}
        onClick={handleSaveCard}
        className="w-full py-3.5 px-6 rounded-xl bg-[#061910] text-white font-semibold text-sm hover:bg-[#133223] disabled:opacity-50 transition-all cursor-pointer flex items-center justify-center gap-2"
      >
        <Lock className="w-4 h-4" />
        <span>
          {submitting
            ? lang === 'ko'
              ? '카드 등록 확인 중...'
              : 'Saving Card...'
            : lang === 'ko'
              ? `카드 등록 ($0 오늘 결제) 및 예약 확정 · 매장 결제 ${formatCentsUsd(estimatedTotalCents)}`
              : `Save Card ($0 Today) & Confirm Booking`}
        </span>
      </button>
    </div>
  );
}

interface BookingPaymentStepProps {
  lang: 'ko' | 'en';
  branchId: string;
  dateKey?: string;
  startMin?: number;
  serviceIds: string[];
  blowoutOption: 'none' | 'short-medium' | 'long';
  customerEmail: string;
  originalSubtotalCents?: number;
  discountCents?: number;
  promoPercent?: number;
  subtotalCents: number;
  demoCheckoutAvailable: boolean;
  policyAccepted: boolean;
  onChangePolicyAccepted: (val: boolean) => void;
  onConfirmBooking: (paymentInfo: {
    paymentIntentId?: string;
    demoMode: boolean;
    giftCardCode?: string;
  }) => Promise<void>;
}

export default function BookingPaymentStep({
  lang,
  branchId,
  dateKey,
  startMin,
  serviceIds,
  blowoutOption,
  customerEmail,
  originalSubtotalCents,
  discountCents = 0,
  promoPercent = 0,
  subtotalCents,
  demoCheckoutAvailable,
  policyAccepted,
  onChangePolicyAccepted,
  onConfirmBooking,
}: BookingPaymentStepProps) {
  const [giftCardCode, setGiftCardCode] = useState('');
  const [appliedGiftCode, setAppliedGiftCode] = useState('');
  const [giftAppliedCents, setGiftAppliedCents] = useState(0);
  const [chargeCents, setChargeCents] = useState(subtotalCents);
  const [clientSecret, setClientSecret] = useState('');
  const [intentId, setIntentId] = useState('');
  const [coveredByGiftCard, setCoveredByGiftCard] = useState(false);
  const [loadingIntent, setLoadingIntent] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirming, setConfirming] = useState(false);

  const preparePaymentIntent = async (useDemo: boolean, codeOverride?: string) => {
    setErrorMsg('');
    setLoadingIntent(true);
    try {
      const res = await fetch('/api/bookings/create-payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId,
          dateKey,
          startMin,
          serviceIds,
          blowoutOption,
          customerEmail,
          giftCardCode: (codeOverride ?? appliedGiftCode) || undefined,
          demoMode: useDemo,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || '결제 준비 중 오류가 발생했습니다.');
        return null;
      }
      setGiftAppliedCents(data.giftCardAppliedCents || 0);
      setChargeCents(data.estimatedTotalCents ?? data.subtotalCents ?? subtotalCents);
      setCoveredByGiftCard(Boolean(data.coveredByGiftCard));
      setClientSecret(data.clientSecret || '');
      setIntentId(data.setupIntentId || data.paymentIntentId || '');
      return data;
    } catch {
      setErrorMsg('네트워크 오류가 발생했습니다.');
      return null;
    } finally {
      setLoadingIntent(false);
    }
  };

  const handleApplyGiftCard = async () => {
    const trimmed = giftCardCode.trim().toUpperCase();
    setAppliedGiftCode(trimmed);
    await preparePaymentIntent(false, trimmed);
  };

  const handleDemoConfirm = async () => {
    if (!policyAccepted) {
      setErrorMsg(
        lang === 'ko'
          ? '취소 및 노쇼 정책에 동의해 주세요.'
          : 'Please accept the cancellation policy first.'
      );
      return;
    }
    setConfirming(true);
    try {
      const data = await preparePaymentIntent(true);
      if (!data) return;
      await onConfirmBooking({
        paymentIntentId: data.paymentIntentId,
        demoMode: !data.coveredByGiftCard,
        giftCardCode: appliedGiftCode || undefined,
      });
    } finally {
      setConfirming(false);
    }
  };

  const handleGiftCardOnlyConfirm = async () => {
    if (!policyAccepted) {
      setErrorMsg(
        lang === 'ko'
          ? '취소 및 노쇼 정책에 동의해 주세요.'
          : 'Please accept the cancellation policy first.'
      );
      return;
    }
    setConfirming(true);
    try {
      await onConfirmBooking({
        demoMode: false,
        giftCardCode: appliedGiftCode || undefined,
      });
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Gift Card Redemption */}
      <div className="p-4 rounded-2xl border border-[#ece0d8] bg-white space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-[#061910]">
          <Gift className="w-4 h-4 text-[#775a19]" />
          <span>{lang === 'ko' ? 'K-HeadSpa 기프트 카드 적용 (선택)' : 'Apply Gift Card (Optional)'}</span>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={giftCardCode}
            onChange={(e) => setGiftCardCode(e.target.value)}
            placeholder="TEST-XXXX-XXXX or KHS-XXXX-XXXX"
            className="flex-1 px-3.5 py-2 rounded-xl border border-[#d6c9bf] text-sm text-[#061910] uppercase"
          />
          <button
            type="button"
            disabled={loadingIntent}
            onClick={handleApplyGiftCard}
            className="px-4 py-2 rounded-xl bg-[#fef1e9] border border-[#d6c9bf] text-xs font-semibold text-[#061910] hover:bg-[#ece0d8] cursor-pointer"
          >
            {lang === 'ko' ? '적용' : 'Apply'}
          </button>
        </div>
        {giftAppliedCents > 0 && (
          <p className="text-xs font-semibold text-emerald-700">
            {lang === 'ko'
              ? `기프트 카드 ${formatCentsUsd(giftAppliedCents)} 차감 적용됨`
              : `Gift card applied: -${formatCentsUsd(giftAppliedCents)}`}
          </p>
        )}
      </div>

      {/* Price Summary */}
      <div className="p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] space-y-2 text-sm">
        {discountCents > 0 && typeof originalSubtotalCents === 'number' && originalSubtotalCents > subtotalCents ? (
          <>
            <div className="flex justify-between text-[#5c6560]">
              <span>{lang === 'ko' ? '정가 합계' : 'Regular Price'}</span>
              <span className="line-through">{formatCentsUsd(originalSubtotalCents)}</span>
            </div>
            <div className="flex justify-between text-[#775a19] font-semibold">
              <span>
                {lang === 'ko'
                  ? `오픈 기념 ${promoPercent}% 할인`
                  : `Grand Opening ${promoPercent}% Off`}
              </span>
              <span>-{formatCentsUsd(discountCents)}</span>
            </div>
          </>
        ) : null}
        <div className="flex justify-between text-[#424844]">
          <span>
            {lang === 'ko' ? '시술 및 애드온 합계 (시술 후 매장 결제)' : 'Services & Add-ons (Pay at Studio)'}
          </span>
          <span>{formatCentsUsd(subtotalCents)}</span>
        </div>
        {giftAppliedCents > 0 && (
          <div className="flex justify-between text-emerald-700 font-medium">
            <span>{lang === 'ko' ? '기프트 카드 예상 차감' : 'Gift Card Balance Note'}</span>
            <span>-{formatCentsUsd(giftAppliedCents)}</span>
          </div>
        )}
        <div className="pt-2 border-t border-[#e2d7ce] flex justify-between font-bold text-base text-[#061910]">
          <span>{lang === 'ko' ? '예약 시 즉시 결제 (Card on File)' : 'Due Today (Card on File)'}</span>
          <span className="text-emerald-700">$0.00</span>
        </div>
        <div className="flex justify-between text-xs text-[#5c6560]">
          <span>{lang === 'ko' ? '시술 후 매장 결제 예정 금액' : 'Estimated Total Due at Studio'}</span>
          <span className="font-semibold text-[#061910]">{formatCentsUsd(chargeCents)}</span>
        </div>
        <p className="text-[11px] text-[#775a19] leading-relaxed pt-1">
          {lang === 'ko'
            ? '예약 시 카드에는 $0가 청구되며 카드 정보만 안전하게 등록됩니다. 결제는 시술 완료 후 매장에서 진행됩니다.'
            : 'Your card is saved on file to hold your reservation ($0 charged today). You will pay in-studio after your treatment.'}
        </p>
      </div>

      {/* Cancellation Policy */}
      <div className="p-4 rounded-2xl border border-[#e5c9a8] bg-[#fffaf4] space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-[#775a19]">
          <ShieldCheck className="w-4 h-4" />
          <span>{lang === 'ko' ? '취소 및 노쇼 정책 (Cancellation Policy)' : 'Cancellation & No-Show Policy'}</span>
        </div>
        <p className="text-xs text-[#424844] leading-relaxed">
          {lang === 'ko'
            ? '예약 변경 또는 취소는 예약 시간 24시간 전까지 무료로 가능합니다. 24시간 이내 취소 또는 노쇼(미방문) 시 등록된 카드로 서비스 금액의 20%가 위약금으로 부과될 수 있습니다.'
            : 'Please make changes or cancel at least 24 hours before your appointment. Cancellations made later or missed appointments may incur a fee of 20% of the service price on the card on file.'}
        </p>
        <label className="flex items-start gap-2.5 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={policyAccepted}
            onChange={(e) => onChangePolicyAccepted(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#061910]"
          />
          <span className="text-xs font-semibold text-[#061910]">
            {lang === 'ko'
              ? '위 취소 및 노쇼 정책을 확인했으며 이에 동의합니다. *'
              : 'I have read and agree to the Cancellation & No-Show Policy. *'}
          </span>
        </label>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      )}

      {/* Payment Actions */}
      {coveredByGiftCard ? (
        <button
          type="button"
          disabled={confirming || !policyAccepted}
          onClick={handleGiftCardOnlyConfirm}
          className="w-full py-3.5 px-6 rounded-xl bg-[#061910] text-white font-semibold text-sm hover:bg-[#133223] disabled:opacity-50 cursor-pointer"
        >
          {confirming
            ? lang === 'ko'
              ? '예약 확정 중...'
              : 'Confirming...'
            : lang === 'ko'
              ? '기프트 카드로 예약 확정하기'
              : 'Confirm Booking with Gift Card'}
        </button>
      ) : (
        <div className="space-y-3">
          {stripePromise && !clientSecret && (
            <button
              type="button"
              disabled={loadingIntent || !policyAccepted}
              onClick={() => preparePaymentIntent(false)}
              className="w-full py-3.5 px-6 rounded-xl bg-[#061910] text-white font-semibold text-sm hover:bg-[#133223] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
            >
              <CreditCard className="w-4 h-4" />
              <span>
                {loadingIntent
                  ? lang === 'ko'
                    ? '결제창 불러오는 중...'
                    : 'Loading Checkout...'
                  : lang === 'ko'
                    ? '카드 등록 진행 (오늘 결제 $0)'
                    : 'Continue to Card on File ($0 Today)'}
              </span>
            </button>
          )}

          {stripePromise && clientSecret && (
            <Elements stripe={stripePromise} options={{ clientSecret }}>
              <StripeInnerForm
                lang={lang}
                estimatedTotalCents={chargeCents}
                customerEmail={customerEmail}
                disabled={!policyAccepted || confirming}
                onError={(msg) => setErrorMsg(msg)}
                onSuccess={async (setupId) => {
                  setConfirming(true);
                  try {
                    await onConfirmBooking({
                      paymentIntentId: setupId || intentId,
                      demoMode: false,
                      giftCardCode: appliedGiftCode || undefined,
                    });
                  } finally {
                    setConfirming(false);
                  }
                }}
              />
            </Elements>
          )}

          {demoCheckoutAvailable && (
            <button
              type="button"
              disabled={confirming || loadingIntent || !policyAccepted}
              onClick={handleDemoConfirm}
              className="w-full py-3 px-5 rounded-xl border border-amber-400 bg-amber-50 text-amber-950 font-semibold text-xs hover:bg-amber-100 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {confirming
                  ? lang === 'ko'
                    ? '테스트 카드 등록 중...'
                    : 'Confirming Test Card on File...'
                  : lang === 'ko'
                    ? `Staging 테스트 카드 등록 시뮬레이션 ($0 오늘 결제 · 매장 ${formatCentsUsd(chargeCents)})`
                    : `Staging Test Card-on-File Simulation ($0 Today)`}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
