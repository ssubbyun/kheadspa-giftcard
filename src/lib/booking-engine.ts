import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { FieldValue, Transaction } from 'firebase-admin/firestore';
import { db, isFirebaseConfigured } from './firebase';
import {
  getAppEnv,
  getErrorMessage,
  isTestEnvironment,
  isValidEmail,
  normalizeUsPhone,
} from './barcode';
import { ChannelDispatchResult, isCarrierSafeSmsUrl, sendSms } from './notifications';
import {
  BLOWOUT_ADDON_OPTIONS,
  BOOKING_POLICY_VERSION,
  BOOKING_SERVICES,
  BRANCHES,
  DEFAULT_TURNOVER_BUFFER_MIN,
  OPENING_PROMO_CONFIG,
  SLOT_INTERVAL_MIN,
  STUDIO_CONTACT_PHONE_DISPLAY,
  STUDIO_CONTACT_PHONE_E164,
  applyBookingPromoDiscount,
  buildDefaultOverrideLabels,
  buildWeeklyHoursLabels,
  computeUnionWeeklyHoursFromRooms,
  formatCentsUsd,
  formatMinutesLabel,
  getBranchDateOverride,
  getBranchHoursForDate,
  getBranchHoursNoticeForDate,
  getBranchRooms,
  getBranchRoomsForDate,
  getDayOfWeekFromDateKey,
  getEffectiveAddonPriceCents,
  getEffectiveBranchConfig,
  getNyCurrentMinutes,
  getNyTodayDateKey,
  getRequiredRoomsForServices,
  getRoomHoursForDate,
  getSameDayEarliestStartMin,
  getSameDayMinLeadMinutes,
  getSlotKeysForRange,
  getSlotPeriod,
  isForTwoServiceSelection,
  isForTwoSupportedAtBranch,
  isOpeningPromoActive,
  isValidBranchId,
  isValidDateKey,
} from './booking-catalog';
import {
  AvailabilitySlot,
  BookingAuthProvider,
  BookingItemSnapshot,
  BookingNotificationPrefs,
  BookingPaymentMethod,
  BookingPaymentStatus,
  BookingPromoSnapshot,
  BookingRecord,
  BookingStatus,
  BranchConfig,
  BranchDateOverride,
  BranchDateOverrideRecord,
  BranchId,
  BranchWeeklyScheduleRecord,
  BusinessHoursWindow,
  DynamicScheduleMap,
  IntakeAnswerRecord,
  RoomBlockRecord,
  ScheduleConflictItem,
  ScheduleOverrideMode,
} from '@/types/booking';
import { getAdminNotificationEmails } from './booking-config';

const LOCAL_STORE_PATH = path.join(process.cwd(), 'data', 'bookings_store.json');

interface LocalBookingStore {
  bookings: BookingRecord[];
  blocks: RoomBlockRecord[];
  otps: Record<string, { codeHash: string; expiresAtMs: number; attempts: number }>;
  dateOverrides: BranchDateOverrideRecord[];
  weeklySchedules: BranchWeeklyScheduleRecord[];
}

function readLocalStore(): LocalBookingStore {
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const raw = fs.readFileSync(LOCAL_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalBookingStore>;
      return {
        bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
        blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
        otps: parsed.otps && typeof parsed.otps === 'object' ? parsed.otps : {},
        dateOverrides: Array.isArray(parsed.dateOverrides) ? parsed.dateOverrides : [],
        weeklySchedules: Array.isArray(parsed.weeklySchedules) ? parsed.weeklySchedules : [],
      };
    }
  } catch {
    // ignore corrupt local cache in dev/test
  }
  return { bookings: [], blocks: [], otps: {}, dateOverrides: [], weeklySchedules: [] };
}

