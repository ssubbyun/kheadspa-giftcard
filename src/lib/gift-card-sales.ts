import { GiftCard } from '@/types/gift-card';
import {
  getAppEnv,
  getErrorMessage,
  isValidDollarCents,
  maskGiftCardCode,
  normalizeGiftCardCode,
  validateCodeEnvironmentMatch,
} from './barcode';
import {
  getGiftCardByCodeAsync,
  getTodayEstDateString,
  listGiftCardsAsync,
  refundGiftCardAsync,
} from './storage';
import { createStripeRefund } from './stripe';

export type SalesDatePreset = 'all' | 'today' | '7d' | '30d' | 'custom';
export type SalesStatusFilter = 'ALL' | 'ACTIVE' | 'EXHAUSTED' | 'CANCELLED' | 'EXPIRED';
export type SalesSortBy = 'createdAt' | 'paidAmount' | 'currentBalance';
export type SalesSortDir = 'desc' | 'asc';

export interface GiftCardSalesQuery {
  datePreset?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
  status?: unknown;
  search?: unknown;
  sortBy?: unknown;
  sortDir?: unknown;
  page?: unknown;
  pageSize?: unknown;
}

export interface GiftCardSaleItem {
  id: string;
  code: string;
  maskedCode: string;
  createdAt: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone?: string;
  paidAmount: number;
  initialBalance: number;
  usedAmount: number;
  currentBalance: number;
  maxRefundableAmount: number;
  currency: 'USD';
  status: GiftCard['status'];
  recipientType: 'self' | 'gift';
  recipientName?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  message?: string;
  scheduledDeliveryDate?: string;
  deliveryStatus?: GiftCard['deliveryStatus'];
  expiresAt: string | null;
  stripePaymentIntentId?: string;
  stripeDashboardUrl?: string;
  promotionId?: string;
  designId?: GiftCard['designId'];
  cancelledBalance?: number;
  refundedAmount?: number;
  refundedAt?: string;
  refundReason?: string;
  refundedBy?: string;
  stripeRefundId?: string;
}

export interface GiftCardSalesSummary {
  totalCount: number;
  totalPaidAmount: number;
  totalFaceValue: number;
  totalUsedAmount: number;
  totalRemainingBalance: number;
  totalRefundedAmount: number;
  activeCount: number;
  exhaustedCount: number;
  cancelledCount: number;
  expiredCount: number;
}

export interface GiftCardSalesPagination {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

export interface GiftCardSalesResponse {
  items: GiftCardSaleItem[];
  pagination: GiftCardSalesPagination;
  summary: GiftCardSalesSummary;
  filters: {
    datePreset: SalesDatePreset;
    dateFrom: string | null;
    dateTo: string | null;
    status: SalesStatusFilter;
    sortBy: SalesSortBy;
    sortDir: SalesSortDir;
  };
}

const VALID_DATE_PRESETS: readonly SalesDatePreset[] = ['all', 'today', '7d', '30d', 'custom'];
const VALID_STATUSES: readonly SalesStatusFilter[] = [
  'ALL',
  'ACTIVE',
  'EXHAUSTED',
  'CANCELLED',
  'EXPIRED',
];
const VALID_SORT_BY: readonly SalesSortBy[] = ['createdAt', 'paidAmount', 'currentBalance'];
const VALID_SORT_DIR: readonly SalesSortDir[] = ['desc', 'asc'];
const DATE_KEY_RX = /^\d{4}-\d{2}-\d{2}$/;

function roundCents(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

function toEstDateKey(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(dt);
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays, 12, 0, 0);
  return new Date(utc).toISOString().slice(0, 10);
}

function buildStripeDashboardUrl(pi?: string): string | undefined {
  const clean = (pi || '').trim();
  if (!clean || !clean.startsWith('pi_') || clean.startsWith('pi_demo_') || clean.startsWith('pi_test_demo_')) {
    return undefined;
  }
  const isTest = getAppEnv() !== 'production';
  return `https://dashboard.stripe.com/${isTest ? 'test/' : ''}payments/${encodeURIComponent(clean)}`;
}

function normalizeDatePreset(raw: unknown): SalesDatePreset {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (VALID_DATE_PRESETS as readonly string[]).includes(s) ? (s as SalesDatePreset) : 'all';
}

function normalizeStatusFilter(raw: unknown): SalesStatusFilter {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return (VALID_STATUSES as readonly string[]).includes(s) ? (s as SalesStatusFilter) : 'ALL';
}

function normalizeSortBy(raw: unknown): SalesSortBy {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return (VALID_SORT_BY as readonly string[]).includes(s) ? (s as SalesSortBy) : 'createdAt';
}

function normalizeSortDir(raw: unknown): SalesSortDir {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (VALID_SORT_DIR as readonly string[]).includes(s) ? (s as SalesSortDir) : 'desc';
}

function normalizeDateKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return DATE_KEY_RX.test(trimmed) ? trimmed : null;
}

