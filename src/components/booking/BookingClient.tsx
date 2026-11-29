'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Globe,
  Leaf,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BRANCHES,
  FREE_OPENING_ADDON_ID,
  OPENING_PROMO_CONFIG,
  STUDIO_CONTACT_PHONE_DISPLAY,
  STUDIO_CONTACT_PHONE_E164,
  applyBookingPromoDiscount,
  formatCentsUsd,
  formatMinutesLabel,
  getBranchDateOverride,
  getBranchHoursNoticeForDate,
  getBranchRoomsForDate,
  getEffectiveAddonPriceCents,
  getEffectiveBranchConfig,
  getNextOpenDateKey,
  getNyTodayDateKey,
  getRequiredRoomsForServices,
  getSameDayMinLeadMinutes,
  getServicesForBranch,
  isBranchClosedOnDate,
  isSameDayOnlineBookingAllowed,
  isValidBranchId,
} from '@/lib/booking-catalog';
import {
  GoogleSignInResult,
  consumeGoogleRedirectResult,
  getFreshBookingIdToken,
  isFirebaseClientAuthConfigured,
  mapFirebaseAuthError,
  signInWithGoogleForBooking,
  signOutBookingAuth,
  subscribeBookingAuthState,
} from '@/lib/firebase-client';
import { usePersistedLang } from '@/lib/lang-store';
import { validateIntakeAnswers } from '@/lib/intake-schema';
import {
  AvailabilitySlot,
  BookingNotificationPrefs,
  BookingServiceItem,
  BranchId,
  DynamicScheduleMap,
} from '@/types/booking';
import AddonSelectModal from './AddonSelectModal';
import IntakeFormStep from './IntakeFormStep';
import BookingPaymentStep from './BookingPaymentStep';

const CATEGORY_LABELS_KO: Record<string, string> = {
  'Wet Head Spa': '웻 헤드 스파',
  'Dry Head Spa': '드라이 헤드 스파',
  'K-Facial': 'K-페이셜',
  'Aroma Renewal': '아로마 리뉴얼',
  'K-Body Wellness': 'K-바디 웰니스',
};

function formatUsPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 10);
  if (digits.length === 0) return '';
  if (digits.length <= 3) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

function subscribeClient(cb: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('popstate', cb);
  return () => window.removeEventListener('popstate', cb);
}

function getSearchSnapshot(): string {
  return typeof window !== 'undefined' ? window.location.search : '';
}

function getTodaySnapshot(): string {
  return typeof window !== 'undefined' ? getNyTodayDateKey() : '2026-01-01';
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays, 12, 0, 0));
  return d.toISOString().slice(0, 10);
}

function formatDayChip(dateKey: string, lang: 'ko' | 'en') {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return { weekday: '', day: dateKey, month: '' };
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  const loc = lang === 'ko' ? 'ko-KR' : 'en-US';
  return {
    weekday: new Intl.DateTimeFormat(loc, { weekday: 'short', timeZone: 'UTC' }).format(d),
    day: m[3],
    month: new Intl.DateTimeFormat(loc, { month: 'short', timeZone: 'UTC' }).format(d),
  };
}

interface ConfirmedBookingSummary {
  id: string;
  bookingCode: string;
  branchId: BranchId;
  branchNameEn: string;
  branchNameKo: string;
  branchAddress: string;
  dateKey: string;
  startMin: number;
  durationMin: number;
  status: string;
  customerName: string;
  customerEmail: string;
  items: { serviceId: string; nameEn: string; nameKo: string; durationMin: number; priceCents: number }[];
  totalChargedCents: number;
  subtotalCents: number;
  giftCardAppliedCents: number;
  paymentMethod: string;
}

const BOOKING_REDIRECT_STATE_KEY = 'kheadspa_booking_redirect_state_v1';
const REDIRECT_STATE_TTL_MS = 30 * 60 * 1000;
const STUDIO_ORDER: BranchId[] = ['manhattan', 'fort-lee', 'norwood'];

interface PersistedBookingRedirectState {
  manualBranch: BranchId | null;
  selectedServiceIds: string[];
  manualDate: string;
  weekOffsetDays: number;
  selectedStartMin: number | null;
  step: 1 | 2 | 3 | 4 | 5 | 6;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  appointmentReminder: BookingNotificationPrefs['appointmentReminder'];
  promotionalEmail: 'email' | 'none';
  lang: 'ko' | 'en';
  savedAt: number;
}

function saveBookingRedirectState(state: PersistedBookingRedirectState): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(BOOKING_REDIRECT_STATE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function clearBookingRedirectState(): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(BOOKING_REDIRECT_STATE_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

function consumeBookingRedirectState(): PersistedBookingRedirectState | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(BOOKING_REDIRECT_STATE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(BOOKING_REDIRECT_STATE_KEY);
    const parsed = JSON.parse(raw) as Partial<PersistedBookingRedirectState>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > REDIRECT_STATE_TTL_MS) return null;
    return parsed as PersistedBookingRedirectState;
  } catch {
    clearBookingRedirectState();
    return null;
  }
}

const REDIRECT_HASH_PREFIX = '#gs=';

function encodeRedirectStateHash(state: PersistedBookingRedirectState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeRedirectStateHash(hash: string): PersistedBookingRedirectState | null {
  try {
    if (!hash || !hash.startsWith(REDIRECT_HASH_PREFIX)) return null;
    const encoded = hash.slice(REDIRECT_HASH_PREFIX.length);
    const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<PersistedBookingRedirectState>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > REDIRECT_STATE_TTL_MS) return null;
    return parsed as PersistedBookingRedirectState;
  } catch {
    return null;
  }
}

