'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CreditCard,
  Globe,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  ReceiptText,
  ShieldCheck,
  Unlock,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import GiftCardSalesHistory from '@/components/GiftCardSalesHistory';
import StaffTerminal from '@/components/StaffTerminal';
import AdminRoomCalendar from '@/components/booking/AdminRoomCalendar';
import { getErrorMessage } from '@/lib/barcode';
import {
  isFirebaseClientAuthConfigured,
  signInWithGoogleForBooking,
  signOutBookingAuth,
} from '@/lib/firebase-client';
import { usePersistedLang } from '@/lib/lang-store';
import type {
  AdminBootstrapPayload,
  AdminPinVerifyResponse,
  AdminStaffSafe,
  AdminTabId,
} from '@/types/admin';
import type { BranchId } from '@/types/booking';

const TAB_META: Record<
  AdminTabId,
  { labelEn: string; labelKo: string; icon: React.ComponentType<{ className?: string }> }
> = {
  calendar: { labelEn: 'Calendar & Rooms', labelKo: '예약 캘린더', icon: Calendar },
  'gift-cards': { labelEn: 'Gift Card POS', labelKo: '기프트카드 POS', icon: CreditCard },
  sales: { labelEn: 'Gift Card Sales', labelKo: '판매 내역', icon: ReceiptText },
  clients: { labelEn: 'Clients & Charts', labelKo: '고객·차트 CRM', icon: Users },
  franchise: { labelEn: 'Franchise', labelKo: '가맹점 대시보드', icon: Building2 },
  hq: { labelEn: 'HQ Console', labelKo: '본사 통합 콘솔', icon: Landmark },
};

function locationIdToPosLabel(
  locId?: BranchId
): 'Manhattan' | 'Norwood' | 'Fort Lee' {
  if (locId === 'norwood') return 'Norwood';
  if (locId === 'fort-lee') return 'Fort Lee';
  return 'Manhattan';
}

function getDefaultTab(allowedTabs: AdminTabId[]): AdminTabId {
  if (allowedTabs.includes('calendar')) return 'calendar';
  return allowedTabs[0] || 'clients';
}

