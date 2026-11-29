'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  CheckCircle2,
  CreditCard,
  Gift,
  MonitorCheck,
  Plus,
  RefreshCw,
  ShoppingBag,
  Smartphone,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { getErrorMessage, type AppEnv } from '@/lib/barcode';
import { BOOKING_SERVICES, formatCentsUsd } from '@/lib/booking-catalog';
import AdminRoomCalendar from '@/components/booking/AdminRoomCalendar';
import {
  POS_RETAIL_PRODUCTS,
  POS_TAX_POLICIES_BY_BRANCH,
} from '@/lib/pos-catalog';
import {
  getNativeTerminalServerSnapshot,
  getNativeTerminalSnapshot,
  resolveActiveNativeTerminalBridge,
  subscribeNativeTerminalBridge,
} from '@/lib/native-terminal-bridge';
import type {
  AdminClientView,
  AdminLocationSummary,
  AdminStaffSafe,
  PosOrderRecord,
  PosTerminalReaderSummary,
  PosTenderInput,
  PosTenderMethod,
} from '@/types/admin';
import type { BookingRecord, BranchId } from '@/types/booking';

function formatTenderMethodLabel(method: PosTenderMethod, lang: 'ko' | 'en'): string {
  switch (method) {
    case 'card_terminal':
      return lang === 'ko' ? 'Wi-Fi 카드 단말기' : 'Wi-Fi Card Reader';
    case 'external_pos':
      return lang === 'ko' ? '외부 POS 기록 (병행)' : 'External POS (Parallel)';
    case 'card_tap_to_pay':
      return lang === 'ko' ? '모바일 Tap to Pay' : 'Mobile Tap to Pay';
    case 'card_on_file':
      return lang === 'ko' ? '저장 카드' : 'Card on File';
    case 'cash':
      return lang === 'ko' ? '현금' : 'Cash';
    case 'giftcard':
      return lang === 'ko' ? '기프트카드' : 'Gift Card';
  }
}

interface PendingReaderCharge {
  paymentIntentId: string;
  readerId?: string;
  readerLabel: string;
  amountCents: number;
  status: string;
}

interface CalendarPosPanelProps {
  authHeaders: Record<string, string>;
  staffPin: string;
  managerEmail: string;
  locations: AdminLocationSummary[];
  staffDirectory: AdminStaffSafe[];
  currentOperator: AdminStaffSafe;
  canUsePos: boolean;
  internalBookingEnabled: boolean;
  appEnv: AppEnv;
  lang: 'ko' | 'en';
  onRequireCounterPin: () => void;
}