export default function BookingClient() {
  const search = useSyncExternalStore(subscribeClient, getSearchSnapshot, () => '');
  const nyToday = useSyncExternalStore(subscribeClient, getTodaySnapshot, () => '2026-01-01');

  const queryParams = new URLSearchParams(search);
  const urlBranch = queryParams.get('branch');
  const urlTab = queryParams.get('tab');

  const [manualMode, setManualMode] = useState<'book' | 'lookup' | null>(null);
  const mode: 'book' | 'lookup' = manualMode ?? (urlTab === 'lookup' ? 'lookup' : 'book');
  const [lang, setLang] = usePersistedLang();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);

  const [manualBranch, setManualBranch] = useState<BranchId | null>(null);
  const [studioModalDismissed, setStudioModalDismissed] = useState(false);
  const hasUrlBranch = isValidBranchId(urlBranch);
  const hasSelectedBranch = hasUrlBranch || manualBranch !== null;
  const branchId: BranchId =
    manualBranch || (hasUrlBranch ? urlBranch : 'manhattan');
  const visibleBranchIds: BranchId[] = [branchId];
  const studioModalOpen = !hasSelectedBranch && !studioModalDismissed;

  const handleSelectStudio = (bId: BranchId) => {
    setManualBranch(bId);
    setSelectedServiceIds([]);
    setManualDate('');
    setWeekOffsetDays(0);
    setSelectedStartMin(null);
    resetAvailabilityForReload();
    setStudioModalDismissed(false);
    if (typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('branch', bId);
      window.history.replaceState(null, '', nextUrl.toString());
    }
  };

  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [addonModalMain, setAddonModalMain] = useState<BookingServiceItem | null>(null);
  const [manualDate, setManualDate] = useState<string>('');
  const [weekOffsetDays, setWeekOffsetDays] = useState<number>(0);

  const activeDate = manualDate || nyToday;
  const weekStartKey = addDaysToDateKey(nyToday, weekOffsetDays);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysToDateKey(weekStartKey, i));

  // Availability & Dynamic Schedule state
  const [dynamicSchedules, setDynamicSchedules] = useState<DynamicScheduleMap>({});
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [closedDay, setClosedDay] = useState(false);
  const [sameDayBlocked, setSameDayBlocked] = useState(false);
  const [sameDayEarliestStartMin, setSameDayEarliestStartMin] = useState<number | null>(null);
  const [availabilityDateKey, setAvailabilityDateKey] = useState<string>('');
  const [demoCheckoutAvailable, setDemoCheckoutAvailable] = useState(
    process.env.NEXT_PUBLIC_DEMO_CHECKOUT === 'true'
  );
  const [selectedStartMin, setSelectedStartMin] = useState<number | null>(null);

  const resetAvailabilityForReload = () => {
    setSlotsLoading(true);
    setSameDayBlocked(false);
    setSameDayEarliestStartMin(null);
    setClosedDay(false);
    setSlots([]);
    setAvailabilityDateKey('');
  };

  // Customer, Google Auth, Email OTP & Notification Prefs state
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [googleUser, setGoogleUser] = useState<{
    email: string;
    displayName: string;
    idToken: string;
  } | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState('');
  const [reminderEmail, setReminderEmail] = useState(true);
  const [reminderText, setReminderText] = useState(true);
  const appointmentReminder: BookingNotificationPrefs['appointmentReminder'] =
    reminderEmail && reminderText
      ? 'both'
      : reminderEmail
        ? 'email'
        : reminderText
          ? 'text'
          : 'none';
  const [promotionalEmail, setPromotionalEmail] = useState<'email' | 'none'>('none');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devPreviewCode, setDevPreviewCode] = useState('');
  const [emailToken, setEmailToken] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState('');

  // Intake state
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string | string[] | boolean>>({});
  const [consentElectronic, setConsentElectronic] = useState(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState('');

  // Payment & Policy state
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState<ConfirmedBookingSummary | null>(null);
  const idempotencyKeyRef = useRef('');

  // Lookup state
  const [lookupCode, setLookupCode] = useState('');
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupResult, setLookupResult] = useState<ConfirmedBookingSummary | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupCancelConfirm, setLookupCancelConfirm] = useState(false);

  const branchServices = getServicesForBranch(branchId);
  const mainBranchServices = branchServices.filter((s) => !s.isAddon);
  const addonBranchServices = branchServices.filter((s) => s.isAddon);
  const promoActive =
    OPENING_PROMO_CONFIG.enabled &&
    (nyToday === '2026-01-01' || nyToday <= OPENING_PROMO_CONFIG.endsAtDateKey);

  const validSelectedIds = selectedServiceIds.filter((id) =>
    branchServices.some((s) => s.id === id)
  );
  const effectiveServiceIds = validSelectedIds;

  const blowoutOption: 'none' | 'short-medium' | 'long' = 'none';

  const selectedServicesList = effectiveServiceIds
    .map((id) => branchServices.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  const selectedMainService = selectedServicesList.find((s) => !s.isAddon) || null;
  const selectedAddonService = selectedServicesList.find((s) => s.isAddon) || null;

  const totalDurationMin = selectedServicesList.reduce((acc, s) => acc + s.durationMin, 0);
  const originalSubtotalCents = selectedServicesList.reduce((acc, s) => {
    if (s.isAddon && selectedMainService) {
      return acc + getEffectiveAddonPriceCents(selectedMainService, s, branchId);
    }
    return acc + (s.priceCentsByBranch[branchId] || 0);
  }, 0);
  const subtotalCents = selectedServicesList.reduce((acc, s) => {
    const base =
      s.isAddon && selectedMainService
        ? getEffectiveAddonPriceCents(selectedMainService, s, branchId)
        : s.priceCentsByBranch[branchId] || 0;
    const applyPromo = promoActive && (!s.isAddon || OPENING_PROMO_CONFIG.appliesToAddons);
    return acc + applyBookingPromoDiscount(base, applyPromo);
  }, 0);
  const discountCents = Math.max(0, originalSubtotalCents - subtotalCents);

  const googleVerifiedForEmail = Boolean(
    googleUser &&
      customerEmail.trim().toLowerCase() === googleUser.email.trim().toLowerCase() &&
      googleUser.idToken
  );
  const isIdentityVerified = googleVerifiedForEmail || Boolean(emailToken);

  const branchAllowsSameDay = isSameDayOnlineBookingAllowed(branchId);
  const branchSameDayMinLeadMin = getSameDayMinLeadMinutes(branchId);
  const branchSameDayMinLeadHours =
    branchSameDayMinLeadMin !== null ? Math.round(branchSameDayMinLeadMin / 60) : 0;
  const isSameDaySelected = nyToday !== '2026-01-01' && activeDate === nyToday;
  const isSameDayBlockedForBranch = isSameDaySelected && !branchAllowsSameDay;
  const isAvailabilityForActiveDate = !slotsLoading && availabilityDateKey === activeDate;
  const effectiveSameDayBlocked = isAvailabilityForActiveDate && sameDayBlocked;
  const effectiveClosedDay = isAvailabilityForActiveDate && closedDay;
  const isClosedSelected =
    (activeDate !== '2026-01-01' && isBranchClosedOnDate(branchId, activeDate, dynamicSchedules)) ||
    effectiveClosedDay;
  const activeDateOverride =
    activeDate !== '2026-01-01'
      ? getBranchDateOverride(branchId, activeDate, dynamicSchedules)
      : null;
  const activeDateHoursNotice =
    activeDate !== '2026-01-01'
      ? getBranchHoursNoticeForDate(branchId, activeDate, dynamicSchedules)
      : {
          labelEn: getEffectiveBranchConfig(branchId, dynamicSchedules).hoursLabelEn,
          labelKo: getEffectiveBranchConfig(branchId, dynamicSchedules).hoursLabelKo,
          isOverride: false,
        };
  const activeDateRoomsCount =
    activeDate !== '2026-01-01'
      ? getBranchRoomsForDate(branchId, activeDate, dynamicSchedules).length
      : BRANCHES[branchId].roomCount;
  const nextOpenDateKey =
    nyToday !== '2026-01-01'
      ? getNextOpenDateKey(branchId, nyToday, false, dynamicSchedules)
      : '';
  const requiredRooms = getRequiredRoomsForServices(branchId, effectiveServiceIds);
  const effectiveServiceIdsKey = effectiveServiceIds.join(',');

  const [slotsReloadTick, setSlotsReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/bookings/schedule', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.scheduleMap) return;
        setDynamicSchedules(data.scheduleMap as DynamicScheduleMap);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [slotsReloadTick]);

  useEffect(() => {
    if (mode !== 'book' || !activeDate || activeDate === '2026-01-01') return;
    let cancelled = false;
    const qs = new URLSearchParams({
      branchId,
      date: activeDate,
      durationMin: String(totalDurationMin),
      requiredRooms: String(requiredRooms),
    });
    if (effectiveServiceIdsKey) {
      qs.set('serviceIds', effectiveServiceIdsKey);
    }
    fetch(`/api/bookings/availability?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setSlots(Array.isArray(data.slots) ? data.slots : []);
        setClosedDay(Boolean(data.closed));
        setSameDayBlocked(Boolean(data.sameDayBlocked));
        setSameDayEarliestStartMin(
          typeof data.sameDayEarliestStartMin === 'number' ? data.sameDayEarliestStartMin : null
        );
        setAvailabilityDateKey(activeDate);
        if (data.scheduleMap && typeof data.scheduleMap === 'object') {
          setDynamicSchedules((prev) => ({
            ...prev,
            ...(data.scheduleMap as DynamicScheduleMap),
          }));
        }
        if (typeof data.demoCheckoutAvailable === 'boolean') {
          setDemoCheckoutAvailable(data.demoCheckoutAvailable);
        }
        setSlotsLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setSlots([]);
          setClosedDay(false);
          setSameDayBlocked(false);
          setSameDayEarliestStartMin(null);
          setAvailabilityDateKey(activeDate);
          setSlotsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, branchId, activeDate, totalDurationMin, requiredRooms, effectiveServiceIdsKey, slotsReloadTick]);

  const commitServiceAndGoToTime = (mainId: string, addonId: string | null) => {
    setSelectedStartMin(null);
    setSelectedServiceIds(addonId ? [mainId, addonId] : [mainId]);
    setAddonModalMain(null);
    if (
      nyToday !== '2026-01-01' &&
      (!manualDate || isBranchClosedOnDate(branchId, manualDate, dynamicSchedules)) &&
      isBranchClosedOnDate(branchId, activeDate, dynamicSchedules)
    ) {
      setManualDate(getNextOpenDateKey(branchId, nyToday, false, dynamicSchedules));
      setWeekOffsetDays(0);
    }
    resetAvailabilityForReload();
    setSlotsReloadTick((t) => t + 1);
    setStep(2);
  };

  const handleSelectMainService = (svc: BookingServiceItem) => {
    const matched = addonBranchServices.filter((a) => (svc.addonIds || []).includes(a.id));
    if (matched.length > 0) {
      setAddonModalMain(svc);
      return;
    }
    commitServiceAndGoToTime(svc.id, null);
  };

  const langRef = useRef<'ko' | 'en'>(lang);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    let cancelled = false;

    const applyGoogleUser = (res: GoogleSignInResult) => {
      setGoogleUser({
        email: res.email,
        displayName: res.displayName,
        idToken: res.idToken,
      });
      setCustomerEmail(res.email);
      if (res.displayName) setCustomerName((prev) => prev || res.displayName);
      setOtpError('');
      setGoogleError('');
    };

    const restoreSavedState = (saved: PersistedBookingRedirectState) => {
      if (saved.manualBranch && isValidBranchId(saved.manualBranch)) {
        setManualBranch(saved.manualBranch);
      }
      if (Array.isArray(saved.selectedServiceIds) && saved.selectedServiceIds.length > 0) {
        setSelectedServiceIds(saved.selectedServiceIds);
      }
      if (typeof saved.manualDate === 'string' && saved.manualDate) {
        setManualDate(saved.manualDate);
      }
      if (typeof saved.weekOffsetDays === 'number') {
        setWeekOffsetDays(saved.weekOffsetDays);
      }
      if (typeof saved.selectedStartMin === 'number') {
        setSelectedStartMin(saved.selectedStartMin);
      }
      if (typeof saved.customerName === 'string' && saved.customerName) {
        setCustomerName(saved.customerName);
      }
      if (typeof saved.customerEmail === 'string' && saved.customerEmail) {
        setCustomerEmail(saved.customerEmail);
      }
      if (typeof saved.customerPhone === 'string' && saved.customerPhone) {
        setCustomerPhone(saved.customerPhone);
      }
      if (saved.appointmentReminder) {
        setReminderEmail(
          saved.appointmentReminder === 'both' || saved.appointmentReminder === 'email'
        );
        setReminderText(
          saved.appointmentReminder === 'both' || saved.appointmentReminder === 'text'
        );
      }
      if (saved.promotionalEmail) {
        setPromotionalEmail(saved.promotionalEmail);
      }
      if (saved.lang === 'ko' || saved.lang === 'en') {
        setLang(saved.lang);
      }
      if (saved.step && saved.step >= 1 && saved.step <= 6) {
        setStep(saved.step);
      } else {
        setStep(3);
      }
    };

    // 1. 마운트 즉시 sessionStorage에 저장된 예약 상태를 먼저 복원하여 Step 1 깜빡임(Flash) 방지
    const initialSaved = consumeBookingRedirectState();
    if (initialSaved) {
      restoreSavedState(initialSaved);
    }

    const handoffState =
      typeof window !== 'undefined' ? decodeRedirectStateHash(window.location.hash) : null;
    if (handoffState && typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      saveBookingRedirectState(handoffState);
      restoreSavedState(handoffState);
      consumeGoogleRedirectResult()
        .then(async (existingUser) => {
          if (cancelled) return;
          if (existingUser) {
            clearBookingRedirectState();
            applyGoogleUser(existingUser);
            return;
          }
          await signInWithGoogleForBooking({ forceRedirect: true });
        })
        .catch((err) => {
          if (cancelled) return;
          clearBookingRedirectState();
          setGoogleError(mapFirebaseAuthError(err, langRef.current));
        });
      return () => {
        cancelled = true;
      };
    }

    consumeGoogleRedirectResult()
      .then((res) => {
        if (cancelled) return;
        const saved = consumeBookingRedirectState();
        if (saved) {
          restoreSavedState(saved);
        }
        if (res) {
          applyGoogleUser(res);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const saved = consumeBookingRedirectState();
        if (saved) {
          restoreSavedState(saved);
        }
        setGoogleError(mapFirebaseAuthError(err, langRef.current));
      });

    const unsubscribe = subscribeBookingAuthState((authUser) => {
      if (cancelled || !authUser) return;
      const saved = consumeBookingRedirectState();
      if (saved) {
        restoreSavedState(saved);
      }
      applyGoogleUser(authUser);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [setLang]);

  const handleGoogleSignIn = async () => {
    setGoogleError('');
    setGoogleLoading(true);
    let stayLoading = false;
    const redirectPayload: PersistedBookingRedirectState = {
      manualBranch: manualBranch ?? branchId,
      selectedServiceIds,
      manualDate,
      weekOffsetDays,
      selectedStartMin,
      step,
      customerName,
      customerEmail,
      customerPhone,
      appointmentReminder,
      promotionalEmail,
      lang,
      savedAt: Date.now(),
    };
    saveBookingRedirectState(redirectPayload);
    try {
      const res = await signInWithGoogleForBooking();
      if (res.handoffToAuthDomain && typeof window !== 'undefined') {
        stayLoading = true;
        const hash = encodeRedirectStateHash(redirectPayload);
        const targetUrl = `https://${res.handoffToAuthDomain}${window.location.pathname}${window.location.search}${REDIRECT_HASH_PREFIX}${hash}`;
        window.location.assign(targetUrl);
        return;
      }
      if (res.redirected) {
        stayLoading = true;
        setTimeout(() => setGoogleLoading(false), 5000);
        return;
      }
      clearBookingRedirectState();
      setGoogleUser({
        email: res.email,
        displayName: res.displayName,
        idToken: res.idToken,
      });
      setCustomerEmail(res.email);
      if (res.displayName && !customerName.trim()) {
        setCustomerName(res.displayName);
      }
      setOtpError('');
    } catch (err) {
      clearBookingRedirectState();
      setGoogleError(mapFirebaseAuthError(err, lang));
    } finally {
      if (!stayLoading) {
        setGoogleLoading(false);
      }
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutBookingAuth().catch(() => {});
    setGoogleUser(null);
  };

  const handleSendOtp = async () => {
    setOtpError('');
    setOtpLoading(true);
    try {
      const res = await fetch('/api/bookings/email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send', email: customerEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOtpError(data.error || '코드 발송에 실패했습니다.');
        return;
      }
      setOtpSent(true);
      if (data.devPreviewCode) {
        setDevPreviewCode(String(data.devPreviewCode));
      }
    } catch {
      setOtpError('네트워크 오류가 발생했습니다.');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setOtpError('');
    setOtpLoading(true);
    try {
      const res = await fetch('/api/bookings/email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', email: customerEmail, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setOtpError(data.error || '인증 코드가 올바르지 않습니다.');
        return;
      }
      setEmailToken(data.token);
      setStep(4);
    } catch {
      setOtpError('네트워크 오류가 발생했습니다.');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleNextFromStep4 = () => {
    setBookingError('');
    const check = validateIntakeAnswers(intakeAnswers, lang);
    if (!check.valid) {
      setBookingError(
        check.errorDetail ||
          (lang === 'ko'
            ? '필수 문항 및 서명 전 확인 체크를 모두 완료해 주세요.'
            : 'Please complete all required questions and confirmations.')
      );
      return;
    }
    if (!consentElectronic || !signatureDataUrl) {
      setBookingError(
        lang === 'ko'
          ? '전자 문서 및 전자 서명 사용에 동의하고 서명을 완료해 주세요.'
          : 'Please check electronic consent and provide your signature.'
      );
      return;
    }
    setStep(5);
  };

  const handleConfirmBooking = async (paymentInfo: {
    paymentIntentId?: string;
    demoMode: boolean;
    giftCardCode?: string;
  }) => {
    setBookingError('');
    if (selectedStartMin === null) {
      setBookingError('시간 슬롯이 선택되지 않았습니다.');
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    let activeIdToken = googleUser?.idToken;
    if (googleVerifiedForEmail) {
      const freshToken = await getFreshBookingIdToken();
      if (freshToken) {
        activeIdToken = freshToken;
      }
    }

    const res = await fetch('/api/bookings/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId,
        dateKey: activeDate,
        startMin: selectedStartMin,
        serviceIds: effectiveServiceIds,
        blowoutOption,
        customerName,
        customerEmail,
        customerPhone,
        emailVerificationToken: googleVerifiedForEmail ? undefined : emailToken,
        firebaseIdToken: googleVerifiedForEmail ? activeIdToken : undefined,
        notificationPrefs: {
          appointmentReminder,
          promotionalEmail,
        } satisfies BookingNotificationPrefs,
        lang,
        intakeAnswers,
        consentElectronic,
        signatureDataUrl,
        policyAccepted,
        giftCardCode: paymentInfo.giftCardCode,
        stripePaymentIntentId: paymentInfo.paymentIntentId,
        demoMode: paymentInfo.demoMode,
        idempotencyKey: idempotencyKeyRef.current,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBookingError(data.error || '예약 확정 중 오류가 발생했습니다.');
      if (
        res.status === 409 ||
        data.code === 'SAME_DAY_BOOKING_BLOCKED' ||
        data.code === 'SAME_DAY_LEAD_TIME_REQUIRED' ||
        data.code === 'BRANCH_CLOSED_DAY' ||
        data.code === 'OUTSIDE_BUSINESS_HOURS'
      ) {
        setSelectedStartMin(null);
        resetAvailabilityForReload();
        setSlotsReloadTick((t) => t + 1);
        setStep(2);
      }
      return;
    }
    setConfirmedBooking(data.booking);
    setStep(6);
  };

  const handleLookup = async () => {
    setLookupError('');
    setLookupLoading(true);
    try {
      const res = await fetch(
        `/api/bookings/lookup?code=${encodeURIComponent(lookupCode)}&email=${encodeURIComponent(lookupEmail)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error || '예약을 찾을 수 없습니다.');
        setLookupResult(null);
        return;
      }
      setLookupResult(data.booking);
    } catch {
      setLookupError('네트워크 오류가 발생했습니다.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleCancelLookup = async () => {
    if (!lookupResult) return;
    setLookupLoading(true);
    try {
      const res = await fetch('/api/bookings/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: lookupResult.bookingCode,
          email: lookupResult.customerEmail,
        }),
      });
      const data = await res.json();
      if (res.ok && data.booking) {
        setLookupResult(data.booking);
      } else {
        setLookupError(data.error || '취소 처리에 실패했습니다.');
      }
    } finally {
      setLookupLoading(false);
    }
  };

  const categories = Array.from(new Set(mainBranchServices.map((s) => s.category)));
  const morningSlots = slots.filter((s) => s.period === 'morning');
  const afternoonSlots = slots.filter((s) => s.period === 'afternoon');
  const eveningSlots = slots.filter((s) => s.period === 'evening');

  return (
    <div className="min-h-screen bg-[#fff8f5] text-[#061910] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[#ece0d8] bg-[#fff8f5]">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#1b2e24] text-[#ffdea5] flex items-center justify-center shrink-0">
              <Leaf className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-serif-luxury text-sm sm:text-base font-semibold tracking-wider uppercase truncate">
                K-headspa &amp; wellness
              </div>
              <div className="text-[10px] uppercase tracking-[0.16em] text-[#775a19] font-semibold">
                {lang === 'ko' ? '온라인 방별 실시간 예약' : 'Direct Room Booking'}
              </div>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setManualMode(mode === 'book' ? 'lookup' : 'book')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#d6c9bf] bg-white text-xs font-semibold text-[#061910] hover:bg-[#fef1e9] cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>
                {mode === 'book'
                  ? lang === 'ko'
                    ? '내 예약 조회'
                    : 'Manage Booking'
                  : lang === 'ko'
                    ? '새 예약하기'
                    : 'New Booking'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#d6c9bf] bg-white text-xs font-semibold cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? 'EN' : 'KO'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 sm:py-10 pb-40">
        {mode === 'lookup' ? (
          <div className="max-w-lg mx-auto bg-white p-6 rounded-3xl border border-[#ece0d8] shadow-sm space-y-5">
            <h1 className="font-serif-luxury text-2xl font-semibold">
              {lang === 'ko' ? '예약 조회 및 취소' : 'Manage Your Appointment'}
            </h1>
            <div className="space-y-3">
              <input
                type="text"
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
                placeholder={lang === 'ko' ? '예약 번호 (예: TEST-BK-XXXXXX)' : 'Booking Code (e.g. TEST-BK-XXXXXX)'}
                className="w-full px-4 py-3 rounded-xl border border-[#d6c9bf] text-sm uppercase"
              />
              <input
                type="email"
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder={lang === 'ko' ? '이메일 주소' : 'Email address'}
                className="w-full px-4 py-3 rounded-xl border border-[#d6c9bf] text-sm"
              />
              <button
                type="button"
                disabled={lookupLoading}
                onClick={handleLookup}
                className="w-full py-3 rounded-xl bg-[#061910] text-white text-sm font-semibold cursor-pointer"
              >
                {lookupLoading
                  ? lang === 'ko'
                    ? '조회 중...'
                    : 'Searching...'
                  : lang === 'ko'
                    ? '예약 조회'
                    : 'Find Booking'}
              </button>
            </div>

            {lookupError && (
              <div className="p-3 rounded-xl bg-rose-50 text-xs text-rose-700 font-medium">
                {lookupError}
              </div>
            )}

            {lookupResult && (
              <div className="p-5 rounded-2xl bg-[#fef1e9] border border-[#e2d7ce] space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-bold">{lookupResult.bookingCode}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      lookupResult.status === 'CONFIRMED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-200 text-stone-700'
                    }`}
                  >
                    {lookupResult.status}
                  </span>
                </div>
                <div>{lang === 'ko' ? lookupResult.branchNameKo : lookupResult.branchNameEn}</div>
                <div className="font-semibold">
                  {lookupResult.dateKey} · {formatMinutesLabel(lookupResult.startMin)} (ET)
                </div>
                <div className="text-xs text-[#424844]">
                  {lookupResult.items.map((i) => (lang === 'ko' ? i.nameKo : i.nameEn)).join(', ')}
                </div>
                {lookupResult.status === 'CONFIRMED' &&
                  (lookupCancelConfirm ? (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                      <div className="text-xs font-semibold text-rose-800">
                        {lang === 'ko'
                          ? '정말 이 예약을 취소하시겠습니까?'
                          : 'Are you sure you want to cancel this appointment?'}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setLookupCancelConfirm(false);
                            handleCancelLookup();
                          }}
                          disabled={lookupLoading}
                          className="flex-1 py-2 rounded-lg bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          {lang === 'ko' ? '예, 예약 취소' : 'Yes, Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setLookupCancelConfirm(false)}
                          className="flex-1 py-2 rounded-lg border border-[#d6c9bf] bg-white text-xs font-semibold cursor-pointer"
                        >
                          {lang === 'ko' ? '유지하기' : 'Keep Booking'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLookupCancelConfirm(true)}
                      disabled={lookupLoading}
                      className="w-full py-2.5 rounded-xl border border-rose-300 bg-white text-rose-700 text-xs font-semibold hover:bg-rose-50 cursor-pointer"
                    >
                      {lang === 'ko' ? '예약 취소하기' : 'Cancel Appointment'}
                    </button>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Step Progress */}
            {step < 6 && (
              <div className="flex flex-wrap items-center justify-center sm:justify-between gap-1.5 pb-1">
                {[
                  { n: 1, ko: '지점·시술', en: 'Service' },
                  { n: 2, ko: '날짜·시간', en: 'Time' },
                  { n: 3, ko: '본인인증', en: 'Verify' },
                  { n: 4, ko: '사전설문', en: 'Intake' },
                  { n: 5, ko: '결제·확정', en: 'Payment' },
                ].map((s) => (
                  <div
                    key={s.n}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap ${
                      step === s.n
                        ? 'bg-[#061910] text-white'
                        : step > s.n
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-[#fef1e9] text-[#5c6560]'
                    }`}
                  >
                    <span>{s.n}.</span>
                    <span>{lang === 'ko' ? s.ko : s.en}</span>
                  </div>
                ))}
              </div>
            )}

            {/* STEP 1: Branch & Services */}
            {step === 1 && (
              <div className="space-y-6">
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h1 className="font-serif-luxury text-2xl sm:text-3xl font-semibold">
                      {hasSelectedBranch
                        ? lang === 'ko'
                          ? '1. 선택된 지점'
                          : '1. Selected Studio'
                        : lang === 'ko'
                          ? '1. 지점 선택'
                          : '1. Choose a Studio'}
                    </h1>
                  </div>

                  {hasSelectedBranch ? (
                    <div className="grid gap-3 grid-cols-1">
                      {visibleBranchIds.map((bId) => {
                        const b = getEffectiveBranchConfig(bId, dynamicSchedules);
                        return (
                          <div
                            key={bId}
                            className="p-4 rounded-2xl border bg-[#061910] text-white border-[#061910] shadow-md text-left"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-sm">
                                {lang === 'ko' ? b.nameKo : b.nameEn}
                              </span>
                            </div>
                            <p className="text-[11px] mt-1.5 flex items-start gap-1 text-white/80">
                              <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                              <span>{b.address}</span>
                            </p>
                            <p className="text-[11px] mt-1 text-[#ffdea5]">
                              {lang === 'ko' ? b.hoursLabelKo : b.hoursLabelEn}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-6 rounded-2xl border border-dashed border-[#c5a059] bg-[#fff8f5] text-center space-y-3">
                      <p className="text-xs font-semibold text-[#061910]">
                        {lang === 'ko'
                          ? '예약을 진행하려면 먼저 지점을 선택해 주세요.'
                          : 'Please choose a studio to view treatments and availability.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setStudioModalDismissed(false)}
                        className="px-5 py-2.5 rounded-full bg-[#061910] text-white text-xs font-semibold hover:bg-[#1b2e24] transition cursor-pointer"
                      >
                        {lang === 'ko' ? '지점 선택하기' : 'Choose a Studio'}
                      </button>
                    </div>
                  )}
                </section>

                {promoActive && (
                  <div className="p-3.5 rounded-2xl bg-[#fef1e9] border border-[#e5c9a8] flex items-center gap-2.5 text-xs text-[#061910]">
                    <Tag className="w-4 h-4 text-[#775a19] shrink-0" />
                    <div>
                      <span className="font-bold">
                        {lang === 'ko' ? OPENING_PROMO_CONFIG.labelKo : OPENING_PROMO_CONFIG.labelEn}
                      </span>
                      <span className="text-[#5c6560] ml-1.5">
                        {lang === 'ko'
                          ? '— 예약 시 전 메뉴 15% 할인이 자동 적용됩니다.'
                          : '— 15% discount automatically applied at checkout.'}
                      </span>
                    </div>
                  </div>
                )}

                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif-luxury text-xl sm:text-2xl font-semibold">
                      {lang === 'ko' ? '2. 시술 선택' : '2. Select a Treatment'}
                    </h2>
                    <span className="text-xs text-[#775a19] font-semibold">
                      {lang === 'ko'
                        ? '시술 선택 시 다음 단계로 이동합니다'
                        : 'Select a service to continue'}
                    </span>
                  </div>

                  {categories.map((cat) => {
                    const catServices = mainBranchServices.filter((s) => s.category === cat);
                    const isCollapsed = Boolean(collapsedCategories[cat]);
                    return (
                      <div
                        key={cat}
                        className="rounded-2xl border border-[#ece0d8] bg-white/70 overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }))
                          }
                          className="w-full px-4 py-3 bg-[#fef1e9]/70 border-b border-[#ece0d8] flex items-center justify-between cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-[#775a19]">
                              {lang === 'ko' ? CATEGORY_LABELS_KO[cat] || cat : cat}
                            </h3>
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white text-[#5c6560] font-semibold border border-[#ece0d8]">
                              {catServices.length}
                            </span>
                          </div>
                          {isCollapsed ? (
                            <ChevronDown className="w-4 h-4 text-[#775a19]" />
                          ) : (
                            <ChevronUp className="w-4 h-4 text-[#775a19]" />
                          )}
                        </button>

                        {!isCollapsed && (
                          <div className="p-3 grid grid-cols-1 gap-3">
                            {catServices.map((svc) => {
                              const selected = selectedMainService?.id === svc.id;
                              const basePrice = svc.priceCentsByBranch[branchId] || 0;
                              const discountedPrice = applyBookingPromoDiscount(basePrice, promoActive);
                              const desc =
                                lang === 'ko'
                                  ? svc.descriptionKo || svc.descriptionEn
                                  : svc.descriptionEn;
                              const perfectFor =
                                lang === 'ko'
                                  ? svc.perfectForKo || svc.perfectForEn
                                  : svc.perfectForEn;
                              const note =
                                lang === 'ko' ? svc.noteKo || svc.noteEn : svc.noteEn;
                              return (
                                <div
                                  key={svc.id}
                                  className={`p-4 rounded-2xl border text-left transition-all flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                                    selected
                                      ? 'border-[#061910] bg-[#f4f8f5] ring-1 ring-[#061910]'
                                      : 'border-[#ece0d8] bg-white hover:border-[#b9aba0]'
                                  }`}
                                >
                                  <div className="space-y-1.5 flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-sm sm:text-base text-[#061910]">
                                        {lang === 'ko' ? svc.nameKo : svc.nameEn}
                                      </span>
                                      <span className="inline-flex items-center gap-1 text-xs text-[#5c6560]">
                                        <Clock className="w-3 h-3" />
                                        {svc.durationMin}
                                        {lang === 'ko' ? '분' : ' min'}
                                      </span>
                                      {svc.isForTwo && (
                                        <>
                                          <span className="px-1.5 py-0.5 rounded bg-[#fef1e9] text-[#775a19] text-[10px] font-bold">
                                            {lang === 'ko' ? '2인' : '2 Guests'}
                                          </span>
                                          <span className="px-1.5 py-0.5 rounded bg-[#f4f8f5] border border-[#c8dfd0] text-[#1b2e24] text-[10px] font-semibold">
                                            {lang === 'ko' ? '2개 룸 동시 배정' : '2 Rooms Reserved'}
                                          </span>
                                        </>
                                      )}
                                      {svc.addonIds && svc.addonIds.length > 0 && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#f4f8f5] border border-[#d6c9bf] text-[#061910] text-[10px] font-medium">
                                          {lang === 'ko' ? '애드온 추가 가능' : 'Add-ons available'}
                                        </span>
                                      )}
                                    </div>

                                    {desc && (
                                      <p className="text-xs text-[#424844] leading-relaxed">{desc}</p>
                                    )}
                                    {perfectFor && (
                                      <p className="text-[11px] text-[#775a19]">
                                        <strong>
                                          {lang === 'ko' ? '추천 대상:' : 'Perfect for:'}
                                        </strong>{' '}
                                        {perfectFor}
                                      </p>
                                    )}
                                    {note && (
                                      <p className="text-[11px] text-[#5c6560] italic">{note}</p>
                                    )}
                                  </div>

                                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#ece0d8]">
                                    <div className="text-right">
                                      {promoActive && discountedPrice < basePrice ? (
                                        <div className="flex sm:flex-col items-baseline sm:items-end gap-1.5 sm:gap-0">
                                          <span className="text-xs text-[#8a8078] line-through">
                                            {formatCentsUsd(basePrice)}
                                          </span>
                                          <span className="font-bold text-base text-[#061910]">
                                            {formatCentsUsd(discountedPrice)}
                                          </span>
                                        </div>
                                      ) : (
                                        <div className="font-bold text-base text-[#061910]">
                                          {formatCentsUsd(basePrice)}
                                        </div>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleSelectMainService(svc)}
                                      className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                                        selected
                                          ? 'bg-[#1b2e24] text-[#ffdea5]'
                                          : 'bg-[#061910] text-white hover:bg-[#132f21]'
                                      }`}
                                    >
                                      {selected ? (
                                        <>
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          <span>{lang === 'ko' ? '선택됨' : 'Selected'}</span>
                                        </>
                                      ) : (
                                        <span>{lang === 'ko' ? '선택' : 'Select'}</span>
                                      )}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              </div>
            )}

            {/* STEP 2: Date & Time Slots */}
            {step === 2 && (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#424844] hover:text-[#061910] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>{lang === 'ko' ? '시술 변경' : 'Change Services'}</span>
                  </button>
                  <span className="text-xs font-semibold text-[#775a19]">
                    {lang === 'ko' ? BRANCHES[branchId].nameKo : BRANCHES[branchId].nameEn} ·{' '}
                    {totalDurationMin} min
                  </span>
                </div>

                {bookingError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{bookingError}</span>
                  </div>
                )}

                {/* Weekly Calendar Strip */}
                <div className="p-4 rounded-2xl bg-white border border-[#ece0d8] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#061910]">
                        <Calendar className="w-4 h-4 text-[#775a19]" />
                        <span>{lang === 'ko' ? '날짜 선택 (미국 동부시간 ET)' : 'Select Date (ET)'}</span>
                      </span>
                      <p className="text-[11px] text-[#775a19] font-medium">
                        {lang === 'ko'
                          ? getEffectiveBranchConfig(branchId, dynamicSchedules).hoursLabelKo
                          : getEffectiveBranchConfig(branchId, dynamicSchedules).hoursLabelEn}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={weekOffsetDays <= 0}
                        onClick={() => setWeekOffsetDays((d) => Math.max(0, d - 7))}
                        className="p-1.5 rounded-lg border border-[#ece0d8] disabled:opacity-30 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeekOffsetDays((d) => d + 7)}
                        className="p-1.5 rounded-lg border border-[#ece0d8] cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5">
                    {weekDays.map((dk) => {
                      const chip = formatDayChip(dk, lang);
                      const active = dk === activeDate;
                      const isTodayChip = nyToday !== '2026-01-01' && dk === nyToday;
                      const isClosedChip = isBranchClosedOnDate(branchId, dk, dynamicSchedules);
                      const chipOverride = getBranchDateOverride(branchId, dk, dynamicSchedules);
                      const isSpecialOpenChip = !isClosedChip && Boolean(chipOverride?.hours);
                      return (
                        <button
                          key={dk}
                          type="button"
                          disabled={isClosedChip}
                          aria-disabled={isClosedChip}
                          data-closed-day={isClosedChip ? 'true' : 'false'}
                          data-special-hours={isSpecialOpenChip ? 'true' : 'false'}
                          title={
                            chipOverride
                              ? lang === 'ko'
                                ? chipOverride.labelKo
                                : chipOverride.labelEn
                              : undefined
                          }
                          onClick={() => {
                            if (isClosedChip || dk === activeDate) return;
                            resetAvailabilityForReload();
                            setManualDate(dk);
                            setSelectedStartMin(null);
                          }}
                          className={`py-2.5 px-1 rounded-xl border text-center transition-all ${
                            isClosedChip
                              ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed opacity-75'
                              : active
                                ? isTodayChip && !branchAllowsSameDay
                                  ? 'bg-[#775a19] text-white border-[#775a19] cursor-pointer'
                                  : 'bg-[#061910] text-white border-[#061910] cursor-pointer'
                                : isTodayChip && !branchAllowsSameDay
                                  ? 'bg-[#fef1e9] text-[#775a19] border-[#e5c9a8] hover:border-[#775a19] cursor-pointer'
                                  : isSpecialOpenChip
                                    ? 'bg-amber-50 text-[#775a19] border-amber-300 hover:border-[#061910] cursor-pointer'
                                    : 'bg-[#fff8f5] text-[#061910] border-[#ece0d8] hover:border-[#061910] cursor-pointer'
                          }`}
                        >
                          <div className="text-[10px] opacity-80">
                            {isTodayChip ? (lang === 'ko' ? '오늘' : 'Today') : chip.weekday}
                          </div>
                          <div className={`text-sm font-bold mt-0.5 ${isClosedChip ? 'line-through' : ''}`}>
                            {chip.day}
                          </div>
                          <div className="text-[10px] opacity-75">
                            {isClosedChip
                              ? lang === 'ko'
                                ? '휴무'
                                : 'Closed'
                              : isTodayChip
                                ? branchAllowsSameDay
                                  ? lang === 'ko'
                                    ? `${branchSameDayMinLeadHours}시간+`
                                    : `${branchSameDayMinLeadHours}h+`
                                  : lang === 'ko'
                                    ? '전화/문자'
                                    : 'Call/Text'
                                : isSpecialOpenChip
                                  ? lang === 'ko'
                                    ? '특별오픈'
                                    : 'Special'
                                  : chip.month}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {weekDays
                    .map((dk) => ({
                      dk,
                      override: getBranchDateOverride(branchId, dk, dynamicSchedules),
                    }))
                    .filter(
                      (
                        item
                      ): item is {
                        dk: string;
                        override: NonNullable<ReturnType<typeof getBranchDateOverride>>;
                      } => Boolean(item.override && !item.override.hours)
                    )
                    .map(({ dk, override }) => (
                      <div
                        key={dk}
                        data-testid="holiday-closure-notice"
                        className="px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-[11px] text-[#5c6560] flex items-center gap-2"
                      >
                        <Calendar className="w-3.5 h-3.5 shrink-0 text-[#775a19]" />
                        <span>
                          <strong className="text-[#061910]">{dk}</strong> ·{' '}
                          {lang === 'ko' ? override.labelKo : override.labelEn}
                        </span>
                      </div>
                    ))}
                </div>

                {/* Time Slots */}
                <div className="p-5 rounded-2xl bg-white border border-[#ece0d8] space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold text-sm text-[#061910]">
                      {lang === 'ko'
                        ? `${activeDate} 예약 가능 시간 (15분 간격)`
                        : `Available Times for ${activeDate}`}
                    </h2>
                    <span className="text-[11px] text-[#5c6560]">
                      {selectedMainService?.isForTwo
                        ? lang === 'ko'
                          ? '2인 동시 시술 · 2개 룸 모두 비어있는 시간만 표시'
                          : 'For Two · Showing times with 2 rooms available'
                        : lang === 'ko'
                          ? '가용 방이 없으면 자동 비활성'
                          : 'Auto room assignment'}
                    </span>
                  </div>

                  {!isClosedSelected && activeDateOverride?.hours && (
                    <div
                      data-testid="special-hours-notice"
                      className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium flex items-center gap-2"
                    >
                      <Clock className="w-4 h-4 shrink-0 text-[#775a19]" />
                      <span>
                        {lang === 'ko' ? activeDateOverride.labelKo : activeDateOverride.labelEn}
                      </span>
                    </div>
                  )}

                  {isClosedSelected ? (
                    <div
                      data-testid="closed-day-notice"
                      className="p-5 sm:p-6 rounded-2xl bg-stone-50 border border-stone-200 text-center space-y-3"
                    >
                      <h3 className="font-serif-luxury text-lg font-semibold text-[#061910]">
                        {lang === 'ko'
                          ? '선택하신 날짜는 지점 휴무일입니다'
                          : 'Studio is Closed on This Date'}
                      </h3>
                      <p className="text-xs sm:text-sm text-[#5c6560] leading-relaxed">
                        {lang === 'ko'
                          ? `${BRANCHES[branchId].nameKo} 운영 안내: ${activeDateHoursNotice.labelKo}`
                          : `${BRANCHES[branchId].nameEn}: ${activeDateHoursNotice.labelEn}`}
                      </p>
                      {nextOpenDateKey && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              resetAvailabilityForReload();
                              setManualDate(nextOpenDateKey);
                              setWeekOffsetDays(0);
                              setSelectedStartMin(null);
                              setSlotsReloadTick((t) => t + 1);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#775a19] hover:text-[#061910] underline underline-offset-4 cursor-pointer"
                          >
                            <span>
                              {lang === 'ko'
                                ? `다음 영업일(${nextOpenDateKey}) 예약 가능 시간 보기 →`
                                : `View Next Open Date (${nextOpenDateKey}) Available Times →`}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : isSameDayBlockedForBranch || effectiveSameDayBlocked ? (
                    <div
                      data-testid="same-day-booking-notice"
                      className="p-5 sm:p-6 rounded-2xl bg-[#fef1e9] border border-[#e5c9a8] text-center space-y-4"
                    >
                      <div className="w-11 h-11 rounded-full bg-[#1b2e24] text-[#ffdea5] flex items-center justify-center mx-auto">
                        <Phone className="w-5 h-5" />
                      </div>
                      <div className="space-y-1.5 max-w-md mx-auto">
                        <h3 className="font-serif-luxury text-lg sm:text-xl font-semibold text-[#061910]">
                          {lang === 'ko'
                            ? '당일 예약은 전화 또는 문자로 문의해 주세요'
                            : 'Same-Day Appointments by Call or Text'}
                        </h3>
                        <p className="text-xs sm:text-sm text-[#424844] leading-relaxed">
                          {lang === 'ko'
                            ? `온라인 예약은 내일 날짜부터 가능합니다(미국 동부시간 ET 기준). 당일 방문 예약 및 잔여 룸 확인은 매장 대표번호 ${STUDIO_CONTACT_PHONE_DISPLAY}로 전화 또는 문자 문의해 주세요.`
                            : `Online booking is available starting tomorrow (ET). For same-day availability, please call or text us directly at ${STUDIO_CONTACT_PHONE_DISPLAY}.`}
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1 max-w-md mx-auto">
                        <a
                          href={`tel:${STUDIO_CONTACT_PHONE_E164}`}
                          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#061910] text-white text-xs sm:text-sm font-semibold hover:bg-[#1b2e24] transition"
                        >
                          <Phone className="w-4 h-4 text-[#ffdea5]" />
                          <span>
                            {lang === 'ko'
                              ? `전화 문의 ${STUDIO_CONTACT_PHONE_DISPLAY}`
                              : `Call ${STUDIO_CONTACT_PHONE_DISPLAY}`}
                          </span>
                        </a>
                        <a
                          href={`sms:${STUDIO_CONTACT_PHONE_E164}`}
                          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#061910] bg-white text-[#061910] text-xs sm:text-sm font-semibold hover:bg-[#fff8f5] transition"
                        >
                          <MessageSquare className="w-4 h-4 text-[#775a19]" />
                          <span>
                            {lang === 'ko'
                              ? `문자 문의 ${STUDIO_CONTACT_PHONE_DISPLAY}`
                              : `Text ${STUDIO_CONTACT_PHONE_DISPLAY}`}
                          </span>
                        </a>
                      </div>

                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const targetDate = nextOpenDateKey || addDaysToDateKey(nyToday, 1);
                            resetAvailabilityForReload();
                            setManualDate(targetDate);
                            setWeekOffsetDays(0);
                            setSelectedStartMin(null);
                            setSlotsReloadTick((t) => t + 1);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#775a19] hover:text-[#061910] underline underline-offset-4 cursor-pointer"
                        >
                          <span>
                            {(() => {
                              const targetDate = nextOpenDateKey || addDaysToDateKey(nyToday, 1);
                              const isTomorrow = targetDate === addDaysToDateKey(nyToday, 1);
                              if (lang === 'ko') {
                                return isTomorrow
                                  ? `내일(${targetDate}) 예약 가능 시간 보기 →`
                                  : `다음 영업일(${targetDate}) 예약 가능 시간 보기 →`;
                              }
                              return isTomorrow
                                ? `View Tomorrow's (${targetDate}) Available Times →`
                                : `View Next Open Date (${targetDate}) Available Times →`;
                            })()}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : slotsLoading ? (
                    <div className="py-10 text-center text-xs text-[#5c6560]">
                      {lang === 'ko' ? '예약 가능 시간을 조회하는 중...' : 'Checking room availability...'}
                    </div>
                  ) : (
                    <>
                      {isSameDaySelected && branchAllowsSameDay && (
                        <div
                          data-testid="same-day-lead-notice"
                          className="p-3 rounded-xl bg-[#fef1e9] border border-[#e5c9a8] text-xs text-[#775a19] font-medium flex items-center gap-2"
                        >
                          <Clock className="w-4 h-4 shrink-0 text-[#775a19]" />
                          <span>
                            {lang === 'ko'
                              ? `${BRANCHES[branchId].nameKo} 당일 예약은 현재 시각(미국 동부시간 ET) 기준 최소 ${branchSameDayMinLeadHours}시간 이후 시간대부터 가능합니다.${sameDayEarliestStartMin !== null && slots.length > 0 ? ` (가장 빠른 예약 가능 시간: ${formatMinutesLabel(slots[0].startMin)})` : ''}`
                              : `${BRANCHES[branchId].nameEn} same-day online booking is available at least ${branchSameDayMinLeadHours} hours from the current time (ET).${sameDayEarliestStartMin !== null && slots.length > 0 ? ` Earliest slot: ${formatMinutesLabel(slots[0].startMin)}.` : ''}`}
                          </span>
                        </div>
                      )}
                      {slots.length > 0 && slots.every((s) => !s.available) && (
                        <div
                          data-testid={
                            requiredRooms > activeDateRoomsCount
                              ? 'insufficient-rooms-notice'
                              : 'no-slots-notice'
                          }
                          className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium"
                        >
                          {requiredRooms > activeDateRoomsCount
                            ? lang === 'ko'
                              ? `선택하신 날짜(${activeDate})는 ${activeDateRoomsCount}개 방만 운영되어 2인 동시 시술(for Two)을 예약할 수 없습니다. 1인 시술을 선택하거나 다른 영업일을 선택해 주세요.`
                              : `Only ${activeDateRoomsCount} room is open on ${activeDate}, so 2-room 'for Two' treatments are unavailable on this date. Please select a single-guest service or choose another open date.`
                            : lang === 'ko'
                              ? '선택하신 날짜는 금일 영업시간이 종료되었거나 예약 가능한 시간이 모두 마감되었습니다. 위 달력에서 다른 날짜를 선택해 주세요.'
                              : 'All times for this date have passed or are fully booked. Please select another date above.'}
                        </div>
                      )}
                      {isSameDaySelected && branchAllowsSameDay && slots.length === 0 ? (
                        <div
                          data-testid="same-day-no-slots-notice"
                          className="p-5 sm:p-6 rounded-2xl bg-[#fef1e9] border border-[#e5c9a8] text-center space-y-4"
                        >
                          <div className="space-y-1.5 max-w-md mx-auto">
                            <h3 className="font-serif-luxury text-lg font-semibold text-[#061910]">
                              {lang === 'ko'
                                ? '오늘 당일 예약 가능한 시간이 마감되었습니다'
                                : 'No Remaining Same-Day Slots Today'}
                            </h3>
                            <p className="text-xs sm:text-sm text-[#424844] leading-relaxed">
                              {lang === 'ko'
                                ? `${BRANCHES[branchId].nameKo} 당일 예약은 현재 시각(ET) 기준 최소 ${branchSameDayMinLeadHours}시간 이후 시간대부터 가능합니다. 금일 잔여 가능 시간대가 없어 다음 영업일을 선택하거나 ${STUDIO_CONTACT_PHONE_DISPLAY}로 문의해 주세요.`
                                : `${BRANCHES[branchId].nameEn} requires at least ${branchSameDayMinLeadHours} hours advance notice (ET) for same-day booking. Please choose the next open date or call/text ${STUDIO_CONTACT_PHONE_DISPLAY}.`}
                            </p>
                          </div>
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 max-w-md mx-auto">
                            <a
                              href={`tel:${STUDIO_CONTACT_PHONE_E164}`}
                              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#061910] text-white text-xs font-semibold hover:bg-[#1b2e24] transition"
                            >
                              <Phone className="w-3.5 h-3.5 text-[#ffdea5]" />
                              <span>
                                {lang === 'ko'
                                  ? `전화 문의 ${STUDIO_CONTACT_PHONE_DISPLAY}`
                                  : `Call ${STUDIO_CONTACT_PHONE_DISPLAY}`}
                              </span>
                            </a>
                            <a
                              href={`sms:${STUDIO_CONTACT_PHONE_E164}`}
                              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#061910] bg-white text-[#061910] text-xs font-semibold hover:bg-[#fff8f5] transition"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-[#775a19]" />
                              <span>
                                {lang === 'ko'
                                  ? `문자 문의 ${STUDIO_CONTACT_PHONE_DISPLAY}`
                                  : `Text ${STUDIO_CONTACT_PHONE_DISPLAY}`}
                              </span>
                            </a>
                          </div>
                          {nextOpenDateKey && (
                            <div>
                              <button
                                type="button"
                                onClick={() => {
                                  resetAvailabilityForReload();
                                  setManualDate(nextOpenDateKey);
                                  setWeekOffsetDays(0);
                                  setSelectedStartMin(null);
                                  setSlotsReloadTick((t) => t + 1);
                                }}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#775a19] hover:text-[#061910] underline underline-offset-4 cursor-pointer"
                              >
                                <span>
                                  {lang === 'ko'
                                    ? `다음 영업일(${nextOpenDateKey}) 예약 가능 시간 보기 →`
                                    : `View Next Open Date (${nextOpenDateKey}) Available Times →`}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        slots.length > 0 &&
                        slots.every((s) => !s.available) && (
                          <div
                            data-testid={
                              requiredRooms > activeDateRoomsCount
                                ? 'insufficient-rooms-notice'
                                : 'no-slots-notice'
                            }
                            className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium"
                          >
                            {requiredRooms > activeDateRoomsCount
                              ? lang === 'ko'
                                ? `선택하신 날짜(${activeDate})는 ${activeDateRoomsCount}개 방만 특별 오픈되어 2인 동시 시술(for Two)을 예약할 수 없습니다. 1인 시술을 선택하거나 다른 영업일을 선택해 주세요.`
                                : `Only ${activeDateRoomsCount} room is open on ${activeDate}, so 2-room 'for Two' treatments are unavailable on this date. Please select a single-guest service or choose another open date.`
                              : lang === 'ko'
                                ? '선택하신 날짜는 금일 영업시간이 종료되었거나 예약 가능한 시간이 모두 마감되었습니다. 위 달력에서 다른 날짜를 선택해 주세요.'
                                : 'All times for this date have passed or are fully booked. Please select another date above.'}
                          </div>
                        )
                      )}
                      {[
                        { key: 'morning', title: lang === 'ko' ? '오전 (Morning)' : 'Morning', list: morningSlots },
                        { key: 'afternoon', title: lang === 'ko' ? '오후 (Afternoon)' : 'Afternoon', list: afternoonSlots },
                        { key: 'evening', title: lang === 'ko' ? '저녁 (Evening)' : 'Evening', list: eveningSlots },
                      ].map(
                        (grp) =>
                          grp.list.length > 0 && (
                            <div key={grp.key} className="space-y-2">
                              <div className="text-xs font-bold text-[#775a19]">{grp.title}</div>
                              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                {grp.list.map((slot) => {
                                  const selected = selectedStartMin === slot.startMin;
                                  return (
                                    <button
                                      key={slot.startMin}
                                      type="button"
                                      disabled={!slot.available}
                                      onClick={() => setSelectedStartMin(slot.startMin)}
                                      className={`py-2.5 px-2 rounded-xl text-xs font-semibold border transition-all ${
                                        !slot.available
                                          ? 'bg-stone-100 text-stone-300 border-stone-200 cursor-not-allowed line-through'
                                          : selected
                                            ? 'bg-[#061910] text-white border-[#061910] shadow-sm cursor-pointer'
                                            : 'bg-white text-[#061910] border-[#d6c9bf] hover:border-[#061910] cursor-pointer'
                                      }`}
                                    >
                                      <div>{slot.label}</div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3: Google Sign-In, Customer Details, Email OTP & Notification Prefs */}
            {step === 3 && (
              <div className="max-w-lg mx-auto bg-white p-6 rounded-3xl border border-[#ece0d8] space-y-5">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#424844] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{lang === 'ko' ? '시간 다시 선택' : 'Change Time'}</span>
                </button>

                {/* Google Sign-In Section (Top) */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#775a19]">
                    {lang === 'ko' ? '간편 로그인' : 'Quick Sign-In'}
                  </div>

                  {googleUser ? (
                    <div className="p-3.5 rounded-2xl bg-[#f4f8f5] border border-[#1b2e24]/30 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#061910] flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span>
                            {lang === 'ko' ? 'Google 계정 인증 완료' : 'Signed in with Google'}
                          </span>
                        </div>
                        <div className="text-xs text-[#424844] truncate mt-0.5">
                          {googleUser.email}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleGoogleSignOut}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white text-[11px] font-semibold text-[#424844] hover:text-[#061910] cursor-pointer shrink-0"
                      >
                        <LogOut className="w-3 h-3" />
                        <span>{lang === 'ko' ? '로그아웃' : 'Sign out'}</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={googleLoading || !isFirebaseClientAuthConfigured()}
                      onClick={handleGoogleSignIn}
                      className="w-full py-3 px-4 rounded-xl border border-[#d6c9bf] bg-white hover:bg-[#fef1e9]/60 text-sm font-semibold text-[#061910] flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-50"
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
                        {googleLoading
                          ? lang === 'ko'
                            ? 'Google 연결 중...'
                            : 'Connecting to Google...'
                          : lang === 'ko'
                            ? 'Google로 계속하기'
                            : 'Continue with Google'}
                      </span>
                    </button>
                  )}

                  {googleError && (
                    <div className="p-2.5 rounded-xl bg-rose-50 text-xs text-rose-700 font-medium">
                      {googleError}
                    </div>
                  )}
                </div>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-[#ece0d8]" />
                  <span className="shrink mx-3 text-[11px] font-semibold text-[#8a8078] uppercase">
                    {lang === 'ko' ? '예약자 정보 입력' : 'or continue with email'}
                  </span>
                  <div className="flex-grow border-t border-[#ece0d8]" />
                </div>

                <div>
                  <h2 className="font-serif-luxury text-xl sm:text-2xl font-semibold">
                    {lang === 'ko' ? '예약자 정보 및 본인 확인' : 'Your Details & Email Verification'}
                  </h2>
                  <p className="text-xs text-[#5c6560] mt-1">
                    {googleVerifiedForEmail
                      ? lang === 'ko'
                        ? 'Google 계정으로 이메일 인증이 완료되었습니다. 성함과 휴대폰 번호만 확인해 주세요.'
                        : 'Your email is verified via Google. Please confirm your name and mobile number.'
                      : lang === 'ko'
                        ? '예약 확정 및 노쇼 방지를 위해 이메일 6자리 코드 인증을 진행합니다.'
                        : 'We verify your email with a 6-digit code to secure your room reservation.'}
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      {lang === 'ko' ? '성함 *' : 'Full Name *'}
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Jane Doe"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      {lang === 'ko' ? '휴대폰 번호 (필수) *' : 'Mobile Phone *'}
                    </label>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(formatUsPhoneInput(e.target.value))}
                      placeholder="(551) 305-4770"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] text-sm"
                    />
                    <p className="text-[11px] text-[#775a19] mt-1">
                      {lang === 'ko'
                        ? '※ 예약 확정 및 변경 알림이 문자(SMS)로 발송됩니다.'
                        : '※ Appointment confirmation and update alerts are sent via SMS.'}
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      {lang === 'ko' ? '이메일 주소 *' : 'Email Address *'}
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        value={customerEmail}
                        onChange={(e) => {
                          setCustomerEmail(e.target.value);
                          setEmailToken('');
                        }}
                        placeholder="you@example.com"
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] text-sm"
                      />
                      {!googleVerifiedForEmail && (
                        <button
                          type="button"
                          disabled={otpLoading || !customerEmail.includes('@')}
                          onClick={handleSendOtp}
                          className="px-4 py-2.5 rounded-xl bg-[#061910] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>
                            {otpSent
                              ? lang === 'ko'
                                ? '재발송'
                                : 'Resend'
                              : lang === 'ko'
                                ? '코드 발송'
                                : 'Send Code'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {!googleVerifiedForEmail && devPreviewCode && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950">
                      <strong>Staging Test Code:</strong> {devPreviewCode}
                    </div>
                  )}

                  {!googleVerifiedForEmail && otpSent && (
                    <div className="space-y-2 pt-2">
                      <label className="block text-xs font-semibold">
                        {lang === 'ko' ? '6자리 인증 코드 입력' : 'Enter 6-Digit Code'}
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={6}
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="000000"
                          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] text-sm tracking-[0.3em] font-bold text-center"
                        />
                        <button
                          type="button"
                          disabled={otpLoading || otpCode.length !== 6 || !customerName.trim()}
                          onClick={handleVerifyOtp}
                          className="px-5 py-2.5 rounded-xl bg-[#1b2e24] text-[#ffdea5] text-xs font-bold disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <UserCheck className="w-4 h-4 shrink-0" />
                          <span>{lang === 'ko' ? '코드 확인' : 'Verify Code'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {otpError && (
                    <div className="p-3 rounded-xl bg-rose-50 text-xs text-rose-700 font-medium">
                      {otpError}
                    </div>
                  )}
                </div>

                {/* Appointment Reminders & Promotional Emails */}
                <div className="pt-3 border-t border-[#ece0d8] space-y-4">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#061910]">
                      {lang === 'ko' ? '예약 알림 수신 (Appointment Reminders)' : 'Appointment Reminders'}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setReminderEmail((prev) => !prev)}
                        aria-pressed={reminderEmail}
                        className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          reminderEmail
                            ? 'bg-[#061910] text-white border-[#061910]'
                            : 'bg-white text-[#424844] border-[#d6c9bf] hover:border-[#061910]'
                        }`}
                      >
                        {reminderEmail && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        <span>{lang === 'ko' ? '이메일 (Email)' : 'Email'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReminderText((prev) => !prev)}
                        aria-pressed={reminderText}
                        className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          reminderText
                            ? 'bg-[#061910] text-white border-[#061910]'
                            : 'bg-white text-[#424844] border-[#d6c9bf] hover:border-[#061910]'
                        }`}
                      >
                        {reminderText && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        <span>{lang === 'ko' ? '문자 (Text)' : 'Text'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#061910]">
                      {lang === 'ko' ? '프로모션 이메일 수신 (Promotional Emails)' : 'Promotional Emails'}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(['email', 'none'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setPromotionalEmail(opt)}
                          className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                            promotionalEmail === opt
                              ? 'bg-[#061910] text-white border-[#061910]'
                              : 'bg-white text-[#424844] border-[#d6c9bf] hover:border-[#061910]'
                          }`}
                        >
                          {opt === 'email'
                            ? lang === 'ko'
                              ? '이메일'
                              : 'Email'
                            : lang === 'ko'
                              ? '수신 안 함'
                              : 'None'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={
                      !isIdentityVerified ||
                      !customerName.trim() ||
                      customerPhone.replace(/\D/g, '').length < 7
                    }
                    onClick={() => setStep(4)}
                    className="w-full py-3.5 rounded-xl bg-[#061910] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer hover:bg-[#132f21]"
                  >
                    {lang === 'ko' ? '사전 설문으로 이동 →' : 'Continue to Intake Form →'}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4: Intake Form */}
            {step === 4 && (
              <div className="space-y-5">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#424844] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{lang === 'ko' ? '이전 단계' : 'Back'}</span>
                </button>

                <IntakeFormStep
                  lang={lang}
                  answers={intakeAnswers}
                  onChangeAnswer={(id, val) => {
                    setBookingError('');
                    setIntakeAnswers((prev) => ({ ...prev, [id]: val }));
                  }}
                  consentElectronic={consentElectronic}
                  onChangeConsentElectronic={(val) => {
                    setBookingError('');
                    setConsentElectronic(val);
                  }}
                  signatureDataUrl={signatureDataUrl}
                  onChangeSignature={(val) => {
                    setBookingError('');
                    setSignatureDataUrl(val);
                  }}
                />

                {bookingError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{bookingError}</span>
                  </div>
                )}
              </div>
            )}

            {/* STEP 5: Payment */}
            {step === 5 && (
              <div className="max-w-xl mx-auto space-y-5">
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#424844] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{lang === 'ko' ? '사전 설문으로 돌아가기' : 'Back to Intake Form'}</span>
                </button>

                <div className="p-4 rounded-2xl bg-white border border-[#ece0d8] space-y-1 text-xs">
                  <div className="font-bold text-sm text-[#061910]">
                    {lang === 'ko' ? BRANCHES[branchId].nameKo : BRANCHES[branchId].nameEn}
                  </div>
                  <div className="text-[#424844]">
                    {activeDate} · {selectedStartMin !== null ? formatMinutesLabel(selectedStartMin) : ''} (ET) · {totalDurationMin} min
                  </div>
                  <div className="text-[#5c6560]">
                    {selectedServicesList.map((s) => (lang === 'ko' ? s.nameKo : s.nameEn)).join(', ')}
                  </div>
                </div>

                <BookingPaymentStep
                  lang={lang}
                  branchId={branchId}
                  dateKey={activeDate}
                  startMin={selectedStartMin ?? undefined}
                  serviceIds={effectiveServiceIds}
                  blowoutOption={blowoutOption}
                  customerEmail={customerEmail}
                  originalSubtotalCents={originalSubtotalCents}
                  discountCents={discountCents}
                  promoPercent={OPENING_PROMO_CONFIG.percent}
                  subtotalCents={subtotalCents}
                  demoCheckoutAvailable={demoCheckoutAvailable}
                  policyAccepted={policyAccepted}
                  onChangePolicyAccepted={setPolicyAccepted}
                  onConfirmBooking={handleConfirmBooking}
                />

                {bookingError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                    {bookingError}
                  </div>
                )}
              </div>
            )}

            {/* STEP 6: Confirmed */}
            {step === 6 && confirmedBooking && (
              <div className="max-w-lg mx-auto bg-white p-6 sm:p-8 rounded-3xl border border-[#d6c9bf] shadow-sm space-y-5 text-center">
                <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto">
                  <Sparkles className="w-7 h-7" />
                </div>
                <div>
                  <h1 className="font-serif-luxury text-2xl sm:text-3xl font-semibold">
                    {lang === 'ko' ? '예약이 확정되었습니다!' : 'Appointment Confirmed!'}
                  </h1>
                  <p className="text-xs text-[#5c6560] mt-1">
                    {lang === 'ko'
                      ? `${confirmedBooking.customerEmail} 로 예약 확인 메일이 발송됩니다.`
                      : `Confirmation details sent to ${confirmedBooking.customerEmail}.`}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#fef1e9] border border-[#e2d7ce] text-left space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[#5c6560]">{lang === 'ko' ? '예약 번호' : 'Booking Code'}</span>
                    <span className="font-bold">{confirmedBooking.bookingCode}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5c6560]">{lang === 'ko' ? '지점' : 'Studio'}</span>
                    <span className="font-semibold">
                      {lang === 'ko' ? confirmedBooking.branchNameKo : confirmedBooking.branchNameEn}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5c6560]">{lang === 'ko' ? '일시' : 'Date & Time'}</span>
                    <span className="font-semibold">
                      {confirmedBooking.dateKey} · {formatMinutesLabel(confirmedBooking.startMin)} (ET)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5c6560]">
                      {lang === 'ko' ? '오늘 결제 (카드 등록)' : 'Charged Today (Card on File)'}
                    </span>
                    <span className="font-bold text-emerald-700">
                      {formatCentsUsd(confirmedBooking.totalChargedCents)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5c6560]">
                      {lang === 'ko' ? '매장 결제 예정 금액' : 'Due at Studio'}
                    </span>
                    <span className="font-bold">
                      {formatCentsUsd(confirmedBooking.subtotalCents)}
                    </span>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setManualMode('lookup');
                      setLookupCode(confirmedBooking.bookingCode);
                      setLookupEmail(confirmedBooking.customerEmail);
                    }}
                    className="flex-1 py-3 rounded-xl border border-[#d6c9bf] text-xs font-semibold cursor-pointer"
                  >
                    {lang === 'ko' ? '내 예약 조회/관리' : 'Manage Booking'}
                  </button>
                  <Link
                    href="/"
                    className="flex-1 py-3 rounded-xl bg-[#061910] text-white text-xs font-semibold flex items-center justify-center"
                  >
                    {lang === 'ko' ? '홈으로' : 'Done'}
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile-First Sticky Bottom Action Bar */}
      {mode === 'book' && (step === 1 || step === 2 || step === 4) && (
        <div className="fixed bottom-0 inset-x-0 z-30 border-t border-[#ece0d8] bg-white/95 backdrop-blur-md px-4 py-3">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
            <div className="text-xs">
              {selectedServicesList.length > 0 ? (
                <>
                  <div className="font-bold text-sm text-[#061910] flex items-center gap-2">
                    {promoActive && discountCents > 0 && (
                      <span className="text-xs font-normal text-[#8a8078] line-through">
                        {formatCentsUsd(originalSubtotalCents)}
                      </span>
                    )}
                    <span>
                      {formatCentsUsd(subtotalCents)} · {totalDurationMin}
                      {lang === 'ko' ? '분' : ' min'}
                    </span>
                    {promoActive && discountCents > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#fef1e9] text-[#775a19] text-[10px] font-bold">
                        {lang === 'ko' ? '15% 할인' : '15% OFF'}
                      </span>
                    )}
                  </div>
                  <div className="text-[#5c6560] truncate max-w-[230px] sm:max-w-lg">
                    {selectedServicesList.map((s) => (lang === 'ko' ? s.nameKo : s.nameEn)).join(' + ')}
                  </div>
                </>
              ) : (
                <div className="text-[#5c6560] font-medium">
                  {lang === 'ko' ? '시술을 선택해 주세요' : 'Select a treatment to continue'}
                </div>
              )}
            </div>
            {step === 1 && (
              <button
                type="button"
                disabled={selectedServicesList.length === 0}
                onClick={() => {
                  resetAvailabilityForReload();
                  setSlotsReloadTick((t) => t + 1);
                  setStep(2);
                }}
                className="px-6 py-3 rounded-xl bg-[#061910] text-white text-xs sm:text-sm font-semibold disabled:opacity-40 cursor-pointer shrink-0"
              >
                {lang === 'ko' ? '날짜·시간 선택 →' : 'Choose Time →'}
              </button>
            )}
            {step === 2 && (
              <button
                type="button"
                disabled={
                  selectedStartMin === null ||
                  slotsLoading ||
                  isSameDayBlockedForBranch ||
                  effectiveSameDayBlocked
                }
                onClick={() => setStep(3)}
                className="px-6 py-3 rounded-xl bg-[#061910] text-white text-xs sm:text-sm font-semibold disabled:opacity-40 cursor-pointer shrink-0"
              >
                {lang === 'ko' ? '다음 (본인 인증) →' : 'Continue →'}
              </button>
            )}
            {step === 4 && (
              <button
                type="button"
                onClick={handleNextFromStep4}
                className="px-6 py-3 rounded-xl bg-[#061910] text-white text-xs sm:text-sm font-semibold cursor-pointer shrink-0"
              >
                {lang === 'ko' ? '결제 단계로 →' : 'Continue to Payment →'}
              </button>
            )}
          </div>
        </div>
      )}

      <AddonSelectModal
        key={addonModalMain?.id || 'closed'}
        open={Boolean(addonModalMain)}
        lang={lang}
        branchId={branchId}
        mainService={addonModalMain}
        matchedAddons={
          addonModalMain
            ? addonBranchServices.filter((a) => (addonModalMain.addonIds || []).includes(a.id))
            : []
        }
        initialAddonId={
          addonModalMain && selectedMainService?.id === addonModalMain.id
            ? selectedAddonService?.id || null
            : addonModalMain && (addonModalMain.addonIds || []).includes(FREE_OPENING_ADDON_ID)
              ? FREE_OPENING_ADDON_ID
              : null
        }
        promoPercent={OPENING_PROMO_CONFIG.percent}
        promoActive={promoActive}
        onClose={() => setAddonModalMain(null)}
        onConfirm={(addonId) => {
          if (!addonModalMain) return;
          commitServiceAndGoToTime(addonModalMain.id, addonId);
        }}
      />

      {studioModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-studio-picker-title"
          onClick={() => setStudioModalDismissed(true)}
        >
          <div
            className="w-full sm:max-w-lg bg-[#fff8f5] rounded-t-3xl sm:rounded-3xl border border-[#ece0d8] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-white border-b border-[#ece0d8] flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#775a19]">
                  K-headspa &amp; wellness
                </div>
                <h3
                  id="booking-studio-picker-title"
                  className="font-serif-luxury text-lg font-semibold text-[#061910] mt-0.5"
                >
                  {lang === 'ko' ? '예약하실 지점을 선택해 주세요' : 'Choose a Studio to Book'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStudioModalDismissed(true)}
                aria-label={lang === 'ko' ? '닫기' : 'Close'}
                className="p-1.5 rounded-full hover:bg-[#fef1e9] text-[#424844] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              {STUDIO_ORDER.map((bId) => {
                const b = getEffectiveBranchConfig(bId, dynamicSchedules);
                return (
                  <button
                    key={bId}
                    type="button"
                    onClick={() => handleSelectStudio(bId)}
                    className="w-full text-left block p-4 rounded-2xl border border-[#ece0d8] bg-white hover:border-[#061910] hover:bg-[#fef1e9]/40 transition-all cursor-pointer"
                  >
                    <div className="font-semibold text-sm text-[#061910]">
                      {lang === 'ko' ? b.nameKo : b.nameEn}
                    </div>
                    <p className="text-xs text-[#5c6560] mt-1 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{b.address}</span>
                    </p>
                    <p className="text-[11px] text-[#775a19] mt-1">
                      {lang === 'ko' ? b.hoursLabelKo : b.hoursLabelEn}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
