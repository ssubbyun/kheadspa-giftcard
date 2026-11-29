'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  MessageSquareText,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatCardStatus,
  formatTxTimestamp,
  formatUsd,
  getErrorMessage,
} from '@/lib/barcode';
import type {
  GiftCardSaleItem,
  GiftCardSalesResponse,
  SalesDatePreset,
  SalesSortBy,
  SalesSortDir,
  SalesStatusFilter,
} from '@/lib/gift-card-sales';

interface GiftCardSalesHistoryProps {
  staffPin: string;
  staffName?: string;
  managerEmail?: string | null;
  lang: 'ko' | 'en';
  onSelectCardForPos?: (code: string) => void;
}

type SortOptionValue =
  | 'createdAt:desc'
  | 'createdAt:asc'
  | 'paidAmount:desc'
  | 'paidAmount:asc'
  | 'currentBalance:desc';

function parseSortOption(val: SortOptionValue): { sortBy: SalesSortBy; sortDir: SalesSortDir } {
  const [sortBy, sortDir] = val.split(':') as [SalesSortBy, SalesSortDir];
  return { sortBy, sortDir };
}

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'EXHAUSTED':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'CANCELLED':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'EXPIRED':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200';
  }
}

function formatDeliveryStatus(status: string | undefined, lang: 'ko' | 'en'): string {
  if (!status) return '';
  if (lang === 'ko') {
    if (status === 'SENT') return '발송 완료';
    if (status === 'PENDING_SCHEDULED') return '예약 발송 대기';
    if (status === 'SENDING' || status === 'DISPATCHING') return '발송 중';
    if (status === 'PARTIAL') return '부분 발송';
    if (status === 'SKIPPED_NO_CREDENTIALS') return '발송 생략(테스트)';
    if (status === 'FAILED') return '발송 실패';
    return status;
  }
  if (status === 'SENT') return 'Delivered';
  if (status === 'PENDING_SCHEDULED') return 'Scheduled';
  if (status === 'SENDING' || status === 'DISPATCHING') return 'Sending';
  if (status === 'PARTIAL') return 'Partial';
  if (status === 'SKIPPED_NO_CREDENTIALS') return 'Skipped (Test)';
  if (status === 'FAILED') return 'Failed';
  return status;
}

