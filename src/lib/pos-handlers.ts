import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getAppEnv,
  getErrorMessage,
  maskName,
  normalizeGiftCardCode,
  validateCodeEnvironmentMatch,
} from '@/lib/barcode';
import { BOOKING_SERVICES, isValidBranchId } from '@/lib/booking-catalog';
import { getBookingById, updateBookingAdmin } from '@/lib/booking-engine';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import {
  assertLocationScope,
  handleAdminPinVerify,
  verifyStaffPinHeadersWithRbac,
  type AdminHandlerResult,
} from '@/lib/rbac';
import {
  POS_RETAIL_PRODUCTS,
  POS_TAX_POLICIES_BY_BRANCH,
} from '@/lib/pos-catalog';
import { getGiftCardByCodeAsync, redeemGiftCardAsync } from '@/lib/storage';
import {
  cancelPosCardPaymentIntent,
  createPosCardPaymentIntent,
  createStripeTerminalConnectionToken,
  deleteStripeTerminalReader,
  getPosCardPaymentIntentStatus,
  hasRealStripeSecretKey,
  isDemoCheckoutAllowed,
  listStripeTerminalReaders,
  registerStripeTerminalReader,
  verifySucceededPosCardPaymentIntent,
} from '@/lib/stripe';
import type {
  AdminClientProfile,
  AdminStaffSafe,
  PosOrderLineItem,
  PosOrderRecord,
  PosOrderStatus,
  PosPaymentRecord,
  PosTenderInput,
  PosTenderMethod,
} from '@/types/admin';
import type { BranchId } from '@/types/booking';

export { POS_RETAIL_PRODUCTS, POS_TAX_POLICIES_BY_BRANCH };

export function isTapToPayEnabled(): boolean {
  const raw = (process.env.ENABLE_TAP_TO_PAY || process.env.NEXT_PUBLIC_TAP_TO_PAY_ENABLED || '')
    .trim()
    .toLowerCase();
  return raw === 'true';
}

const LOCAL_POS_STORE_PATH = path.join(process.cwd(), 'data', 'pos_store.json');
const DEFAULT_FRANCHISE_ID = 'kheadspa-corp';
const VALID_TENDER_METHODS: ReadonlySet<string> = new Set([
  'card_terminal',
  'card_tap_to_pay',
  'card_on_file',
  'external_pos',
  'cash',
  'giftcard',
]);

interface LocalPosStore {
  orders: PosOrderRecord[];
  payments: PosPaymentRecord[];
}

function readLocalPosStore(): LocalPosStore {
  try {
    if (fs.existsSync(LOCAL_POS_STORE_PATH)) {
      const raw = fs.readFileSync(LOCAL_POS_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalPosStore>;
      return {
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
      };
    }
  } catch {
    // ignore corrupt local cache in test/dev
  }
  return { orders: [], payments: [] };
}

function writeLocalPosStore(store: LocalPosStore): void {
  const dir = path.dirname(LOCAL_POS_STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(LOCAL_POS_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

/**
 * Reset local JSON POS store during automated tests.
 */
export function resetLocalPosStoreForTests(): void {
  if (fs.existsSync(LOCAL_POS_STORE_PATH)) {
    fs.rmSync(LOCAL_POS_STORE_PATH, { force: true });
  }
}

function generatePosOrderNumber(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[bytes[i] % chars.length];
  }
  const prefix = getAppEnv() === 'production' ? 'KHS-POS' : 'TEST-POS';
  return `${prefix}-${suffix}`;
}

function branchIdToGiftLocation(branchId: BranchId): 'Manhattan' | 'Norwood' | 'Fort Lee' {
  if (branchId === 'norwood') return 'Norwood';
  if (branchId === 'fort-lee') return 'Fort Lee';
  return 'Manhattan';
}

function makePosError(
  message: string,
  code: string,
  status: number = 400
): Error & { code: string; status: number } {
  const err = new Error(message) as Error & { code: string; status: number };
  err.code = code;
  err.status = status;
  return err;
}

/**
 * Compute integer-cent POS totals with NY/NJ split service & retail taxes and discount limits.
 */
export function calculatePosOrderTotals(params: {
  branchId: BranchId;
  items: PosOrderLineItem[];
  discountPct?: number;
  tipCents?: number;
  maxAllowedDiscountPct?: number;
}): {
  serviceSubtotalCents: number;
  retailSubtotalCents: number;
  subtotalCents: number;
  discountPct: number;
  discountCents: number;
  taxRateServiceBps: number;
  taxRateRetailBps: number;
  serviceTaxCents: number;
  retailTaxCents: number;
  taxCents: number;
  tipCents: number;
  totalCents: number;
} {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw makePosError('최소 1개 이상의 시술 또는 리테일 상품을 추가해 주세요.', 'EMPTY_POS_ITEMS', 400);
  }

  let serviceSubtotalCents = 0;
  let taxableServiceCents = 0;
  let retailSubtotalCents = 0;
  let taxableRetailCents = 0;

  for (const item of params.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      throw makePosError('수량은 1~100 사이의 정수여야 합니다.', 'INVALID_QUANTITY', 400);
    }
    if (!Number.isInteger(item.unitPriceCents) || item.unitPriceCents < 0) {
      throw makePosError('단가는 0 이상의 정수 센트여야 합니다.', 'INVALID_PRICE_CENTS', 400);
    }
    const expectedLineTotal = item.unitPriceCents * item.quantity;
    if (item.lineTotalCents !== expectedLineTotal) {
      throw makePosError('항목 합계(센트)가 단가 × 수량과 일치하지 않습니다.', 'LINE_TOTAL_MISMATCH', 400);
    }
    if (item.kind === 'retail') {
      retailSubtotalCents += item.lineTotalCents;
      if (item.taxable) taxableRetailCents += item.lineTotalCents;
    } else {
      serviceSubtotalCents += item.lineTotalCents;
      if (item.taxable) taxableServiceCents += item.lineTotalCents;
    }
  }

  const subtotalCents = serviceSubtotalCents + retailSubtotalCents;
  const discountPct = params.discountPct === undefined ? 0 : Number(params.discountPct);
  if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 100) {
    throw makePosError('할인율은 0% ~ 100% 범위여야 합니다.', 'INVALID_DISCOUNT_PCT', 400);
  }
  const maxAllowed = params.maxAllowedDiscountPct ?? 100;
  if (discountPct > maxAllowed) {
    throw makePosError(
      `현재 작업자의 최대 할인 허용 한도(${maxAllowed}%)를 초과했습니다. (요청: ${discountPct}%)`,
      'DISCOUNT_LIMIT_EXCEEDED',
      403
    );
  }

  const tipCents = params.tipCents === undefined ? 0 : Number(params.tipCents);
  if (!Number.isInteger(tipCents) || tipCents < 0 || tipCents > 500000) {
    throw makePosError('팁 금액은 0 이상의 정수 센트여야 합니다.', 'INVALID_TIP_CENTS', 400);
  }

  const discountCents = Math.round((subtotalCents * discountPct) / 100);
  const serviceDiscountCents =
    subtotalCents > 0 ? Math.round((discountCents * serviceSubtotalCents) / subtotalCents) : 0;
  const retailDiscountCents = Math.max(0, discountCents - serviceDiscountCents);

  const taxableServiceAfterDiscount = Math.max(0, taxableServiceCents - serviceDiscountCents);
  const taxableRetailAfterDiscount = Math.max(0, taxableRetailCents - retailDiscountCents);

  const policy = POS_TAX_POLICIES_BY_BRANCH[params.branchId];
  const serviceTaxCents = Math.round(
    (taxableServiceAfterDiscount * policy.taxRateServiceBps) / 10000
  );
  const retailTaxCents = Math.round(
    (taxableRetailAfterDiscount * policy.taxRateRetailBps) / 10000
  );
  const taxCents = serviceTaxCents + retailTaxCents;
  const totalCents = Math.max(0, subtotalCents - discountCents + taxCents + tipCents);

  return {
    serviceSubtotalCents,
    retailSubtotalCents,
    subtotalCents,
    discountPct,
    discountCents,
    taxRateServiceBps: policy.taxRateServiceBps,
    taxRateRetailBps: policy.taxRateRetailBps,
    serviceTaxCents,
    retailTaxCents,
    taxCents,
    tipCents,
    totalCents,
  };
}