export default function AdminShell() {
  const [lang, setLang] = usePersistedLang();

  // Authentication inputs & bootstrap state
  const [pinInput, setPinInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [authHeaders, setAuthHeaders] = useState<Record<string, string> | null>(null);
  const [counterPin, setCounterPin] = useState('');
  const [bootstrap, setBootstrap] = useState<AdminBootstrapPayload | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTabId>('calendar');
  const [actedByStaff, setActedByStaff] = useState<AdminStaffSafe | null>(null);
  const [selectedPosCode, setSelectedPosCode] = useState('');

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isGoogleLoggingIn, setIsGoogleLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Fast POS Staff PIN Switcher modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [switchLocationId, setSwitchLocationId] = useState<BranchId>('manhattan');
  const [switchPinInput, setSwitchPinInput] = useState('');
  const [isSwitchingPin, setIsSwitchingPin] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switchSuccess, setSwitchSuccess] = useState<string | null>(null);

  const fetchBootstrap = async (headers: Record<string, string>, usedPin: string) => {
    const res = await fetch('/api/admin/bootstrap', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof data.error === 'string'
          ? data.error
          : lang === 'ko'
            ? '관리자 인증에 실패했습니다.'
            : 'Admin authentication failed.'
      );
    }

    const payload = data as AdminBootstrapPayload;
    setBootstrap(payload);
    setAuthHeaders(headers);
    if (usedPin) {
      setCounterPin(usedPin);
    }
    setActedByStaff(payload.me.staffProfile || null);
    setActiveTab(getDefaultTab(payload.me.allowedTabs));
    if (payload.locations[0]?.id) {
      setSwitchLocationId(payload.locations[0].id);
    }
  };

  const handlePinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pinInput.trim();
    if (cleanPin.length < 4) {
      setAuthError(
        lang === 'ko'
          ? '4자리 이상의 직원 보안 PIN을 입력해 주세요.'
          : 'Please enter a valid 4+ digit Staff Security PIN.'
      );
      return;
    }

    setIsLoggingIn(true);
    setAuthError(null);
    setSwitchSuccess(null);

    try {
      const headers: Record<string, string> = {
        'x-staff-pin': cleanPin,
      };
      const cleanEmail = emailInput.trim().toLowerCase();
      if (cleanEmail) {
        headers['x-admin-email'] = cleanEmail;
      }
      await fetchBootstrap(headers, cleanPin);
    } catch (err: unknown) {
      setAuthError(getErrorMessage(err, 'Authentication failed'));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogin = async () => {
    setIsGoogleLoggingIn(true);
    setAuthError(null);
    setSwitchSuccess(null);

    try {
      if (!isFirebaseClientAuthConfigured()) {
        throw new Error(
          lang === 'ko'
            ? '현재 환경에는 Firebase Google 로그인이 설정되어 있지 않습니다. 직원 PIN으로 로그인해 주세요.'
            : 'Google Sign-In is not configured in this environment. Please sign in with Staff PIN.'
        );
      }
      const res = await signInWithGoogleForBooking();
      if (res.redirected || res.handoffToAuthDomain) {
        throw new Error(
          lang === 'ko'
            ? '모바일 리다이렉트 대신 데스크톱 팝업 또는 아래 직원 PIN 로그인을 이용해 주세요.'
            : 'Please complete sign-in via desktop popup or use Staff Security PIN below.'
        );
      }
      if (!res.idToken) {
        throw new Error(
          lang === 'ko'
            ? 'Google 인증 토큰을 확인할 수 없습니다.'
            : 'Unable to retrieve Google ID token.'
        );
      }
      await fetchBootstrap(
        {
          Authorization: `Bearer ${res.idToken}`,
          ...(res.email ? { 'x-admin-email': res.email } : {}),
        },
        ''
      );
    } catch (err: unknown) {
      setAuthError(getErrorMessage(err, 'Google sign-in failed'));
    } finally {
      setIsGoogleLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    setBootstrap(null);
    setAuthHeaders(null);
    setCounterPin('');
    setPinInput('');
    setActedByStaff(null);
    setSelectedPosCode('');
    setAuthError(null);
    setSwitchSuccess(null);
    await signOutBookingAuth().catch(() => undefined);
  };

  const handlePinSwitchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authHeaders) return;
    const cleanPin = switchPinInput.trim();
    if (cleanPin.length < 4) {
      setSwitchError(
        lang === 'ko'
          ? '4자리 이상의 직원 PIN을 입력해 주세요.'
          : 'Please enter a 4+ digit staff PIN.'
      );
      return;
    }

    setIsSwitchingPin(true);
    setSwitchError(null);
    setSwitchSuccess(null);

    try {
      const res = await fetch('/api/admin/pin/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          pin: cleanPin,
          locationId: switchLocationId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : lang === 'ko'
              ? '직원 PIN 전환에 실패했습니다.'
              : 'Staff PIN switch failed.'
        );
      }

      const verified = data as AdminPinVerifyResponse;
      setActedByStaff(verified.actedByStaff);
      if (!counterPin) {
        setCounterPin(cleanPin);
      }
      setPinModalOpen(false);
      setSwitchPinInput('');
      setSwitchSuccess(
        lang === 'ko'
          ? `작업자가 '${verified.actedByStaff.displayName}' (${verified.actedByStaff.locationRole})로 전환되었습니다.`
          : `Active operator switched to ${verified.actedByStaff.displayName} (${verified.actedByStaff.locationRole}).`
      );
    } catch (err: unknown) {
      setSwitchError(getErrorMessage(err, 'PIN verification failed'));
    } finally {
      setIsSwitchingPin(false);
    }
  };

  // 1. Unauthenticated Gate
  if (!bootstrap) {
    return (
      <div className="min-h-screen flex flex-col justify-between bg-[#fff8f5]">
        <header className="border-b border-[#ece0d8] bg-white/80 backdrop-blur-md">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#061910] text-[#ffdea5] flex items-center justify-center font-serif-luxury text-lg shrink-0">
                K
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#775a19] font-bold">
                  K-headspa &amp; wellness
                </p>
                <h1 className="text-base sm:text-lg font-semibold text-[#061910] truncate">
                  {lang === 'ko' ? '통합 매장 관리 콘솔' : 'Unified Admin Console'}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#d6c9bf] bg-white text-xs font-semibold text-[#061910] hover:bg-[#fef1e9] transition cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-[#775a19]" />
                <span>{lang === 'ko' ? 'EN' : 'KO'}</span>
              </button>
              <Link
                href="/"
                className="px-3 py-1.5 rounded-full border border-[#d6c9bf] bg-white text-xs font-semibold text-[#061910] hover:bg-[#fef1e9] transition"
              >
                {lang === 'ko' ? '스토어 홈' : 'Storefront'}
              </Link>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-md bg-white rounded-3xl border border-[#ece0d8] p-6 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1b2e24]/5 text-[#1b2e24] text-[10px] font-bold uppercase tracking-[0.14em]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#775a19]" />
                Phase 1 · RBAC Console
              </span>
              <h2 className="font-serif-luxury text-2xl font-normal text-[#061910]">
                {lang === 'ko' ? '관리자 · 직원 로그인' : 'Staff & Manager Sign In'}
              </h2>
              <p className="text-xs text-[#5c6560] leading-relaxed">
                {lang === 'ko'
                  ? '역할(본사 · 가맹 · 데스크 · 테라피스트)에 따라 메뉴와 고객 개인정보 접근 권한이 자동으로 격리됩니다.'
                  : 'Navigation tabs and client PII visibility are strictly scoped by your authenticated role and studio.'}
              </p>
            </div>

            {authError && (
              <div
                data-testid="admin-auth-error"
                className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <form onSubmit={handlePinLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#061910] mb-1.5">
                  {lang === 'ko' ? '직원 보안 PIN (필수)' : 'Staff Security PIN (Required)'}
                </label>
                <input
                  type="password"
                  data-testid="admin-pin-input"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder={lang === 'ko' ? '4자리 이상 PIN 입력' : 'Enter 4+ digit PIN'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2] bg-[#fef1e9] font-mono text-sm text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#424844] mb-1.5">
                  {lang === 'ko'
                    ? '직원 이메일 (선택 · 역할/지점 식별용)'
                    : 'Staff Email (Optional · for role scoping)'}
                </label>
                <input
                  type="email"
                  data-testid="admin-email-input"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="kheadspawellness@gmail.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2] bg-[#fef1e9] text-sm text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
                />
              </div>

              <button
                type="submit"
                data-testid="admin-login-btn"
                disabled={isLoggingIn}
                className="w-full py-3 rounded-xl bg-[#061910] hover:bg-[#1b2e24] text-white text-xs font-bold uppercase tracking-wider transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isLoggingIn ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4 text-[#ffdea5]" />
                )}
                <span>
                  {lang === 'ko' ? '보안 PIN으로 입장' : 'Sign In with Staff PIN'}
                </span>
              </button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[#ece0d8]" />
              <span className="mx-3 text-[10px] uppercase tracking-wider text-[#7a827d]">
                {lang === 'ko' ? '또는' : 'OR'}
              </span>
              <div className="flex-grow border-t border-[#ece0d8]" />
            </div>

            <button
              type="button"
              data-testid="admin-google-login-btn"
              disabled={isGoogleLoggingIn}
              onClick={handleGoogleLogin}
              className="w-full py-2.5 rounded-xl border border-[#d6c9bf] bg-white hover:bg-[#fef1e9] text-[#061910] text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isGoogleLoggingIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#775a19]" />
              )}
              <span>
                {lang === 'ko'
                  ? 'Google 관리자 계정으로 로그인'
                  : 'Sign In with Google Workspace'}
              </span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  const { me, locations, staffDirectory, capabilities } = bootstrap;
  const activeTabSafe: AdminTabId = me.allowedTabs.includes(activeTab)
    ? activeTab
    : getDefaultTab(me.allowedTabs);
  const currentOperator = actedByStaff || me.staffProfile || {
    id: me.uid,
    email: me.email,
    displayName: me.displayName,
    globalRole: me.globalRole,
    locationRole: me.locationRole,
    franchiseId: me.franchiseId,
    ownedFranchiseIds: me.ownedFranchiseIds,
    assignedLocationId: me.assignedLocationId,
    canReadClientPii: me.canReadClientPii,
    maxDiscountPct: 100,
    isActive: true,
  };
  const posLocationLabel = locationIdToPosLabel(
    currentOperator.assignedLocationId || locations[0]?.id
  );
  const hasCounterPin = counterPin.trim().length >= 4;

  return (
    <div className="min-h-screen flex flex-col bg-[#fff8f5]" data-testid="admin-workspace">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#ece0d8] bg-white/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#061910] text-[#ffdea5] flex items-center justify-center font-serif-luxury text-lg shrink-0">
              K
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-[#061910]">
                  K-HeadSpa Admin
                </span>
                <span
                  data-testid="admin-role-badge"
                  className="px-2 py-0.5 rounded-full bg-[#061910] text-[#ffdea5] text-[10px] font-bold uppercase tracking-wider"
                >
                  {me.globalRole} · {me.locationRole}
                </span>
                <span
                  data-testid="admin-pii-badge"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    me.canReadClientPii
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {me.canReadClientPii ? (
                    <Unlock className="w-3 h-3" />
                  ) : (
                    <Lock className="w-3 h-3" />
                  )}
                  <span>
                    {me.canReadClientPii
                      ? lang === 'ko'
                        ? 'PII 열람 허용'
                        : 'PII Authorized'
                      : lang === 'ko'
                        ? 'PII 마스킹'
                        : 'PII Masked'}
                  </span>
                </span>
              </div>
              <div className="text-[11px] text-[#5c6560] truncate">
                {me.email} · Env: {bootstrap.appEnv}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="admin-operator-badge"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fef1e9] border border-[#ece0d8] text-xs font-semibold text-[#061910]"
            >
              <UserCheck className="w-3.5 h-3.5 text-[#775a19]" />
              <span>{currentOperator.displayName}</span>
            </span>

            {capabilities.canSwitchPin && (
              <button
                type="button"
                data-testid="admin-open-pin-switcher"
                onClick={() => {
                  setSwitchError(null);
                  setPinModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#ffdea5] hover:bg-[#e9c176] border border-[#e9c176] text-[#261900] text-xs font-bold transition cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{lang === 'ko' ? '작업자 PIN 전환' : 'Switch Operator PIN'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#d6c9bf] bg-white text-xs font-semibold text-[#061910] hover:bg-[#fef1e9] transition cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-[#775a19]" />
              <span>{lang === 'ko' ? 'EN' : 'KO'}</span>
            </button>

            <Link
              href="/"
              className="px-3 py-1.5 rounded-full border border-[#d6c9bf] bg-white text-xs font-semibold text-[#061910] hover:bg-[#fef1e9] transition"
            >
              {lang === 'ko' ? '스토어' : 'Storefront'}
            </Link>

            <button
              type="button"
              data-testid="admin-logout-btn"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '로그아웃' : 'Logout'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-6 items-start">
        {/* Role-Scoped Navigation */}
        <aside className="bg-white rounded-3xl border border-[#ece0d8] p-3 shadow-sm">
          <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#775a19]">
            {lang === 'ko' ? '허용된 관리 메뉴' : 'Authorized Modules'}
          </p>
          <nav className="mt-1 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Admin sections">
            {me.allowedTabs.map((tabId) => {
              const meta = TAB_META[tabId];
              const Icon = meta.icon;
              const isActive = activeTabSafe === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  data-testid={`admin-nav-${tabId}`}
                  onClick={() => setActiveTab(tabId)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    isActive
                      ? 'bg-[#061910] text-white shadow-sm'
                      : 'text-[#424844] hover:bg-[#fef1e9]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{lang === 'ko' ? meta.labelKo : meta.labelEn}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-4 pt-3 border-t border-[#ece0d8] px-3 space-y-1.5 text-[11px] text-[#5c6560]">
            <div className="font-bold text-[#061910]">
              {lang === 'ko' ? '접근 가능 지점' : 'Scoped Locations'} ({locations.length})
            </div>
            {locations.map((loc) => (
              <div key={loc.id} className="flex items-center gap-1.5">
                <MapPin className="w-3 h-3 text-[#775a19] shrink-0" />
                <span className="truncate">{lang === 'ko' ? loc.nameKo : loc.nameEn}</span>
              </div>
            ))}
          </div>
        </aside>

        {/* Active Panel */}
        <main className="min-w-0 space-y-4">
          {switchSuccess && (
            <div
              data-testid="admin-pin-switch-success"
              className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium"
            >
              {switchSuccess}
            </div>
          )}

          {activeTabSafe === 'calendar' && (
            <div className="bg-white rounded-3xl border border-[#ece0d8] p-5 sm:p-6 shadow-sm">
              {!bootstrap.internalBookingEnabled ? (
                <div className="py-10 text-center space-y-2 text-xs text-[#5c6560]">
                  <p className="font-bold text-[#061910]">
                    {lang === 'ko'
                      ? '현재 환경에서는 자체 예약 캘린더가 비활성화되어 있습니다.'
                      : 'Internal booking calendar is disabled in this environment.'}
                  </p>
                  <p>
                    {lang === 'ko'
                      ? 'NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED=true 환경(스테이징/로컬)에서 룸 예약 캘린더를 사용할 수 있습니다.'
                      : 'Enable NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED=true to manage studio room bookings here.'}
                  </p>
                </div>
              ) : hasCounterPin ? (
                <AdminRoomCalendar
                  staffPin={counterPin}
                  lang={lang}
                  managerEmail={me.email}
                />
              ) : (
                <div className="py-10 text-center space-y-3 text-xs">
                  <p className="text-[#5c6560]">
                    {lang === 'ko'
                      ? 'Google 계정으로 로그인되었습니다. 기존 예약 API 조회를 위해 우측 상단 "작업자 PIN 전환"으로 매장 PIN을 1회 확인해 주세요.'
                      : 'Signed in via Google. Please verify your counter Staff PIN once via "Switch Operator PIN" to load room bookings.'}
                  </p>
                  {capabilities.canSwitchPin && (
                    <button
                      type="button"
                      onClick={() => setPinModalOpen(true)}
                      className="px-4 py-2 rounded-xl bg-[#061910] text-white font-semibold cursor-pointer"
                    >
                      {lang === 'ko' ? '매장 PIN 확인하기' : 'Verify Counter PIN'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTabSafe === 'gift-cards' && (
            <StaffTerminal
              key={`pos-${counterPin}-${selectedPosCode}-${currentOperator.displayName}`}
              lang={lang}
              appEnv={bootstrap.appEnv}
              initialStaffPin={counterPin}
              initialManagerEmail={me.email}
              initialStaffName={currentOperator.displayName}
              initialLocation={posLocationLabel}
              initialMode="pos"
              hideModeTabs
              initialLookupCode={selectedPosCode}
            />
          )}

          {activeTabSafe === 'sales' && (
            <div className="bg-white rounded-3xl border border-[#ece0d8] p-5 sm:p-6 shadow-sm">
              {hasCounterPin ? (
                <GiftCardSalesHistory
                  staffPin={counterPin}
                  managerEmail={me.email}
                  lang={lang}
                  onSelectCardForPos={(selectedCode) => {
                    setSelectedPosCode(selectedCode);
                    setActiveTab('gift-cards');
                  }}
                />
              ) : (
                <div className="py-10 text-center space-y-3 text-xs">
                  <p className="text-[#5c6560]">
                    {lang === 'ko'
                      ? '기프트카드 판매 내역을 조회하려면 매장 직원 PIN 확인이 필요합니다.'
                      : 'Counter Staff PIN verification is required to query Gift Card Sales History.'}
                  </p>
                  {capabilities.canSwitchPin && (
                    <button
                      type="button"
                      onClick={() => setPinModalOpen(true)}
                      className="px-4 py-2 rounded-xl bg-[#061910] text-white font-semibold cursor-pointer"
                    >
                      {lang === 'ko' ? '매장 PIN 확인하기' : 'Verify Counter PIN'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTabSafe === 'clients' && (
            <section
              data-testid="admin-clients-panel"
              className="bg-white rounded-3xl border border-[#ece0d8] p-6 shadow-sm space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#775a19]">
                    Phase 2 Module · CRM &amp; Scalp SOAP Charts
                  </span>
                  <h2 className="font-serif-luxury text-2xl text-[#061910]">
                    {lang === 'ko' ? '고객 CRM 및 두피 차트' : 'Clients & Scalp Charts'}
                  </h2>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#fef1e9] border border-[#ece0d8] text-xs font-semibold text-[#061910]">
                  {me.canReadClientPii
                    ? lang === 'ko'
                      ? '연락처 열람 권한 활성'
                      : 'Contact PII Unmasked'
                    : lang === 'ko'
                      ? '연락처 마스킹 정책 적용'
                      : 'Contact PII Masked'}
                </span>
              </div>
              <p className="text-xs text-[#5c6560] leading-relaxed">
                {lang === 'ko'
                  ? 'Phase 1 기반 권한 및 마스킹 정책이 연결되었습니다. Phase 2에서 고객 마스터 등록·검색, 알레르기·노쇼 차단, 패키지 크레딧 및 두피 SOAP 차트 작성이 활성화됩니다.'
                  : 'Phase 1 RBAC and PII masking policies are active. Client profiles, allergy/no-show tracking, package credits, and scalp SOAP charting will mount here in Phase 2.'}
              </p>
            </section>
          )}

          {activeTabSafe === 'franchise' && (
            <section
              data-testid="admin-franchise-panel"
              className="bg-white rounded-3xl border border-[#ece0d8] p-6 shadow-sm space-y-4"
            >
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#775a19]">
                  Phase 4 Module · Franchise Scope
                </span>
                <h2 className="font-serif-luxury text-2xl text-[#061910]">
                  {lang === 'ko' ? '가맹점주 운영 대시보드' : 'Franchise Owner Overview'}
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {locations.map((loc) => (
                  <div
                    key={loc.id}
                    className="p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] space-y-1"
                  >
                    <div className="font-bold text-[#061910]">
                      {lang === 'ko' ? loc.nameKo : loc.nameEn}
                    </div>
                    <div className="text-[#5c6560]">
                      {loc.state} · {loc.roomCount} Rooms
                    </div>
                    <div className="text-[11px] text-[#775a19]">{loc.address}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTabSafe === 'hq' && (
            <section
              data-testid="admin-hq-panel"
              className="bg-white rounded-3xl border border-[#ece0d8] p-6 shadow-sm space-y-5"
            >
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#775a19]">
                  HQ Governance · Phase 1 Directory
                </span>
                <h2 className="font-serif-luxury text-2xl text-[#061910]">
                  {lang === 'ko' ? '본사(HQ) 통합 콘솔' : 'HQ Brand Console'}
                </h2>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#ece0d8] text-[#5c6560]">
                      <th className="py-2 pr-3">{lang === 'ko' ? '이름' : 'Name'}</th>
                      <th className="py-2 pr-3">{lang === 'ko' ? '이메일' : 'Email'}</th>
                      <th className="py-2 pr-3">{lang === 'ko' ? '역할' : 'Role'}</th>
                      <th className="py-2 pr-3">{lang === 'ko' ? '배정 지점' : 'Location'}</th>
                      <th className="py-2">{lang === 'ko' ? 'PII 권한' : 'PII'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staffDirectory.map((staff) => (
                      <tr key={staff.id} className="border-b border-[#ece0d8]/60">
                        <td className="py-2.5 pr-3 font-semibold text-[#061910]">
                          {staff.displayName}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{staff.email}</td>
                        <td className="py-2.5 pr-3">
                          {staff.globalRole} / {staff.locationRole}
                        </td>
                        <td className="py-2.5 pr-3">
                          {staff.assignedLocationId || 'All Studios'}
                        </td>
                        <td className="py-2.5">
                          {staff.canReadClientPii ? 'Unmasked' : 'Masked'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Fast POS Staff PIN Switch Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handlePinSwitchSubmit}
            data-testid="admin-pin-switch-modal"
            className="w-full max-w-sm bg-white rounded-3xl border border-[#ece0d8] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif-luxury text-xl text-[#061910]">
                {lang === 'ko' ? '카운터 작업자 PIN 전환' : 'Fast POS Staff PIN Switch'}
              </h3>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-[#fef1e9] text-[#5c6560] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {switchError && (
              <div
                data-testid="admin-pin-switch-error"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs"
              >
                {switchError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#061910] mb-1">
                {lang === 'ko' ? '근무 지점' : 'Target Location'}
              </label>
              <select
                data-testid="admin-pin-switch-location"
                value={switchLocationId}
                onChange={(e) => setSwitchLocationId(e.target.value as BranchId)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#c2c8c2] bg-[#fef1e9] text-xs font-semibold text-[#061910]"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {lang === 'ko' ? loc.nameKo : loc.nameEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#061910] mb-1">
                {lang === 'ko' ? '전환할 직원 PIN' : 'Operator PIN'}
              </label>
              <input
                type="password"
                data-testid="admin-pin-switch-input"
                value={switchPinInput}
                onChange={(e) => setSwitchPinInput(e.target.value)}
                placeholder={lang === 'ko' ? '4자리 이상 PIN 입력' : 'Enter 4+ digit PIN'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#c2c8c2] bg-[#fef1e9] font-mono text-sm text-[#061910]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#d6c9bf] text-xs font-semibold text-[#424844] cursor-pointer"
              >
                {lang === 'ko' ? '취소' : 'Cancel'}
              </button>
              <button
                type="submit"
                data-testid="admin-pin-switch-submit"
                disabled={isSwitchingPin}
                className="px-4 py-2 rounded-xl bg-[#061910] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isSwitchingPin
                  ? lang === 'ko'
                    ? '확인 중...'
                    : 'Verifying...'
                  : lang === 'ko'
                    ? '작업자 전환'
                    : 'Switch Operator'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