export default function GiftCardSalesHistory({
  staffPin,
  staffName,
  managerEmail,
  lang,
  onSelectCardForPos,
}: GiftCardSalesHistoryProps) {
  const [datePreset, setDatePreset] = useState<SalesDatePreset>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState<SalesStatusFilter>('ALL');
  const [sortOption, setSortOption] = useState<SortOptionValue>('createdAt:desc');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<20 | 50>(20);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [data, setData] = useState<GiftCardSalesResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [refundTarget, setRefundTarget] = useState<GiftCardSaleItem | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundReasonInput, setRefundReasonInput] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const reqSeqRef = useRef(0);

  const fetchSales = useCallback(
    async (signal: AbortSignal) => {
      const seq = ++reqSeqRef.current;
      const { sortBy, sortDir } = parseSortOption(sortOption);

      try {
        const res = await fetch('/api/gift-cards/sales', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-staff-pin': staffPin,
            ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
          },
          body: JSON.stringify({
            datePreset,
            dateFrom: datePreset === 'custom' && dateFrom ? dateFrom : undefined,
            dateTo: datePreset === 'custom' && dateTo ? dateTo : undefined,
            status: statusFilter,
            search: appliedSearch || undefined,
            sortBy,
            sortDir,
            page,
            pageSize,
          }),
          signal,
        });

        const json = await res.json();
        if (signal.aborted || seq !== reqSeqRef.current) return;

        if (!res.ok) {
          setData(null);
          setError(
            json?.error ||
              (lang === 'ko'
                ? '판매 내역을 불러오지 못했습니다.'
                : 'Failed to load gift card sales history.')
          );
          return;
        }

        setError(null);
        setData(json as GiftCardSalesResponse);
      } catch (err: unknown) {
        if (signal.aborted || seq !== reqSeqRef.current) return;
        setError(
          getErrorMessage(
            err,
            lang === 'ko'
              ? '판매 내역 조회 중 네트워크 오류가 발생했습니다.'
              : 'Network error while loading sales history.'
          )
        );
      } finally {
        if (!signal.aborted && seq === reqSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [
      staffPin,
      managerEmail,
      datePreset,
      dateFrom,
      dateTo,
      statusFilter,
      appliedSearch,
      sortOption,
      page,
      pageSize,
      lang,
    ]
  );

  useEffect(() => {
    const controller = new AbortController();
    Promise.resolve()
      .then(() => {
        if (!controller.signal.aborted) {
          setIsLoading(true);
        }
      })
      .then(() => fetchSales(controller.signal));
    return () => controller.abort();
  }, [fetchSales, reloadNonce]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedSearch('');
    setPage(1);
  };

  const toggleRevealCode = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openRefundModal = (item: GiftCardSaleItem) => {
    setRefundTarget(item);
    setRefundAmountInput(item.maxRefundableAmount.toFixed(2));
    setRefundReasonInput('');
    setRefundError(null);
    setActionSuccess(null);
  };

  const closeRefundModal = () => {
    if (isRefunding) return;
    setRefundTarget(null);
    setRefundAmountInput('');
    setRefundReasonInput('');
    setRefundError(null);
  };

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;

    const amt = Number(refundAmountInput);
    if (!Number.isFinite(amt) || amt < 0.01 || amt > refundTarget.maxRefundableAmount + 0.0001) {
      setRefundError(
        lang === 'ko'
          ? `환불 금액은 $0.01 ~ $${formatUsd(refundTarget.maxRefundableAmount)} 사이여야 합니다.`
          : `Refund amount must be between $0.01 and $${formatUsd(refundTarget.maxRefundableAmount)}.`
      );
      return;
    }

    setIsRefunding(true);
    setRefundError(null);
    setActionSuccess(null);

    try {
      const res = await fetch('/api/gift-cards/refund', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-staff-pin': staffPin,
          ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
        },
        body: JSON.stringify({
          code: refundTarget.code,
          refundAmount: Math.round(amt * 100) / 100,
          staffName: staffName || 'Authorized Staff',
          reason: refundReasonInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          json?.error ||
            (lang === 'ko' ? '환불 처리에 실패했습니다.' : 'Failed to process refund.')
        );
      }

      const refundedAmt = Number(json.refundedAmount ?? amt);
      setActionSuccess(
        lang === 'ko'
          ? `${refundTarget.maskedCode} 카드 $${formatUsd(refundedAmt)} 환불 및 취소 처리가 완료되었습니다.${json.demoMode ? ' (데모 환불)' : ''}`
          : `Refunded $${formatUsd(refundedAmt)} and cancelled card ${refundTarget.maskedCode}.${json.demoMode ? ' (Demo refund)' : ''}`
      );
      setRefundTarget(null);
      setRefundAmountInput('');
      setRefundReasonInput('');
      setReloadNonce((n) => n + 1);
    } catch (err: unknown) {
      setRefundError(
        getErrorMessage(
          err,
          lang === 'ko' ? '환불 처리 중 오류가 발생했습니다.' : 'Error processing refund.'
        )
      );
    } finally {
      setIsRefunding(false);
    }
  };

  const renderCodeCell = (item: GiftCardSaleItem) => {
    const revealed = Boolean(revealedIds[item.id]);
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <code className="font-mono text-[11px] font-bold text-[#061910] bg-[#fef1e9] px-2 py-0.5 rounded border border-[#ece0d8] break-all">
            {revealed ? item.code : item.maskedCode}
          </code>
          <button
            type="button"
            data-testid="sales-toggle-code"
            onClick={() => toggleRevealCode(item.id)}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold text-[#775a19] hover:bg-[#fef1e9] border border-[#ece0d8] transition cursor-pointer"
            title={
              revealed
                ? lang === 'ko'
                  ? '코드 마스킹'
                  : 'Mask code'
                : lang === 'ko'
                  ? '전체 코드 보기'
                  : 'Reveal full code'
            }
          >
            {revealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            <span>
              {revealed
                ? lang === 'ko'
                  ? '숨기기'
                  : 'Hide'
                : lang === 'ko'
                  ? '전체 보기'
                  : 'Show'}
            </span>
          </button>
        </div>
        {onSelectCardForPos && (
          <button
            type="button"
            onClick={() => onSelectCardForPos(item.code)}
            className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#1b2e24] hover:underline cursor-pointer"
          >
            <span>{lang === 'ko' ? 'POS 조회로 열기' : 'Open in POS'}</span>
            <ArrowUpRight className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  };

  const renderStripeRef = (item: GiftCardSaleItem) => {
    if (!item.stripePaymentIntentId) return null;
    const shortPi =
      item.stripePaymentIntentId.length > 22
        ? `${item.stripePaymentIntentId.slice(0, 14)}…${item.stripePaymentIntentId.slice(-6)}`
        : item.stripePaymentIntentId;
    if (item.stripeDashboardUrl) {
      return (
        <a
          href={item.stripeDashboardUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[10px] font-mono text-[#5c6560] hover:text-[#061910] underline decoration-dotted mt-0.5"
        >
          <span>{shortPi}</span>
          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
        </a>
      );
    }
    return (
      <span className="block text-[10px] font-mono text-[#737874] mt-0.5 break-all">
        {shortPi}
      </span>
    );
  };

  const summary = data?.summary;
  const pagination = data?.pagination;
  const items = data?.items || [];

  const presetOptions: { id: SalesDatePreset; ko: string; en: string }[] = [
    { id: 'all', ko: '전체 기간', en: 'All Time' },
    { id: 'today', ko: '오늘', en: 'Today' },
    { id: '7d', ko: '최근 7일', en: '7 Days' },
    { id: '30d', ko: '최근 30일', en: '30 Days' },
    { id: 'custom', ko: '직접 지정', en: 'Custom' },
  ];

  return (
    <div data-testid="gift-card-sales-panel" className="space-y-5">
      {/* 상단 요약 KPI */}
      {summary && (
        <div
          data-testid="sales-summary"
          className="grid grid-cols-2 lg:grid-cols-5 gap-3"
        >
          <div className="p-3.5 rounded-2xl bg-[#fef1e9] border border-[#ece0d8]">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#737874]">
              <span>{lang === 'ko' ? '판매 건수' : 'Total Sales'}</span>
              <CreditCard className="w-3.5 h-3.5 text-[#775a19]" />
            </div>
            <p className="mt-1 text-xl font-bold font-serif-luxury text-[#061910]">
              {lang === 'ko' ? `${summary.totalCount}건` : summary.totalCount}
            </p>
            <p className="text-[10px] text-[#5c6560] mt-0.5">
              {lang === 'ko'
                ? `활성 ${summary.activeCount} · 소진 ${summary.exhaustedCount} · 환불 ${summary.cancelledCount}`
                : `Active ${summary.activeCount} · Used ${summary.exhaustedCount} · Refunded ${summary.cancelledCount}`}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#f4f8f5] border border-[#d1e8d9]">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#42584c]">
              <span>{lang === 'ko' ? '총 결제 금액' : 'Total Paid'}</span>
              <Sparkles className="w-3.5 h-3.5 text-[#1b2e24]" />
            </div>
            <p className="mt-1 text-xl font-bold font-serif-luxury text-[#1b2e24]">
              ${formatUsd(summary.totalPaidAmount)}
            </p>
            <p className="text-[10px] text-[#5c6560] mt-0.5">
              {summary.totalRefundedAmount > 0
                ? lang === 'ko'
                  ? `환불 $${formatUsd(summary.totalRefundedAmount)}`
                  : `Refunded $${formatUsd(summary.totalRefundedAmount)}`
                : lang === 'ko'
                  ? '실 결제 기준 합계'
                  : 'Actual charged total'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-white border border-[#ece0d8]">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#737874]">
              <span>{lang === 'ko' ? '총 발급 액면가' : 'Total Face Value'}</span>
              <Calendar className="w-3.5 h-3.5 text-[#775a19]" />
            </div>
            <p className="mt-1 text-xl font-bold font-serif-luxury text-[#061910]">
              ${formatUsd(summary.totalFaceValue)}
            </p>
            <p className="text-[10px] text-[#5c6560] mt-0.5">
              {lang === 'ko' ? '프로모션 포함 액면 합계' : 'Issued card value'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-white border border-[#ece0d8]">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#737874]">
              <span>{lang === 'ko' ? '총 사용금액' : 'Total Used'}</span>
              <RotateCcw className="w-3.5 h-3.5 text-[#1b2e24]" />
            </div>
            <p className="mt-1 text-xl font-bold font-serif-luxury text-[#061910]">
              ${formatUsd(summary.totalUsedAmount)}
            </p>
            <p className="text-[10px] text-[#5c6560] mt-0.5">
              {lang === 'ko' ? '매장 차감 사용 합계' : 'Redeemed at studios'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-white border border-[#ece0d8] col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#737874]">
              <span>{lang === 'ko' ? '남은 잔액 합계' : 'Remaining Balance'}</span>
              <Wallet className="w-3.5 h-3.5 text-[#775a19]" />
            </div>
            <p className="mt-1 text-xl font-bold font-serif-luxury text-[#775a19]">
              ${formatUsd(summary.totalRemainingBalance)}
            </p>
            <p className="text-[10px] text-[#5c6560] mt-0.5">
              {lang === 'ko' ? '미사용 잔여 금액' : 'Unredeemed balance'}
            </p>
          </div>
        </div>
      )}

      {/* 필터 & 검색 바 */}
      <div className="p-4 rounded-2xl bg-[#fef1e9]/70 border border-[#ece0d8] space-y-3">
        {/* 기간 프리셋 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            data-testid="sales-date-preset"
            className="flex flex-wrap items-center gap-1.5"
          >
            {presetOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setDatePreset(opt.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  datePreset === opt.id
                    ? 'bg-[#061910] text-white shadow-sm'
                    : 'bg-white text-[#424844] border border-[#d6c9bf] hover:bg-[#fef1e9]'
                }`}
              >
                {lang === 'ko' ? opt.ko : opt.en}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#d6c9bf] text-[11px] font-semibold text-[#061910] hover:bg-[#fef1e9] transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{lang === 'ko' ? '새로고침' : 'Refresh'}</span>
          </button>
        </div>

        {/* 직접 지정 날짜 입력 */}
        {datePreset === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label className="block text-[10px] font-semibold text-[#5c6560] mb-1">
                {lang === 'ko' ? '시작일 (EST)' : 'From Date (EST)'}
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#c2c8c2] bg-white text-xs text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#5c6560] mb-1">
                {lang === 'ko' ? '종료일 (EST)' : 'To Date (EST)'}
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#c2c8c2] bg-white text-xs text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
              />
            </div>
          </div>
        )}

        {/* 검색 & 상태/정렬/페이지 크기 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
          <form onSubmit={handleSearchSubmit} className="lg:col-span-5 flex gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#737874] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="sales-search-input"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  lang === 'ko'
                    ? '이름·이메일·전화번호·코드·메시지 검색'
                    : 'Search name, email, phone, code, or message'
                }
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#c2c8c2] bg-white text-xs text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-[#1b2e24] hover:bg-[#061910] text-white text-xs font-semibold transition cursor-pointer shrink-0"
            >
              {lang === 'ko' ? '검색' : 'Search'}
            </button>
            {appliedSearch && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="px-2.5 py-2 rounded-xl border border-[#d6c9bf] bg-white text-[#424844] text-xs font-semibold hover:bg-[#fef1e9] transition cursor-pointer shrink-0"
              >
                {lang === 'ko' ? '초기화' : 'Clear'}
              </button>
            )}
          </form>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              data-testid="sales-status-filter"
              aria-label={lang === 'ko' ? '상태 필터' : 'Status filter'}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as SalesStatusFilter);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#c2c8c2] bg-white text-xs font-semibold text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
            >
              <option value="ALL">{lang === 'ko' ? '상태: 전체' : 'Status: All'}</option>
              <option value="ACTIVE">{lang === 'ko' ? '활성 (사용 가능)' : 'Active'}</option>
              <option value="EXHAUSTED">{lang === 'ko' ? '사용 완료 (소진)' : 'Exhausted'}</option>
              <option value="CANCELLED">{lang === 'ko' ? '취소 / 환불' : 'Cancelled / Refunded'}</option>
              <option value="EXPIRED">{lang === 'ko' ? '만료됨' : 'Expired'}</option>
            </select>

            <select
              data-testid="sales-sort-select"
              aria-label={lang === 'ko' ? '정렬 기준' : 'Sort order'}
              value={sortOption}
              onChange={(e) => {
                setSortOption(e.target.value as SortOptionValue);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#c2c8c2] bg-white text-xs font-semibold text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
            >
              <option value="createdAt:desc">{lang === 'ko' ? '정렬: 최신순' : 'Sort: Newest'}</option>
              <option value="createdAt:asc">{lang === 'ko' ? '정렬: 오래된순' : 'Sort: Oldest'}</option>
              <option value="paidAmount:desc">
                {lang === 'ko' ? '정렬: 결제 금액 높은순' : 'Sort: Amount (High → Low)'}
              </option>
              <option value="paidAmount:asc">
                {lang === 'ko' ? '정렬: 결제 금액 낮은순' : 'Sort: Amount (Low → High)'}
              </option>
              <option value="currentBalance:desc">
                {lang === 'ko' ? '정렬: 잔액 높은순' : 'Sort: Balance (High → Low)'}
              </option>
            </select>

            <select
              data-testid="sales-page-size"
              aria-label={lang === 'ko' ? '페이지당 건수' : 'Rows per page'}
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) === 50 ? 50 : 20);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#c2c8c2] bg-white text-xs font-semibold text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
            >
              <option value={20}>{lang === 'ko' ? '20건씩 보기' : '20 per page'}</option>
              <option value={50}>{lang === 'ko' ? '50건씩 보기' : '50 per page'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* 환불 완료 알림 */}
      {actionSuccess && (
        <div className="p-3.5 rounded-2xl bg-[#d1e8d9] border border-[#b6ccbd] text-[#0c1f16] flex items-center justify-between gap-2 text-xs font-medium">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#1b2e24]" />
            <span>{actionSuccess}</span>
          </span>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="text-[#424844] hover:text-[#061910] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 에러 상태 */}
      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* 로딩 상태 */}
      {isLoading && !data && (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#5c6560]">
          <Loader2 className="w-5 h-5 animate-spin text-[#775a19]" />
          <p className="text-xs">
            {lang === 'ko' ? '기프트카드 판매 내역을 불러오는 중...' : 'Loading gift card sales...'}
          </p>
        </div>
      )}

      {/* 결과 없음 */}
      {!isLoading && !error && data && items.length === 0 && (
        <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-[#d6c9bf] bg-[#fef1e9]/40">
          <p className="text-sm font-semibold text-[#061910]">
            {lang === 'ko' ? '조건에 일치하는 판매 내역이 없습니다.' : 'No gift card sales match your filters.'}
          </p>
          <p className="text-xs text-[#5c6560] mt-1">
            {lang === 'ko'
              ? '기간이나 상태 필터, 검색어를 조정해 다시 조회해 주세요.'
              : 'Try adjusting the date range, status filter, or search term.'}
          </p>
        </div>
      )}

      {/* 데스크톱 테이블 (>= 1024px) */}
      {items.length > 0 && (
        <>
          <div className="hidden lg:block overflow-x-auto rounded-2xl border border-[#ece0d8]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#fef1e9] border-b border-[#ece0d8] text-[10px] uppercase tracking-wider text-[#5c6560]">
                  <th className="py-3 px-3 font-bold">{lang === 'ko' ? '결제일시' : 'Date'}</th>
                  <th className="py-3 px-3 font-bold">{lang === 'ko' ? '구매자 · 연락처' : 'Buyer & Phone'}</th>
                  <th className="py-3 px-3 font-bold">{lang === 'ko' ? '수신자 · 메시지' : 'Recipient & Message'}</th>
                  <th className="py-3 px-3 font-bold">{lang === 'ko' ? '기프트카드 코드' : 'Card Code'}</th>
                  <th className="py-3 px-3 font-bold text-right">{lang === 'ko' ? '결제 금액' : 'Paid'}</th>
                  <th className="py-3 px-3 font-bold text-right">{lang === 'ko' ? '사용금액' : 'Used'}</th>
                  <th className="py-3 px-3 font-bold text-right">{lang === 'ko' ? '현재 잔액' : 'Balance'}</th>
                  <th className="py-3 px-3 font-bold">{lang === 'ko' ? '상태 · 환불' : 'Status & Refund'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ece0d8] text-xs bg-white">
                {items.map((item) => (
                  <tr key={item.id} data-testid="sales-row" className="hover:bg-[#fef1e9]/40 align-top">
                    <td className="py-3 px-3 whitespace-nowrap text-[#424844]">
                      <div className="font-medium text-[#061910]">
                        {formatTxTimestamp(item.createdAt, lang)}
                      </div>
                      {renderStripeRef(item)}
                      {item.scheduledDeliveryDate && (
                        <div className="text-[10px] text-[#775a19] font-medium mt-0.5">
                          {lang === 'ko' ? '예약발송:' : 'Scheduled:'} {item.scheduledDeliveryDate}
                        </div>
                      )}
                      {item.deliveryStatus && (
                        <div className="text-[10px] text-[#737874] mt-0.5">
                          {formatDeliveryStatus(item.deliveryStatus, lang)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#061910]">{item.buyerName || '-'}</div>
                      <div className="text-[11px] text-[#5c6560] break-all">{item.buyerEmail || '-'}</div>
                      {item.buyerPhone && (
                        <div
                          data-testid="sales-buyer-phone"
                          className="inline-flex items-center gap-1 text-[11px] text-[#1b2e24] font-mono mt-0.5"
                        >
                          <Phone className="w-3 h-3 text-[#775a19] shrink-0" />
                          <span>{item.buyerPhone}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {item.recipientType === 'gift' ? (
                        <>
                          <span className="inline-block px-1.5 py-0.5 rounded bg-[#ffdea5]/60 text-[#261900] text-[10px] font-bold mb-0.5">
                            {lang === 'ko' ? '선물' : 'Gift'}
                          </span>
                          <div className="font-medium text-[#061910]">{item.recipientName || '-'}</div>
                          {item.recipientEmail && (
                            <div className="text-[11px] text-[#5c6560] break-all">
                              {item.recipientEmail}
                            </div>
                          )}
                          {item.recipientPhone && (
                            <div
                              data-testid="sales-recipient-phone"
                              className="inline-flex items-center gap-1 text-[11px] text-[#1b2e24] font-mono mt-0.5"
                            >
                              <Phone className="w-3 h-3 text-[#775a19] shrink-0" />
                              <span>{item.recipientPhone}</span>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="text-[11px] text-[#737874]">
                            {lang === 'ko' ? '본인 사용' : 'Self'}
                          </span>
                          {item.recipientPhone && item.recipientPhone !== item.buyerPhone && (
                            <div
                              data-testid="sales-recipient-phone"
                              className="inline-flex items-center gap-1 text-[11px] text-[#1b2e24] font-mono mt-0.5"
                            >
                              <Phone className="w-3 h-3 text-[#775a19] shrink-0" />
                              <span>{item.recipientPhone}</span>
                            </div>
                          )}
                        </>
                      )}
                      {item.message && (
                        <div
                          data-testid="sales-personal-message"
                          className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-[#fef1e9] border border-[#e5c9a8] text-[11px] text-[#201b16] whitespace-pre-line break-words max-w-[230px]"
                        >
                          <span className="inline-flex items-center gap-1 font-bold text-[10px] uppercase tracking-wider text-[#775a19] block mb-0.5">
                            <MessageSquareText className="w-3 h-3" />
                            <span>{lang === 'ko' ? 'Gift Card 메시지' : 'Gift Card Message'}</span>
                          </span>
                          {item.message}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">{renderCodeCell(item)}</td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="font-bold text-[#061910]">${formatUsd(item.paidAmount)}</div>
                      {item.initialBalance !== item.paidAmount && (
                        <div className="text-[10px] text-[#775a19]">
                          {lang === 'ko' ? '액면' : 'Value'} ${formatUsd(item.initialBalance)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <span
                        data-testid="sales-used-amount"
                        className={`font-bold ${
                          item.usedAmount > 0 ? 'text-[#775a19]' : 'text-[#8d9691]'
                        }`}
                      >
                        ${formatUsd(item.usedAmount)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <span className="font-bold text-[#1b2e24]">
                        ${formatUsd(item.currentBalance)}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap space-y-1.5">
                      <div>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(
                            item.status
                          )}`}
                        >
                          {formatCardStatus(item.status, lang)}
                        </span>
                      </div>
                      {item.status === 'ACTIVE' && item.maxRefundableAmount > 0 && (
                        <button
                          type="button"
                          data-testid="sales-refund-btn"
                          onClick={() => openRefundModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold transition cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{lang === 'ko' ? '환불 (Refund)' : 'Refund'}</span>
                        </button>
                      )}
                      {typeof item.refundedAmount === 'number' && item.refundedAmount > 0 && (
                        <div
                          data-testid="sales-refunded-info"
                          className="text-[10px] text-rose-700 font-semibold leading-snug"
                        >
                          <div>
                            {lang === 'ko' ? '환불액:' : 'Refunded:'} ${formatUsd(item.refundedAmount)}
                          </div>
                          {item.refundedAt && (
                            <div className="text-[9px] text-[#737874] font-normal">
                              {formatTxTimestamp(item.refundedAt, lang)}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 모바일 / 태블릿 카드형 목록 (< 1024px) */}
          <div className="lg:hidden space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                data-testid="sales-row"
                className="p-4 rounded-2xl bg-white border border-[#ece0d8] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#5c6560]">
                      {formatTxTimestamp(item.createdAt, lang)}
                    </div>
                    <div className="font-bold text-sm text-[#061910] mt-0.5 break-words">
                      {item.buyerName || '-'}
                    </div>
                    <div className="text-[11px] text-[#5c6560] break-all">
                      {item.buyerEmail || '-'}
                    </div>
                    {item.buyerPhone && (
                      <div
                        data-testid="sales-buyer-phone"
                        className="inline-flex items-center gap-1 text-[11px] text-[#1b2e24] font-mono mt-0.5"
                      >
                        <Phone className="w-3 h-3 text-[#775a19]" />
                        <span>{item.buyerPhone}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(
                        item.status
                      )}`}
                    >
                      {formatCardStatus(item.status, lang)}
                    </span>
                    {item.status === 'ACTIVE' && item.maxRefundableAmount > 0 && (
                      <button
                        type="button"
                        data-testid="sales-refund-btn"
                        onClick={() => openRefundModal(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold transition cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{lang === 'ko' ? '환불 (Refund)' : 'Refund'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-[#fef1e9]/70 border border-[#ece0d8]">
                  <div>
                    <span className="block text-[10px] text-[#737874]">
                      {lang === 'ko' ? '결제 금액' : 'Paid'}
                    </span>
                    <strong className="text-sm text-[#061910]">${formatUsd(item.paidAmount)}</strong>
                    {item.initialBalance !== item.paidAmount && (
                      <span className="block text-[10px] text-[#775a19]">
                        {lang === 'ko' ? '액면' : 'Val'} ${formatUsd(item.initialBalance)}
                      </span>
                    )}
                  </div>
                  <div className="text-center">
                    <span className="block text-[10px] text-[#737874]">
                      {lang === 'ko' ? '사용금액' : 'Used'}
                    </span>
                    <strong
                      data-testid="sales-used-amount"
                      className={`text-sm ${item.usedAmount > 0 ? 'text-[#775a19]' : 'text-[#8d9691]'}`}
                    >
                      ${formatUsd(item.usedAmount)}
                    </strong>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] text-[#737874]">
                      {lang === 'ko' ? '현재 잔액' : 'Balance'}
                    </span>
                    <strong className="text-sm text-[#1b2e24]">
                      ${formatUsd(item.currentBalance)}
                    </strong>
                  </div>
                </div>

                {typeof item.refundedAmount === 'number' && item.refundedAmount > 0 && (
                  <div
                    data-testid="sales-refunded-info"
                    className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-center justify-between gap-2"
                  >
                    <span className="font-bold">
                      {lang === 'ko'
                        ? `환불 완료: $${formatUsd(item.refundedAmount)}`
                        : `Refunded: $${formatUsd(item.refundedAmount)}`}
                    </span>
                    {item.refundedAt && (
                      <span className="text-[10px] text-rose-600">
                        {formatTxTimestamp(item.refundedAt, lang)}
                      </span>
                    )}
                  </div>
                )}

                <div className="space-y-2 text-xs">
                  <div>
                    <span className="block text-[10px] font-semibold text-[#737874] mb-1">
                      {lang === 'ko' ? '기프트카드 코드' : 'Gift Card Code'}
                    </span>
                    {renderCodeCell(item)}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#ece0d8] text-[11px] text-[#5c6560]">
                    <div>
                      <span className="font-semibold text-[#424844]">
                        {lang === 'ko' ? '수신자:' : 'Recipient:'}{' '}
                      </span>
                      {item.recipientType === 'gift'
                        ? `${item.recipientName || '-'}${item.recipientEmail ? ` (${item.recipientEmail})` : ''}${item.recipientPhone ? ` · ${item.recipientPhone}` : ''}`
                        : `${lang === 'ko' ? '본인 사용' : 'Self'}${item.recipientPhone ? ` · ${item.recipientPhone}` : ''}`}
                    </div>
                    <div>
                      {lang === 'ko' ? '만료: 무제한' : 'No Expiration'}
                      {item.scheduledDeliveryDate && (
                        <span className="ml-2 text-[#775a19] font-medium">
                          · {lang === 'ko' ? '예약발송' : 'Scheduled'} {item.scheduledDeliveryDate}
                        </span>
                      )}
                    </div>
                  </div>

                  {item.message && (
                    <div
                      data-testid="sales-personal-message"
                      className="p-2.5 rounded-xl bg-[#fef1e9] border border-[#e5c9a8] text-[11px] text-[#201b16] whitespace-pre-line break-words"
                    >
                      <span className="inline-flex items-center gap-1 font-bold text-[10px] uppercase tracking-wider text-[#775a19] block mb-0.5">
                        <MessageSquareText className="w-3 h-3" />
                        <span>{lang === 'ko' ? 'Gift Card 메시지' : 'Gift Card Message'}</span>
                      </span>
                      {item.message}
                    </div>
                  )}

                  {item.stripePaymentIntentId && (
                    <div className="pt-1 border-t border-[#ece0d8]/60">{renderStripeRef(item)}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* 서버 측 페이지네이션 바 */}
      {pagination && pagination.totalCount > 0 && (
        <div
          data-testid="sales-pagination"
          className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-[#ece0d8] text-xs"
        >
          <p className="text-[#5c6560]">
            {lang === 'ko'
              ? `총 ${pagination.totalCount}건 중 ${pagination.page} / ${pagination.totalPages} 페이지`
              : `Page ${pagination.page} of ${pagination.totalPages} (${pagination.totalCount} total)`}
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!pagination.hasPrev || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#d6c9bf] bg-white text-[#061910] font-semibold hover:bg-[#fef1e9] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '이전' : 'Prev'}</span>
            </button>

            <span className="px-2.5 py-1 rounded-lg bg-[#fef1e9] border border-[#ece0d8] font-mono font-bold text-[#061910]">
              {pagination.page} / {pagination.totalPages}
            </span>

            <button
              type="button"
              disabled={!pagination.hasNext || isLoading}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#d6c9bf] bg-white text-[#061910] font-semibold hover:bg-[#fef1e9] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span>{lang === 'ko' ? '다음' : 'Next'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 기프트카드 환불 확인 모달 */}
      {refundTarget && (
        <div
          data-testid="sales-refund-modal"
          className="fixed inset-0 z-50 bg-[#061910]/65 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmRefund}
            className="w-full max-w-md bg-white rounded-3xl border border-[#ece0d8] shadow-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 block">
                  {lang === 'ko' ? '기프트카드 환불 처리' : 'Process Gift Card Refund'}
                </span>
                <h3 className="font-serif-luxury text-xl font-semibold text-[#061910] mt-0.5">
                  {refundTarget.maskedCode}
                </h3>
              </div>
              <button
                type="button"
                disabled={isRefunding}
                onClick={closeRefundModal}
                className="p-1.5 rounded-lg text-[#5c6560] hover:bg-[#fef1e9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#5c6560]">{lang === 'ko' ? '구매자' : 'Buyer'}</span>
                <strong className="text-[#061910]">{refundTarget.buyerName}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5c6560]">{lang === 'ko' ? '결제 금액 / 액면가' : 'Paid / Face Value'}</span>
                <strong className="text-[#061910]">
                  ${formatUsd(refundTarget.paidAmount)} / ${formatUsd(refundTarget.initialBalance)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5c6560]">{lang === 'ko' ? '사용금액 / 남은 잔액' : 'Used / Balance'}</span>
                <strong className="text-[#1b2e24]">
                  ${formatUsd(refundTarget.usedAmount)} / ${formatUsd(refundTarget.currentBalance)}
                </strong>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-bold text-[#061910] mb-1">
                  {lang === 'ko'
                    ? `환불 금액 (USD · 최대 $${formatUsd(refundTarget.maxRefundableAmount)})`
                    : `Refund Amount (USD · Max $${formatUsd(refundTarget.maxRefundableAmount)})`}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-[#737874]">
                    $
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={refundTarget.maxRefundableAmount}
                    required
                    disabled={isRefunding}
                    value={refundAmountInput}
                    onChange={(e) => setRefundAmountInput(e.target.value)}
                    className="w-full pl-7 pr-3 py-2 rounded-xl border border-[#c2c8c2] bg-white font-mono font-bold text-[#061910] focus:outline-none focus:ring-2 focus:ring-rose-400"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#424844] mb-1">
                  {lang === 'ko' ? '환불 사유 (선택)' : 'Refund Reason (Optional)'}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  disabled={isRefunding}
                  value={refundReasonInput}
                  onChange={(e) => setRefundReasonInput(e.target.value)}
                  placeholder={
                    lang === 'ko' ? '예: 고객 단순 변심 환불 요청' : 'e.g. Customer requested refund'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#c2c8c2] bg-white text-[#061910] focus:outline-none focus:ring-2 focus:ring-[#c5a059]"
                />
              </div>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
                {lang === 'ko'
                  ? '환불 확정 시 Stripe 결제가 환불되고, 이 기프트 카드의 잔액은 즉시 $0.00(취소됨)으로 변경되어 재사용할 수 없습니다.'
                  : 'Confirming this refund will refund the Stripe charge and immediately set this gift card balance to $0.00 (Cancelled). This cannot be undone.'}
              </div>

              {refundError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                  {refundError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ece0d8]">
              <button
                type="button"
                disabled={isRefunding}
                onClick={closeRefundModal}
                className="px-4 py-2 rounded-xl border border-[#d6c9bf] bg-white text-[#424844] font-semibold hover:bg-[#fef1e9] cursor-pointer disabled:opacity-50"
              >
                {lang === 'ko' ? '취소' : 'Cancel'}
              </button>
              <button
                type="submit"
                data-testid="sales-refund-confirm"
                disabled={isRefunding}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {isRefunding ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>{lang === 'ko' ? '환불 확정' : 'Confirm Refund'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