async function loadPosOrderById(orderId: string): Promise<PosOrderRecord | null> {
  const env = getAppEnv();
  if (isFirebaseConfigured() && db) {
    const snap = await db.collection('pos_orders').doc(orderId).get();
    if (!snap.exists) return null;
    const rec = snap.data() as PosOrderRecord;
    return rec.env === env ? rec : null;
  }
  const store = readLocalPosStore();
  return store.orders.find((o) => o.id === orderId && o.env === env) || null;
}

async function savePosOrder(order: PosOrderRecord, newPayments?: PosPaymentRecord[]): Promise<void> {
  if (isFirebaseConfigured() && db) {
    const writes: Promise<unknown>[] = [db.collection('pos_orders').doc(order.id).set(order)];
    if (newPayments && newPayments.length > 0) {
      for (const p of newPayments) {
        writes.push(db.collection('pos_payments').doc(p.id).set(p));
      }
    }
    await Promise.all(writes);
    return;
  }
  const store = readLocalPosStore();
  const exists = store.orders.some((o) => o.id === order.id);
  store.orders = exists
    ? store.orders.map((o) => (o.id === order.id ? order : o))
    : [order, ...store.orders];
  if (newPayments && newPayments.length > 0) {
    store.payments.push(...newPayments);
  }
  writeLocalPosStore(store);
}

/**
 * List POS orders scoped to the caller's role & location + return catalog/tax policies.
 */
export async function handleAdminListPosOrders(params: {
  getHeader: (name: string) => string | undefined;
  locationId?: string | null;
  status?: string | null;
}): Promise<AdminHandlerResult> {
  try {
    const rawLoc = (params.locationId || '').trim();
    if (rawLoc && rawLoc !== 'all' && !isValidBranchId(rawLoc)) {
      return { status: 400, body: { error: `유효하지 않은 지점 ID(${rawLoc})입니다.` } };
    }
    const requestedLocation = rawLoc && rawLoc !== 'all' ? (rawLoc as BranchId) : null;

    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requiredLocationId: requestedLocation,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'POS 조회 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const ctx = auth.context;
    const env = getAppEnv();
    const filterStatus = (params.status || '').trim().toUpperCase();

    let allOrders: PosOrderRecord[] = [];
    if (isFirebaseConfigured() && db) {
      // PITFALL-003: Single-field .where('env', '==', env) only + in-memory sort/filter.
      const snap = await db.collection('pos_orders').where('env', '==', env).get();
      allOrders = snap.docs
        .map((d) => d.data() as PosOrderRecord)
        .filter((o) => o.env === env);
    } else {
      allOrders = readLocalPosStore().orders.filter((o) => o.env === env);
    }

    const scopedOrders = allOrders
      .filter((order) => {
        if (!assertLocationScope(ctx, order.locationId, order.franchiseId)) return false;
        if (requestedLocation && order.locationId !== requestedLocation) return false;
        if (filterStatus && filterStatus !== 'ALL' && order.status !== filterStatus) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      status: 200,
      body: {
        orders: scopedOrders,
        retailProducts: POS_RETAIL_PRODUCTS.filter((p) => p.isActive),
        taxPolicies: POS_TAX_POLICIES_BY_BRANCH,
        terminalCapabilities: {
          stripeConfigured: hasRealStripeSecretKey(),
          demoCheckoutAllowed: isDemoCheckoutAllowed(),
          supportsServerDrivenReaders: true,
          supportsTapToPayBackend: isTapToPayEnabled(),
        },
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, 'POS 주문 목록 조회 중 오류가 발생했습니다.') },
    };
  }
}