function writeLocalStore(store: LocalBookingStore): void {
  const dir = path.dirname(LOCAL_STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function getOtpSigningSecret(): string {
  return (
    process.env.DEMO_CHECKOUT_SECRET ||
    process.env.STAFF_PORTAL_PIN ||
    'kheadspa-booking-otp-secret-key'
  );
}

export function generateBookingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  const prefix = getAppEnv() === 'production' ? 'KHS-BK' : 'TEST-BK';
  return `${prefix}-${suffix}`;
}

export function calculateBookingPricing(params: {
  branchId: BranchId;
  serviceIds: string[];
  blowoutOption?: 'none' | 'short-medium' | 'long';
  nowMs?: number;
}): {
  items: BookingItemSnapshot[];
  durationMin: number;
  bufferMin: number;
  originalSubtotalCents: number;
  discountCents: number;
  promoApplied: BookingPromoSnapshot | null;
  subtotalCents: number;
  blowoutPriceCents: number;
} {
  const uniqueIds = Array.from(new Set(params.serviceIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('최소 1개 이상의 시술을 선택해 주세요.');
  }

  if (isForTwoServiceSelection(uniqueIds) && !isForTwoSupportedAtBranch(params.branchId)) {
    const branchLabel = BRANCHES[params.branchId]?.nameKo || params.branchId;
    const err = new Error(
      `${branchLabel} 지점은 단일 베드(1룸) 스튜디오로 2인(for Two) 시술을 제공하지 않습니다. 맨해튼 또는 포트리 지점을 이용해 주세요.`
    );
    (err as Error & { code?: string }).code = 'FOR_TWO_NOT_SUPPORTED_AT_BRANCH';
    throw err;
  }

  const resolvedServices = uniqueIds.map((id) => {
    const svc = BOOKING_SERVICES.find(
      (s) => s.id === id && s.branchIds.includes(params.branchId)
    );
    if (!svc) {
      throw new Error(`선택한 지점(${params.branchId})에서 제공하지 않는 서비스입니다: ${id}`);
    }
    return svc;
  });

  const mainServices = resolvedServices.filter((s) => !s.isAddon);
  const addonServices = resolvedServices.filter((s) => s.isAddon);

  if (mainServices.length !== 1) {
    throw new Error('메인 시술은 1개만 선택해 주세요.');
  }
  if (addonServices.length > 1) {
    throw new Error('애드온(Add-on)은 최대 1개까지 선택 가능합니다.');
  }

  const mainService = mainServices[0];
  const addonService = addonServices[0];
  if (addonService && !(mainService.addonIds || []).includes(addonService.id)) {
    throw new Error(
      `선택하신 시술(${mainService.nameEn})에 매칭되지 않는 애드온입니다: ${addonService.nameEn}`
    );
  }

  const promoActive = isOpeningPromoActive(params.nowMs);
  const items: BookingItemSnapshot[] = [];
  let durationMin = 0;
  let originalSubtotalCents = 0;
  let subtotalCents = 0;

  for (const svc of [mainService, ...(addonService ? [addonService] : [])]) {
    const basePriceCents = svc.isAddon
      ? getEffectiveAddonPriceCents(mainService, svc, params.branchId)
      : svc.priceCentsByBranch[params.branchId];
    if (typeof basePriceCents !== 'number') {
      throw new Error(`가격 정보가 없는 서비스입니다: ${svc.id}`);
    }
    const applyPromo = promoActive && (!svc.isAddon || OPENING_PROMO_CONFIG.appliesToAddons);
    const finalPriceCents = applyBookingPromoDiscount(basePriceCents, applyPromo);

    items.push({
      serviceId: svc.id,
      nameEn: svc.nameEn,
      nameKo: svc.nameKo,
      durationMin: svc.durationMin,
      originalPriceCents: basePriceCents,
      priceCents: finalPriceCents,
      isAddon: svc.isAddon,
    });
    durationMin += svc.durationMin;
    originalSubtotalCents += basePriceCents;
    subtotalCents += finalPriceCents;
  }

  const blowoutKey = params.blowoutOption || 'none';
  const blowout = BLOWOUT_ADDON_OPTIONS[blowoutKey] || BLOWOUT_ADDON_OPTIONS.none;
  durationMin += blowout.durationMin;
  originalSubtotalCents += blowout.priceCents;
  const discountedBlowoutCents = applyBookingPromoDiscount(
    blowout.priceCents,
    promoActive && OPENING_PROMO_CONFIG.appliesToAddons
  );
  subtotalCents += discountedBlowoutCents;

  const discountCents = Math.max(0, originalSubtotalCents - subtotalCents);
  const promoApplied: BookingPromoSnapshot | null =
    promoActive && discountCents > 0
      ? {
          id: OPENING_PROMO_CONFIG.id,
          labelEn: OPENING_PROMO_CONFIG.labelEn,
          labelKo: OPENING_PROMO_CONFIG.labelKo,
          percent: OPENING_PROMO_CONFIG.percent,
          endsAtDateKey: OPENING_PROMO_CONFIG.endsAtDateKey,
          discountCents,
        }
      : null;

  return {
    items,
    durationMin,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    originalSubtotalCents,
    discountCents,
    promoApplied,
    subtotalCents,
    blowoutPriceCents: discountedBlowoutCents,
  };
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function buildDynamicScheduleMap(
  dateOverrides: BranchDateOverrideRecord[],
  weeklySchedules: BranchWeeklyScheduleRecord[]
): DynamicScheduleMap {
  const map: DynamicScheduleMap = {};
  for (const ws of weeklySchedules) {
    if (!isValidBranchId(ws.branchId)) continue;
    map[ws.branchId] = {
      ...(map[ws.branchId] || {}),
      weeklyHours: ws.weeklyHours,
      ...(ws.roomWeeklyHours ? { roomWeeklyHours: ws.roomWeeklyHours } : {}),
      hoursLabelEn: ws.hoursLabelEn,
      hoursLabelKo: ws.hoursLabelKo,
    };
  }
  for (const ov of dateOverrides) {
    if (!isValidBranchId(ov.branchId) || !isValidDateKey(ov.dateKey)) continue;
    const entry = map[ov.branchId] || {};
    const overrides = entry.dateOverrides || {};
    if (ov.mode === 'inherit_weekly') {
      overrides[ov.dateKey] = null;
    } else {
      overrides[ov.dateKey] = {
        hours: ov.hours ?? null,
        ...(Array.isArray(ov.allowedRoomIds) ? { allowedRoomIds: ov.allowedRoomIds } : {}),
        labelEn: ov.labelEn,
        labelKo: ov.labelKo,
      };
    }
    entry.dateOverrides = overrides;
    map[ov.branchId] = entry;
  }
  return map;
}

function cloneRoomWeeklyHoursMap(
  src: Record<string, Record<number, BusinessHoursWindow | null>>
): Record<string, Record<number, BusinessHoursWindow | null>> {
  const out: Record<string, Record<number, BusinessHoursWindow | null>> = {};
  for (const [roomId, days] of Object.entries(src)) {
    const roomOut: Record<number, BusinessHoursWindow | null> = {};
    for (let dow = 0; dow <= 6; dow += 1) {
      const win = days?.[dow] ?? null;
      roomOut[dow] = win ? { openMin: win.openMin, closeMin: win.closeMin } : null;
    }
    out[roomId] = roomOut;
  }
  return out;
}

function cloneDynamicScheduleMap(source: DynamicScheduleMap): DynamicScheduleMap {
  const cloned: DynamicScheduleMap = {};
  for (const key of Object.keys(source) as BranchId[]) {
    const val = source[key];
    if (!val) continue;
    cloned[key] = {
      ...(val.weeklyHours ? { weeklyHours: { ...val.weeklyHours } } : {}),
      ...(val.roomWeeklyHours ? { roomWeeklyHours: cloneRoomWeeklyHoursMap(val.roomWeeklyHours) } : {}),
      ...(val.hoursLabelEn !== undefined ? { hoursLabelEn: val.hoursLabelEn } : {}),
      ...(val.hoursLabelKo !== undefined ? { hoursLabelKo: val.hoursLabelKo } : {}),
      ...(val.dateOverrides
        ? {
            dateOverrides: Object.fromEntries(
              Object.entries(val.dateOverrides).map(([dk, ov]) => [
                dk,
                ov
                  ? {
                      ...ov,
                      hours: ov.hours ? { ...ov.hours } : null,
                      ...(ov.allowedRoomIds ? { allowedRoomIds: [...ov.allowedRoomIds] } : {}),
                    }
                  : null,
              ])
            ),
          }
        : {}),
    };
  }
  return cloned;
}

function validateBusinessHoursWindow(raw: unknown): BusinessHoursWindow {
  if (!raw || typeof raw !== 'object') {
    throw new Error('영업시간(openMin, closeMin) 정보가 올바르지 않습니다.');
  }
  const obj = raw as { openMin?: unknown; closeMin?: unknown };
  const openMin = Number(obj.openMin);
  const closeMin = Number(obj.closeMin);
  if (
    !Number.isInteger(openMin) ||
    !Number.isInteger(closeMin) ||
    openMin < 0 ||
    closeMin > 1440 ||
    openMin >= closeMin
  ) {
    throw new Error('오픈 시간은 마감 시간보다 빨라야 하며 00:00~24:00 범위여야 합니다.');
  }
  if (openMin % SLOT_INTERVAL_MIN !== 0 || closeMin % SLOT_INTERVAL_MIN !== 0) {
    throw new Error(`영업시간은 ${SLOT_INTERVAL_MIN}분 단위로 설정해야 합니다.`);
  }
  if (closeMin - openMin < 60) {
    throw new Error('영업시간은 최소 60분 이상이어야 합니다.');
  }
  return { openMin, closeMin };
}

function findScheduleConflictsForBookings(
  bookings: BookingRecord[],
  candidateScheduleMap: DynamicScheduleMap
): ScheduleConflictItem[] {
  const conflicts: ScheduleConflictItem[] = [];
  for (const b of bookings) {
    if (b.status !== 'CONFIRMED' && b.status !== 'HOLD') continue;
    const branchHours = getBranchHoursForDate(b.branchId, b.dateKey, candidateScheduleMap);
    if (!branchHours) {
      conflicts.push({
        bookingId: b.id,
        bookingCode: b.bookingCode,
        branchId: b.branchId,
        dateKey: b.dateKey,
        roomId: b.roomId,
        roomName: b.roomName,
        startMin: b.startMin,
        durationMin: b.durationMin,
        customerName: b.customerName,
        status: b.status,
        reason: 'branch_closed',
      });
      continue;
    }
    const roomHours = getRoomHoursForDate(b.branchId, b.roomId, b.dateKey, candidateScheduleMap);
    if (!roomHours) {
      conflicts.push({
        bookingId: b.id,
        bookingCode: b.bookingCode,
        branchId: b.branchId,
        dateKey: b.dateKey,
        roomId: b.roomId,
        roomName: b.roomName,
        startMin: b.startMin,
        durationMin: b.durationMin,
        customerName: b.customerName,
        status: b.status,
        reason: 'room_closed',
      });
      continue;
    }
    if (b.startMin < roomHours.openMin || b.startMin + b.durationMin > roomHours.closeMin) {
      conflicts.push({
        bookingId: b.id,
        bookingCode: b.bookingCode,
        branchId: b.branchId,
        dateKey: b.dateKey,
        roomId: b.roomId,
        roomName: b.roomName,
        startMin: b.startMin,
        durationMin: b.durationMin,
        customerName: b.customerName,
        status: b.status,
        reason: 'outside_hours',
      });
    }
  }
  return conflicts.sort(
    (a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin
  );
}

function throwScheduleConflictError(conflicts: ScheduleConflictItem[]): never {
  const first = conflicts[0];
  const err = new Error(
    `기존 확정 예약 ${conflicts.length}건과 충돌하여 변경할 수 없습니다. (예: ${first.dateKey} ${formatMinutesLabel(first.startMin)} ${first.roomName} · ${first.bookingCode} / ${first.customerName}) 먼저 예약을 이동하거나 취소해 주세요.`
  );
  (err as Error & { code?: string; conflicts?: ScheduleConflictItem[] }).code =
    'SCHEDULE_BOOKING_CONFLICT';
  (err as Error & { code?: string; conflicts?: ScheduleConflictItem[] }).conflicts = conflicts;
  throw err;
}

export async function getDynamicScheduleConfig(branchId?: BranchId): Promise<{
  scheduleMap: DynamicScheduleMap;
  dateOverrides: BranchDateOverrideRecord[];
  weeklySchedules: BranchWeeklyScheduleRecord[];
}> {
  const env = getAppEnv();
  let dateOverrides: BranchDateOverrideRecord[] = [];
  let weeklySchedules: BranchWeeklyScheduleRecord[] = [];

  if (isFirebaseConfigured() && db) {
    // PITFALL-003: Single-field .where() only, filter & sort in memory (no composite index required)
    const [ovSnap, wsSnap] = await Promise.all([
      db.collection('booking_schedule_overrides').where('env', '==', env).get(),
      db.collection('booking_weekly_schedules').where('env', '==', env).get(),
    ]);
    dateOverrides = ovSnap.docs
      .map((d) => d.data() as BranchDateOverrideRecord)
      .filter((ov) => ov.env === env && (!branchId || ov.branchId === branchId));
    weeklySchedules = wsSnap.docs
      .map((d) => d.data() as BranchWeeklyScheduleRecord)
      .filter((ws) => ws.env === env && (!branchId || ws.branchId === branchId));
  } else {
    const store = readLocalStore();
    dateOverrides = store.dateOverrides.filter(
      (ov) => ov.env === env && (!branchId || ov.branchId === branchId)
    );
    weeklySchedules = store.weeklySchedules.filter(
      (ws) => ws.env === env && (!branchId || ws.branchId === branchId)
    );
  }

  dateOverrides.sort(
    (a, b) => a.dateKey.localeCompare(b.dateKey) || a.branchId.localeCompare(b.branchId)
  );
  weeklySchedules.sort((a, b) => a.branchId.localeCompare(b.branchId));

  return {
    scheduleMap: buildDynamicScheduleMap(dateOverrides, weeklySchedules),
    dateOverrides,
    weeklySchedules,
  };
}

async function fetchActiveEnvBookings(): Promise<BookingRecord[]> {
  const env = getAppEnv();
  if (isFirebaseConfigured() && db) {
    const snap = await db.collection('bookings').where('env', '==', env).get();
    return snap.docs
      .map((d) => d.data() as BookingRecord)
      .filter((b) => b.env === env && (b.status === 'CONFIRMED' || b.status === 'HOLD'));
  }
  const store = readLocalStore();
  return store.bookings.filter(
    (b) => b.env === env && (b.status === 'CONFIRMED' || b.status === 'HOLD')
  );
}

export async function upsertDateScheduleOverrides(params: {
  branchIds: BranchId[];
  dateKeys: string[];
  mode: ScheduleOverrideMode | 'reset';
  hours?: BusinessHoursWindow | null;
  allowedRoomIds?: string[];
  labelEn?: string;
  labelKo?: string;
  updatedBy?: string;
}): Promise<{
  saved: BranchDateOverrideRecord[];
  deletedIds: string[];
  scheduleMap: DynamicScheduleMap;
  dateOverrides: BranchDateOverrideRecord[];
  weeklySchedules: BranchWeeklyScheduleRecord[];
}> {
  const env = getAppEnv();
  const branchIds = Array.from(new Set(params.branchIds)).filter((id): id is BranchId =>
    isValidBranchId(id)
  );
  if (branchIds.length === 0) {
    throw new Error('유효한 지점을 1개 이상 선택해 주세요.');
  }

  const dateKeys = Array.from(new Set(params.dateKeys))
    .filter((dk): dk is string => isValidDateKey(dk))
    .sort();
  if (dateKeys.length === 0) {
    throw new Error('유효한 날짜(YYYY-MM-DD)를 1개 이상 입력해 주세요.');
  }
  if (dateKeys.length > 62) {
    throw new Error('한 번에 최대 62일(약 2개월)까지만 일괄 설정할 수 있습니다.');
  }

  if (
    params.mode !== 'open' &&
    params.mode !== 'closed' &&
    params.mode !== 'inherit_weekly' &&
    params.mode !== 'reset'
  ) {
    throw new Error('유효하지 않은 일정 설정 모드입니다.');
  }

  const validatedHours = params.mode === 'open' ? validateBusinessHoursWindow(params.hours) : null;
  const nowIso = new Date().toISOString();
  const updatedBy = (params.updatedBy || '').trim() || 'Staff';

  const currentConfig = await getDynamicScheduleConfig();
  const candidateMap = cloneDynamicScheduleMap(currentConfig.scheduleMap);
  const pendingWrites: BranchDateOverrideRecord[] = [];
  const pendingDeleteIds: string[] = [];

  for (const branchId of branchIds) {
    const branchRooms = getBranchRooms(branchId);
    const validRoomIds = new Set(branchRooms.map((r) => r.id));
    let normalizedRoomIds: string[] | undefined;

    if (params.mode === 'open' && Array.isArray(params.allowedRoomIds)) {
      const filtered = Array.from(
        new Set(params.allowedRoomIds.filter((rid) => validRoomIds.has(rid)))
      );
      if (filtered.length === 0) {
        if (branchIds.length === 1) {
          throw new Error('오픈할 룸을 최소 1개 이상 선택해 주세요.');
        }
      } else if (filtered.length < branchRooms.length) {
        normalizedRoomIds = filtered;
      }
    }

    if (!candidateMap[branchId]) {
      candidateMap[branchId] = {};
    }
    if (!candidateMap[branchId]!.dateOverrides) {
      candidateMap[branchId]!.dateOverrides = {};
    }

    for (const dateKey of dateKeys) {
      const docId = `${env}__${branchId}__${dateKey}`;
      if (params.mode === 'reset') {
        delete candidateMap[branchId]!.dateOverrides![dateKey];
        pendingDeleteIds.push(docId);
      } else if (params.mode === 'inherit_weekly') {
        candidateMap[branchId]!.dateOverrides![dateKey] = null;
        const effectiveBranch = getEffectiveBranchConfig(branchId, candidateMap);
        const dow = getDayOfWeekFromDateKey(dateKey);
        const weeklyWin = effectiveBranch.weeklyHours[dow] ?? null;
        pendingWrites.push({
          id: docId,
          env,
          branchId,
          dateKey,
          mode: 'inherit_weekly',
          hours: weeklyWin,
          labelEn: (params.labelEn || '').trim() || `Regular Schedule (${dateKey})`,
          labelKo: (params.labelKo || '').trim() || `정규 요일 운영 (${dateKey})`,
          updatedBy,
          updatedAt: nowIso,
        });
      } else {
        const autoLabels = buildDefaultOverrideLabels({
          mode: params.mode,
          branchId,
          dateKey,
          hours: validatedHours,
          allowedRoomIds: normalizedRoomIds,
        });
        const labelEn = (params.labelEn || '').trim() || autoLabels.labelEn;
        const labelKo = (params.labelKo || '').trim() || autoLabels.labelKo;

        candidateMap[branchId]!.dateOverrides![dateKey] = {
          hours: validatedHours,
          ...(normalizedRoomIds ? { allowedRoomIds: normalizedRoomIds } : {}),
          labelEn,
          labelKo,
        };
        pendingWrites.push({
          id: docId,
          env,
          branchId,
          dateKey,
          mode: params.mode,
          hours: validatedHours,
          ...(normalizedRoomIds ? { allowedRoomIds: normalizedRoomIds } : {}),
          labelEn,
          labelKo,
          updatedBy,
          updatedAt: nowIso,
        });
      }
    }
  }

  const targetBranchSet = new Set(branchIds);
  const targetDateSet = new Set(dateKeys);
  const activeBookings = await fetchActiveEnvBookings();
  const targetBookings = activeBookings.filter(
    (b) => targetBranchSet.has(b.branchId) && targetDateSet.has(b.dateKey)
  );
  const conflicts = findScheduleConflictsForBookings(targetBookings, candidateMap);
  if (conflicts.length > 0) {
    throwScheduleConflictError(conflicts);
  }

  if (isFirebaseConfigured() && db) {
    await Promise.all([
      ...pendingWrites.map((rec) =>
        db!.collection('booking_schedule_overrides').doc(rec.id).set(rec)
      ),
      ...pendingDeleteIds.map((docId) =>
        db!.collection('booking_schedule_overrides').doc(docId).delete()
      ),
    ]);
  } else {
    const store = readLocalStore();
    const touchedIds = new Set([...pendingWrites.map((w) => w.id), ...pendingDeleteIds]);
    store.dateOverrides = [
      ...store.dateOverrides.filter((ov) => !touchedIds.has(ov.id)),
      ...pendingWrites,
    ];
    writeLocalStore(store);
  }

  const updatedConfig = await getDynamicScheduleConfig();
  return {
    saved: pendingWrites,
    deletedIds: pendingDeleteIds,
    ...updatedConfig,
  };
}

export async function upsertWeeklySchedule(params: {
  branchId: BranchId;
  weeklyHours?: Record<number, BusinessHoursWindow | null>;
  roomWeeklyHours?: Record<string, Record<number, BusinessHoursWindow | null>>;
  hoursLabelEn?: string;
  hoursLabelKo?: string;
  updatedBy?: string;
}): Promise<{
  weeklySchedule: BranchWeeklyScheduleRecord;
  scheduleMap: DynamicScheduleMap;
  dateOverrides: BranchDateOverrideRecord[];
  weeklySchedules: BranchWeeklyScheduleRecord[];
}> {
  const env = getAppEnv();
  if (!isValidBranchId(params.branchId)) {
    throw new Error('유효하지 않은 지점입니다.');
  }
  const hasRoomWeekly = Boolean(
    params.roomWeeklyHours &&
      typeof params.roomWeeklyHours === 'object' &&
      Object.keys(params.roomWeeklyHours).length > 0
  );
  if (!hasRoomWeekly && (!params.weeklyHours || typeof params.weeklyHours !== 'object')) {
    throw new Error('요일별 영업시간(weeklyHours)이 필요합니다.');
  }

  let normalizedRoomWeekly:
    | Record<string, Record<number, BusinessHoursWindow | null>>
    | undefined;
  let normalizedWeekly: Record<number, BusinessHoursWindow | null> = {};

  if (hasRoomWeekly && params.roomWeeklyHours) {
    const branchRooms = getBranchRooms(params.branchId);
    normalizedRoomWeekly = {};
    for (const room of branchRooms) {
      const rawRoom = params.roomWeeklyHours[room.id];
      if (!rawRoom || typeof rawRoom !== 'object') {
        throw new Error(`${room.name}의 요일별 영업시간 설정이 필요합니다.`);
      }
      const roomDays: Record<number, BusinessHoursWindow | null> = {};
      for (let dow = 0; dow <= 6; dow += 1) {
        const rawDay = rawRoom[dow] ?? (rawRoom as Record<string, BusinessHoursWindow | null>)[String(dow)];
        roomDays[dow] = rawDay ? validateBusinessHoursWindow(rawDay) : null;
      }
      normalizedRoomWeekly[room.id] = roomDays;
    }
    normalizedWeekly = computeUnionWeeklyHoursFromRooms(params.branchId, normalizedRoomWeekly);
  } else if (params.weeklyHours) {
    for (let dow = 0; dow <= 6; dow += 1) {
      const rawDay = params.weeklyHours[dow];
      normalizedWeekly[dow] = rawDay ? validateBusinessHoursWindow(rawDay) : null;
    }
  }

  const autoLabels = buildWeeklyHoursLabels(
    normalizedWeekly,
    normalizedRoomWeekly,
    params.branchId
  );
  const hoursLabelEn = (params.hoursLabelEn || '').trim() || autoLabels.hoursLabelEn;
  const hoursLabelKo = (params.hoursLabelKo || '').trim() || autoLabels.hoursLabelKo;
  const nowIso = new Date().toISOString();
  const updatedBy = (params.updatedBy || '').trim() || 'Staff';

  const currentConfig = await getDynamicScheduleConfig(params.branchId);
  const candidateMap = cloneDynamicScheduleMap(currentConfig.scheduleMap);
  const nextBranchDyn = {
    ...(candidateMap[params.branchId] || {}),
    weeklyHours: normalizedWeekly,
    hoursLabelEn,
    hoursLabelKo,
  };
  if (normalizedRoomWeekly) {
    nextBranchDyn.roomWeeklyHours = normalizedRoomWeekly;
  } else {
    delete nextBranchDyn.roomWeeklyHours;
  }
  candidateMap[params.branchId] = nextBranchDyn;

  const todayKey = getNyTodayDateKey();
  const activeBookings = await fetchActiveEnvBookings();
  const futureBookings = activeBookings.filter(
    (b) => b.branchId === params.branchId && b.dateKey >= todayKey
  );
  const conflicts = findScheduleConflictsForBookings(futureBookings, candidateMap);
  if (conflicts.length > 0) {
    throwScheduleConflictError(conflicts);
  }

  const record: BranchWeeklyScheduleRecord = {
    id: `${env}__${params.branchId}`,
    env,
    branchId: params.branchId,
    weeklyHours: normalizedWeekly,
    ...(normalizedRoomWeekly ? { roomWeeklyHours: normalizedRoomWeekly } : {}),
    hoursLabelEn,
    hoursLabelKo,
    updatedBy,
    updatedAt: nowIso,
  };

  if (isFirebaseConfigured() && db) {
    await db.collection('booking_weekly_schedules').doc(record.id).set(record);
  } else {
    const store = readLocalStore();
    store.weeklySchedules = [
      ...store.weeklySchedules.filter((ws) => ws.id !== record.id),
      record,
    ];
    writeLocalStore(store);
  }

  const updatedConfig = await getDynamicScheduleConfig();
  return {
    weeklySchedule: record,
    ...updatedConfig,
  };
}

export async function resetWeeklySchedule(branchId: BranchId): Promise<{
  scheduleMap: DynamicScheduleMap;
  dateOverrides: BranchDateOverrideRecord[];
  weeklySchedules: BranchWeeklyScheduleRecord[];
}> {
  const env = getAppEnv();
  if (!isValidBranchId(branchId)) {
    throw new Error('유효하지 않은 지점입니다.');
  }

  const currentConfig = await getDynamicScheduleConfig(branchId);
  const candidateMap = cloneDynamicScheduleMap(currentConfig.scheduleMap);
  if (candidateMap[branchId]) {
    delete candidateMap[branchId]!.weeklyHours;
    delete candidateMap[branchId]!.roomWeeklyHours;
    delete candidateMap[branchId]!.hoursLabelEn;
    delete candidateMap[branchId]!.hoursLabelKo;
  }

  const todayKey = getNyTodayDateKey();
  const activeBookings = await fetchActiveEnvBookings();
  const futureBookings = activeBookings.filter(
    (b) => b.branchId === branchId && b.dateKey >= todayKey
  );
  const conflicts = findScheduleConflictsForBookings(futureBookings, candidateMap);
  if (conflicts.length > 0) {
    throwScheduleConflictError(conflicts);
  }

  const docId = `${env}__${branchId}`;
  if (isFirebaseConfigured() && db) {
    await db.collection('booking_weekly_schedules').doc(docId).delete();
  } else {
    const store = readLocalStore();
    store.weeklySchedules = store.weeklySchedules.filter((ws) => ws.id !== docId);
    writeLocalStore(store);
  }

  return getDynamicScheduleConfig();
}

async function fetchBookingsAndBlocksForDate(
  branchId: BranchId,
  dateKey: string
): Promise<{ bookings: BookingRecord[]; blocks: RoomBlockRecord[] }> {
  const env = getAppEnv();
  if (isFirebaseConfigured() && db) {
    // PITFALL-003: Single-field .where() only, filter in memory (no composite index required)
    const [bSnap, blkSnap] = await Promise.all([
      db.collection('bookings').where('dateKey', '==', dateKey).get(),
      db.collection('booking_room_blocks').where('dateKey', '==', dateKey).get(),
    ]);
    const bookings = bSnap.docs
      .map((d) => d.data() as BookingRecord)
      .filter((b) => b.branchId === branchId && b.env === env);
    const blocks = blkSnap.docs
      .map((d) => d.data() as RoomBlockRecord)
      .filter((blk) => blk.branchId === branchId && blk.env === env);
    return { bookings, blocks };
  }

  const store = readLocalStore();
  return {
    bookings: store.bookings.filter(
      (b) => b.branchId === branchId && b.dateKey === dateKey && b.env === env
    ),
    blocks: store.blocks.filter(
      (blk) => blk.branchId === branchId && blk.dateKey === dateKey && blk.env === env
    ),
  };
}

export async function getAvailabilityForDate(params: {
  branchId: BranchId;
  dateKey: string;
  durationMin: number;
  bufferMin?: number;
  requiredRooms?: number;
  serviceIds?: string[];
  allowSameDay?: boolean;
  nowMs?: number;
}): Promise<{
  branchId: BranchId;
  dateKey: string;
  slots: AvailabilitySlot[];
  closed: boolean;
  sameDayBlocked: boolean;
  sameDayMinLeadMin: number | null;
  sameDayEarliestStartMin: number | null;
  requiredRooms: number;
  activeRoomsCount: number;
  dateOverride: BranchDateOverride | null;
  effectiveBranch: BranchConfig;
  scheduleMap: DynamicScheduleMap;
  contactPhoneDisplay: string;
  contactPhoneE164: string;
}> {
  const { branchId, dateKey } = params;
  if (!isValidBranchId(branchId)) {
    throw new Error('유효하지 않은 지점입니다.');
  }
  if (!isValidDateKey(dateKey)) {
    throw new Error('유효하지 않은 날짜 형식(YYYY-MM-DD)입니다.');
  }

  const { scheduleMap } = await getDynamicScheduleConfig(branchId);
  const branch = getEffectiveBranchConfig(branchId, scheduleMap);
  const allBranchRooms = getBranchRooms(branchId);
  const rooms = getBranchRoomsForDate(branchId, dateKey, scheduleMap);
  const dateOverride = getBranchDateOverride(branchId, dateKey, scheduleMap);
  const sameDayMinLeadMin = getSameDayMinLeadMinutes(branchId);
  if (
    Array.isArray(params.serviceIds) &&
    params.serviceIds.length > 0 &&
    isForTwoServiceSelection(params.serviceIds) &&
    !isForTwoSupportedAtBranch(branchId)
  ) {
    const err = new Error(
      `${branch.nameKo} 지점은 단일 베드(1룸) 스튜디오로 2인(for Two) 시술을 제공하지 않습니다. 맨해튼 또는 포트리 지점을 이용해 주세요.`
    );
    (err as Error & { code?: string }).code = 'FOR_TWO_NOT_SUPPORTED_AT_BRANCH';
    throw err;
  }
  const resolvedRequiredRooms =
    Array.isArray(params.serviceIds) && params.serviceIds.length > 0
      ? getRequiredRoomsForServices(branchId, params.serviceIds)
      : Math.max(1, Math.min(allBranchRooms.length || 1, Math.floor(Number(params.requiredRooms) || 1)));

  const hours = getBranchHoursForDate(branchId, dateKey, scheduleMap);
  if (!hours) {
    return {
      branchId,
      dateKey,
      slots: [],
      closed: true,
      sameDayBlocked: false,
      sameDayMinLeadMin,
      sameDayEarliestStartMin: null,
      requiredRooms: resolvedRequiredRooms,
      activeRoomsCount: 0,
      dateOverride,
      effectiveBranch: branch,
      scheduleMap,
      contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
      contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const todayKey = getNyTodayDateKey(nowMs);
  const currentNyMin = getNyCurrentMinutes(nowMs);
  const isToday = dateKey === todayKey;
  const isPastDate = dateKey < todayKey;
  const allowSameDay = Boolean(params.allowSameDay);
  const sameDayEarliestStartMin =
    isToday && !allowSameDay ? getSameDayEarliestStartMin(branchId, nowMs) : null;

  if (isToday && !allowSameDay && sameDayEarliestStartMin === null) {
    return {
      branchId,
      dateKey,
      slots: [],
      closed: false,
      sameDayBlocked: true,
      sameDayMinLeadMin: null,
      sameDayEarliestStartMin: null,
      requiredRooms: resolvedRequiredRooms,
      activeRoomsCount: rooms.length,
      dateOverride,
      effectiveBranch: branch,
      scheduleMap,
      contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
      contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
    };
  }

  const durationMin = Math.max(15, Math.min(360, Number(params.durationMin) || 60));
  const bufferMin = Number.isFinite(params.bufferMin)
    ? Math.max(0, Number(params.bufferMin))
    : DEFAULT_TURNOVER_BUFFER_MIN;

  const { bookings, blocks } = await fetchBookingsAndBlocksForDate(branchId, dateKey);
  const activeBookings = bookings.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'HOLD' || b.status === 'COMPLETED'
  );

  const slots: AvailabilitySlot[] = [];
  for (
    let startMin = hours.openMin;
    startMin + durationMin <= hours.closeMin;
    startMin += SLOT_INTERVAL_MIN
  ) {
    // For same-day online bookings on branches with lead-time rules (e.g. Manhattan 3h),
    // do not expose past slots or slots within the minimum lead-time window.
    if (isToday && !allowSameDay && sameDayEarliestStartMin !== null && startMin < sameDayEarliestStartMin) {
      continue;
    }

    const occupiedEndMin = startMin + durationMin + bufferMin;
    let availableRoomsCount = 0;

    const meetsSameDayTime =
      !isToday ||
      (allowSameDay
        ? startMin > currentNyMin + 15
        : sameDayEarliestStartMin !== null && startMin >= sameDayEarliestStartMin);

    if (!isPastDate && meetsSameDayTime) {
      for (const room of rooms) {
        const roomHours = getRoomHoursForDate(branchId, room.id, dateKey, scheduleMap);
        if (!roomHours || startMin < roomHours.openMin || startMin + durationMin > roomHours.closeMin) {
          continue;
        }
        const hasBookingConflict = activeBookings.some(
          (b) =>
            b.roomId === room.id &&
            rangesOverlap(startMin, occupiedEndMin, b.startMin, b.occupiedEndMin)
        );
        const hasBlockConflict = blocks.some(
          (blk) =>
            blk.roomId === room.id &&
            rangesOverlap(startMin, occupiedEndMin, blk.startMin, blk.endMin)
        );
        if (!hasBookingConflict && !hasBlockConflict) {
          availableRoomsCount += 1;
        }
      }
    }

    slots.push({
      startMin,
      label: formatMinutesLabel(startMin),
      period: getSlotPeriod(startMin),
      available: availableRoomsCount >= resolvedRequiredRooms,
      availableRoomsCount,
    });
  }

  return {
    branchId,
    dateKey,
    slots,
    closed: false,
    sameDayBlocked: false,
    sameDayMinLeadMin,
    sameDayEarliestStartMin,
    requiredRooms: resolvedRequiredRooms,
    activeRoomsCount: rooms.length,
    dateOverride,
    effectiveBranch: branch,
    scheduleMap,
    contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
    contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
  };
}

export async function createConfirmedBooking(params: {
  branchId: BranchId;
  dateKey: string;
  startMin: number;
  serviceIds: string[];
  blowoutOption?: 'none' | 'short-medium' | 'long';
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  emailVerified: boolean;
  authProvider?: BookingAuthProvider;
  authUid?: string;
  notificationPrefs?: BookingNotificationPrefs;
  intake: IntakeAnswerRecord;
  paymentMethod: BookingPaymentMethod;
  paymentStatus?: BookingPaymentStatus;
  stripePaymentIntentId?: string;
  stripeSetupIntentId?: string;
  stripeCustomerId?: string;
  stripePaymentMethodId?: string;
  giftCardCode?: string;
  giftCardAppliedCents?: number;
  totalChargedCents: number;
  idempotencyKey: string;
  policyAcceptedAtIso: string;
  notes?: string;
  allowSameDay?: boolean;
  nowMs?: number;
}): Promise<{
  booking: BookingRecord;
  companionBookings: BookingRecord[];
  deduplicated: boolean;
}> {
  const env = getAppEnv();
  const branch = BRANCHES[params.branchId];
  const nowMs = params.nowMs ?? Date.now();
  const todayKey = getNyTodayDateKey(nowMs);
  if (!params.allowSameDay && params.dateKey < todayKey) {
    const err = new Error('지난 날짜는 예약할 수 없습니다.');
    (err as Error & { code?: string }).code = 'PAST_DATE_BLOCKED';
    throw err;
  }

  const { scheduleMap } = await getDynamicScheduleConfig(params.branchId);
  const hours = getBranchHoursForDate(params.branchId, params.dateKey, scheduleMap);
  if (!hours) {
    const notice = getBranchHoursNoticeForDate(params.branchId, params.dateKey, scheduleMap);
    const err = new Error(`선택한 날짜는 ${branch.nameKo} 휴무일입니다. (${notice.labelKo})`);
    (err as Error & { code?: string }).code = 'BRANCH_CLOSED_DAY';
    throw err;
  }

  if (!params.allowSameDay && params.dateKey === todayKey) {
    const earliestStartMin = getSameDayEarliestStartMin(params.branchId, nowMs);
    if (earliestStartMin === null) {
      const err = new Error(
        `당일 예약은 온라인으로 진행할 수 없습니다. ${STUDIO_CONTACT_PHONE_DISPLAY}로 전화 또는 문자 문의해 주세요.`
      );
      (err as Error & { code?: string }).code = 'SAME_DAY_BOOKING_BLOCKED';
      throw err;
    }
    if (params.startMin < earliestStartMin) {
      const minLeadMin = getSameDayMinLeadMinutes(params.branchId) ?? 180;
      const minLeadHours = Math.round(minLeadMin / 60);
      const err = new Error(
        `${branch.nameKo} 당일 예약은 현재 시각(ET) 기준 최소 ${minLeadHours}시간 이후 시간대부터 가능합니다. 긴급 당일 문의는 ${STUDIO_CONTACT_PHONE_DISPLAY}로 전화 또는 문자 문의해 주세요.`
      );
      (err as Error & { code?: string }).code = 'SAME_DAY_LEAD_TIME_REQUIRED';
      throw err;
    }
  }

  const pricing = calculateBookingPricing({
    branchId: params.branchId,
    serviceIds: params.serviceIds,
    blowoutOption: params.blowoutOption,
    nowMs: params.nowMs,
  });

  if (params.startMin < hours.openMin || params.startMin + pricing.durationMin > hours.closeMin) {
    const err = new Error('지점 영업시간을 벗어난 시간입니다.');
    (err as Error & { code?: string }).code = 'OUTSIDE_BUSINESS_HOURS';
    throw err;
  }

  const isForTwo = isForTwoServiceSelection(params.serviceIds);
  const requiredRooms = getRequiredRoomsForServices(params.branchId, params.serviceIds);
  const occupiedEndMin = params.startMin + pricing.durationMin + pricing.bufferMin;
  const slotKeys = getSlotKeysForRange(params.startMin, occupiedEndMin);
  const rooms = getBranchRoomsForDate(params.branchId, params.dateKey, scheduleMap);
  const nowIso = new Date().toISOString();

  const buildPrimaryRecord = (
    roomId: string,
    roomName: string,
    id: string,
    bookingCode: string,
    companionBookingIds: string[]
  ): BookingRecord => ({
    id,
    bookingCode,
    env,
    branchId: params.branchId,
    roomId,
    roomName,
    dateKey: params.dateKey,
    startMin: params.startMin,
    durationMin: pricing.durationMin,
    bufferMin: pricing.bufferMin,
    occupiedEndMin,
    status: 'CONFIRMED',
    customerName: params.customerName.trim(),
    customerEmail: params.customerEmail.trim().toLowerCase(),
    customerPhone: normalizeUsPhone(params.customerPhone) || params.customerPhone.trim(),
    emailVerified: params.emailVerified,
    authProvider: params.authProvider,
    authUid: params.authUid,
    notificationPrefs: params.notificationPrefs,
    items: pricing.items,
    blowoutAddonOption: params.blowoutOption || 'none',
    blowoutPriceCents: pricing.blowoutPriceCents,
    originalSubtotalCents: pricing.originalSubtotalCents,
    discountCents: pricing.discountCents,
    promoApplied: pricing.promoApplied,
    subtotalCents: pricing.subtotalCents,
    giftCardCode: params.giftCardCode,
    giftCardAppliedCents: params.giftCardAppliedCents || 0,
    totalChargedCents: params.totalChargedCents,
    paymentMethod: params.paymentMethod,
    paymentStatus: params.paymentStatus,
    stripePaymentIntentId: params.stripePaymentIntentId,
    stripeSetupIntentId: params.stripeSetupIntentId,
    stripeCustomerId: params.stripeCustomerId,
    stripePaymentMethodId: params.stripePaymentMethodId,
    policyAcceptedAtIso: params.policyAcceptedAtIso,
    policyVersion: BOOKING_POLICY_VERSION,
    intake: params.intake,
    idempotencyKey: params.idempotencyKey,
    notes: params.notes,
    createdAt: nowIso,
    updatedAt: nowIso,
    bookingRole: 'primary',
    isForTwo,
    ...(companionBookingIds.length > 0 ? { companionBookingIds } : {}),
  });

  const buildCompanionRecord = (
    roomId: string,
    roomName: string,
    id: string,
    primaryId: string,
    primaryCode: string,
    companionIndex: number
  ): BookingRecord => ({
    id,
    bookingCode: `${primaryCode}-${companionIndex + 1}`,
    env,
    branchId: params.branchId,
    roomId,
    roomName,
    dateKey: params.dateKey,
    startMin: params.startMin,
    durationMin: pricing.durationMin,
    bufferMin: pricing.bufferMin,
    occupiedEndMin,
    status: 'CONFIRMED',
    customerName: params.customerName.trim(),
    customerEmail: params.customerEmail.trim().toLowerCase(),
    customerPhone: normalizeUsPhone(params.customerPhone) || params.customerPhone.trim(),
    emailVerified: params.emailVerified,
    authProvider: params.authProvider,
    authUid: params.authUid,
    notificationPrefs: params.notificationPrefs,
    items: pricing.items.map((item) => ({
      ...item,
      originalPriceCents: 0,
      priceCents: 0,
    })),
    blowoutAddonOption: params.blowoutOption || 'none',
    blowoutPriceCents: 0,
    originalSubtotalCents: 0,
    discountCents: 0,
    promoApplied: null,
    subtotalCents: 0,
    giftCardCode: undefined,
    giftCardAppliedCents: 0,
    totalChargedCents: 0,
    paymentMethod: params.paymentMethod,
    paymentStatus: params.paymentStatus,
    stripePaymentIntentId: undefined,
    stripeSetupIntentId: undefined,
    stripeCustomerId: undefined,
    stripePaymentMethodId: undefined,
    policyAcceptedAtIso: params.policyAcceptedAtIso,
    policyVersion: BOOKING_POLICY_VERSION,
    intake: params.intake,
    idempotencyKey: `${params.idempotencyKey}__companion_${companionIndex + 1}`,
    notes: params.notes
      ? `[Duo Companion Room $0 · Linked to ${primaryCode}] ${params.notes}`
      : `[Duo Companion Room $0 · Linked to ${primaryCode}]`,
    createdAt: nowIso,
    updatedAt: nowIso,
    bookingRole: 'companion',
    parentBookingId: primaryId,
    isForTwo: true,
  });

  if (isFirebaseConfigured() && db) {
    const idempRef = db.collection('booking_idempotency').doc(`${env}__${params.idempotencyKey}`);
    const blkSnap = await db
      .collection('booking_room_blocks')
      .where('dateKey', '==', params.dateKey)
      .get();
    const dayBlocks = blkSnap.docs
      .map((d) => d.data() as RoomBlockRecord)
      .filter((blk) => blk.branchId === params.branchId && blk.env === env);

    let assignedBooking: BookingRecord | null = null;
    let assignedCompanions: BookingRecord[] = [];
    let deduplicated = false;

    await db.runTransaction(async (t: Transaction) => {
      const idempDoc = await t.get(idempRef);
      if (idempDoc.exists) {
        const existingId = String(idempDoc.data()?.bookingId || '');
        if (existingId) {
          const existingSnap = await t.get(db!.collection('bookings').doc(existingId));
          if (existingSnap.exists) {
            const existingPrimary = existingSnap.data() as BookingRecord;
            const compIds = Array.isArray(existingPrimary.companionBookingIds)
              ? existingPrimary.companionBookingIds
              : [];
            const compSnaps = await Promise.all(
              compIds.map((cid) => t.get(db!.collection('bookings').doc(cid)))
            );
            assignedBooking = existingPrimary;
            assignedCompanions = compSnaps
              .filter((s) => s.exists)
              .map((s) => s.data() as BookingRecord);
            deduplicated = true;
            return;
          }
        }
      }

      const chosenRooms: {
        id: string;
        name: string;
        lockRefs: FirebaseFirestore.DocumentReference[];
      }[] = [];

      for (const room of rooms) {
        const roomHours = getRoomHoursForDate(params.branchId, room.id, params.dateKey, scheduleMap);
        if (!roomHours || params.startMin < roomHours.openMin || params.startMin + pricing.durationMin > roomHours.closeMin) {
          continue;
        }
        const hasBlock = dayBlocks.some(
          (blk) =>
            blk.roomId === room.id &&
            rangesOverlap(params.startMin, occupiedEndMin, blk.startMin, blk.endMin)
        );
        if (hasBlock) continue;

        const lockRefs = slotKeys.map((slotMin) =>
          db!
            .collection('booking_slot_locks')
            .doc(`${env}__${params.branchId}__${room.id}__${params.dateKey}__${slotMin}`)
        );
        const lockSnaps = await Promise.all(lockRefs.map((r) => t.get(r)));
        const anyOccupied = lockSnaps.some((s) => s.exists);
        if (!anyOccupied) {
          chosenRooms.push({ id: room.id, name: room.name, lockRefs });
          if (chosenRooms.length >= requiredRooms) {
            break;
          }
        }
      }

      if (chosenRooms.length < requiredRooms) {
        const err = new Error(
          requiredRooms > 1
            ? '2인 동시 시술을 위한 2개 방이 해당 시간에 모두 비어있지 않습니다. 다른 시간을 선택해 주세요.'
            : '선택하신 시간대의 모든 방이 방금 마감되었습니다. 다른 시간을 선택해 주세요.'
        );
        (err as Error & { code?: string }).code = 'SLOT_UNAVAILABLE';
        throw err;
      }

      const primaryId = `bk_${crypto.randomUUID()}`;
      const bookingCode = generateBookingCode();
      const companionRooms = chosenRooms.slice(1);
      const companionRecords: BookingRecord[] = companionRooms.map((cRoom, idx) =>
        buildCompanionRecord(
          cRoom.id,
          cRoom.name,
          `bk_${crypto.randomUUID()}`,
          primaryId,
          bookingCode,
          idx + 1
        )
      );
      const primaryRoom = chosenRooms[0];
      const primaryRecord = buildPrimaryRecord(
        primaryRoom.id,
        primaryRoom.name,
        primaryId,
        bookingCode,
        companionRecords.map((c) => c.id)
      );

      t.set(db!.collection('bookings').doc(primaryId), {
        ...primaryRecord,
        createdAtServer: FieldValue.serverTimestamp(),
      });
      for (const comp of companionRecords) {
        t.set(db!.collection('bookings').doc(comp.id), {
          ...comp,
          createdAtServer: FieldValue.serverTimestamp(),
        });
      }
      t.set(idempRef, {
        bookingId: primaryId,
        bookingCode,
        companionBookingIds: companionRecords.map((c) => c.id),
        env,
        createdAt: FieldValue.serverTimestamp(),
      });
      for (const lockRef of primaryRoom.lockRefs) {
        t.set(lockRef, {
          bookingId: primaryId,
          branchId: params.branchId,
          roomId: primaryRoom.id,
          dateKey: params.dateKey,
          env,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      companionRooms.forEach((cRoom, idx) => {
        const comp = companionRecords[idx];
        for (const lockRef of cRoom.lockRefs) {
          t.set(lockRef, {
            bookingId: comp.id,
            branchId: params.branchId,
            roomId: cRoom.id,
            dateKey: params.dateKey,
            env,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      });

      assignedBooking = primaryRecord;
      assignedCompanions = companionRecords;
    });

    if (!assignedBooking) {
      throw new Error('예약 생성 중 알 수 없는 오류가 발생했습니다.');
    }
    return { booking: assignedBooking, companionBookings: assignedCompanions, deduplicated };
  }

  // Local / Test Store
  const store = readLocalStore();
  const existing = store.bookings.find(
    (b) => b.env === env && b.idempotencyKey === params.idempotencyKey
  );
  if (existing) {
    const existingCompanions = store.bookings.filter(
      (b) => b.env === env && b.parentBookingId === existing.id
    );
    return { booking: existing, companionBookings: existingCompanions, deduplicated: true };
  }

  const activeBookings = store.bookings.filter(
    (b) =>
      b.env === env &&
      b.branchId === params.branchId &&
      b.dateKey === params.dateKey &&
      (b.status === 'CONFIRMED' || b.status === 'HOLD')
  );
  const dayBlocks = store.blocks.filter(
    (blk) => blk.env === env && blk.branchId === params.branchId && blk.dateKey === params.dateKey
  );

  const chosenRooms: { id: string; name: string }[] = [];
  for (const room of rooms) {
    const roomHours = getRoomHoursForDate(params.branchId, room.id, params.dateKey, scheduleMap);
    if (!roomHours || params.startMin < roomHours.openMin || params.startMin + pricing.durationMin > roomHours.closeMin) {
      continue;
    }
    const hasBookingConflict = activeBookings.some(
      (b) =>
        b.roomId === room.id &&
        rangesOverlap(params.startMin, occupiedEndMin, b.startMin, b.occupiedEndMin)
    );
    const hasBlockConflict = dayBlocks.some(
      (blk) =>
        blk.roomId === room.id &&
        rangesOverlap(params.startMin, occupiedEndMin, blk.startMin, blk.endMin)
    );
    if (!hasBookingConflict && !hasBlockConflict) {
      chosenRooms.push({ id: room.id, name: room.name });
      if (chosenRooms.length >= requiredRooms) {
        break;
      }
    }
  }

  if (chosenRooms.length < requiredRooms) {
    const err = new Error(
      requiredRooms > 1
        ? '2인 동시 시술을 위한 2개 방이 해당 시간에 모두 비어있지 않습니다. 다른 시간을 선택해 주세요.'
        : '선택하신 시간대의 모든 방이 방금 마감되었습니다. 다른 시간을 선택해 주세요.'
    );
    (err as Error & { code?: string }).code = 'SLOT_UNAVAILABLE';
    throw err;
  }

  const primaryId = `bk_${crypto.randomUUID()}`;
  const bookingCode = generateBookingCode();
  const companionRecords: BookingRecord[] = chosenRooms.slice(1).map((cRoom, idx) =>
    buildCompanionRecord(
      cRoom.id,
      cRoom.name,
      `bk_${crypto.randomUUID()}`,
      primaryId,
      bookingCode,
      idx + 1
    )
  );
  const primaryRecord = buildPrimaryRecord(
    chosenRooms[0].id,
    chosenRooms[0].name,
    primaryId,
    bookingCode,
    companionRecords.map((c) => c.id)
  );
  store.bookings.push(primaryRecord, ...companionRecords);
  writeLocalStore(store);
  return { booking: primaryRecord, companionBookings: companionRecords, deduplicated: false };
}

export async function getBookingById(bookingId: string): Promise<BookingRecord | null> {
  const normId = bookingId.trim();
  if (!normId) return null;
  const env = getAppEnv();

  if (isFirebaseConfigured() && db) {
    const snap = await db.collection('bookings').doc(normId).get();
    if (!snap.exists) return null;
    const record = snap.data() as BookingRecord;
    return record.env === env ? record : null;
  }

  const store = readLocalStore();
  return store.bookings.find((b) => b.env === env && b.id === normId) || null;
}

export async function getCompanionBookingsForPrimary(
  primaryBooking: BookingRecord
): Promise<BookingRecord[]> {
  const env = getAppEnv();
  const compIds = Array.isArray(primaryBooking.companionBookingIds)
    ? primaryBooking.companionBookingIds.filter(Boolean)
    : [];

  if (isFirebaseConfigured() && db) {
    if (compIds.length > 0) {
      const snaps = await Promise.all(
        compIds.map((cid) => db!.collection('bookings').doc(cid).get())
      );
      return snaps
        .filter((s) => s.exists)
        .map((s) => s.data() as BookingRecord)
        .filter((b) => b.env === env);
    }
    const snap = await db
      .collection('bookings')
      .where('parentBookingId', '==', primaryBooking.id)
      .get();
    return snap.docs
      .map((d) => d.data() as BookingRecord)
      .filter((b) => b.env === env);
  }

  const store = readLocalStore();
  return store.bookings.filter(
    (b) =>
      b.env === env &&
      (b.parentBookingId === primaryBooking.id || compIds.includes(b.id))
  );
}

export async function lookupBookingByCode(
  bookingCode: string,
  email: string
): Promise<BookingRecord | null> {
  const normCode = bookingCode.trim().toUpperCase();
  const normEmail = email.trim().toLowerCase();
  const env = getAppEnv();

  if (isFirebaseConfigured() && db) {
    const snap = await db.collection('bookings').where('bookingCode', '==', normCode).get();
    const match = snap.docs
      .map((d) => d.data() as BookingRecord)
      .find((b) => b.env === env && b.customerEmail.toLowerCase() === normEmail);
    if (!match) return null;
    if (match.bookingRole === 'companion' && match.parentBookingId) {
      const parentSnap = await db.collection('bookings').doc(match.parentBookingId).get();
      if (parentSnap.exists) {
        const parent = parentSnap.data() as BookingRecord;
        if (parent.env === env && parent.customerEmail.toLowerCase() === normEmail) {
          return parent;
        }
      }
    }
    return match;
  }

  const store = readLocalStore();
  const match =
    store.bookings.find(
      (b) =>
        b.env === env &&
        b.bookingCode.toUpperCase() === normCode &&
        b.customerEmail.toLowerCase() === normEmail
    ) || null;
  if (!match) return null;
  if (match.bookingRole === 'companion' && match.parentBookingId) {
    const parent = store.bookings.find(
      (b) =>
        b.env === env &&
        b.id === match.parentBookingId &&
        b.customerEmail.toLowerCase() === normEmail
    );
    if (parent) return parent;
  }
  return match;
}

async function releaseSlotLocksInFirestore(
  t: Transaction,
  booking: BookingRecord
): Promise<void> {
  if (!db) return;
  const slotKeys = getSlotKeysForRange(booking.startMin, booking.occupiedEndMin);
  for (const slotMin of slotKeys) {
    const lockRef = db
      .collection('booking_slot_locks')
      .doc(
        `${booking.env}__${booking.branchId}__${booking.roomId}__${booking.dateKey}__${slotMin}`
      );
    t.delete(lockRef);
  }
}

export async function cancelBooking(params: {
  bookingCode?: string;
  bookingId?: string;
  email?: string;
  reason?: string;
  byAdmin?: boolean;
}): Promise<BookingRecord> {
  const env = getAppEnv();
  const nowIso = new Date().toISOString();

  if (isFirebaseConfigured() && db) {
    let targetDoc: BookingRecord | null = null;
    if (params.bookingId) {
      const snap = await db.collection('bookings').doc(params.bookingId).get();
      if (snap.exists) targetDoc = snap.data() as BookingRecord;
    } else if (params.bookingCode) {
      const snap = await db
        .collection('bookings')
        .where('bookingCode', '==', params.bookingCode.trim().toUpperCase())
        .get();
      targetDoc =
        snap.docs.map((d) => d.data() as BookingRecord).find((b) => b.env === env) || null;
    }

    if (!targetDoc || targetDoc.env !== env) {
      throw new Error('예약을 찾을 수 없습니다.');
    }

    // If companion booking was targeted, resolve its Primary root so the entire duo pair cancels together
    let primaryDoc = targetDoc;
    if (targetDoc.bookingRole === 'companion' && targetDoc.parentBookingId) {
      const parentSnap = await db.collection('bookings').doc(targetDoc.parentBookingId).get();
      if (parentSnap.exists) {
        const parentData = parentSnap.data() as BookingRecord;
        if (parentData.env === env) {
          primaryDoc = parentData;
        }
      }
    }

    if (!params.byAdmin) {
      if (
        !params.email ||
        primaryDoc.customerEmail.toLowerCase() !== params.email.trim().toLowerCase()
      ) {
        throw new Error('예약자 이메일이 일치하지 않습니다.');
      }
    }

    const companionIds = Array.from(
      new Set([
        ...(Array.isArray(primaryDoc.companionBookingIds) ? primaryDoc.companionBookingIds : []),
        ...(targetDoc.id !== primaryDoc.id ? [targetDoc.id] : []),
      ])
    ).filter((id) => id && id !== primaryDoc.id);

    const cancelReason =
      params.reason || (params.byAdmin ? 'Canceled by staff' : 'Canceled by customer');

    let updatedPrimary: BookingRecord | null = null;
    await db.runTransaction(async (t: Transaction) => {
      const allIds = [primaryDoc.id, ...companionIds];
      const refs = allIds.map((id) => db!.collection('bookings').doc(id));
      const snaps = await Promise.all(refs.map((r) => t.get(r)));

      const freshDocs = snaps
        .filter((s) => s.exists)
        .map((s) => s.data() as BookingRecord)
        .filter((b) => b.env === env);

      if (freshDocs.length === 0) {
        throw new Error('예약을 찾을 수 없습니다.');
      }

      for (const docItem of freshDocs) {
        const nextDoc: BookingRecord =
          docItem.status === 'CANCELED'
            ? docItem
            : {
                ...docItem,
                status: 'CANCELED',
                canceledAt: nowIso,
                cancelReason,
                updatedAt: nowIso,
              };
        t.set(db!.collection('bookings').doc(docItem.id), nextDoc, { merge: true });
        await releaseSlotLocksInFirestore(t, docItem);
        if (docItem.id === primaryDoc.id) {
          updatedPrimary = nextDoc;
        }
      }
    });

    return updatedPrimary || {
      ...primaryDoc,
      status: 'CANCELED',
      canceledAt: nowIso,
      cancelReason,
      updatedAt: nowIso,
    };
  }

  const store = readLocalStore();
  const initialTarget = store.bookings.find(
    (b) =>
      b.env === env &&
      ((params.bookingId && b.id === params.bookingId) ||
        (params.bookingCode && b.bookingCode.toUpperCase() === params.bookingCode.trim().toUpperCase()))
  );
  if (!initialTarget) throw new Error('예약을 찾을 수 없습니다.');

  const primary =
    initialTarget.bookingRole === 'companion' && initialTarget.parentBookingId
      ? store.bookings.find((b) => b.env === env && b.id === initialTarget.parentBookingId) ||
        initialTarget
      : initialTarget;

  if (
    !params.byAdmin &&
    (!params.email || primary.customerEmail.toLowerCase() !== params.email.trim().toLowerCase())
  ) {
    throw new Error('예약자 이메일이 일치하지 않습니다.');
  }

  const groupIds = new Set<string>([
    primary.id,
    ...(Array.isArray(primary.companionBookingIds) ? primary.companionBookingIds : []),
    initialTarget.id,
  ]);
  for (const b of store.bookings) {
    if (b.env === env && b.parentBookingId === primary.id) {
      groupIds.add(b.id);
    }
  }

  const cancelReason =
    params.reason || (params.byAdmin ? 'Canceled by staff' : 'Canceled by customer');
  let updatedPrimary: BookingRecord = primary;

  store.bookings = store.bookings.map((b) => {
    if (b.env !== env || !groupIds.has(b.id)) return b;
    const nextRecord: BookingRecord =
      b.status === 'CANCELED'
        ? b
        : {
            ...b,
            status: 'CANCELED',
            canceledAt: nowIso,
            cancelReason,
            updatedAt: nowIso,
          };
    if (b.id === primary.id) {
      updatedPrimary = nextRecord;
    }
    return nextRecord;
  });

  writeLocalStore(store);
  return updatedPrimary;
}

export async function getAdminBookingsForDate(params: {
  dateKey: string;
  branchId?: BranchId;
}): Promise<{ bookings: BookingRecord[]; blocks: RoomBlockRecord[] }> {
  const env = getAppEnv();
  if (isFirebaseConfigured() && db) {
    const [bSnap, blkSnap] = await Promise.all([
      db.collection('bookings').where('dateKey', '==', params.dateKey).get(),
      db.collection('booking_room_blocks').where('dateKey', '==', params.dateKey).get(),
    ]);
    const bookings = bSnap.docs
      .map((d) => d.data() as BookingRecord)
      .filter((b) => b.env === env && (!params.branchId || b.branchId === params.branchId))
      .sort((a, b) => a.startMin - b.startMin);
    const blocks = blkSnap.docs
      .map((d) => d.data() as RoomBlockRecord)
      .filter((blk) => blk.env === env && (!params.branchId || blk.branchId === params.branchId))
      .sort((a, b) => a.startMin - b.startMin);
    return { bookings, blocks };
  }

  const store = readLocalStore();
  return {
    bookings: store.bookings
      .filter(
        (b) =>
          b.env === env &&
          b.dateKey === params.dateKey &&
          (!params.branchId || b.branchId === params.branchId)
      )
      .sort((a, b) => a.startMin - b.startMin),
    blocks: store.blocks
      .filter(
        (blk) =>
          blk.env === env &&
          blk.dateKey === params.dateKey &&
          (!params.branchId || blk.branchId === params.branchId)
      )
      .sort((a, b) => a.startMin - b.startMin),
  };
}

export async function getAdminBookingsForDateRange(params: {
  dateKeys: string[];
  branchId?: BranchId;
}): Promise<{ bookings: BookingRecord[]; blocks: RoomBlockRecord[] }> {
  const uniqueDateKeys = Array.from(new Set(params.dateKeys)).sort();
  if (uniqueDateKeys.length === 0) {
    return { bookings: [], blocks: [] };
  }

  const env = getAppEnv();
  if (isFirebaseConfigured() && db) {
    // PITFALL-003: Use parallel single-field equality queries per dateKey (zero composite index dependency)
    const perDayResults = await Promise.all(
      uniqueDateKeys.map(async (dk) => {
        const [bSnap, blkSnap] = await Promise.all([
          db!.collection('bookings').where('dateKey', '==', dk).get(),
          db!.collection('booking_room_blocks').where('dateKey', '==', dk).get(),
        ]);
        return {
          bookings: bSnap.docs
            .map((d) => d.data() as BookingRecord)
            .filter((b) => b.env === env && (!params.branchId || b.branchId === params.branchId)),
          blocks: blkSnap.docs
            .map((d) => d.data() as RoomBlockRecord)
            .filter(
              (blk) => blk.env === env && (!params.branchId || blk.branchId === params.branchId)
            ),
        };
      })
    );

    const bookings = perDayResults
      .flatMap((r) => r.bookings)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
    const blocks = perDayResults
      .flatMap((r) => r.blocks)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin);
    return { bookings, blocks };
  }

  const dateSet = new Set(uniqueDateKeys);
  const store = readLocalStore();
  return {
    bookings: store.bookings
      .filter(
        (b) =>
          b.env === env &&
          dateSet.has(b.dateKey) &&
          (!params.branchId || b.branchId === params.branchId)
      )
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin),
    blocks: store.blocks
      .filter(
        (blk) =>
          blk.env === env &&
          dateSet.has(blk.dateKey) &&
          (!params.branchId || blk.branchId === params.branchId)
      )
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMin - b.startMin),
  };
}

export async function createRoomBlock(params: {
  branchId: BranchId;
  roomId: string;
  dateKey: string;
  startMin: number;
  endMin: number;
  reason: string;
  createdBy: string;
}): Promise<RoomBlockRecord> {
  const env = getAppEnv();
  const block: RoomBlockRecord = {
    id: `blk_${crypto.randomUUID()}`,
    env,
    branchId: params.branchId,
    roomId: params.roomId,
    dateKey: params.dateKey,
    startMin: params.startMin,
    endMin: params.endMin,
    reason: params.reason.trim() || 'Maintenance / Cleaning',
    createdBy: params.createdBy || 'Staff',
    createdAt: new Date().toISOString(),
  };

  if (isFirebaseConfigured() && db) {
    await db.collection('booking_room_blocks').doc(block.id).set(block);
    return block;
  }

  const store = readLocalStore();
  store.blocks.push(block);
  writeLocalStore(store);
  return block;
}

export async function deleteRoomBlock(blockId: string): Promise<void> {
  if (isFirebaseConfigured() && db) {
    await db.collection('booking_room_blocks').doc(blockId).delete();
    return;
  }
  const store = readLocalStore();
  store.blocks = store.blocks.filter((b) => b.id !== blockId);
  writeLocalStore(store);
}

export async function updateBookingAdmin(params: {
  bookingId: string;
  newStatus?: BookingStatus;
  newRoomId?: string;
  newStartMin?: number;
}): Promise<BookingRecord> {
  const env = getAppEnv();
  const nowIso = new Date().toISOString();
  const { scheduleMap } = await getDynamicScheduleConfig();

  if (isFirebaseConfigured() && db) {
    const initialSnap = await db.collection('bookings').doc(params.bookingId).get();
    if (!initialSnap.exists) throw new Error('예약을 찾을 수 없습니다.');
    const initialDoc = initialSnap.data() as BookingRecord;
    if (initialDoc.env !== env) throw new Error('환경이 일치하지 않습니다.');

    // Determine full linked group IDs (primary + companions)
    let primaryId = initialDoc.id;
    let companionIds: string[] = Array.isArray(initialDoc.companionBookingIds)
      ? initialDoc.companionBookingIds
      : [];
    if (initialDoc.bookingRole === 'companion' && initialDoc.parentBookingId) {
      primaryId = initialDoc.parentBookingId;
      const parentSnap = await db.collection('bookings').doc(primaryId).get();
      if (parentSnap.exists) {
        const parentData = parentSnap.data() as BookingRecord;
        companionIds = Array.isArray(parentData.companionBookingIds)
          ? parentData.companionBookingIds
          : [initialDoc.id];
      }
    }
    const groupIdList = Array.from(new Set([primaryId, ...companionIds, initialDoc.id])).filter(Boolean);

    const blkSnap = await db
      .collection('booking_room_blocks')
      .where('dateKey', '==', initialDoc.dateKey)
      .get();
    const dayBlocks = blkSnap.docs
      .map((d) => d.data() as RoomBlockRecord)
      .filter((blk) => blk.branchId === initialDoc.branchId && blk.env === env);

    let result: BookingRecord | null = null;

    await db.runTransaction(async (t: Transaction) => {
      const memberRefs = groupIdList.map((id) => db!.collection('bookings').doc(id));
      const memberSnaps = await Promise.all(memberRefs.map((r) => t.get(r)));
      const groupMembers = memberSnaps
        .filter((s) => s.exists)
        .map((s) => s.data() as BookingRecord)
        .filter((b) => b.env === env);

      const current = groupMembers.find((b) => b.id === params.bookingId);
      if (!current) throw new Error('예약을 찾을 수 없습니다.');

      const rooms = getBranchRooms(current.branchId);
      const requestedRoomId = params.newRoomId || current.roomId;
      const requestedRoomObj = rooms.find((r) => r.id === requestedRoomId);
      if (!requestedRoomObj) throw new Error('유효하지 않은 방 ID입니다.');

      const targetStartMin =
        typeof params.newStartMin === 'number' ? params.newStartMin : current.startMin;
      const targetStatus = params.newStatus || current.status;
      const groupIdSet = new Set(groupMembers.map((m) => m.id));

      // Compute per-member target room & time (swap rooms if moving into partner's room)
      const swappingPartner =
        requestedRoomId !== current.roomId
          ? groupMembers.find((m) => m.id !== current.id && m.roomId === requestedRoomId)
          : undefined;

      const memberPlans = groupMembers.map((member) => {
        let nextRoomId = member.roomId;
        if (member.id === current.id) {
          nextRoomId = requestedRoomId;
        } else if (swappingPartner && member.id === swappingPartner.id) {
          nextRoomId = current.roomId;
        }
        const roomObj = rooms.find((r) => r.id === nextRoomId);
        if (!roomObj) throw new Error('유효하지 않은 방 ID입니다.');
        const nextStartMin =
          typeof params.newStartMin === 'number' ? targetStartMin : member.startMin;
        const nextEndMin = nextStartMin + member.durationMin + member.bufferMin;
        return {
          member,
          roomObj,
          nextStartMin,
          nextEndMin,
        };
      });

      const anySlotChanged = memberPlans.some(
        (p) => p.roomObj.id !== p.member.roomId || p.nextStartMin !== p.member.startMin
      );
      const reactivating =
        (targetStatus === 'CONFIRMED' || targetStatus === 'HOLD') &&
        (current.status === 'CANCELED' || current.status === 'NO_SHOW');

      if ((anySlotChanged || reactivating) && (targetStatus === 'CONFIRMED' || targetStatus === 'HOLD')) {
        for (const plan of memberPlans) {
          const roomHours = getRoomHoursForDate(
            plan.member.branchId,
            plan.roomObj.id,
            plan.member.dateKey,
            scheduleMap
          );
          if (!roomHours) {
            throw new Error(`선택한 날짜(${plan.member.dateKey})에는 ${plan.roomObj.name}이(가) 운영되지 않습니다.`);
          }
          if (
            plan.nextStartMin < roomHours.openMin ||
            plan.nextStartMin + plan.member.durationMin > roomHours.closeMin
          ) {
            throw new Error('지점 영업시간을 벗어난 시간입니다.');
          }
          const hasBlockConflict = dayBlocks.some(
            (blk) =>
              blk.roomId === plan.roomObj.id &&
              rangesOverlap(plan.nextStartMin, plan.nextEndMin, blk.startMin, blk.endMin)
          );
          if (hasBlockConflict) {
            throw new Error('이동하려는 방/시간대에 차단 블록이 설정되어 있습니다.');
          }
        }

        const oldLockIdSet = new Set<string>();
        for (const member of groupMembers) {
          for (const slotMin of getSlotKeysForRange(member.startMin, member.occupiedEndMin)) {
            oldLockIdSet.add(
              `${env}__${member.branchId}__${member.roomId}__${member.dateKey}__${slotMin}`
            );
          }
        }

        const newLockMap = new Map<
          string,
          { bookingId: string; branchId: BranchId; roomId: string; dateKey: string }
        >();
        for (const plan of memberPlans) {
          for (const slotMin of getSlotKeysForRange(plan.nextStartMin, plan.nextEndMin)) {
            const lockId = `${env}__${plan.member.branchId}__${plan.roomObj.id}__${plan.member.dateKey}__${slotMin}`;
            newLockMap.set(lockId, {
              bookingId: plan.member.id,
              branchId: plan.member.branchId,
              roomId: plan.roomObj.id,
              dateKey: plan.member.dateKey,
            });
          }
        }

        const newLockEntries = Array.from(newLockMap.entries());
        const lockSnaps = await Promise.all(
          newLockEntries.map(([lockId]) => t.get(db!.collection('booking_slot_locks').doc(lockId)))
        );
        const conflict = lockSnaps.some(
          (s) => s.exists && !groupIdSet.has(String(s.data()?.bookingId || ''))
        );
        if (conflict) {
          throw new Error('이동하려는 방/시간대에 이미 다른 예약이 있습니다.');
        }

        // Write phase: delete obsolete locks (never delete+set same doc in one transaction)
        for (const oldId of oldLockIdSet) {
          if (!newLockMap.has(oldId)) {
            t.delete(db!.collection('booking_slot_locks').doc(oldId));
          }
        }
        for (const [lockId, lockData] of newLockEntries) {
          t.set(db!.collection('booking_slot_locks').doc(lockId), {
            ...lockData,
            env,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      } else if (targetStatus === 'CANCELED' || targetStatus === 'NO_SHOW') {
        for (const member of groupMembers) {
          await releaseSlotLocksInFirestore(t, member);
        }
      }

      for (const plan of memberPlans) {
        const updatedMember: BookingRecord = {
          ...plan.member,
          roomId: plan.roomObj.id,
          roomName: plan.roomObj.name,
          startMin: plan.nextStartMin,
          occupiedEndMin: plan.nextEndMin,
          status: targetStatus,
          ...(targetStatus === 'CANCELED' && !plan.member.canceledAt
            ? { canceledAt: nowIso }
            : {}),
          updatedAt: nowIso,
        };
        t.set(db!.collection('bookings').doc(plan.member.id), updatedMember, { merge: true });
        if (plan.member.id === params.bookingId) {
          result = updatedMember;
        }
      }
    });

    if (!result) throw new Error('예약 수정에 실패했습니다.');
    return result;
  }

  const store = readLocalStore();
  const current = store.bookings.find((b) => b.id === params.bookingId && b.env === env);
  if (!current) throw new Error('예약을 찾을 수 없습니다.');

  const primary =
    current.bookingRole === 'companion' && current.parentBookingId
      ? store.bookings.find((b) => b.env === env && b.id === current.parentBookingId) || current
      : current;
  const groupIdSet = new Set<string>([
    primary.id,
    ...(Array.isArray(primary.companionBookingIds) ? primary.companionBookingIds : []),
    current.id,
  ]);
  for (const b of store.bookings) {
    if (b.env === env && b.parentBookingId === primary.id) {
      groupIdSet.add(b.id);
    }
  }
  const groupMembers = store.bookings.filter((b) => b.env === env && groupIdSet.has(b.id));

  const rooms = getBranchRooms(current.branchId);
  const requestedRoomId = params.newRoomId || current.roomId;
  const requestedRoomObj = rooms.find((r) => r.id === requestedRoomId);
  if (!requestedRoomObj) throw new Error('유효하지 않은 방 ID입니다.');

  const targetStartMin =
    typeof params.newStartMin === 'number' ? params.newStartMin : current.startMin;
  const targetStatus = params.newStatus || current.status;

  const swappingPartner =
    requestedRoomId !== current.roomId
      ? groupMembers.find((m) => m.id !== current.id && m.roomId === requestedRoomId)
      : undefined;

  const memberPlans = groupMembers.map((member) => {
    let nextRoomId = member.roomId;
    if (member.id === current.id) {
      nextRoomId = requestedRoomId;
    } else if (swappingPartner && member.id === swappingPartner.id) {
      nextRoomId = current.roomId;
    }
    const roomObj = rooms.find((r) => r.id === nextRoomId);
    if (!roomObj) throw new Error('유효하지 않은 방 ID입니다.');
    const nextStartMin =
      typeof params.newStartMin === 'number' ? targetStartMin : member.startMin;
    const nextEndMin = nextStartMin + member.durationMin + member.bufferMin;
    return { member, roomObj, nextStartMin, nextEndMin };
  });

  const anySlotChanged = memberPlans.some(
    (p) => p.roomObj.id !== p.member.roomId || p.nextStartMin !== p.member.startMin
  );
  const reactivatingLocal =
    (targetStatus === 'CONFIRMED' || targetStatus === 'HOLD') &&
    (current.status === 'CANCELED' || current.status === 'NO_SHOW');
  if ((anySlotChanged || reactivatingLocal) && (targetStatus === 'CONFIRMED' || targetStatus === 'HOLD')) {
    for (const plan of memberPlans) {
      const roomHours = getRoomHoursForDate(
        plan.member.branchId,
        plan.roomObj.id,
        plan.member.dateKey,
        scheduleMap
      );
      if (!roomHours) {
        throw new Error(`선택한 날짜(${plan.member.dateKey})에는 ${plan.roomObj.name}이(가) 운영되지 않습니다.`);
      }
      if (
        plan.nextStartMin < roomHours.openMin ||
        plan.nextStartMin + plan.member.durationMin > roomHours.closeMin
      ) {
        throw new Error('지점 영업시간을 벗어난 시간입니다.');
      }
      const bookingConflict = store.bookings.some(
        (b) =>
          !groupIdSet.has(b.id) &&
          b.env === env &&
          b.branchId === plan.member.branchId &&
          b.dateKey === plan.member.dateKey &&
          b.roomId === plan.roomObj.id &&
          (b.status === 'CONFIRMED' || b.status === 'HOLD') &&
          rangesOverlap(plan.nextStartMin, plan.nextEndMin, b.startMin, b.occupiedEndMin)
      );
      if (bookingConflict) {
        throw new Error('이동하려는 방/시간대에 이미 다른 예약이 있습니다.');
      }
      const blockConflict = store.blocks.some(
        (blk) =>
          blk.env === env &&
          blk.branchId === plan.member.branchId &&
          blk.dateKey === plan.member.dateKey &&
          blk.roomId === plan.roomObj.id &&
          rangesOverlap(plan.nextStartMin, plan.nextEndMin, blk.startMin, blk.endMin)
      );
      if (blockConflict) {
        throw new Error('이동하려는 방/시간대에 차단 블록이 설정되어 있습니다.');
      }
    }
  }

  const planById = new Map(memberPlans.map((p) => [p.member.id, p]));
  let updatedTarget: BookingRecord = current;
  store.bookings = store.bookings.map((b) => {
    const plan = planById.get(b.id);
    if (!plan) return b;
    const nextRecord: BookingRecord = {
      ...b,
      roomId: plan.roomObj.id,
      roomName: plan.roomObj.name,
      startMin: plan.nextStartMin,
      occupiedEndMin: plan.nextEndMin,
      status: targetStatus,
      ...(targetStatus === 'CANCELED' && !b.canceledAt ? { canceledAt: nowIso } : {}),
      updatedAt: nowIso,
    };
    if (b.id === params.bookingId) {
      updatedTarget = nextRecord;
    }
    return nextRecord;
  });

  writeLocalStore(store);
  return updatedTarget;
}

function hashOtp(email: string, code: string): string {
  return crypto
    .createHmac('sha256', getOtpSigningSecret())
    .update(`${email.trim().toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

export function createEmailVerifiedToken(email: string): string {
  const norm = email.trim().toLowerCase();
  const exp = Date.now() + 30 * 60 * 1000; // 30 minutes
  const sig = crypto
    .createHmac('sha256', getOtpSigningSecret())
    .update(`${norm}:${exp}`)
    .digest('hex');
  return `${Buffer.from(`${norm}:${exp}`).toString('base64url')}.${sig}`;
}

export function verifyEmailVerifiedToken(token: string | undefined, email: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return false;
  let decoded = '';
  try {
    decoded = Buffer.from(payloadB64, 'base64url').toString('utf8');
  } catch {
    return false;
  }
  const [tokenEmail, expStr] = decoded.split(':');
  const exp = Number(expStr);
  if (!tokenEmail || !Number.isFinite(exp) || Date.now() > exp) return false;
  if (tokenEmail !== email.trim().toLowerCase()) return false;

  const expectedSig = crypto
    .createHmac('sha256', getOtpSigningSecret())
    .update(`${tokenEmail}:${exp}`)
    .digest('hex');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function escapeEmailHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getBookingEmailFrom(): string {
  return (
    (process.env.EMAIL_FROM || '').trim() ||
    (process.env.RESEND_FROM_EMAIL || '').trim() ||
    'K-headspa & wellness <noreply@kheadspawellness.com>'
  );
}

export async function sendBookingEmailOtp(email: string): Promise<{
  sent: boolean;
  devPreviewCode?: string;
}> {
  if (!isValidEmail(email)) {
    throw new Error('유효한 이메일 주소를 입력해 주세요.');
  }
  const normEmail = email.trim().toLowerCase();
  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashOtp(normEmail, code);
  const expiresAtMs = Date.now() + 10 * 60 * 1000;

  if (isFirebaseConfigured() && db) {
    await db
      .collection('booking_email_otps')
      .doc(crypto.createHash('sha256').update(normEmail).digest('hex'))
      .set({
        email: normEmail,
        codeHash,
        expiresAtMs,
        attempts: 0,
        updatedAt: FieldValue.serverTimestamp(),
      });
  } else {
    const store = readLocalStore();
    store.otps[normEmail] = { codeHash, expiresAtMs, attempts: 0 };
    writeLocalStore(store);
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const hasRealResend =
    Boolean(resendKey) && !resendKey.includes('sample') && !resendKey.includes('placeholder');
  const devPreviewCode = getAppEnv() !== 'production' ? code : undefined;

  if (hasRealResend) {
    const fromEmail = getBookingEmailFrom();
    const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [normEmail],
          subject: `${subjectPrefix}[K-headspa & wellness] Your Booking Verification Code`,
          html: `<div style="font-family:sans-serif;padding:24px;color:#061910;">
            <h2>Email Verification Code</h2>
            <p>Enter the 6-digit code below to continue your appointment booking:</p>
            <p style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#061910;">${code}</p>
            <p style="color:#666;font-size:12px;">This code expires in 10 minutes.</p>
          </div>`,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error('[Booking Email OTP] Resend API error:', res.status, errText);
        if (!isTestEnvironment()) {
          throw new Error('이메일 인증 코드 발송에 실패했습니다.');
        }
        return { sent: false, devPreviewCode };
      }
      return { sent: true, devPreviewCode };
    } catch (err) {
      if (!isTestEnvironment()) {
        throw err instanceof Error ? err : new Error('이메일 인증 코드 발송에 실패했습니다.');
      }
      console.warn(
        '[Booking Email OTP] Staging email dispatch failed:',
        getErrorMessage(err, 'Unknown error')
      );
      return { sent: false, devPreviewCode };
    }
  }

  return {
    sent: false,
    devPreviewCode,
  };
}

export async function verifyBookingEmailOtp(
  email: string,
  code: string
): Promise<{ verified: boolean; token?: string; error?: string }> {
  const normEmail = email.trim().toLowerCase();
  const normCode = code.trim();
  if (!/^\d{6}$/.test(normCode)) {
    return { verified: false, error: '6자리 숫자 인증 코드를 입력해 주세요.' };
  }

  const expectedHash = hashOtp(normEmail, normCode);

  if (isFirebaseConfigured() && db) {
    const docId = crypto.createHash('sha256').update(normEmail).digest('hex');
    const ref = db.collection('booking_email_otps').doc(docId);
    const snap = await ref.get();
    if (!snap.exists) {
      return { verified: false, error: '인증 코드를 먼저 발송해 주세요.' };
    }
    const data = snap.data() as { codeHash: string; expiresAtMs: number; attempts: number };
    if (Date.now() > data.expiresAtMs) {
      return { verified: false, error: '인증 코드가 만료되었습니다. 새 코드를 요청해 주세요.' };
    }
    if (data.attempts >= 5) {
      return { verified: false, error: '인증 시도 횟수를 초과했습니다. 새 코드를 요청해 주세요.' };
    }
    if (data.codeHash !== expectedHash) {
      await ref.update({ attempts: (data.attempts || 0) + 1 });
      return { verified: false, error: '인증 코드가 올바르지 않습니다.' };
    }
    await ref.delete();
    return { verified: true, token: createEmailVerifiedToken(normEmail) };
  }

  const store = readLocalStore();
  const entry = store.otps[normEmail];
  if (!entry) return { verified: false, error: '인증 코드를 먼저 발송해 주세요.' };
  if (Date.now() > entry.expiresAtMs) return { verified: false, error: '인증 코드가 만료되었습니다.' };
  if (entry.codeHash !== expectedHash) {
    entry.attempts += 1;
    writeLocalStore(store);
    return { verified: false, error: '인증 코드가 올바르지 않습니다.' };
  }
  delete store.otps[normEmail];
  writeLocalStore(store);
  return { verified: true, token: createEmailVerifiedToken(normEmail) };
}

export async function sendBookingConfirmationEmail(
  booking: BookingRecord
): Promise<ChannelDispatchResult> {
  const toEmail = (booking.customerEmail || '').trim();
  if (!toEmail || !isValidEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'Invalid or missing customer email' };
  }
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (!resendKey || resendKey.includes('sample') || resendKey.includes('placeholder')) {
    return { sent: false, skipped: true, reason: 'Resend API key not configured' };
  }

  const branch = BRANCHES[booking.branchId];
  const fromEmail = getBookingEmailFrom();
  const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';
  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    (isTestEnvironment()
      ? 'https://kheadspa-giftcard-staging.web.app'
      : 'https://gift.kheadspawellness.com')
  ).replace(/\/+$/, '');
  const manageUrl = `${appBaseUrl}/book?tab=lookup`;

  const itemLines = booking.items
    .map((i) => {
      const orig =
        typeof i.originalPriceCents === 'number' && i.originalPriceCents > i.priceCents
          ? `<s>${formatCentsUsd(i.originalPriceCents)}</s> `
          : '';
      const tag = i.isAddon ? '[Add-On] ' : '';
      return `<li>${tag}${escapeEmailHtml(i.nameEn)} (${i.durationMin} min) — ${orig}${formatCentsUsd(i.priceCents)}</li>`;
    })
    .join('');

  const promoLine =
    booking.promoApplied && (booking.discountCents || 0) > 0
      ? `<li><strong>${escapeEmailHtml(booking.promoApplied.labelEn)}:</strong> -${formatCentsUsd(booking.discountCents || 0)}</li>`
      : '';

  const giftLine =
    (booking.giftCardAppliedCents || 0) > 0
      ? `<li><strong>Gift Card Applied:</strong> -${formatCentsUsd(booking.giftCardAppliedCents || 0)}</li>`
      : '';

  const isCardOnFile =
    booking.paymentStatus === 'card_on_file' ||
    booking.paymentStatus === 'demo_card_on_file' ||
    booking.paymentMethod === 'card_on_file';

  const paymentLines = isCardOnFile
    ? `<li><strong>Estimated Total (Pay at Studio):</strong> ${formatCentsUsd(booking.subtotalCents)}</li>
          <li><strong>Charged Today:</strong> ${formatCentsUsd(booking.totalChargedCents)} (Card saved on file — paid at studio after service)</li>`
    : `<li><strong>Total Charged:</strong> ${formatCentsUsd(booking.totalChargedCents)}</li>`;

  const safeName = escapeEmailHtml(booking.customerName || 'Guest');
  const safeCode = escapeEmailHtml(booking.bookingCode);
  const safeBranchName = escapeEmailHtml(branch ? branch.nameEn : booking.branchId);
  const safeBranchAddress = escapeEmailHtml(branch ? branch.address : '');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: `${subjectPrefix}[K-headspa & wellness] Appointment Confirmed (${booking.bookingCode})`,
        html: `<div style="font-family:sans-serif;padding:24px;color:#061910;max-width:600px;line-height:1.6;">
          <h2 style="margin-top:0;">Appointment Confirmed</h2>
          <p>Hello ${safeName}, your appointment at K-headspa &amp; wellness is confirmed.</p>
          <ul>
            <li><strong>Booking Code:</strong> ${safeCode}</li>
            <li><strong>Studio:</strong> ${safeBranchName}${safeBranchAddress ? ` (${safeBranchAddress})` : ''}</li>
            <li><strong>Date &amp; Time:</strong> ${escapeEmailHtml(booking.dateKey)} at ${formatMinutesLabel(booking.startMin)} (ET) · ${booking.durationMin} min${booking.isForTwo ? ' · 2 Guests (Simultaneous)' : ''}</li>
            ${promoLine}
            ${giftLine}
            ${paymentLines}
          </ul>
          <h3>Treatments</h3>
          <ul>${itemLines}</ul>
          <p style="margin:20px 0;">
            <a href="${manageUrl}" style="display:inline-block;padding:10px 18px;background:#061910;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Manage or Cancel Appointment</a>
          </p>
          <p style="font-size:12px;color:#555;">Cancellation Policy: Please cancel or reschedule at least 24 hours before your appointment.</p>
        </div>`,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const errorMsg = `Resend API error (${res.status}): ${errText || res.statusText}`;
      console.error('[Booking Email] Confirmation email failed:', errorMsg);
      return { sent: false, error: errorMsg };
    }
    return { sent: true };
  } catch (err: unknown) {
    const errorMsg = getErrorMessage(err, 'Failed to dispatch booking confirmation email');
    console.error('[Booking Email] Confirmation email exception:', errorMsg);
    return { sent: false, error: errorMsg };
  }
}

export async function sendBookingCancellationEmail(
  booking: BookingRecord
): Promise<ChannelDispatchResult> {
  const toEmail = (booking.customerEmail || '').trim();
  if (!toEmail || !isValidEmail(toEmail)) {
    return { sent: false, skipped: true, reason: 'Invalid or missing customer email' };
  }
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (!resendKey || resendKey.includes('sample') || resendKey.includes('placeholder')) {
    return { sent: false, skipped: true, reason: 'Resend API key not configured' };
  }

  const branch = BRANCHES[booking.branchId];
  const fromEmail = getBookingEmailFrom();
  const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';
  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    (isTestEnvironment()
      ? 'https://kheadspa-giftcard-staging.web.app'
      : 'https://gift.kheadspawellness.com')
  ).replace(/\/+$/, '');
  const bookUrl = `${appBaseUrl}/book`;

  const safeName = escapeEmailHtml(booking.customerName || 'Guest');
  const safeCode = escapeEmailHtml(booking.bookingCode);
  const safeBranchName = escapeEmailHtml(branch ? branch.nameEn : booking.branchId);

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject: `${subjectPrefix}[K-headspa & wellness] Appointment Canceled (${booking.bookingCode})`,
        html: `<div style="font-family:sans-serif;padding:24px;color:#061910;max-width:600px;line-height:1.6;">
          <h2 style="margin-top:0;">Appointment Canceled</h2>
          <p>Hello ${safeName}, your appointment has been canceled.</p>
          <ul>
            <li><strong>Booking Code:</strong> ${safeCode}</li>
            <li><strong>Studio:</strong> ${safeBranchName}</li>
            <li><strong>Original Date &amp; Time:</strong> ${escapeEmailHtml(booking.dateKey)} at ${formatMinutesLabel(booking.startMin)} (ET)</li>
          </ul>
          <p style="margin:20px 0;">
            <a href="${bookUrl}" style="display:inline-block;padding:10px 18px;background:#061910;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Book a New Appointment</a>
          </p>
        </div>`,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const errorMsg = `Resend API error (${res.status}): ${errText || res.statusText}`;
      console.error('[Booking Email] Cancellation email failed:', errorMsg);
      return { sent: false, error: errorMsg };
    }
    return { sent: true };
  } catch (err: unknown) {
    const errorMsg = getErrorMessage(err, 'Failed to dispatch booking cancellation email');
    console.error('[Booking Email] Cancellation email exception:', errorMsg);
    return { sent: false, error: errorMsg };
  }
}

export interface AdminBookingNotificationParams {
  event: 'created' | 'updated' | 'cancelled';
  booking: BookingRecord;
  companionBookings?: BookingRecord[];
  previous?: Partial<Pick<BookingRecord, 'status' | 'roomId' | 'roomName' | 'startMin' | 'dateKey'>>;
  cancelReason?: string;
  actor?: 'customer' | 'admin';
}

export async function sendAdminBookingNotificationEmail(
  params: AdminBookingNotificationParams
): Promise<ChannelDispatchResult> {
  const { event, booking, companionBookings, previous, cancelReason, actor } = params;
  const toEmails = getAdminNotificationEmails();
  if (!toEmails || toEmails.length === 0) {
    return { sent: false, skipped: true, reason: 'No admin notification emails configured' };
  }
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (!resendKey || resendKey.includes('sample') || resendKey.includes('placeholder')) {
    return { sent: false, skipped: true, reason: 'Resend API key not configured' };
  }

  const branch = BRANCHES[booking.branchId];
  const fromEmail = getBookingEmailFrom();
  const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';
  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    (isTestEnvironment()
      ? 'https://kheadspa-giftcard-staging.web.app'
      : 'https://gift.kheadspawellness.com')
  ).replace(/\/+$/, '');
  const staffUrl = `${appBaseUrl}/staff`;

  const safeCustomerName = escapeEmailHtml(booking.customerName || 'Guest');
  const safeCustomerEmail = escapeEmailHtml(booking.customerEmail || 'N/A');
  const safeCustomerPhone = escapeEmailHtml(booking.customerPhone || 'N/A');
  const safeCode = escapeEmailHtml(booking.bookingCode);
  const safeBranchName = escapeEmailHtml(branch ? branch.nameEn : booking.branchId);
  const companionRoomLabel =
    companionBookings && companionBookings.length > 0
      ? ` + ${companionBookings.map((c) => escapeEmailHtml(c.roomName || c.roomId)).join(' + ')} (Duo Auto-Block $0)`
      : '';
  const safeRoomName = `${escapeEmailHtml(booking.roomName || booking.roomId || 'Unassigned')}${companionRoomLabel}`;

  let eventBadgeColor = '#0f5132';
  let eventBadgeBg = '#d1e7dd';
  let eventTitle = 'New Booking Confirmed';
  let subjectEvent = 'New Booking';

  if (event === 'cancelled') {
    eventBadgeColor = '#842029';
    eventBadgeBg = '#f8d7da';
    eventTitle = 'Booking Canceled';
    subjectEvent = 'Booking Canceled';
  } else if (event === 'updated') {
    eventBadgeColor = '#055160';
    eventBadgeBg = '#cff4fc';
    eventTitle = 'Booking Rescheduled / Updated';
    subjectEvent = 'Booking Updated';
  }

  const subject = `${subjectPrefix}[ADMIN ALERT] ${subjectEvent}: ${booking.customerName || 'Guest'} (${booking.bookingCode}) - ${branch ? branch.nameEn : booking.branchId}`;

  const isCardOnFile =
    booking.paymentStatus === 'card_on_file' ||
    booking.paymentStatus === 'demo_card_on_file' ||
    booking.paymentMethod === 'card_on_file';

  const paymentText = isCardOnFile
    ? `${formatCentsUsd(booking.subtotalCents)} (Card on File — to pay at studio)`
    : `${formatCentsUsd(booking.totalChargedCents)} (${booking.paymentMethod || 'Paid'})`;

  let changeSection = '';
  if (event === 'updated' && previous) {
    const changes: string[] = [];
    if (previous.startMin !== undefined && previous.startMin !== booking.startMin) {
      changes.push(`<li><strong>Time:</strong> ${formatMinutesLabel(previous.startMin)} → <strong>${formatMinutesLabel(booking.startMin)} (ET)</strong></li>`);
    }
    if (previous.roomId !== undefined && previous.roomId !== booking.roomId) {
      changes.push(`<li><strong>Room:</strong> ${escapeEmailHtml(previous.roomName || previous.roomId || '')} → <strong>${safeRoomName}</strong></li>`);
    }
    if (previous.status !== undefined && previous.status !== booking.status) {
      changes.push(`<li><strong>Status:</strong> ${previous.status} → <strong>${booking.status}</strong></li>`);
    }
    if (changes.length > 0) {
      changeSection = `
        <div style="margin:16px 0;padding:12px;background:#f8f9fa;border-left:4px solid #055160;border-radius:4px;">
          <h4 style="margin:0 0 8px 0;color:#055160;">Changes Made</h4>
          <ul style="margin:0;padding-left:20px;">${changes.join('')}</ul>
        </div>`;
    }
  }

  let cancelSection = '';
  if (event === 'cancelled') {
    cancelSection = `
      <div style="margin:16px 0;padding:12px;background:#fff5f5;border-left:4px solid #842029;border-radius:4px;">
        <h4 style="margin:0 0 8px 0;color:#842029;">Cancellation Details</h4>
        <p style="margin:4px 0;"><strong>Canceled By:</strong> ${actor === 'admin' ? 'Staff / Admin' : 'Customer'}</p>
        <p style="margin:4px 0;"><strong>Reason:</strong> ${escapeEmailHtml(cancelReason || 'No reason provided')}</p>
      </div>`;
  }

  const itemLines = booking.items
    .map((i) => {
      const tag = i.isAddon ? '[Add-On] ' : '';
      return `<li>${tag}${escapeEmailHtml(i.nameEn)} (${i.durationMin} min) — ${formatCentsUsd(i.priceCents)}</li>`;
    })
    .join('');

  const html = `
    <div style="font-family:sans-serif;padding:24px;color:#061910;max-width:620px;line-height:1.6;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;">
      <div style="display:inline-block;padding:6px 14px;background:${eventBadgeBg};color:${eventBadgeColor};border-radius:20px;font-weight:bold;font-size:13px;margin-bottom:12px;">
        ${eventTitle}
      </div>
      <h2 style="margin:0 0 16px 0;color:#061910;">K-headspa Studio Admin Notification</h2>
      
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 0;font-weight:bold;color:#64748b;width:130px;">Booking Code</td>
          <td style="padding:8px 0;font-weight:bold;color:#061910;font-size:16px;">${safeCode}</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 0;font-weight:bold;color:#64748b;">Customer</td>
          <td style="padding:8px 0;color:#061910;">${safeCustomerName} (${safeCustomerPhone} · ${safeCustomerEmail})</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 0;font-weight:bold;color:#64748b;">Studio / Room</td>
          <td style="padding:8px 0;color:#061910;">${safeBranchName} · ${safeRoomName}</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 0;font-weight:bold;color:#64748b;">Date &amp; Time</td>
          <td style="padding:8px 0;color:#061910;font-weight:bold;">${escapeEmailHtml(booking.dateKey)} at ${formatMinutesLabel(booking.startMin)} (ET) · ${booking.durationMin} min</td>
        </tr>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 0;font-weight:bold;color:#64748b;">Payment / Total</td>
          <td style="padding:8px 0;color:#061910;">${paymentText}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;font-weight:bold;color:#64748b;">Current Status</td>
          <td style="padding:8px 0;color:#061910;font-weight:bold;">${booking.status}</td>
        </tr>
      </table>

      ${changeSection}
      ${cancelSection}

      <h3 style="margin:16px 0 8px 0;font-size:15px;color:#061910;">Treatments &amp; Services</h3>
      <ul style="margin:0 0 20px 0;padding-left:20px;">${itemLines}</ul>

      <div style="margin:24px 0 12px 0;">
        <a href="${staffUrl}" style="display:inline-block;padding:12px 22px;background:#061910;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;font-size:14px;">
          Open Staff Room Calendar
        </a>
      </div>
      <p style="font-size:11px;color:#94a3b8;margin:16px 0 0 0;">
        This automated notification was delivered to studio administrators (${escapeEmailHtml(toEmails.join(', '))}).
      </p>
    </div>
  `;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: toEmails,
        subject,
        html,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const errorMsg = `Resend API error (${res.status}): ${errText || res.statusText}`;
      console.error('[Admin Booking Email] Notification failed:', errorMsg);
      return { sent: false, error: errorMsg };
    }
    return { sent: true };
  } catch (err: unknown) {
    const errorMsg = getErrorMessage(err, 'Failed to dispatch admin booking notification email');
    console.error('[Admin Booking Email] Notification exception:', errorMsg);
    return { sent: false, error: errorMsg };
  }
}

export function buildBookingConfirmationSmsBody(booking: BookingRecord): string {
  const branch = BRANCHES[booking.branchId];
  const branchName = branch ? branch.nameEn : booking.branchId;
  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || 'https://kheadspa-giftcard-staging.web.app'
  ).replace(/\/+$/, '');
  const manageUrl = `${appBaseUrl}/book?tab=lookup`;
  const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';
  const tailSegment = isCarrierSafeSmsUrl(manageUrl)
    ? `Manage: ${manageUrl}`
    : 'Check your email for details.';

  return `${subjectPrefix}K-headspa & wellness: Appointment confirmed (${booking.bookingCode}) at ${branchName} on ${booking.dateKey} at ${formatMinutesLabel(booking.startMin)} ET. ${tailSegment}`;
}

export async function sendBookingConfirmationSms(
  booking: BookingRecord
): Promise<ChannelDispatchResult> {
  const phone = (booking.customerPhone || '').trim();
  if (!phone) {
    return { sent: false, skipped: true, reason: 'No customer phone provided' };
  }
  if (
    booking.notificationPrefs?.appointmentReminder === 'email' ||
    booking.notificationPrefs?.appointmentReminder === 'none'
  ) {
    return { sent: false, skipped: true, reason: 'Customer opted out of text notifications' };
  }

  const smsBody = buildBookingConfirmationSmsBody(booking);

  try {
    return await sendSms({
      to: phone,
      body: smsBody,
      channel: 'booking',
    });
  } catch (err: unknown) {
    const errorMsg = getErrorMessage(err, 'Failed to dispatch booking confirmation SMS');
    console.warn('[Booking SMS] Non-fatal confirmation SMS error:', errorMsg);
    return { sent: false, error: errorMsg };
  }
}

export async function sendBookingCancellationSms(
  booking: BookingRecord
): Promise<ChannelDispatchResult> {
  const phone = (booking.customerPhone || '').trim();
  if (!phone) {
    return { sent: false, skipped: true, reason: 'No customer phone provided' };
  }
  const branch = BRANCHES[booking.branchId];
  const branchName = branch ? branch.nameEn : booking.branchId;
  const subjectPrefix = isTestEnvironment() ? '[TEST] ' : '';
  const smsBody = `${subjectPrefix}K-headspa & wellness: Your appointment (${booking.bookingCode}) at ${branchName} on ${booking.dateKey} has been canceled.`;

  try {
    return await sendSms({
      to: phone,
      body: smsBody,
      channel: 'booking',
    });
  } catch (err: unknown) {
    const errorMsg = getErrorMessage(err, 'Failed to dispatch booking cancellation SMS');
    console.warn('[Booking SMS] Non-fatal cancellation SMS error:', errorMsg);
    return { sent: false, error: errorMsg };
  }
}