function normalizePage(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

function normalizePageSize(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return 20;
  return Math.min(100, Math.max(1, Math.floor(n)));
}

export function computeUsedAmount(card: GiftCard): number {
  const initial = roundCents(card.initialBalance || 0);
  const current = roundCents(card.currentBalance || 0);
  const cancelled =
    typeof card.cancelledBalance === 'number' && Number.isFinite(card.cancelledBalance)
      ? roundCents(card.cancelledBalance)
      : 0;
  return roundCents(Math.max(0, initial - current - cancelled));
}

export function computeMaxRefundableAmount(card: GiftCard): number {
  if (!card || card.status !== 'ACTIVE' || card.refundedAt) return 0;
  const current = roundCents(card.currentBalance || 0);
  if (current <= 0) return 0;
  const initial = roundCents(card.initialBalance || 0);
  const paid =
    typeof card.paidAmount === 'number' && Number.isFinite(card.paidAmount)
      ? roundCents(card.paidAmount)
      : initial;
  if (paid <= 0 || initial <= 0) return 0;
  if (current >= initial) return paid;
  return roundCents(Math.min(paid, Math.max(0, paid * (current / initial))));
}

function toSaleItem(card: GiftCard): GiftCardSaleItem {
  const paidAmount =
    typeof card.paidAmount === 'number' && Number.isFinite(card.paidAmount)
      ? roundCents(card.paidAmount)
      : roundCents(card.initialBalance);
  const initialBalance = roundCents(card.initialBalance);
  const currentBalance = roundCents(card.currentBalance);
  const usedAmount = computeUsedAmount(card);
  const maxRefundableAmount = computeMaxRefundableAmount(card);
  const recipientType = card.recipientType === 'gift' ? 'gift' : 'self';

  return {
    id: card.id,
    code: card.code,
    maskedCode: maskGiftCardCode(card.code),
    createdAt: card.createdAt,
    buyerName: card.buyerName || '',
    buyerEmail: card.buyerEmail || '',
    buyerPhone: card.buyerPhone,
    paidAmount,
    initialBalance,
    usedAmount,
    currentBalance,
    maxRefundableAmount,
    currency: card.currency || 'USD',
    status: card.status,
    recipientType,
    recipientName: card.recipientName,
    recipientEmail: card.recipientEmail,
    recipientPhone: card.recipientPhone,
    message: card.message,
    scheduledDeliveryDate: card.scheduledDeliveryDate,
    deliveryStatus: card.deliveryStatus,
    expiresAt: null,
    stripePaymentIntentId: card.stripePaymentIntentId,
    stripeDashboardUrl: buildStripeDashboardUrl(card.stripePaymentIntentId),
    promotionId: card.promotionId,
    designId: card.designId || 'signature-gold',
    cancelledBalance: card.cancelledBalance,
    refundedAmount: card.refundedAmount,
    refundedAt: card.refundedAt,
    refundReason: card.refundReason,
    refundedBy: card.refundedBy,
    stripeRefundId: card.stripeRefundId,
  };
}

export function filterAndPaginateGiftCardSales(
  allCards: GiftCard[],
  query: GiftCardSalesQuery,
  todayEstOverride?: string
): GiftCardSalesResponse {
  const datePreset = normalizeDatePreset(query.datePreset);
  const rawFrom = normalizeDateKey(query.dateFrom);
  const rawTo = normalizeDateKey(query.dateTo);
  const status = normalizeStatusFilter(query.status);
  const sortBy = normalizeSortBy(query.sortBy);
  const sortDir = normalizeSortDir(query.sortDir);
  const requestedPage = normalizePage(query.page);
  const pageSize = normalizePageSize(query.pageSize);
  const rawSearch = typeof query.search === 'string' ? query.search.trim().slice(0, 120) : '';
  const searchLower = rawSearch.toLowerCase();
  const searchCompact = searchLower.replace(/[-\s]+/g, '');

  const todayEst = todayEstOverride || getTodayEstDateString();
  let effectiveFrom: string | null = null;
  let effectiveTo: string | null = null;

  if (datePreset === 'today') {
    effectiveFrom = todayEst;
    effectiveTo = todayEst;
  } else if (datePreset === '7d') {
    effectiveFrom = shiftDateKey(todayEst, -6);
    effectiveTo = todayEst;
  } else if (datePreset === '30d') {
    effectiveFrom = shiftDateKey(todayEst, -29);
    effectiveTo = todayEst;
  } else if (datePreset === 'custom') {
    effectiveFrom = rawFrom;
    effectiveTo = rawTo;
    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      const tmp = effectiveFrom;
      effectiveFrom = effectiveTo;
      effectiveTo = tmp;
    }
  }

  const filtered = allCards
    .filter((card) => Boolean(card?.code) && validateCodeEnvironmentMatch(card.code).allowed)
    .filter((card) => {
      if (status !== 'ALL' && card.status !== status) return false;

      if (effectiveFrom || effectiveTo) {
        const cardDateEst = toEstDateKey(card.createdAt);
        if (!cardDateEst) return false;
        if (effectiveFrom && cardDateEst < effectiveFrom) return false;
        if (effectiveTo && cardDateEst > effectiveTo) return false;
      }

      if (searchLower) {
        const haystacks = [
          card.buyerName || '',
          card.buyerEmail || '',
          card.buyerPhone || '',
          card.recipientName || '',
          card.recipientEmail || '',
          card.recipientPhone || '',
          card.message || '',
          card.code || '',
          card.stripePaymentIntentId || '',
        ];
        const directMatch = haystacks.some((val) => val.toLowerCase().includes(searchLower));
        if (!directMatch) {
          const codeCompact = (card.code || '').toLowerCase().replace(/[-\s]+/g, '');
          const searchDigits = rawSearch.replace(/\D/g, '');
          const buyerPhoneDigits = (card.buyerPhone || '').replace(/\D/g, '');
          const recipientPhoneDigits = (card.recipientPhone || '').replace(/\D/g, '');
          const phoneDigitsMatch =
            searchDigits.length >= 4 &&
            (buyerPhoneDigits.includes(searchDigits) ||
              recipientPhoneDigits.includes(searchDigits));
          if (!phoneDigitsMatch && (!searchCompact || !codeCompact.includes(searchCompact))) {
            return false;
          }
        }
      }

      return true;
    });

  const summary: GiftCardSalesSummary = {
    totalCount: filtered.length,
    totalPaidAmount: 0,
    totalFaceValue: 0,
    totalUsedAmount: 0,
    totalRemainingBalance: 0,
    totalRefundedAmount: 0,
    activeCount: 0,
    exhaustedCount: 0,
    cancelledCount: 0,
    expiredCount: 0,
  };

  for (const card of filtered) {
    const paid =
      typeof card.paidAmount === 'number' && Number.isFinite(card.paidAmount)
        ? card.paidAmount
        : card.initialBalance || 0;
    summary.totalPaidAmount += paid;
    summary.totalFaceValue += card.initialBalance || 0;
    summary.totalUsedAmount += computeUsedAmount(card);
    summary.totalRemainingBalance += card.currentBalance || 0;
    if (typeof card.refundedAmount === 'number' && Number.isFinite(card.refundedAmount)) {
      summary.totalRefundedAmount += card.refundedAmount;
    }
    if (card.status === 'ACTIVE') summary.activeCount += 1;
    else if (card.status === 'EXHAUSTED') summary.exhaustedCount += 1;
    else if (card.status === 'CANCELLED') summary.cancelledCount += 1;
    else if (card.status === 'EXPIRED') summary.expiredCount += 1;
  }

  summary.totalPaidAmount = roundCents(summary.totalPaidAmount);
  summary.totalFaceValue = roundCents(summary.totalFaceValue);
  summary.totalUsedAmount = roundCents(summary.totalUsedAmount);
  summary.totalRemainingBalance = roundCents(summary.totalRemainingBalance);
  summary.totalRefundedAmount = roundCents(summary.totalRefundedAmount);

  const dirMul = sortDir === 'asc' ? 1 : -1;
  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'paidAmount') {
      const aPaid = typeof a.paidAmount === 'number' ? a.paidAmount : a.initialBalance || 0;
      const bPaid = typeof b.paidAmount === 'number' ? b.paidAmount : b.initialBalance || 0;
      cmp = (aPaid - bPaid) * dirMul;
    } else if (sortBy === 'currentBalance') {
      cmp = ((a.currentBalance || 0) - (b.currentBalance || 0)) * dirMul;
    } else {
      const aTime = new Date(a.createdAt).getTime() || 0;
      const bTime = new Date(b.createdAt).getTime() || 0;
      cmp = (aTime - bTime) * dirMul;
    }
    if (cmp !== 0) return cmp;
    const aFallback = new Date(a.createdAt).getTime() || 0;
    const bFallback = new Date(b.createdAt).getTime() || 0;
    if (aFallback !== bFallback) return bFallback - aFallback;
    return (a.code || '').localeCompare(b.code || '');
  });

  const totalCount = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const startIdx = (page - 1) * pageSize;
  const items = sorted.slice(startIdx, startIdx + pageSize).map(toSaleItem);

  return {
    items,
    pagination: {
      page,
      pageSize,
      totalCount,
      totalPages,
      hasPrev: page > 1,
      hasNext: page < totalPages,
    },
    summary,
    filters: {
      datePreset,
      dateFrom: effectiveFrom,
      dateTo: effectiveTo,
      status,
      sortBy,
      sortDir,
    },
  };
}