/**
 * Create a POS ticket from a booking, direct services, and/or retail items with NY/NJ split tax.
 */
export async function handleAdminCreatePosOrder(params: {
  getHeader: (name: string) => string | undefined;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const rawLoc = params.body.locationId ?? params.body.branchId;
    const requestedLoc = isValidBranchId(rawLoc) ? rawLoc : null;
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requiredLocationId: requestedLoc,
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'POS 주문 생성 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const ctx = auth.context;
    const locationId: BranchId = requestedLoc || ctx.assignedLocationId || 'manhattan';
    if (!assertLocationScope(ctx, locationId, ctx.franchiseId)) {
      return {
        status: 403,
        body: {
          error: `'${locationId}' 지점 POS 주문을 생성할 권한이 없습니다.`,
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    let operatorStaff: AdminStaffSafe | undefined = ctx.staffProfile;
    if (typeof params.body.actedByPin === 'string' && params.body.actedByPin.trim().length > 0) {
      const pinCheck = await handleAdminPinVerify({
        getHeader: params.getHeader,
        body: { pin: params.body.actedByPin.trim(), locationId },
      });
      if (pinCheck.status !== 200) {
        return {
          status: pinCheck.status,
          retryAfterSec: pinCheck.retryAfterSec,
          body: pinCheck.body,
        };
      }
      operatorStaff = pinCheck.body.actedByStaff as AdminStaffSafe;
    }

    const items: PosOrderLineItem[] = [];
    let customerDisplayLabel =
      typeof params.body.customerLabel === 'string' && params.body.customerLabel.trim()
        ? params.body.customerLabel.trim().slice(0, 80)
        : 'Walk-in Guest';
    let resolvedBookingId: string | undefined;

    if (typeof params.body.bookingId === 'string' && params.body.bookingId.trim()) {
      const bookingId = params.body.bookingId.trim();
      const booking = await getBookingById(bookingId);
      if (!booking) {
        return { status: 404, body: { error: '연결할 예약을 찾을 수 없습니다.' } };
      }
      if (booking.branchId !== locationId) {
        return {
          status: 403,
          body: {
            error: `예약 지점(${booking.branchId})과 POS 주문 지점(${locationId})이 일치하지 않습니다.`,
            code: 'FORBIDDEN_LOCATION',
          },
        };
      }
      resolvedBookingId = booking.id;
      customerDisplayLabel = ctx.canReadClientPii
        ? booking.customerName
        : maskName(booking.customerName);

      booking.items.forEach((bkItem, idx) => {
        items.push({
          id: `li_bk_${idx}_${bkItem.serviceId}`,
          kind: bkItem.isAddon ? 'addon' : 'service',
          refId: bkItem.serviceId,
          nameEn: bkItem.nameEn,
          nameKo: bkItem.nameKo,
          quantity: 1,
          unitPriceCents: bkItem.priceCents,
          lineTotalCents: bkItem.priceCents,
          taxable: true,
        });
      });

      if (booking.blowoutPriceCents > 0) {
        items.push({
          id: 'li_bk_blowout',
          kind: 'addon',
          refId: `blowout-${booking.blowoutAddonOption || 'addon'}`,
          nameEn: 'Blowout Add-On',
          nameKo: '블로우아웃 애드온',
          quantity: 1,
          unitPriceCents: booking.blowoutPriceCents,
          lineTotalCents: booking.blowoutPriceCents,
          taxable: true,
        });
      }
    }

    const serviceIds = Array.isArray(params.body.serviceIds)
      ? params.body.serviceIds.map(String).filter(Boolean)
      : [];
    for (const svcId of serviceIds) {
      const svc = BOOKING_SERVICES.find(
        (s) => s.id === svcId && s.branchIds.includes(locationId)
      );
      const unitPriceCents = svc?.priceCentsByBranch[locationId];
      if (!svc || typeof unitPriceCents !== 'number') {
        return {
          status: 400,
          body: { error: `선택 지점(${locationId})에서 제공하지 않는 시술(${svcId})입니다.` },
        };
      }
      items.push({
        id: `li_svc_${crypto.randomUUID().slice(0, 8)}`,
        kind: svc.isAddon ? 'addon' : 'service',
        refId: svc.id,
        nameEn: svc.nameEn,
        nameKo: svc.nameKo,
        quantity: 1,
        unitPriceCents,
        lineTotalCents: unitPriceCents,
        taxable: true,
      });
    }

    const retailItems = Array.isArray(params.body.retailItems) ? params.body.retailItems : [];
    for (const entry of retailItems) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as { productId?: unknown; quantity?: unknown };
      const productId = String(obj.productId || '').trim();
      const quantity = obj.quantity === undefined ? 1 : Number(obj.quantity);
      const product = POS_RETAIL_PRODUCTS.find((p) => p.id === productId && p.isActive);
      if (!product) {
        return { status: 400, body: { error: `존재하지 않는 리테일 상품(${productId})입니다.` } };
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        return { status: 400, body: { error: '리테일 상품 수량은 1~50 범위의 정수여야 합니다.' } };
      }
      items.push({
        id: `li_ret_${crypto.randomUUID().slice(0, 8)}`,
        kind: 'retail',
        refId: product.id,
        nameEn: product.nameEn,
        nameKo: product.nameKo,
        quantity,
        unitPriceCents: product.priceCents,
        lineTotalCents: product.priceCents * quantity,
        taxable: product.taxable,
      });
    }

    const clientId =
      typeof params.body.clientId === 'string' && params.body.clientId.trim()
        ? params.body.clientId.trim()
        : undefined;
    if (clientId && !resolvedBookingId) {
      const env = getAppEnv();
      let cli: AdminClientProfile | null = null;
      if (isFirebaseConfigured() && db) {
        const snap = await db.collection('clients').doc(clientId).get();
        cli = snap.exists ? (snap.data() as AdminClientProfile) : null;
      } else {
        try {
          const crmPath = path.join(process.cwd(), 'data', 'crm_store.json');
          if (fs.existsSync(crmPath)) {
            const parsedCrm = JSON.parse(fs.readFileSync(crmPath, 'utf8')) as {
              clients?: AdminClientProfile[];
            };
            cli = parsedCrm.clients?.find((c) => c.id === clientId) || null;
          }
        } catch {
          cli = null;
        }
      }
      if (cli && cli.env === env) {
        customerDisplayLabel = cli.maskedLabel;
      }
    }

    const maxDiscountPct = operatorStaff?.maxDiscountPct ?? 100;
    const discountPct =
      params.body.discountPct !== undefined ? Number(params.body.discountPct) : 0;
    const tipCents = params.body.tipCents !== undefined ? Number(params.body.tipCents) : 0;

    const totals = calculatePosOrderTotals({
      branchId: locationId,
      items,
      discountPct,
      tipCents,
      maxAllowedDiscountPct: maxDiscountPct,
    });

    const nowIso = new Date().toISOString();
    const order: PosOrderRecord = {
      id: `ord_${crypto.randomUUID()}`,
      orderNumber: generatePosOrderNumber(),
      env: getAppEnv(),
      franchiseId: ctx.franchiseId || DEFAULT_FRANCHISE_ID,
      locationId,
      ...(resolvedBookingId ? { bookingId: resolvedBookingId } : {}),
      ...(clientId ? { clientId } : {}),
      customerDisplayLabel,
      ...(typeof params.body.technicianStaffId === 'string' && params.body.technicianStaffId.trim()
        ? { technicianStaffId: params.body.technicianStaffId.trim() }
        : {}),
      ...(typeof params.body.technicianName === 'string' && params.body.technicianName.trim()
        ? { technicianName: params.body.technicianName.trim() }
        : {}),
      actedByStaffId: operatorStaff?.id || ctx.uid,
      actedByStaffName: operatorStaff?.displayName || ctx.displayName,
      items,
      serviceSubtotalCents: totals.serviceSubtotalCents,
      retailSubtotalCents: totals.retailSubtotalCents,
      subtotalCents: totals.subtotalCents,
      discountPct: totals.discountPct,
      discountCents: totals.discountCents,
      ...(typeof params.body.discountReason === 'string' && params.body.discountReason.trim()
        ? { discountReason: params.body.discountReason.trim().slice(0, 200) }
        : {}),
      taxRateServiceBps: totals.taxRateServiceBps,
      taxRateRetailBps: totals.taxRateRetailBps,
      serviceTaxCents: totals.serviceTaxCents,
      retailTaxCents: totals.retailTaxCents,
      taxCents: totals.taxCents,
      tipCents: totals.tipCents,
      ...(typeof params.body.tipRecipientStaffId === 'string' &&
      params.body.tipRecipientStaffId.trim()
        ? { tipRecipientStaffId: params.body.tipRecipientStaffId.trim() }
        : {}),
      ...(typeof params.body.tipRecipientName === 'string' && params.body.tipRecipientName.trim()
        ? { tipRecipientName: params.body.tipRecipientName.trim() }
        : {}),
      totalCents: totals.totalCents,
      status: 'OPEN' as PosOrderStatus,
      tenders: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await savePosOrder(order);
    return {
      status: 201,
      body: { ok: true, order },
    };
  } catch (err: unknown) {
    const typed = err as Error & { code?: string; status?: number };
    return {
      status: typed.status || 400,
      body: {
        error: getErrorMessage(err, 'POS 주문 생성 중 오류가 발생했습니다.'),
        ...(typed.code ? { code: typed.code } : {}),
      },
    };
  }
}

/**
 * Settle an OPEN POS order with split tenders (Wi-Fi reader, Tap to Pay, Card on File, Cash, Gift Card).
 */
export async function handleAdminCheckoutPosOrder(params: {
  getHeader: (name: string) => string | undefined;
  orderId: string;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'POS 결제 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const orderId = (params.orderId || '').trim();
    if (!orderId) {
      return { status: 400, body: { error: '주문 ID가 필요합니다.' } };
    }

    const existing = await loadPosOrderById(orderId);
    if (!existing) {
      return { status: 404, body: { error: 'POS 주문을 찾을 수 없습니다.' } };
    }

    const ctx = auth.context;
    if (!assertLocationScope(ctx, existing.locationId, existing.franchiseId)) {
      return {
        status: 403,
        body: {
          error: '타 지점 POS 주문을 결제할 권한이 없습니다.',
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    if (existing.status !== 'OPEN') {
      return {
        status: 409,
        body: {
          error: `이미 처리된 주문입니다. (현재 상태: ${existing.status})`,
          code: 'ORDER_ALREADY_PAID',
        },
      };
    }

    let operatorStaff: AdminStaffSafe | undefined = ctx.staffProfile;
    if (typeof params.body.actedByPin === 'string' && params.body.actedByPin.trim().length > 0) {
      const pinCheck = await handleAdminPinVerify({
        getHeader: params.getHeader,
        body: { pin: params.body.actedByPin.trim(), locationId: existing.locationId },
      });
      if (pinCheck.status !== 200) {
        return {
          status: pinCheck.status,
          retryAfterSec: pinCheck.retryAfterSec,
          body: pinCheck.body,
        };
      }
      operatorStaff = pinCheck.body.actedByStaff as AdminStaffSafe;
    }

    const nextDiscountPct =
      params.body.discountPct !== undefined ? Number(params.body.discountPct) : existing.discountPct;
    const nextTipCents =
      params.body.tipCents !== undefined ? Number(params.body.tipCents) : existing.tipCents;

    const recalculated = calculatePosOrderTotals({
      branchId: existing.locationId,
      items: existing.items,
      discountPct: nextDiscountPct,
      tipCents: nextTipCents,
      maxAllowedDiscountPct: operatorStaff?.maxDiscountPct ?? 100,
    });

    const rawTenders = Array.isArray(params.body.tenders) ? params.body.tenders : [];
    if (rawTenders.length === 0) {
      return { status: 400, body: { error: '최소 1개 이상의 결제 수단(tenders)을 입력해 주세요.' } };
    }

    const tenders: PosTenderInput[] = [];
    for (const item of rawTenders) {
      if (!item || typeof item !== 'object') {
        return { status: 400, body: { error: '유효하지 않은 결제 수단 형식입니다.' } };
      }
      const raw = item as Record<string, unknown>;
      const method = String(raw.method || '').trim() as PosTenderMethod;
      if (!VALID_TENDER_METHODS.has(method)) {
        return { status: 400, body: { error: `지원하지 않는 결제 수단(${method})입니다.` } };
      }
      if (method === 'card_tap_to_pay' && !isTapToPayEnabled()) {
        return {
          status: 403,
          body: {
            error:
              '모바일 Tap to Pay 기능은 현재 비활성화되어 있습니다. Wi-Fi 카드 단말기·저장 카드·현금·기프트카드를 이용해 주세요.',
            code: 'TAP_TO_PAY_DISABLED',
          },
        };
      }
      const amountCents = Number(raw.amountCents);
      if (!Number.isInteger(amountCents) || amountCents < 1) {
        return {
          status: 400,
          body: {
            error: '각 분할결제 금액은 $0.01 이상의 정수 센트여야 합니다.',
            code: 'INVALID_TENDER_AMOUNT',
          },
        };
      }
      tenders.push({
        method,
        amountCents,
        ...(typeof raw.giftCardCode === 'string' && raw.giftCardCode.trim()
          ? { giftCardCode: raw.giftCardCode.trim() }
          : {}),
        ...(typeof raw.stripePaymentIntentId === 'string' && raw.stripePaymentIntentId.trim()
          ? { stripePaymentIntentId: raw.stripePaymentIntentId.trim() }
          : {}),
        ...(typeof raw.terminalReaderId === 'string' && raw.terminalReaderId.trim()
          ? { terminalReaderId: raw.terminalReaderId.trim() }
          : {}),
        ...(typeof raw.cardBrand === 'string' && raw.cardBrand.trim()
          ? { cardBrand: raw.cardBrand.trim() }
          : {}),
        ...(typeof raw.cardLast4 === 'string' && raw.cardLast4.trim()
          ? { cardLast4: raw.cardLast4.trim() }
          : {}),
        ...(typeof raw.referenceNote === 'string' && raw.referenceNote.trim()
          ? { referenceNote: raw.referenceNote.trim().slice(0, 200) }
          : {}),
      });
    }

    const tenderSumCents = tenders.reduce((sum, t) => sum + t.amountCents, 0);
    if (tenderSumCents !== recalculated.totalCents) {
      return {
        status: 400,
        body: {
          error: `분할결제 합계($${(tenderSumCents / 100).toFixed(2)})가 주문 총액($${(recalculated.totalCents / 100).toFixed(2)})과 일치하지 않습니다.`,
          code: 'TENDER_TOTAL_MISMATCH',
        },
      };
    }

    // 1. Pre-validate ALL Gift Cards & Stripe card intents before mutating any state.
    const giftRequestedTotals = new Map<string, number>();
    const normalizedGiftByIndex = new Map<number, string>();

    for (let i = 0; i < tenders.length; i += 1) {
      const t = tenders[i];
      if (t.method === 'giftcard') {
        if (!t.giftCardCode) {
          return { status: 400, body: { error: '기프트카드 결제에는 카드 코드가 필요합니다.' } };
        }
        const normalizedCode = normalizeGiftCardCode(t.giftCardCode);
        const envMatch = validateCodeEnvironmentMatch(normalizedCode);
        if (!envMatch.allowed) {
          return {
            status: 400,
            body: {
              error: envMatch.reason || '현재 환경과 일치하지 않는 기프트카드입니다.',
              code: 'GIFT_CARD_ENV_MISMATCH',
            },
          };
        }
        normalizedGiftByIndex.set(i, normalizedCode);
        giftRequestedTotals.set(
          normalizedCode,
          (giftRequestedTotals.get(normalizedCode) || 0) + t.amountCents
        );
      }
    }

    for (const [code, reqCents] of giftRequestedTotals.entries()) {
      const { card } = await getGiftCardByCodeAsync(code);
      if (!card) {
        return { status: 404, body: { error: `기프트카드(${code})를 찾을 수 없습니다.` } };
      }
      if (card.status !== 'ACTIVE') {
        return {
          status: 400,
          body: { error: `사용할 수 없는 상태의 기프트카드입니다. (${card.status})` },
        };
      }
      const balanceCents = Math.round(card.currentBalance * 100);
      if (reqCents > balanceCents) {
        return {
          status: 400,
          body: {
            error: `기프트카드(${code}) 잔액($${(balanceCents / 100).toFixed(2)})이 결제 금액($${(reqCents / 100).toFixed(2)})보다 부족합니다.`,
            code: 'INSUFFICIENT_GIFT_CARD_BALANCE',
          },
        };
      }
    }

    const verifiedCardsByIndex = new Map<
      number,
      { paymentIntentId: string; cardBrand?: string; cardLast4?: string }
    >();

    for (let i = 0; i < tenders.length; i += 1) {
      const t = tenders[i];
      if (
        t.method === 'card_terminal' ||
        t.method === 'card_tap_to_pay' ||
        t.method === 'card_on_file'
      ) {
        if (!t.stripePaymentIntentId) {
          return {
            status: 400,
            body: { error: `${t.method} 결제에는 승인된 Stripe PaymentIntent ID가 필요합니다.` },
          };
        }
        try {
          const verified = await verifySucceededPosCardPaymentIntent({
            paymentIntentId: t.stripePaymentIntentId,
            expectedAmountCents: t.amountCents,
          });
          verifiedCardsByIndex.set(i, {
            paymentIntentId: verified.paymentIntentId,
            cardBrand: t.cardBrand || verified.cardBrand,
            cardLast4: t.cardLast4 || verified.cardLast4,
          });
        } catch (verifyErr: unknown) {
          return {
            status: 400,
            body: {
              error: getErrorMessage(verifyErr, '카드 결제 검증에 실패했습니다.'),
              code: 'CARD_PAYMENT_VERIFICATION_FAILED',
            },
          };
        }
      }
    }

    // 2. Execute Gift Card redemptions atomically via existing storage ledger.
    const operatorName = operatorStaff?.displayName || ctx.displayName;
    const operatorId = operatorStaff?.id || ctx.uid;
    const posLocationName = branchIdToGiftLocation(existing.locationId);

    for (let i = 0; i < tenders.length; i += 1) {
      const t = tenders[i];
      if (t.method === 'giftcard') {
        const normalizedCode = normalizedGiftByIndex.get(i)!;
        const redeemRes = await redeemGiftCardAsync({
          code: normalizedCode,
          redeemAmount: t.amountCents / 100,
          location: posLocationName,
          staffName: operatorName,
          staffNote: `POS Order ${existing.orderNumber}`,
        });
        if (!redeemRes.success) {
          return {
            status: 400,
            body: {
              error: redeemRes.message || '기프트카드 차감 처리에 실패했습니다.',
              code: 'GIFT_CARD_REDEEM_FAILED',
            },
          };
        }
      }
    }

    // 3. Persist payments & mark order PAID.
    const nowIso = new Date().toISOString();
    const payments: PosPaymentRecord[] = tenders.map((t, idx) => {
      const verifiedCard = verifiedCardsByIndex.get(idx);
      const normGift = normalizedGiftByIndex.get(idx);
      return {
        id: `pay_${crypto.randomUUID()}`,
        orderId: existing.id,
        env: existing.env,
        locationId: existing.locationId,
        method: t.method,
        amountCents: t.amountCents,
        ...(normGift ? { giftCardCode: normGift } : {}),
        ...(verifiedCard ? { stripePaymentIntentId: verifiedCard.paymentIntentId } : {}),
        ...(t.terminalReaderId ? { terminalReaderId: t.terminalReaderId } : {}),
        ...(verifiedCard?.cardBrand || t.cardBrand
          ? { cardBrand: verifiedCard?.cardBrand || t.cardBrand }
          : {}),
        ...(verifiedCard?.cardLast4 || t.cardLast4
          ? { cardLast4: verifiedCard?.cardLast4 || t.cardLast4 }
          : {}),
        ...(t.referenceNote ? { referenceNote: t.referenceNote } : {}),
        actedByStaffId: operatorId,
        actedByStaffName: operatorName,
        createdAt: nowIso,
      };
    });

    const firstTerminalPi = payments.find((p) => p.stripePaymentIntentId)?.stripePaymentIntentId;
    const updatedOrder: PosOrderRecord = {
      ...existing,
      discountPct: recalculated.discountPct,
      discountCents: recalculated.discountCents,
      serviceTaxCents: recalculated.serviceTaxCents,
      retailTaxCents: recalculated.retailTaxCents,
      taxCents: recalculated.taxCents,
      tipCents: recalculated.tipCents,
      ...(typeof params.body.tipRecipientStaffId === 'string' &&
      params.body.tipRecipientStaffId.trim()
        ? { tipRecipientStaffId: params.body.tipRecipientStaffId.trim() }
        : {}),
      ...(typeof params.body.tipRecipientName === 'string' && params.body.tipRecipientName.trim()
        ? { tipRecipientName: params.body.tipRecipientName.trim() }
        : {}),
      totalCents: recalculated.totalCents,
      status: 'PAID',
      tenders: payments,
      ...(firstTerminalPi ? { stripeTerminalPaymentIntentId: firstTerminalPi } : {}),
      actedByStaffId: operatorId,
      actedByStaffName: operatorName,
      paidAt: nowIso,
      updatedAt: nowIso,
    };

    await savePosOrder(updatedOrder, payments);

    if (updatedOrder.bookingId) {
      await updateBookingAdmin({
        bookingId: updatedOrder.bookingId,
        newStatus: 'COMPLETED',
      }).catch(() => undefined);
    }

    return {
      status: 200,
      body: {
        ok: true,
        order: updatedOrder,
        payments,
      },
    };
  } catch (err: unknown) {
    const typed = err as Error & { code?: string; status?: number };
    return {
      status: typed.status || 400,
      body: {
        error: getErrorMessage(err, 'POS 분할결제 처리 중 오류가 발생했습니다.'),
        ...(typed.code ? { code: typed.code } : {}),
      },
    };
  }
}

const BRANCH_TERMINAL_LOCATION_ENV_KEYS: Record<BranchId, string> = {
  manhattan: 'STRIPE_TERMINAL_LOCATION_MANHATTAN',
  'fort-lee': 'STRIPE_TERMINAL_LOCATION_FORT_LEE',
  norwood: 'STRIPE_TERMINAL_LOCATION_NORWOOD',
};

/**
 * Resolve configured Stripe Terminal Location ID (`tml_...`) for a studio branch.
 */
export function resolveStripeTerminalLocationId(
  branchId?: BranchId | null
): string | undefined {
  if (!branchId) return undefined;
  const envKey = BRANCH_TERMINAL_LOCATION_ENV_KEYS[branchId];
  const raw = envKey ? (process.env[envKey] || '').trim() : '';
  return raw.startsWith('tml_') ? raw : undefined;
}

/**
 * Issue Stripe Terminal ConnectionToken for native mobile Tap to Pay / Bluetooth readers.
 */
export async function handleAdminTerminalConnectionToken(params: {
  getHeader: (name: string) => string | undefined;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const rawLoc = params.body.locationId;
    const requestedLoc = isValidBranchId(rawLoc) ? rawLoc : null;
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requiredLocationId: requestedLoc,
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'Terminal 토큰 발급 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    if (!isTapToPayEnabled()) {
      return {
        status: 403,
        body: {
          error:
            '모바일 Tap to Pay 기능은 현재 비활성화되어 있습니다. Wi-Fi 카드 단말기를 이용해 주세요.',
          code: 'TAP_TO_PAY_DISABLED',
        },
      };
    }

    const explicitLocation =
      typeof params.body.stripeTerminalLocationId === 'string'
        ? params.body.stripeTerminalLocationId.trim()
        : '';
    if (explicitLocation && !explicitLocation.startsWith('tml_')) {
      return {
        status: 400,
        body: { error: '유효하지 않은 Stripe Terminal Location ID 형식입니다. (tml_... 필요)' },
      };
    }

    const effectiveBranch = requestedLoc || auth.context.assignedLocationId || null;
    const stripeTerminalLocation =
      explicitLocation || resolveStripeTerminalLocationId(effectiveBranch);

    const token = await createStripeTerminalConnectionToken({
      locationId: stripeTerminalLocation,
      demoMode: Boolean(params.body.demoMode),
    });

    return {
      status: 200,
      body: {
        ok: true,
        secret: token.secret,
        demoMode: token.demoMode,
        ...(stripeTerminalLocation ? { stripeTerminalLocationId: stripeTerminalLocation } : {}),
      },
    };
  } catch (err: unknown) {
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, 'Stripe Terminal ConnectionToken 발급에 실패했습니다.'),
      },
    };
  }
}

/**
 * List available Stripe Terminal Wi-Fi readers for the scoped branch.
 */
export async function handleAdminListTerminalReaders(params: {
  getHeader: (name: string) => string | undefined;
  locationId?: string | null;
}): Promise<AdminHandlerResult> {
  try {
    const rawLoc = (params.locationId || '').trim();
    if (rawLoc && rawLoc !== 'all' && !isValidBranchId(rawLoc)) {
      return { status: 400, body: { error: `유효하지 않은 지점 ID(${rawLoc})입니다.` } };
    }
    const requestedLoc = rawLoc && rawLoc !== 'all' ? (rawLoc as BranchId) : null;

    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requiredLocationId: requestedLoc,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'Terminal 단말기 목록 조회 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const ctx = auth.context;
    const scopedBranch =
      requestedLoc ||
      (ctx.globalRole === 'STAFF' && ctx.assignedLocationId ? ctx.assignedLocationId : undefined);
    const result = await listStripeTerminalReaders({ branchId: scopedBranch });
    const filteredReaders = result.readers.filter(
      (r) => !r.locationId || assertLocationScope(ctx, r.locationId)
    );

    return {
      status: 200,
      body: {
        readers: filteredReaders,
        demoMode: result.demoMode,
      },
    };
  } catch (err: unknown) {
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, 'Stripe Terminal 단말기 목록 조회에 실패했습니다.'),
      },
    };
  }
}