export default function CalendarPosPanel({
  authHeaders,
  staffPin,
  managerEmail,
  locations,
  staffDirectory,
  currentOperator,
  canUsePos,
  internalBookingEnabled,
  appEnv,
  lang,
  onRequireCounterPin,
}: CalendarPosPanelProps) {
  const nativeSnapshot = useSyncExternalStore(
    subscribeNativeTerminalBridge,
    getNativeTerminalSnapshot,
    getNativeTerminalServerSnapshot
  );
  const nativeTapToPayAvailable = nativeSnapshot.available;
  const [tapCollecting, setTapCollecting] = useState(false);

  const [subTab, setSubTab] = useState<'calendar' | 'pos'>('calendar');
  const [posLocationId, setPosLocationId] = useState<BranchId>(
    currentOperator.assignedLocationId || locations[0]?.id || 'manhattan'
  );
  const [linkedBooking, setLinkedBooking] = useState<BookingRecord | null>(null);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [clients, setClients] = useState<AdminClientView[]>([]);
  const [orders, setOrders] = useState<PosOrderRecord[]>([]);
  const [readers, setReaders] = useState<PosTerminalReaderSummary[]>([]);
  const [selectedReaderId, setSelectedReaderId] = useState('');
  const [demoCheckoutAllowed, setDemoCheckoutAllowed] = useState(false);
  const [tapToPayEnabled, setTapToPayEnabled] = useState(false);

  // Order builder state
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [retailQuantities, setRetailQuantities] = useState<Record<string, number>>({});
  const [discountPct, setDiscountPct] = useState(0);
  const [tipCents, setTipCents] = useState(0);
  const [tipRecipientId, setTipRecipientId] = useState('');

  // Active OPEN order & split-tender checkout state
  const [activeOrder, setActiveOrder] = useState<PosOrderRecord | null>(null);
  const [tenders, setTenders] = useState<PosTenderInput[]>([]);
  const [cashInputDollars, setCashInputDollars] = useState('');
  const [giftCodeInput, setGiftCodeInput] = useState('');
  const [giftDollarsInput, setGiftDollarsInput] = useState('');
  const [cardDollarsInput, setCardDollarsInput] = useState('');
  const [externalDollarsInput, setExternalDollarsInput] = useState('');
  const [externalNoteInput, setExternalNoteInput] = useState('');
  const [pendingReaderCharge, setPendingReaderCharge] = useState<PendingReaderCharge | null>(null);
  const [readerModalOpen, setReaderModalOpen] = useState(false);
  const [regLocationId, setRegLocationId] = useState<BranchId>(
    currentOperator.assignedLocationId || locations[0]?.id || 'manhattan'
  );
  const [regPairingCode, setRegPairingCode] = useState('');
  const [regLabel, setRegLabel] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState('');
  const [posLoading, setPosLoading] = useState(false);
  const [posBusy, setPosBusy] = useState(false);
  const [posError, setPosError] = useState('');
  const [posSuccess, setPosSuccess] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const hasCounterPin = staffPin.trim().length >= 4;

  const syncRemainingDollarInputs = (nextList: PosTenderInput[], totalCents: number) => {
    const nextRem = Math.max(
      0,
      totalCents - nextList.reduce((sum, item) => sum + item.amountCents, 0)
    );
    const formatted = (nextRem / 100).toFixed(2);
    setCardDollarsInput(formatted);
    setCashInputDollars(formatted);
    setGiftDollarsInput(formatted);
    setExternalDollarsInput(formatted);
  };

  useEffect(() => {
    if (!canUsePos || subTab !== 'pos') return;
    let cancelled = false;
    const qs = new URLSearchParams({ locationId: posLocationId });

    Promise.all([
      fetch(`/api/admin/pos/orders?${qs.toString()}`, {
        cache: 'no-store',
        headers: authHeaders,
      }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch(`/api/admin/pos/terminal/readers?${qs.toString()}`, {
        cache: 'no-store',
        headers: authHeaders,
      }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch(`/api/admin/clients?${qs.toString()}`, {
        cache: 'no-store',
        headers: authHeaders,
      }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
    ])
      .then(([ordRes, rdrRes, cliRes]) => {
        if (cancelled) return;
        if (ordRes.ok) {
          setOrders(Array.isArray(ordRes.d.orders) ? (ordRes.d.orders as PosOrderRecord[]) : []);
          setDemoCheckoutAllowed(Boolean(ordRes.d.terminalCapabilities?.demoCheckoutAllowed));
          setTapToPayEnabled(Boolean(ordRes.d.terminalCapabilities?.supportsTapToPayBackend));
        }
        if (rdrRes.ok) {
          const rList = Array.isArray(rdrRes.d.readers)
            ? (rdrRes.d.readers as PosTerminalReaderSummary[])
            : [];
          setReaders(rList);
          if (rList[0]?.id) {
            setSelectedReaderId((prev) => prev || rList[0].id);
          }
        }
        if (cliRes.ok && Array.isArray(cliRes.d.clients)) {
          setClients(cliRes.d.clients as AdminClientView[]);
        }
        setPosLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setPosLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canUsePos, subTab, posLocationId, authHeaders, reloadTick]);

  // Live poll Stripe Wi-Fi reader PaymentIntent until customer taps card or operator cancels
  useEffect(() => {
    if (!pendingReaderCharge || !activeOrder) return;
    let cancelled = false;
    const pollOnce = () => {
      const qs = new URLSearchParams({
        paymentIntentId: pendingReaderCharge.paymentIntentId,
      });
      fetch(`/api/admin/pos/terminal/payment-intent?${qs.toString()}`, {
        cache: 'no-store',
        headers: authHeaders,
      })
        .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
        .then(({ ok, d }) => {
          if (cancelled || !ok) return;
          const nextStatus = String(d.status || '');
          if (nextStatus === 'succeeded') {
            const nextTender: PosTenderInput = {
              method: 'card_terminal',
              amountCents: pendingReaderCharge.amountCents,
              stripePaymentIntentId: pendingReaderCharge.paymentIntentId,
              ...(pendingReaderCharge.readerId
                ? { terminalReaderId: pendingReaderCharge.readerId }
                : {}),
              ...(typeof d.cardBrand === 'string' && d.cardBrand
                ? { cardBrand: d.cardBrand }
                : {}),
              ...(typeof d.cardLast4 === 'string' && d.cardLast4
                ? { cardLast4: d.cardLast4 }
                : {}),
            };
            setTenders((prev) => {
              if (prev.some((p) => p.stripePaymentIntentId === pendingReaderCharge.paymentIntentId)) {
                return prev;
              }
              const nextList = [...prev, nextTender];
              const rem = Math.max(
                0,
                activeOrder.totalCents - nextList.reduce((sum, item) => sum + item.amountCents, 0)
              );
              const formatted = (rem / 100).toFixed(2);
              setCardDollarsInput(formatted);
              setCashInputDollars(formatted);
              setGiftDollarsInput(formatted);
              setExternalDollarsInput(formatted);
              return nextList;
            });
            setPendingReaderCharge(null);
            setPosSuccess(
              lang === 'ko'
                ? `${pendingReaderCharge.readerLabel} 카드 결제가 승인되었습니다. (${formatCentsUsd(pendingReaderCharge.amountCents)})`
                : `Card payment approved on ${pendingReaderCharge.readerLabel} (${formatCentsUsd(pendingReaderCharge.amountCents)}).`
            );
          } else if (nextStatus === 'canceled') {
            setPendingReaderCharge(null);
            setPosError(
              lang === 'ko'
                ? '단말기 결제가 취소되었습니다.'
                : 'Reader payment was canceled.'
            );
          } else if (nextStatus !== pendingReaderCharge.status) {
            setPendingReaderCharge((prev) =>
              prev ? { ...prev, status: nextStatus } : null
            );
          }
        })
        .catch(() => {
          // Transient poll errors retry cleanly on next interval
        });
    };

    const timer = window.setInterval(pollOnce, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pendingReaderCharge, activeOrder, authHeaders, lang]);

  const handleOpenBookingInPos = (booking: BookingRecord) => {
    setLinkedBooking(booking);
    setPosLocationId(booking.branchId);
    setSelectedServiceIds([]);
    setRetailQuantities({});
    setDiscountPct(0);
    setTipCents(0);
    setActiveOrder(null);
    setTenders([]);
    setPosError('');
    setPosSuccess('');
    setPosLoading(true);
    setSubTab('pos');
  };

  // Compute live pre-create preview using exact integer-cent rules
  const taxPolicy = POS_TAX_POLICIES_BY_BRANCH[posLocationId];
  const branchServices = BOOKING_SERVICES.filter(
    (s) => !s.isAddon && typeof s.priceCentsByBranch[posLocationId] === 'number'
  );
  const bookingServiceSubtotal = linkedBooking ? linkedBooking.subtotalCents : 0;
  const extraServiceSubtotal = selectedServiceIds.reduce(
    (sum, id) =>
      sum + (BOOKING_SERVICES.find((s) => s.id === id)?.priceCentsByBranch[posLocationId] || 0),
    0
  );
  const retailSubtotal = POS_RETAIL_PRODUCTS.reduce(
    (sum, p) => sum + p.priceCents * (retailQuantities[p.id] || 0),
    0
  );
  const previewServiceSubtotal = bookingServiceSubtotal + extraServiceSubtotal;
  const previewSubtotal = previewServiceSubtotal + retailSubtotal;
  const previewDiscountCents = Math.round((previewSubtotal * Math.max(0, Math.min(100, discountPct))) / 100);
  const previewServiceDiscount =
    previewSubtotal > 0 ? Math.round((previewDiscountCents * previewServiceSubtotal) / previewSubtotal) : 0;
  const previewRetailDiscount = Math.max(0, previewDiscountCents - previewServiceDiscount);
  const previewServiceTax = Math.round(
    (Math.max(0, previewServiceSubtotal - previewServiceDiscount) * taxPolicy.taxRateServiceBps) / 10000
  );
  const previewRetailTax = Math.round(
    (Math.max(0, retailSubtotal - previewRetailDiscount) * taxPolicy.taxRateRetailBps) / 10000
  );
  const previewTotalCents = Math.max(
    0,
    previewSubtotal - previewDiscountCents + previewServiceTax + previewRetailTax + tipCents
  );

  const handleCreateOrder = async () => {
    setPosBusy(true);
    setPosError('');
    setPosSuccess('');
    try {
      const tipRecipient = staffDirectory.find((s) => s.id === tipRecipientId);
      const retailItems = Object.entries(retailQuantities)
        .filter(([, qty]) => qty > 0)
        .map(([productId, quantity]) => ({ productId, quantity }));

      const res = await fetch('/api/admin/pos/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          locationId: posLocationId,
          ...(linkedBooking ? { bookingId: linkedBooking.id } : {}),
          ...(selectedClientId ? { clientId: selectedClientId } : {}),
          serviceIds: selectedServiceIds,
          retailItems,
          discountPct,
          tipCents,
          ...(tipRecipient
            ? {
                tipRecipientStaffId: tipRecipient.id,
                tipRecipientName: tipRecipient.displayName,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to create POS order.'
        );
      }
      const created = data.order as PosOrderRecord;
      setActiveOrder(created);
      setTenders([]);
      setPendingReaderCharge(null);
      syncRemainingDollarInputs([], created.totalCents);
      setPosSuccess(
        lang === 'ko'
          ? `주문 ${created.orderNumber}가 생성되었습니다. 결제 수단을 선택해 주세요.`
          : `Order ${created.orderNumber} created. Select split tenders below.`
      );
      setReloadTick((t) => t + 1);
    } catch (err: unknown) {
      setPosError(getErrorMessage(err, 'Failed to create POS order'));
    } finally {
      setPosBusy(false);
    }
  };

  const remainingCents = activeOrder
    ? Math.max(
        0,
        activeOrder.totalCents - tenders.reduce((sum, t) => sum + t.amountCents, 0)
      )
    : 0;

  const handlePrepareTapToPay = async () => {
    if (!tapToPayEnabled) {
      setPosError(
        lang === 'ko'
          ? '모바일 Tap to Pay 기능은 현재 비활성화되어 있습니다.'
          : 'Mobile Tap to Pay is currently disabled.'
      );
      return;
    }
    setPosBusy(true);
    setPosError('');
    setPosSuccess('');
    try {
      const targetLocationId = activeOrder?.locationId || posLocationId;
      const tokenRes = await fetch('/api/admin/pos/terminal/connection-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          locationId: targetLocationId,
          demoMode: demoCheckoutAllowed && appEnv !== 'production',
        }),
      });
      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok) {
        throw new Error(
          typeof tokenData.error === 'string'
            ? tokenData.error
            : 'Failed to issue Terminal connection token.'
        );
      }

      const { snapshot, bridge } = resolveActiveNativeTerminalBridge();
      if (!snapshot.available || !bridge?.prepareTapToPay) {
        throw new Error(
          lang === 'ko'
            ? '네이티브 Tap to Pay 브릿지가 활성화되어 있지 않습니다.'
            : 'Native Tap to Pay bridge is not active.'
        );
      }

      await bridge.prepareTapToPay({
        stripeTerminalLocationId:
          typeof tokenData.stripeTerminalLocationId === 'string'
            ? tokenData.stripeTerminalLocationId
            : undefined,
        locationId: targetLocationId,
        simulated: false,
        appEnv,
      });

      setPosSuccess(
        lang === 'ko'
          ? `NFC Tap to Pay 리더 준비가 완료되었습니다. (${snapshot.label})`
          : `NFC Tap to Pay reader ready (${snapshot.label}).`
      );
    } catch (err: unknown) {
      setPosError(getErrorMessage(err, 'Failed to prepare Tap to Pay reader'));
    } finally {
      setPosBusy(false);
    }
  };

  const handleCancelTapToPay = async () => {
    try {
      const { bridge } = resolveActiveNativeTerminalBridge();
      if (bridge?.cancelCollect) {
        await bridge.cancelCollect();
      }
      setTapCollecting(false);
      setPosBusy(false);
    } catch (err: unknown) {
      setPosError(getErrorMessage(err, 'Failed to cancel Tap to Pay'));
    }
  };

  const handleAddCardTender = async (
    mode: 'card_terminal' | 'card_tap_to_pay' | 'card_on_file'
  ) => {
    if (!activeOrder) return;
    if (mode === 'card_tap_to_pay' && !tapToPayEnabled) {
      setPosError(
        lang === 'ko'
          ? '모바일 Tap to Pay 기능은 현재 비활성화되어 있습니다. Wi-Fi 단말기를 이용해 주세요.'
          : 'Mobile Tap to Pay is currently disabled. Please use the Wi-Fi reader.'
      );
      return;
    }
    const requestedCents = Math.round((Number(cardDollarsInput) || 0) * 100) || remainingCents;
    if (requestedCents < 1) {
      setPosError(lang === 'ko' ? '카드 결제 금액을 입력해 주세요.' : 'Enter valid card amount.');
      return;
    }

    setPosBusy(true);
    setPosError('');
    try {
      let connectionTokenSecret = '';
      let stripeTerminalLocationId: string | undefined;

      if (mode === 'card_tap_to_pay') {
        const tokenRes = await fetch('/api/admin/pos/terminal/connection-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            locationId: activeOrder.locationId,
            demoMode: demoCheckoutAllowed && appEnv !== 'production',
          }),
        });
        const tokenData = await tokenRes.json().catch(() => ({}));
        if (!tokenRes.ok) {
          throw new Error(
            typeof tokenData.error === 'string'
              ? tokenData.error
              : 'Failed to issue Terminal connection token.'
          );
        }
        connectionTokenSecret = String(tokenData.secret || '');
        if (typeof tokenData.stripeTerminalLocationId === 'string') {
          stripeTerminalLocationId = tokenData.stripeTerminalLocationId;
        }
      }

      const piRes = await fetch('/api/admin/pos/terminal/payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          orderId: activeOrder.id,
          amountCents: requestedCents,
          mode,
          readerId: mode === 'card_terminal' ? selectedReaderId || undefined : undefined,
          demoMode: demoCheckoutAllowed && appEnv !== 'production',
        }),
      });
      const piData = await piRes.json().catch(() => ({}));
      if (!piRes.ok) {
        throw new Error(
          typeof piData.error === 'string'
            ? piData.error
            : 'Failed to create terminal payment intent.'
        );
      }

      let resolvedPiId = String(piData.paymentIntentId);
      let cardBrand: string | undefined;
      let cardLast4: string | undefined;

      const { snapshot, bridge } = resolveActiveNativeTerminalBridge();
      const shouldInvokeBridge =
        mode === 'card_tap_to_pay' &&
        snapshot.available &&
        Boolean(bridge?.collectTapToPay) &&
        (!piData.demoMode || snapshot.mode === 'custom');

      if (shouldInvokeBridge && bridge?.collectTapToPay) {
        setTapCollecting(true);
        try {
          const collected = await bridge.collectTapToPay({
            clientSecret: String(piData.clientSecret),
            connectionTokenSecret,
            stripeTerminalLocationId,
            locationId: activeOrder.locationId,
            amountCents: requestedCents,
            simulated: Boolean(piData.demoMode) && appEnv !== 'production',
            appEnv,
          });
          resolvedPiId = collected.paymentIntentId;
          cardBrand = collected.cardBrand;
          cardLast4 = collected.cardLast4;
        } finally {
          setTapCollecting(false);
        }
      }

      if (mode === 'card_terminal' && String(piData.status || '') !== 'succeeded') {
        const readerObj = readers.find((r) => r.id === selectedReaderId);
        setPendingReaderCharge({
          paymentIntentId: resolvedPiId,
          readerId: selectedReaderId || undefined,
          readerLabel: readerObj?.label || selectedReaderId || 'Stripe Wi-Fi Reader',
          amountCents: requestedCents,
          status: String(piData.status || 'requires_payment_method'),
        });
        setPosSuccess(
          lang === 'ko'
            ? `단말기(${readerObj?.label || 'Wi-Fi Reader'})로 결제 요청을 보냈습니다. 고객이 카드를 태그하면 자동으로 반영됩니다.`
            : `Sent $${(requestedCents / 100).toFixed(2)} charge to reader. Waiting for customer tap...`
        );
        return;
      }

      const nextTender: PosTenderInput = {
        method: mode as PosTenderMethod,
        amountCents: requestedCents,
        stripePaymentIntentId: resolvedPiId,
        ...(mode === 'card_terminal' && selectedReaderId
          ? { terminalReaderId: selectedReaderId }
          : {}),
        ...(cardBrand ? { cardBrand } : {}),
        ...(cardLast4 ? { cardLast4 } : {}),
      };
      const nextList = [...tenders, nextTender];
      setTenders(nextList);
      syncRemainingDollarInputs(nextList, activeOrder.totalCents);
    } catch (err: unknown) {
      setPosError(getErrorMessage(err, 'Card tender failed'));
    } finally {
      setPosBusy(false);
    }
  };

  const handleCancelPendingReader = async () => {
    if (!pendingReaderCharge) return;
    setPosBusy(true);
    setPosError('');
    try {
      const qs = new URLSearchParams({
        paymentIntentId: pendingReaderCharge.paymentIntentId,
        ...(pendingReaderCharge.readerId ? { readerId: pendingReaderCharge.readerId } : {}),
      });
      const res = await fetch(`/api/admin/pos/terminal/payment-intent?${qs.toString()}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Failed to cancel reader action.');
      }
      setPendingReaderCharge(null);
      setPosSuccess(
        lang === 'ko' ? 'Wi-Fi 단말기 결제를 취소했습니다.' : 'Canceled Wi-Fi reader charge.'
      );
    } catch (err: unknown) {
      setPosError(getErrorMessage(err, 'Cancel reader failed'));
    } finally {
      setPosBusy(false);
    }
  };

  const handleAddCashTender = () => {
    if (!activeOrder) return;
    const cents = Math.round((Number(cashInputDollars) || 0) * 100);
    if (cents < 1) {
      setPosError(lang === 'ko' ? '현금 금액을 입력해 주세요.' : 'Enter cash amount.');
      return;
    }
    const nextList = [...tenders, { method: 'cash' as const, amountCents: cents }];
    setTenders(nextList);
    syncRemainingDollarInputs(nextList, activeOrder.totalCents);
    setPosError('');
  };

  const handleAddGiftTender = () => {
    if (!activeOrder) return;
    const code = giftCodeInput.trim();
    const cents = Math.round((Number(giftDollarsInput) || 0) * 100);
    if (!code || cents < 1) {
      setPosError(
        lang === 'ko'
          ? '기프트카드 코드와 차감 금액을 입력해 주세요.'
          : 'Enter gift card code and amount.'
      );
      return;
    }
    const nextList = [
      ...tenders,
      { method: 'giftcard' as const, amountCents: cents, giftCardCode: code },
    ];
    setTenders(nextList);
    syncRemainingDollarInputs(nextList, activeOrder.totalCents);
    setGiftCodeInput('');
    setPosError('');
  };

  const handleAddExternalPosTender = () => {
    if (!activeOrder) return;
    const cents = Math.round((Number(externalDollarsInput) || 0) * 100);
    if (cents < 1) {
      setPosError(
        lang === 'ko'
          ? '외부 POS에서 결제한 금액을 입력해 주세요.'
          : 'Enter the amount paid on your external POS.'
      );
      return;
    }
    const nextList = [
      ...tenders,
      {
        method: 'external_pos' as const,
        amountCents: cents,
        referenceNote: externalNoteInput.trim() || 'External POS',
      },
    ];
    setTenders(nextList);
    syncRemainingDollarInputs(nextList, activeOrder.totalCents);
    setExternalNoteInput('');
    setPosError('');
  };

  const handleOpenRegisterReaderModal = () => {
    setRegLocationId(posLocationId);
    setRegError('');
    setRegSuccess('');
    setReaderModalOpen(true);
  };

  const handleRegisterReaderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = regPairingCode.trim();
    if (!cleanCode) {
      setRegError(
        lang === 'ko'
          ? '단말기 화면의 페어링 코드를 입력해 주세요.'
          : 'Enter the 3-word pairing code from the reader screen.'
      );
      return;
    }
    setRegBusy(true);
    setRegError('');
    setRegSuccess('');
    try {
      const res = await fetch('/api/admin/pos/terminal/readers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          locationId: regLocationId,
          registrationCode: cleanCode,
          ...(regLabel.trim() ? { label: regLabel.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to register Wi-Fi reader.'
        );
      }
      const added = data.reader as PosTerminalReaderSummary | undefined;
      if (added?.id) {
        setReaders((prev) => [added, ...prev.filter((r) => r.id !== added.id)]);
        setSelectedReaderId(added.id);
      }
      setRegPairingCode('');
      setRegLabel('');
      setRegSuccess(
        lang === 'ko'
          ? `단말기(${added?.label || cleanCode})가 Stripe에 등록되었습니다!`
          : `Reader (${added?.label || cleanCode}) registered!`
      );
      setReloadTick((t) => t + 1);
    } catch (err: unknown) {
      setRegError(getErrorMessage(err, 'Failed to register reader'));
    } finally {
      setRegBusy(false);
    }
  };

  const handleDeleteReader = async (readerId: string) => {
    setRegBusy(true);
    setRegError('');
    setRegSuccess('');
    try {
      const qs = new URLSearchParams({
        readerId,
        locationId: posLocationId,
      });
      const res = await fetch(`/api/admin/pos/terminal/readers?${qs.toString()}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to delete Wi-Fi reader.'
        );
      }
      setReaders((prev) => prev.filter((r) => r.id !== readerId));
      setSelectedReaderId((prev) => (prev === readerId ? '' : prev));
      setRegSuccess(
        lang === 'ko' ? '단말기 등록이 해제되었습니다.' : 'Reader unregistered.'
      );
      setReloadTick((t) => t + 1);
    } catch (err: unknown) {
      setRegError(getErrorMessage(err, 'Failed to delete reader'));
    } finally {
      setRegBusy(false);
    }
  };

  const handleCompleteSplitCheckout = async () => {
    if (!activeOrder) return;
    setPosBusy(true);
    setPosError('');
    setPosSuccess('');
    try {
      const res = await fetch(
        `/api/admin/pos/orders/${encodeURIComponent(activeOrder.id)}/checkout`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({ tenders }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Split checkout failed.'
        );
      }
      const paidOrder = data.order as PosOrderRecord;
      setActiveOrder(paidOrder);
      setPosSuccess(
        lang === 'ko'
          ? `주문 ${paidOrder.orderNumber} 결제가 완료되었습니다! (총액 ${formatCentsUsd(paidOrder.totalCents)})`
          : `Order ${paidOrder.orderNumber} settled (${formatCentsUsd(paidOrder.totalCents)})!`
      );
      setReloadTick((t) => t + 1);
    } catch (err: unknown) {
      setPosError(getErrorMessage(err, 'Checkout failed'));
    } finally {
      setPosBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-[#ece0d8] p-5 sm:p-6 shadow-sm space-y-5">
      {/* Sub-tab switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#ece0d8]">
        <div className="inline-flex rounded-2xl bg-[#fef1e9] p-1 border border-[#ece0d8]">
          <button
            type="button"
            data-testid="calendar-subtab-btn"
            onClick={() => setSubTab('calendar')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
              subTab === 'calendar'
                ? 'bg-[#061910] text-white'
                : 'text-[#5c6560] hover:text-[#061910]'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{lang === 'ko' ? '룸 캘린더' : 'Room Calendar'}</span>
          </button>
          {canUsePos && (
            <button
              type="button"
              data-testid="pos-subtab-btn"
              onClick={() => {
                setPosLoading(true);
                setSubTab('pos');
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                subTab === 'pos'
                  ? 'bg-[#061910] text-white'
                  : 'text-[#5c6560] hover:text-[#061910]'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '현장 통합 POS' : 'Integrated POS'}</span>
            </button>
          )}
        </div>

        {canUsePos && subTab === 'pos' && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              data-testid="pos-terminal-capability-badge"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#fef1e9] border border-[#ece0d8] text-[#775a19] font-semibold"
            >
              <Wifi className="w-3 h-3" />
              <span>
                {tapToPayEnabled
                  ? lang === 'ko'
                    ? 'Wi-Fi 단말기 + Tap to Pay 활성'
                    : 'Wi-Fi Reader + Tap to Pay Ready'
                  : lang === 'ko'
                    ? 'Wi-Fi 카드 단말기 활성'
                    : 'Wi-Fi Reader Active'}
              </span>
            </span>
            {tapToPayEnabled && nativeTapToPayAvailable && (
              <span
                data-testid="pos-native-bridge-badge"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold"
              >
                <Smartphone className="w-3 h-3" />
                <span>{nativeSnapshot.label}</span>
              </span>
            )}
            <button
              type="button"
              data-testid="pos-open-register-reader-btn"
              onClick={handleOpenRegisterReaderModal}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#061910] hover:bg-[#1b2e24] text-white font-semibold cursor-pointer"
            >
              <Plus className="w-3 h-3 text-[#ffdea5]" />
              <span>{lang === 'ko' ? 'Wi-Fi 단말기 등록' : 'Register Reader'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Calendar Sub-Tab */}
      {subTab === 'calendar' && (
        <>
          {!internalBookingEnabled ? (
            <div className="py-10 text-center space-y-2 text-xs text-[#5c6560]">
              <p className="font-bold text-[#061910]">
                {lang === 'ko'
                  ? '현재 환경에서는 자체 예약 캘린더가 비활성화되어 있습니다.'
                  : 'Internal booking calendar is disabled in this environment.'}
              </p>
              <p>
                {lang === 'ko'
                  ? 'NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED=true 환경에서 룸 예약 캘린더를 사용할 수 있습니다.'
                  : 'Enable NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED=true to manage studio room bookings here.'}
              </p>
            </div>
          ) : hasCounterPin ? (
            <AdminRoomCalendar
              staffPin={staffPin}
              lang={lang}
              managerEmail={managerEmail}
              onOpenPosCheckout={canUsePos ? handleOpenBookingInPos : undefined}
            />
          ) : (
            <div className="py-10 text-center space-y-3 text-xs">
              <p className="text-[#5c6560]">
                {lang === 'ko'
                  ? 'Google 계정으로 로그인되었습니다. 기존 예약 API 조회를 위해 우측 상단 "작업자 PIN 전환"으로 매장 PIN을 1회 확인해 주세요.'
                  : 'Signed in via Google. Please verify your counter Staff PIN once via "Switch Operator PIN" to load room bookings.'}
              </p>
              <button
                type="button"
                onClick={onRequireCounterPin}
                className="px-4 py-2 rounded-xl bg-[#061910] text-white font-semibold cursor-pointer"
              >
                {lang === 'ko' ? '매장 PIN 확인하기' : 'Verify Counter PIN'}
              </button>
            </div>
          )}
        </>
      )}

      {/* Unified POS Sub-Tab */}
      {subTab === 'pos' && canUsePos && (
        <div data-testid="admin-unified-pos-panel" className="space-y-5">
          {posError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{posError}</span>
            </div>
          )}
          {posSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{posSuccess}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-5 items-start">
            {/* Left: Ticket Builder */}
            <div className="space-y-4 p-4 rounded-2xl bg-[#fffaf6] border border-[#ece0d8]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1 text-[#061910]">
                    {lang === 'ko' ? '결제 지점 (세율 자동 적용)' : 'Studio & State Tax'}
                  </label>
                  <select
                    value={posLocationId}
                    onChange={(e) => {
                      setPosLoading(true);
                      setPosLocationId(e.target.value as BranchId);
                      setLinkedBooking(null);
                      setSelectedServiceIds([]);
                      setActiveOrder(null);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white font-semibold"
                  >
                    {locations.map((loc) => {
                      const pol = POS_TAX_POLICIES_BY_BRANCH[loc.id];
                      return (
                        <option key={loc.id} value={loc.id}>
                          {lang === 'ko' ? loc.nameKo : loc.nameEn} ({pol.state} · Svc{' '}
                          {(pol.taxRateServiceBps / 100).toFixed(2)}% / Retail{' '}
                          {(pol.taxRateRetailBps / 100).toFixed(2)}%)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1 text-[#061910]">
                    {lang === 'ko' ? '고객 연결 (선택)' : 'Link Client (Optional)'}
                  </label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
                  >
                    <option value="">{lang === 'ko' ? 'Walk-in / 미선택' : 'Walk-in Guest'}</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.contact?.fullName || c.maskedLabel} ({c.packageCredits} credits)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {linkedBooking && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs flex items-center justify-between gap-2">
                  <div>
                    <strong className="text-emerald-900">
                      {lang === 'ko' ? '연동 예약' : 'Linked Booking'}: {linkedBooking.bookingCode}
                    </strong>
                    <div className="text-[11px] text-emerald-800">
                      {linkedBooking.items.map((i) => i.nameEn).join(' + ')} (
                      {formatCentsUsd(linkedBooking.subtotalCents)})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLinkedBooking(null)}
                    className="text-[11px] underline text-rose-700 cursor-pointer"
                  >
                    {lang === 'ko' ? '연결 해제' : 'Unlink'}
                  </button>
                </div>
              )}

              {/* Services */}
              <div className="space-y-1.5 text-xs">
                <div className="font-bold text-[#061910]">
                  {lang === 'ko' ? '시술 항목 추가' : 'Add Services'}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {branchServices.map((svc) => {
                    const price = svc.priceCentsByBranch[posLocationId] || 0;
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => setSelectedServiceIds((prev) => [...prev, svc.id])}
                        className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white hover:bg-[#fef1e9] text-[11px] font-medium cursor-pointer"
                      >
                        + {svc.nameEn} ({formatCentsUsd(price)})
                      </button>
                    );
                  })}
                </div>
                {selectedServiceIds.length > 0 && (
                  <div className="text-[11px] text-[#775a19]">
                    {lang === 'ko' ? '선택된 추가 시술' : 'Selected Services'}:{' '}
                    {selectedServiceIds.length}{' '}
                    <button
                      type="button"
                      onClick={() => setSelectedServiceIds([])}
                      className="underline ml-1 cursor-pointer"
                    >
                      {lang === 'ko' ? '초기화' : 'Clear'}
                    </button>
                  </div>
                )}
              </div>

              {/* Retail Products */}
              <div className="space-y-2 text-xs">
                <div className="font-bold text-[#061910]">
                  {lang === 'ko' ? '리테일 상품 추가' : 'Retail Products'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {POS_RETAIL_PRODUCTS.map((prod) => {
                    const qty = retailQuantities[prod.id] || 0;
                    return (
                      <div
                        key={prod.id}
                        className="p-2.5 rounded-xl border border-[#ece0d8] bg-white flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[11px] text-[#061910] truncate">
                            {lang === 'ko' ? prod.nameKo : prod.nameEn}
                          </div>
                          <div className="text-[10px] text-[#775a19] font-semibold">
                            {formatCentsUsd(prod.priceCents)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setRetailQuantities((prev) => ({
                                ...prev,
                                [prod.id]: Math.max(0, (prev[prod.id] || 0) - 1),
                              }))
                            }
                            className="w-6 h-6 rounded border border-[#d6c9bf] text-xs font-bold cursor-pointer"
                          >
                            -
                          </button>
                          <span className="w-5 text-center font-mono text-xs">{qty}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setRetailQuantities((prev) => ({
                                ...prev,
                                [prod.id]: (prev[prod.id] || 0) + 1,
                              }))
                            }
                            className="w-6 h-6 rounded border border-[#d6c9bf] text-xs font-bold cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Discount & Tip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs pt-2 border-t border-[#ece0d8]">
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'ko'
                      ? `할인 % (한도 ${currentOperator.maxDiscountPct}%)`
                      : `Discount % (Max ${currentOperator.maxDiscountPct}%)`}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={discountPct}
                    onChange={(e) => setDiscountPct(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'ko' ? '팁 금액 ($)' : 'Tip ($)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={(tipCents / 100).toFixed(2)}
                    onChange={(e) =>
                      setTipCents(Math.max(0, Math.round((Number(e.target.value) || 0) * 100)))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'ko' ? '팁 배분 시술자' : 'Tip Recipient'}
                  </label>
                  <select
                    value={tipRecipientId}
                    onChange={(e) => setTipRecipientId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white"
                  >
                    <option value="">{lang === 'ko' ? '선택 안 함' : 'Unassigned'}</option>
                    {staffDirectory.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.displayName} ({s.locationRole})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#ece0d8] text-xs">
                <div className="space-y-0.5 text-[11px] text-[#5c6560]">
                  <div>
                    Subtotal: {formatCentsUsd(previewSubtotal)} · Discount: -
                    {formatCentsUsd(previewDiscountCents)}
                  </div>
                  <div>
                    Tax ({taxPolicy.state}): Svc {formatCentsUsd(previewServiceTax)} + Retail{' '}
                    {formatCentsUsd(previewRetailTax)} · Tip: {formatCentsUsd(tipCents)}
                  </div>
                  <div className="text-sm font-bold text-[#061910]">
                    {lang === 'ko' ? '예상 합계' : 'Estimated Total'}:{' '}
                    {formatCentsUsd(previewTotalCents)}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="pos-create-order-btn"
                  disabled={posBusy || previewSubtotal <= 0}
                  onClick={handleCreateOrder}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#061910] text-white font-bold cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5 text-[#ffdea5]" />
                  <span>{lang === 'ko' ? 'POS 주문 생성' : 'Create POS Order'}</span>
                </button>
              </div>
            </div>

            {/* Right: Dual-Mode Terminal & Split Tender Checkout */}
            <div className="space-y-4 p-4 rounded-2xl bg-[#fffaf6] border border-[#ece0d8]">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#ece0d8]">
                <div>
                  <h3 className="font-bold text-sm text-[#061910]">
                    {lang === 'ko'
                      ? '분할결제 · 단말기 & Tap to Pay'
                      : 'Split Tender · Reader & Tap to Pay'}
                  </h3>
                  <p className="text-[11px] text-[#5c6560]">
                    {activeOrder
                      ? `${activeOrder.orderNumber} · ${activeOrder.status} · Total ${formatCentsUsd(activeOrder.totalCents)}`
                      : lang === 'ko'
                        ? '좌측에서 주문을 먼저 생성하세요.'
                        : 'Create a POS order first to collect tenders.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPosLoading(true);
                    setReloadTick((t) => t + 1);
                  }}
                  className="p-1.5 rounded-lg border border-[#d6c9bf] bg-white cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${posLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {activeOrder && activeOrder.status === 'OPEN' && (
                <div className="space-y-3 text-xs">
                  <div className="p-3 rounded-xl bg-white border border-[#ece0d8] flex items-center justify-between">
                    <span className="font-semibold text-[#5c6560]">
                      {lang === 'ko' ? '남은 결제 잔액' : 'Remaining Due'}
                    </span>
                    <strong className="text-base text-[#061910]">
                      {formatCentsUsd(remainingCents)}
                    </strong>
                  </div>

                  {/* Card Terminal (Tap to Pay gated by feature flag) */}
                  <div className="p-3 rounded-xl bg-white border border-[#ece0d8] space-y-2.5">
                    <div className="font-bold text-[#061910] flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-[#775a19]" />
                      <span>
                        {tapToPayEnabled
                          ? lang === 'ko'
                            ? '카드 결제 (Wi-Fi 단말기 / Tap to Pay)'
                            : 'Card Payment (Reader / Tap to Pay)'
                          : lang === 'ko'
                            ? '카드 결제 (Wi-Fi 단말기 / 저장 카드)'
                            : 'Card Payment (Wi-Fi Reader / Card on File)'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={cardDollarsInput}
                        onChange={(e) => setCardDollarsInput(e.target.value)}
                        placeholder="Card $"
                        className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                      <select
                        value={selectedReaderId}
                        onChange={(e) => setSelectedReaderId(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      >
                        {readers.length === 0 ? (
                          <option value="">
                            {lang === 'ko'
                              ? '등록된 Wi-Fi 단말기 없음 (Stripe 등록 필요)'
                              : 'No Wi-Fi reader registered yet'}
                          </option>
                        ) : (
                          readers.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label} ({r.status})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid="pos-charge-reader-btn"
                        disabled={
                          posBusy ||
                          Boolean(pendingReaderCharge) ||
                          (readers.length === 0 && !demoCheckoutAllowed)
                        }
                        onClick={() => handleAddCardTender('card_terminal')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#061910] text-white font-semibold cursor-pointer disabled:opacity-40"
                      >
                        <Wifi className="w-3 h-3 text-[#ffdea5]" />
                        <span>{lang === 'ko' ? 'Wi-Fi 단말기 청구' : 'Charge Reader'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={posBusy}
                        onClick={handleOpenRegisterReaderModal}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#d6c9bf] bg-[#fffaf6] text-[#061910] font-semibold cursor-pointer"
                      >
                        <Plus className="w-3 h-3 text-[#775a19]" />
                        <span>{lang === 'ko' ? '새 단말기 등록' : 'Pair Reader'}</span>
                      </button>
                      {tapToPayEnabled && (
                        <button
                          type="button"
                          data-testid="pos-tap-to-pay-btn"
                          disabled={
                            posBusy || (!nativeTapToPayAvailable && !demoCheckoutAllowed)
                          }
                          onClick={() => handleAddCardTender('card_tap_to_pay')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#775a19] text-white font-semibold cursor-pointer disabled:opacity-40"
                        >
                          <Smartphone className="w-3 h-3" />
                          <span>
                            {nativeTapToPayAvailable
                              ? lang === 'ko'
                                ? '이 기기로 Tap to Pay'
                                : 'Tap to Pay (Device)'
                              : demoCheckoutAllowed
                                ? lang === 'ko'
                                  ? 'Tap to Pay (스테이징 시뮬레이터)'
                                  : 'Tap to Pay (Simulator)'
                                : lang === 'ko'
                                  ? 'Tap to Pay (모바일 앱 전용)'
                                  : 'Tap to Pay (Mobile App)'}
                          </span>
                        </button>
                      )}
                      {tapToPayEnabled && nativeTapToPayAvailable && (
                        <button
                          type="button"
                          data-testid="pos-prepare-tap-to-pay-btn"
                          disabled={posBusy}
                          onClick={handlePrepareTapToPay}
                          className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold cursor-pointer disabled:opacity-40"
                        >
                          {lang === 'ko' ? 'NFC 리더 연결 준비' : 'Prepare NFC Reader'}
                        </button>
                      )}
                      {tapToPayEnabled && tapCollecting && (
                        <button
                          type="button"
                          data-testid="pos-cancel-tap-to-pay-btn"
                          onClick={handleCancelTapToPay}
                          className="px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 font-semibold cursor-pointer"
                        >
                          {lang === 'ko' ? 'NFC 대기 취소' : 'Cancel NFC'}
                        </button>
                      )}
                      {activeOrder.bookingId && (
                        <button
                          type="button"
                          disabled={posBusy}
                          onClick={() => handleAddCardTender('card_on_file')}
                          className="px-3 py-1.5 rounded-lg border border-[#d6c9bf] bg-[#fef1e9] text-[#061910] font-semibold cursor-pointer disabled:opacity-40"
                        >
                          {lang === 'ko' ? '저장 카드 청구' : 'Card on File'}
                        </button>
                      )}
                    </div>
                    {!tapToPayEnabled && (
                      <p
                        data-testid="pos-tap-to-pay-disabled-note"
                        className="text-[10px] text-[#7a827d]"
                      >
                        {lang === 'ko'
                          ? '※ 모바일 Tap to Pay는 앱 심사 완료 전까지 비활성화되어 있습니다. Wi-Fi 카드 단말기·외부 POS 기록·현금·기프트카드로 결제해 주세요.'
                          : '※ Mobile Tap to Pay is currently disabled pending app review. Please use the Wi-Fi Card Reader, External POS record, Cash, or Gift Card.'}
                      </p>
                    )}
                    {pendingReaderCharge && (
                      <div
                        data-testid="pos-reader-waiting-banner"
                        className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-amber-950">
                            {lang === 'ko'
                              ? `단말기 카드 태그 대기 중 (${formatCentsUsd(pendingReaderCharge.amountCents)})`
                              : `Waiting for card tap (${formatCentsUsd(pendingReaderCharge.amountCents)})`}
                          </div>
                          <div className="text-[10px] text-amber-800">
                            {pendingReaderCharge.readerLabel} · {pendingReaderCharge.status}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid="pos-cancel-reader-btn"
                          disabled={posBusy}
                          onClick={handleCancelPendingReader}
                          className="px-2.5 py-1 rounded-md bg-white border border-rose-300 text-rose-700 font-semibold cursor-pointer"
                        >
                          {lang === 'ko' ? '단말기 청구 취소' : 'Cancel Reader'}
                        </button>
                      </div>
                    )}
                    {tapToPayEnabled && !nativeTapToPayAvailable && (
                      <p className="text-[10px] text-[#7a827d]">
                        {lang === 'ko'
                          ? '※ 단말기 없는 직접 Tap to Pay는 iPhone/Android 래퍼 앱에서 자동 활성화됩니다. 일반 브라우저/아이패드에서는 Wi-Fi 단말기 또는 저장 카드를 이용하세요.'
                          : '※ Direct reader-less Tap to Pay activates inside the native iPhone/Android wrapper app. Use Wi-Fi Reader or Card on File in web browsers.'}
                      </p>
                    )}
                  </div>

                  {/* Cash + Gift Card + External POS Parallel Split */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-xl bg-white border border-[#ece0d8] space-y-2">
                      <div className="font-bold flex items-center gap-1">
                        <Banknote className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{lang === 'ko' ? '현금 추가' : 'Add Cash'}</span>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={cashInputDollars}
                        onChange={(e) => setCashInputDollars(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                      <button
                        type="button"
                        onClick={handleAddCashTender}
                        className="w-full py-1.5 rounded-lg border border-[#061910] text-[#061910] font-semibold cursor-pointer"
                      >
                        {lang === 'ko' ? '+ 현금 추가' : '+ Add Cash'}
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-[#ece0d8] space-y-2">
                      <div className="font-bold flex items-center gap-1">
                        <Gift className="w-3.5 h-3.5 text-[#775a19]" />
                        <span>{lang === 'ko' ? '기프트카드 추가' : 'Add Gift Card'}</span>
                      </div>
                      <input
                        type="text"
                        value={giftCodeInput}
                        onChange={(e) => setGiftCodeInput(e.target.value)}
                        placeholder="KSPA-XXXX-XXXX-XXXX"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] font-mono text-[11px]"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={giftDollarsInput}
                        onChange={(e) => setGiftDollarsInput(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                      <button
                        type="button"
                        onClick={handleAddGiftTender}
                        className="w-full py-1.5 rounded-lg border border-[#775a19] text-[#775a19] font-semibold cursor-pointer"
                      >
                        {lang === 'ko' ? '+ 기프트카드 추가' : '+ Add Gift Card'}
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-[#ece0d8] space-y-2">
                      <div className="font-bold flex items-center gap-1">
                        <MonitorCheck className="w-3.5 h-3.5 text-[#061910]" />
                        <span>
                          {lang === 'ko' ? '외부 POS 기록 (병행)' : 'External POS (Parallel)'}
                        </span>
                      </div>
                      <input
                        type="text"
                        data-testid="pos-external-note-input"
                        value={externalNoteInput}
                        onChange={(e) => setExternalNoteInput(e.target.value)}
                        placeholder={lang === 'ko' ? '예: 타사 단말기 #1234' : 'e.g. GlossGenius #1234'}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] text-[11px]"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        data-testid="pos-external-dollars-input"
                        value={externalDollarsInput}
                        onChange={(e) => setExternalDollarsInput(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                      <button
                        type="button"
                        data-testid="pos-add-external-btn"
                        onClick={handleAddExternalPosTender}
                        className="w-full py-1.5 rounded-lg border border-[#775a19] bg-[#fef1e9] text-[#061910] font-semibold cursor-pointer"
                      >
                        {lang === 'ko' ? '+ 외부 POS 기록' : '+ Log External POS'}
                      </button>
                    </div>
                  </div>

                  {/* Queued Tenders */}
                  {tenders.length > 0 && (
                    <div className="space-y-1.5">
                      {tenders.map((t, idx) => (
                        <div
                          key={`${t.method}-${idx}`}
                          className="flex items-center justify-between px-3 py-2 rounded-lg bg-white border border-[#ece0d8] text-[11px]"
                        >
                          <span className="font-semibold">
                            {formatTenderMethodLabel(t.method, lang)}
                            {t.giftCardCode ? ` (${t.giftCardCode})` : ''}
                            {t.cardLast4 ? ` (${t.cardBrand || 'card'} · ${t.cardLast4})` : ''}
                            {t.referenceNote ? ` — ${t.referenceNote}` : ''}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-bold">{formatCentsUsd(t.amountCents)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const nextList = tenders.filter((_, i) => i !== idx);
                                setTenders(nextList);
                                syncRemainingDollarInputs(nextList, activeOrder.totalCents);
                              }}
                              className="text-rose-600 underline cursor-pointer"
                            >
                              {lang === 'ko' ? '삭제' : 'Remove'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="pos-complete-checkout-btn"
                    disabled={posBusy || tenders.length === 0 || remainingCents !== 0}
                    onClick={handleCompleteSplitCheckout}
                    className="w-full py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-bold cursor-pointer disabled:opacity-40"
                  >
                    {posBusy
                      ? lang === 'ko'
                        ? '정산 처리 중...'
                        : 'Settling...'
                      : lang === 'ko'
                        ? '분할결제 최종 확정'
                        : 'Complete Split Checkout'}
                  </button>
                </div>
              )}

              {/* Recent Orders */}
              <div className="pt-2 border-t border-[#ece0d8] space-y-2">
                <div className="text-xs font-bold text-[#061910]">
                  {lang === 'ko' ? `최근 POS 주문 (${orders.length}건)` : `Recent POS Orders (${orders.length})`}
                </div>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {orders.slice(0, 10).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => {
                        setActiveOrder(ord);
                        setTenders([]);
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-white border border-[#ece0d8] hover:border-[#775a19] text-[11px] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div>
                        <span className="font-mono font-bold text-[#061910]">
                          {ord.orderNumber}
                        </span>{' '}
                        · <span>{ord.customerDisplayLabel}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold">{formatCentsUsd(ord.totalCents)}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                            ord.status === 'PAID'
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {readerModalOpen && (
            <div
              data-testid="pos-register-reader-modal"
              className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
            >
              <div className="bg-white rounded-3xl border border-[#ece0d8] max-w-md w-full p-5 sm:p-6 shadow-xl space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#061910]">
                      {lang === 'ko'
                        ? 'Stripe Wi-Fi 카드 단말기 등록'
                        : 'Register Stripe Wi-Fi Reader'}
                    </h3>
                    <p className="text-[11px] text-[#5c6560] mt-0.5">
                      {lang === 'ko'
                        ? '단말기 화면 왼쪽 끝 스와이프 → Settings → Generate pairing code로 3단어 코드를 확인하세요.'
                        : 'On the S700/WisePOS E reader, swipe left → Settings → Generate pairing code.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReaderModalOpen(false)}
                    className="p-1.5 rounded-full hover:bg-[#fef1e9] text-[#5c6560] cursor-pointer"
                    aria-label="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {regError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                    {regError}
                  </div>
                )}
                {regSuccess && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    {regSuccess}
                  </div>
                )}

                <form onSubmit={handleRegisterReaderSubmit} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[#061910] mb-1">
                      {lang === 'ko' ? '설치 지점' : 'Studio Location'}
                    </label>
                    <select
                      data-testid="pos-register-reader-location"
                      value={regLocationId}
                      onChange={(e) => setRegLocationId(e.target.value as BranchId)}
                      className="w-full px-3 py-2 rounded-xl border border-[#d6c9bf] bg-white"
                    >
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {lang === 'ko' ? loc.nameKo : loc.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#061910] mb-1">
                      {lang === 'ko' ? '페어링 코드 (Pairing Code)' : 'Pairing Code'}
                    </label>
                    <input
                      type="text"
                      required
                      data-testid="pos-register-reader-code"
                      value={regPairingCode}
                      onChange={(e) => setRegPairingCode(e.target.value)}
                      placeholder="apple-banana-cherry"
                      className="w-full px-3 py-2 rounded-xl border border-[#d6c9bf] font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#061910] mb-1">
                      {lang === 'ko' ? '단말기 별칭 (선택)' : 'Reader Label (Optional)'}
                    </label>
                    <input
                      type="text"
                      data-testid="pos-register-reader-label"
                      value={regLabel}
                      onChange={(e) => setRegLabel(e.target.value)}
                      placeholder={
                        lang === 'ko' ? '예: Manhattan Counter S700' : 'e.g. Manhattan Counter S700'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#d6c9bf]"
                    />
                  </div>

                  <button
                    type="submit"
                    data-testid="pos-register-reader-submit"
                    disabled={regBusy}
                    className="w-full py-2.5 rounded-xl bg-[#061910] hover:bg-[#1b2e24] text-white font-bold cursor-pointer disabled:opacity-40"
                  >
                    {regBusy
                      ? lang === 'ko'
                        ? '등록 처리 중...'
                        : 'Registering...'
                      : lang === 'ko'
                        ? '단말기 등록하기'
                        : 'Register Reader'}
                  </button>
                </form>

                <div className="pt-3 border-t border-[#ece0d8] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#061910]">
                      {lang === 'ko'
                        ? `현재 지점 단말기 (${readers.length}대)`
                        : `Registered Readers (${readers.length})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReloadTick((t) => t + 1)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#775a19] underline cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{lang === 'ko' ? '새로고침' : 'Refresh'}</span>
                    </button>
                  </div>
                  {readers.length === 0 ? (
                    <p className="text-[11px] text-[#7a827d]">
                      {lang === 'ko'
                        ? '아직 등록된 단말기가 없습니다.'
                        : 'No Wi-Fi readers registered yet.'}
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {readers.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#fffaf6] border border-[#ece0d8] text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[#061910] truncate">{r.label}</div>
                            <div className="text-[10px] text-[#5c6560] font-mono truncate">
                              {r.id} · {r.status}
                            </div>
                          </div>
                          <button
                            type="button"
                            data-testid={`pos-delete-reader-btn-${r.id}`}
                            disabled={regBusy}
                            onClick={() => handleDeleteReader(r.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{lang === 'ko' ? '해제' : 'Remove'}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