export async function handleListGiftCardSales(
  query: GiftCardSalesQuery
): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    const allCards = await listGiftCardsAsync();
    const data = filterAndPaginateGiftCardSales(allCards, query);
    return {
      status: 200,
      body: data as unknown as Record<string, unknown>,
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: {
        error: getErrorMessage(err, '기프트 카드 판매 내역 조회 중 오류가 발생했습니다.'),
      },
    };
  }
}

export async function handleRefundGiftCard(payload: {
  code?: unknown;
  refundAmount?: unknown;
  staffName?: unknown;
  reason?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    const rawCode = typeof payload.code === 'string' ? payload.code : '';
    const code = normalizeGiftCardCode(rawCode);
    if (!code) {
      return { status: 400, body: { error: '환불할 기프트 카드 코드를 입력해 주세요.' } };
    }

    const envCheck = validateCodeEnvironmentMatch(code);
    if (!envCheck.allowed) {
      return { status: 400, body: { error: envCheck.reason } };
    }

    const { card } = await getGiftCardByCodeAsync(code);
    if (!card) {
      return { status: 404, body: { error: '일치하는 기프트 카드를 찾을 수 없습니다.' } };
    }

    if (card.status === 'CANCELLED' || card.refundedAt) {
      return { status: 400, body: { error: '이미 환불 또는 취소 처리된 기프트 카드입니다.' } };
    }

    const maxRefundable = computeMaxRefundableAmount(card);
    if (card.currentBalance <= 0 || maxRefundable <= 0) {
      return {
        status: 400,
        body: { error: '잔액이 모두 소진되었거나 환불 가능한 금액이 없는 카드입니다.' },
      };
    }

    let targetRefundAmount = maxRefundable;
    if (payload.refundAmount !== undefined && payload.refundAmount !== null && payload.refundAmount !== '') {
      const requested = Number(payload.refundAmount);
      if (!isValidDollarCents(requested, 0.01, maxRefundable)) {
        return {
          status: 400,
          body: {
            error: `유효한 환불 금액을 입력해 주세요 ($0.01 ~ $${maxRefundable.toFixed(2)}).`,
          },
        };
      }
      targetRefundAmount = roundCents(requested);
    }

    const staffName =
      typeof payload.staffName === 'string' && payload.staffName.trim()
        ? payload.staffName.trim().slice(0, 80)
        : 'Authorized Staff';
    const reason =
      typeof payload.reason === 'string' && payload.reason.trim()
        ? payload.reason.trim().slice(0, 200)
        : undefined;

    const stripeRefund = await createStripeRefund({
      paymentIntentId: card.stripePaymentIntentId,
      amountInDollars: targetRefundAmount,
      giftCardCode: card.code,
      staffName,
      reason,
    });

    const result = await refundGiftCardAsync({
      code: card.code,
      refundAmount: targetRefundAmount,
      staffName,
      reason,
      stripeRefundId: stripeRefund.refundId,
    });

    if (!result.success || !result.card) {
      return {
        status: 400,
        body: { error: result.message || '환불 처리에 실패했습니다.' },
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        message: result.message,
        refundId: stripeRefund.refundId,
        demoMode: stripeRefund.demoMode,
        refundedAmount: result.refundedAmount ?? targetRefundAmount,
        cancelledBalance: result.cancelledBalance ?? 0,
        card: toSaleItem(result.card),
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: {
        error: getErrorMessage(err, '기프트 카드 환불 처리 중 오류가 발생했습니다.'),
      },
    };
  }
}