/**
 * Register a physical Stripe Terminal Wi-Fi reader (S700 / WisePOS E) directly from /admin.
 */
export async function handleAdminRegisterTerminalReader(params: {
  getHeader: (name: string) => string | undefined;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const rawLoc = params.body.locationId ?? params.body.branchId;
    if (rawLoc !== undefined && rawLoc !== null && String(rawLoc).trim() && !isValidBranchId(rawLoc)) {
      return { status: 400, body: { error: `유효하지 않은 지점 ID(${String(rawLoc)})입니다.` } };
    }
    const requestedLoc = isValidBranchId(rawLoc) ? rawLoc : null;

    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requiredLocationId: requestedLoc,
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'Terminal 단말기 등록 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const ctx = auth.context;
    const targetBranch: BranchId = requestedLoc || ctx.assignedLocationId || 'manhattan';
    if (!assertLocationScope(ctx, targetBranch, ctx.franchiseId)) {
      return {
        status: 403,
        body: {
          error: `'${targetBranch}' 지점 단말기를 등록할 권한이 없습니다.`,
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    const registrationCode =
      typeof params.body.registrationCode === 'string'
        ? params.body.registrationCode.trim()
        : '';
    if (!registrationCode) {
      return {
        status: 400,
        body: { error: '단말기 화면의 페어링 코드(registrationCode)를 입력해 주세요.' },
      };
    }

    const explicitLocation =
      typeof params.body.stripeTerminalLocationId === 'string'
        ? params.body.stripeTerminalLocationId.trim()
        : '';
    if (explicitLocation && !explicitLocation.startsWith('tml_')) {
      return {
        status: 400,
        body: { error: '유효하지 않은 Stripe Terminal Location ID 형식입니다. (tml_... 필요)' },
      };
    }

    const label = typeof params.body.label === 'string' ? params.body.label.trim() : undefined;
    const registered = await registerStripeTerminalReader({
      branchId: targetBranch,
      registrationCode,
      label,
      stripeTerminalLocationId:
        explicitLocation || resolveStripeTerminalLocationId(targetBranch),
    });

    return {
      status: 201,
      body: {
        ok: true,
        ...registered,
      },
    };
  } catch (err: unknown) {
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, 'Stripe Terminal 단말기 등록에 실패했습니다.'),
      },
    };
  }
}

/**
 * Unregister/delete a Stripe Terminal Wi-Fi reader from /admin.
 */
export async function handleAdminDeleteTerminalReader(params: {
  getHeader: (name: string) => string | undefined;
  readerId?: string | null;
  locationId?: string | null;
}): Promise<AdminHandlerResult> {
  try {
    const rawLoc = (params.locationId || '').trim();
    if (rawLoc && rawLoc !== 'all' && !isValidBranchId(rawLoc)) {
      return { status: 400, body: { error: `유효하지 않은 지점 ID(${rawLoc})입니다.` } };
    }
    const requestedLoc = rawLoc && rawLoc !== 'all' ? (rawLoc as BranchId) : null;

    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requiredLocationId: requestedLoc,
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'Terminal 단말기 삭제 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const readerId = (params.readerId || '').trim();
    if (!readerId) {
      return { status: 400, body: { error: '삭제할 readerId가 필요합니다.' } };
    }

    const deleted = await deleteStripeTerminalReader(readerId);
    return {
      status: 200,
      body: {
        ok: true,
        ...deleted,
      },
    };
  } catch (err: unknown) {
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, 'Stripe Terminal 단말기 삭제에 실패했습니다.'),
      },
    };
  }
}

/**
 * Create & optionally dispatch a POS Card PaymentIntent (Wi-Fi reader, Tap to Pay, or Card on File).
 */
export async function handleAdminCreateTerminalPaymentIntent(params: {
  getHeader: (name: string) => string | undefined;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'POS 카드 결제 인텐트 생성 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const orderId = typeof params.body.orderId === 'string' ? params.body.orderId.trim() : '';
    if (!orderId) {
      return { status: 400, body: { error: 'orderId가 필요합니다.' } };
    }

    const order = await loadPosOrderById(orderId);
    if (!order) {
      return { status: 404, body: { error: 'POS 주문을 찾을 수 없습니다.' } };
    }

    const ctx = auth.context;
    if (!assertLocationScope(ctx, order.locationId, order.franchiseId)) {
      return {
        status: 403,
        body: {
          error: '타 지점 POS 주문에 대해 카드 결제를 시작할 수 없습니다.',
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    if (order.status !== 'OPEN') {
      return {
        status: 409,
        body: {
          error: `이미 마감된 주문(${order.status})입니다.`,
          code: 'ORDER_ALREADY_PAID',
        },
      };
    }

    const rawMode = String(params.body.mode || 'card_terminal').trim();
    if (
      rawMode !== 'card_terminal' &&
      rawMode !== 'card_tap_to_pay' &&
      rawMode !== 'card_on_file'
    ) {
      return { status: 400, body: { error: `지원하지 않는 카드 결제 모드(${rawMode})입니다.` } };
    }

    if (rawMode === 'card_tap_to_pay' && !isTapToPayEnabled()) {
      return {
        status: 403,
        body: {
          error:
            '모바일 Tap to Pay 기능은 현재 비활성화되어 있습니다. Wi-Fi 카드 단말기를 이용해 주세요.',
          code: 'TAP_TO_PAY_DISABLED',
        },
      };
    }

    const amountCents = Number(params.body.amountCents ?? order.totalCents);
    if (!Number.isInteger(amountCents) || amountCents < 1) {
      return {
        status: 400,
        body: { error: '결제 금액(amountCents)은 1 이상의 정수 센트여야 합니다.' },
      };
    }

    const readerId =
      typeof params.body.readerId === 'string' && params.body.readerId.trim()
        ? params.body.readerId.trim()
        : undefined;

    if (
      rawMode === 'card_terminal' &&
      !Boolean(params.body.demoMode) &&
      hasRealStripeSecretKey() &&
      !readerId
    ) {
      return {
        status: 400,
        body: {
          error: '청구할 Stripe Wi-Fi 단말기(readerId)를 선택해 주세요.',
          code: 'READER_REQUIRED',
        },
      };
    }

    let stripeCustomerId: string | undefined;
    let stripePaymentMethodId: string | undefined;
    if (rawMode === 'card_on_file' && order.bookingId) {
      const linkedBooking = await getBookingById(order.bookingId);
      stripeCustomerId = linkedBooking?.stripeCustomerId;
      stripePaymentMethodId = linkedBooking?.stripePaymentMethodId;
    }

    const created = await createPosCardPaymentIntent({
      orderId: order.id,
      amountCents,
      mode: rawMode,
      readerId,
      stripeCustomerId,
      stripePaymentMethodId,
      metadata: {
        orderNumber: order.orderNumber,
        locationId: order.locationId,
      },
      demoMode: Boolean(params.body.demoMode),
    });

    return {
      status: 200,
      body: {
        ok: true,
        ...created,
      },
    };
  } catch (err: unknown) {
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, 'POS 카드 PaymentIntent 생성에 실패했습니다.'),
      },
    };
  }
}

/**
 * Retrieve live status of a POS Card PaymentIntent (for polling Wi-Fi terminal confirmation).
 */
export async function handleAdminGetTerminalPaymentIntentStatus(params: {
  getHeader: (name: string) => string | undefined;
  paymentIntentId?: string | null;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'POS 결제 상태 조회 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const piId = (params.paymentIntentId || '').trim();
    if (!piId) {
      return { status: 400, body: { error: 'paymentIntentId 쿼리 파라미터가 필요합니다.' } };
    }

    const info = await getPosCardPaymentIntentStatus(piId);
    return {
      status: 200,
      body: {
        ok: true,
        ...info,
      },
    };
  } catch (err: unknown) {
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, 'POS 카드 결제 상태 조회에 실패했습니다.'),
      },
    };
  }
}

/**
 * Cancel an in-progress POS Card PaymentIntent and release the Wi-Fi reader.
 */
export async function handleAdminCancelTerminalPaymentIntent(params: {
  getHeader: (name: string) => string | undefined;
  paymentIntentId?: string | null;
  readerId?: string | null;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'gift-cards',
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || 'POS 카드 결제 취소 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const piId = (params.paymentIntentId || '').trim();
    if (!piId) {
      return { status: 400, body: { error: '취소할 paymentIntentId가 필요합니다.' } };
    }

    const readerId = (params.readerId || '').trim() || undefined;
    const canceled = await cancelPosCardPaymentIntent({
      paymentIntentId: piId,
      readerId,
    });
    return {
      status: 200,
      body: {
        ok: true,
        ...canceled,
      },
    };
  } catch (err: unknown) {
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, 'POS 카드 결제 취소에 실패했습니다.'),
      },
    };
  }
}
