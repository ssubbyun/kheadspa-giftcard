'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Ban,
  Calendar,
  CalendarCog,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DoorOpen,
  FileText,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { INTAKE_QUESTIONS } from '@/lib/intake-schema';
import {
  BRANCHES,
  ROOMS,
  SLOT_INTERVAL_MIN,
  buildWeeklyHoursLabels,
  computeUnionWeeklyHoursFromRooms,
  formatCentsUsd,
  formatMinutesLabel,
  getBranchDateOverride,
  getBranchHoursForDate,
  getBranchHoursNoticeForDate,
  getBranchRooms,
  getBranchRoomsForDate,
  getEffectiveBranchConfig,
  getEffectiveRoomWeeklyHoursMap,
  getNyTodayDateKey,
  getRequiredRoomsForServices,
  getRoomHoursForDate,
  getServicesForBranch,
  isBranchClosedOnDate,
  isRoomClosedOnDate,
} from '@/lib/booking-catalog';
import {
  BookingRecord,
  BranchDateOverrideRecord,
  BranchId,
  BranchWeeklyScheduleRecord,
  BusinessHoursWindow,
  DynamicScheduleMap,
  RoomBlockRecord,
  RoomConfig,
  ScheduleConflictItem,
  ScheduleOverrideMode,
} from '@/types/booking';

const SCHEDULE_TIME_OPTIONS = Array.from({ length: 61 }, (_, i) => 7 * 60 + i * 15);
const STUDIO_IDS: BranchId[] = ['manhattan', 'fort-lee', 'norwood'];
const WEEKDAY_ROWS: { dow: number; ko: string; en: string }[] = [
  { dow: 0, ko: '일요일', en: 'Sunday' },
  { dow: 1, ko: '월요일', en: 'Monday' },
  { dow: 2, ko: '화요일', en: 'Tuesday' },
  { dow: 3, ko: '수요일', en: 'Wednesday' },
  { dow: 4, ko: '목요일', en: 'Thursday' },
  { dow: 5, ko: '금요일', en: 'Friday' },
  { dow: 6, ko: '토요일', en: 'Saturday' },
];

function areRoomSchedulesEqual(
  rooms: RoomConfig[],
  map: Record<string, Record<number, BusinessHoursWindow | null>>
): boolean {
  if (rooms.length <= 1) return true;
  const first = map[rooms[0].id] || {};
  return rooms.slice(1).every((rm) => {
    const cur = map[rm.id] || {};
    for (let dow = 0; dow <= 6; dow += 1) {
      const a = first[dow] ?? null;
      const b = cur[dow] ?? null;
      if (Boolean(a) !== Boolean(b)) return false;
      if (a && b && (a.openMin !== b.openMin || a.closeMin !== b.closeMin)) return false;
    }
    return true;
  });
}

function subscribeNoop() {
  return () => {};
}

function getTodayClient() {
  return typeof window !== 'undefined' ? getNyTodayDateKey() : '2026-01-01';
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays, 12, 0, 0);
  return new Date(utc).toISOString().slice(0, 10);
}

/**
 * Returns the 7 date keys (Monday -> Sunday) for the week containing `dateKey`.
 */
function getMondayWeekDateKeys(dateKey: string): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return [dateKey];
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  const dow = dt.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offsetToMon = dow === 0 ? -6 : 1 - dow;
  const monUtc = dt.getTime() + offsetToMon * 24 * 60 * 60 * 1000;
  return Array.from({ length: 7 }, (_, i) =>
    new Date(monUtc + i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
}

const WEEKDAY_LABELS_KO = ['월', '화', '수', '목', '금', '토', '일'] as const;
const WEEKDAY_LABELS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function formatShortMonthDay(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  return m ? `${Number(m[2])}/${Number(m[3])}` : dateKey;
}

interface AdminRoomCalendarProps {
  staffPin: string;
  lang: 'ko' | 'en';
  managerEmail?: string | null;
  onOpenPosCheckout?: (booking: BookingRecord) => void;
}

export default function AdminRoomCalendar({
  staffPin,
  lang,
  managerEmail,
  onOpenPosCheckout,
}: AdminRoomCalendarProps) {
  const todayKey = useSyncExternalStore(subscribeNoop, getTodayClient, () => '2026-01-01');
  const [viewMode, setViewMode] = useState<'day' | 'week'>('day');
  const [selectedDate, setSelectedDate] = useState('');
  const [branchFilter, setBranchFilter] = useState<'all' | BranchId>('all');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [blocks, setBlocks] = useState<RoomBlockRecord[]>([]);
  const [summary, setSummary] = useState({
    totalBookings: 0,
    activeCount: 0,
    canceledCount: 0,
    noShowCount: 0,
    occupiedRoomSlots: 0,
    totalRevenueCents: 0,
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [viewingIntakeBooking, setViewingIntakeBooking] = useState<BookingRecord | null>(null);
  const [viewingIntakeFromCompanion, setViewingIntakeFromCompanion] = useState(false);
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [showCanceled, setShowCanceled] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  // Room block form
  const [blockRoomId, setBlockRoomId] = useState('manhattan-r1');
  const [blockStartHour, setBlockStartHour] = useState(12);
  const [blockDurationMin, setBlockDurationMin] = useState(60);
  const [blockReason, setBlockReason] = useState('Cleaning / Maintenance');

  // Manual walk-in booking form
  const [manualOpen, setManualOpen] = useState(false);
  const [manualBranch, setManualBranch] = useState<BranchId>('manhattan');
  const [manualServiceId, setManualServiceId] = useState('service-stillness-ritual');
  const [manualStartMin, setManualStartMin] = useState(11 * 60);
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');

  // Dynamic schedule overrides & weekly hours state
  const [scheduleMap, setScheduleMap] = useState<DynamicScheduleMap>({});
  const [dateOverridesList, setDateOverridesList] = useState<BranchDateOverrideRecord[]>([]);
  const [weeklySchedulesList, setWeeklySchedulesList] = useState<BranchWeeklyScheduleRecord[]>([]);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleTab, setScheduleTab] = useState<'date' | 'weekly'>('date');
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleSuccessMsg, setScheduleSuccessMsg] = useState('');
  const [scheduleErrorMsg, setScheduleErrorMsg] = useState('');
  const [scheduleConflicts, setScheduleConflicts] = useState<ScheduleConflictItem[]>([]);

  // Date override form state
  const [ovBranchTarget, setOvBranchTarget] = useState<'all' | BranchId>('manhattan');
  const [ovStartDate, setOvStartDate] = useState('');
  const [ovEndDate, setOvEndDate] = useState('');
  const [ovMode, setOvMode] = useState<ScheduleOverrideMode>('open');
  const [ovOpenMin, setOvOpenMin] = useState(10 * 60);
  const [ovCloseMin, setOvCloseMin] = useState(18 * 60);
  const [ovAllowedRoomIds, setOvAllowedRoomIds] = useState<string[]>([
    'manhattan-r1',
    'manhattan-r2',
  ]);
  const [ovLabelKo, setOvLabelKo] = useState('');
  const [ovLabelEn, setOvLabelEn] = useState('');

  // Weekly hours form state (per-room weeklyHours)
  const [wkBranch, setWkBranch] = useState<BranchId>('manhattan');
  const [wkRoomHours, setWkRoomHours] = useState<
    Record<string, Record<number, BusinessHoursWindow | null>>
  >(() => getEffectiveRoomWeeklyHoursMap('manhattan'));
  const [wkRoomScope, setWkRoomScope] = useState<'all' | string>(() => {
    const initialMap = getEffectiveRoomWeeklyHoursMap('manhattan');
    const rooms = getBranchRooms('manhattan');
    return rooms.length > 1 && !areRoomSchedulesEqual(rooms, initialMap) ? rooms[0].id : 'all';
  });
  const [wkLabelEn, setWkLabelEn] = useState('');
  const [wkLabelKo, setWkLabelKo] = useState('');

  const activeDate = selectedDate || todayKey;
  const weekDateKeys = getMondayWeekDateKeys(activeDate);
  const weekStartKey = weekDateKeys[0] || activeDate;
  const weekEndKey = weekDateKeys[weekDateKeys.length - 1] || activeDate;

  useEffect(() => {
    if (!staffPin || activeDate === '2026-01-01') return;
    let cancelled = false;
    const qs =
      viewMode === 'week'
        ? new URLSearchParams({
            startDate: weekStartKey,
            endDate: weekEndKey,
            ...(branchFilter !== 'all' ? { branchId: branchFilter } : {}),
          })
        : new URLSearchParams({ date: activeDate });

    fetch(`/api/bookings/admin?${qs.toString()}`, {
      cache: 'no-store',
      headers: {
        'x-staff-pin': staffPin,
        ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
      },
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) {
          const rawErr = String(data.error || '');
          setErrorMsg(
            lang === 'en' && rawErr.includes('PIN')
              ? 'Invalid Staff Security PIN.'
              : rawErr || (lang === 'ko' ? '예약 목록 조회 실패' : 'Failed to load bookings')
          );
          setLoading(false);
          return;
        }
        setErrorMsg('');
        setBookings(Array.isArray(data.bookings) ? data.bookings : []);
        setBlocks(Array.isArray(data.blocks) ? data.blocks : []);
        if (data.schedule && typeof data.schedule === 'object') {
          if (data.schedule.scheduleMap) {
            setScheduleMap(data.schedule.scheduleMap as DynamicScheduleMap);
          }
          if (Array.isArray(data.schedule.dateOverrides)) {
            setDateOverridesList(data.schedule.dateOverrides as BranchDateOverrideRecord[]);
          }
          if (Array.isArray(data.schedule.weeklySchedules)) {
            setWeeklySchedulesList(data.schedule.weeklySchedules as BranchWeeklyScheduleRecord[]);
          }
        }
        if (data.summary) {
          setSummary({
            totalBookings: data.summary.totalBookings ?? 0,
            activeCount: data.summary.activeCount ?? 0,
            canceledCount: data.summary.canceledCount ?? 0,
            noShowCount: data.summary.noShowCount ?? 0,
            occupiedRoomSlots: data.summary.occupiedRoomSlots ?? 0,
            totalRevenueCents: data.summary.totalRevenueCents ?? 0,
          });
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg(lang === 'ko' ? '네트워크 오류' : 'Network error');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [staffPin, activeDate, viewMode, weekStartKey, weekEndKey, branchFilter, reloadTick, lang, managerEmail]);

  const triggerReload = () => {
    setLoading(true);
    setReloadTick((t) => t + 1);
  };

  const formatDateKeyUs = (dk: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dk);
    return m ? `${m[2]}/${m[3]}/${m[1]}` : dk;
  };

  const formatBookingStatusLabel = (status: string) => {
    if (lang !== 'ko') return status;
    switch (status) {
      case 'CONFIRMED':
        return '확정';
      case 'COMPLETED':
        return '완료';
      case 'CANCELED':
        return '취소됨';
      case 'NO_SHOW':
        return '노쇼';
      case 'HOLD':
        return '대기';
      default:
        return status;
    }
  };

  const handleUpdateBooking = async (
    bookingId: string,
    patch: { newStatus?: string; newRoomId?: string; newStartMin?: number }
  ) => {
    setErrorMsg('');
    const res = await fetch('/api/bookings/admin', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-pin': staffPin,
        ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
      },
      body: JSON.stringify({ bookingId, ...patch }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || '예약 수정 실패');
      return;
    }
    if (patch.newStatus === 'CANCELED' && !showCanceled) {
      setSelectedBooking(null);
    } else {
      setSelectedBooking(data.booking);
    }
    triggerReload();
  };

  const handleCreateBlock = async () => {
    const room = ROOMS.find((r) => r.id === blockRoomId);
    if (!room) return;
    const res = await fetch('/api/bookings/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-pin': staffPin,
        ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
      },
      body: JSON.stringify({
        type: 'block',
        branchId: room.branchId,
        roomId: room.id,
        dateKey: activeDate,
        startMin: blockStartHour * 60,
        endMin: blockStartHour * 60 + blockDurationMin,
        reason: blockReason,
      }),
    });
    if (res.ok) triggerReload();
  };

  const handleDeleteBlock = async (blockId: string) => {
    const res = await fetch('/api/bookings/admin', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-pin': staffPin,
        ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
      },
      body: JSON.stringify({ blockId }),
    });
    if (res.ok) triggerReload();
  };

  const handleManualBooking = async () => {
    const res = await fetch('/api/bookings/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-pin': staffPin,
        ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
      },
      body: JSON.stringify({
        type: 'manual_booking',
        branchId: manualBranch,
        dateKey: activeDate,
        startMin: manualStartMin,
        serviceIds: [manualServiceId],
        customerName: manualName || 'Walk-in Guest',
        customerEmail: manualEmail || 'walkin@kheadspawellness.com',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || (lang === 'ko' ? '수동 예약 생성 실패' : 'Failed to create walk-in booking'));
      return;
    }
    if (data.booking) {
      const created = data.booking as BookingRecord;
      const companions = Array.isArray(data.companionBookings)
        ? (data.companionBookings as BookingRecord[])
        : [];
      setBookings((prev) => [...prev, created, ...companions]);
      setSummary((prev) => ({
        ...prev,
        totalBookings: prev.totalBookings + 1,
        activeCount: prev.activeCount + 1,
        totalRevenueCents: prev.totalRevenueCents + (created.subtotalCents || 0),
      }));
    }
    setManualOpen(false);
    setManualName('');
    setManualEmail('');
    triggerReload();
  };

  const applyScheduleResponse = (scheduleObj: unknown) => {
    if (!scheduleObj || typeof scheduleObj !== 'object') return;
    const s = scheduleObj as {
      scheduleMap?: DynamicScheduleMap;
      dateOverrides?: BranchDateOverrideRecord[];
      weeklySchedules?: BranchWeeklyScheduleRecord[];
    };
    if (s.scheduleMap) setScheduleMap(s.scheduleMap);
    if (Array.isArray(s.dateOverrides)) setDateOverridesList(s.dateOverrides);
    if (Array.isArray(s.weeklySchedules)) setWeeklySchedulesList(s.weeklySchedules);
  };

  const initWeeklyEditor = (
    bId: BranchId,
    nextScheduleMap: DynamicScheduleMap,
    wsList: BranchWeeklyScheduleRecord[]
  ) => {
    const nextRoomMap = getEffectiveRoomWeeklyHoursMap(bId, nextScheduleMap);
    const bRooms = getBranchRooms(bId);
    const differs = bRooms.length > 1 && !areRoomSchedulesEqual(bRooms, nextRoomMap);
    setWkBranch(bId);
    setWkRoomHours(nextRoomMap);
    setWkRoomScope(differs ? bRooms[0].id : 'all');
    const existingWs = wsList.find((w) => w.branchId === bId);
    setWkLabelEn(existingWs?.hoursLabelEn || '');
    setWkLabelKo(existingWs?.hoursLabelKo || '');
  };

  const openScheduleDrawer = (defaultDate?: string, defaultBranch?: 'all' | BranchId) => {
    setScheduleSuccessMsg('');
    setScheduleErrorMsg('');
    setScheduleConflicts([]);
    const targetBranch =
      defaultBranch ?? (branchFilter === 'all' ? 'manhattan' : branchFilter);
    const targetDate = defaultDate || activeDate;
    setOvBranchTarget(targetBranch);
    setOvStartDate(targetDate);
    setOvEndDate('');
    if (targetBranch !== 'all') {
      const existing = getBranchDateOverride(targetBranch, targetDate, scheduleMap);
      const branchRooms = getBranchRooms(targetBranch);
      if (existing) {
        if (existing.hours) {
          setOvMode('open');
          setOvOpenMin(existing.hours.openMin);
          setOvCloseMin(existing.hours.closeMin);
          setOvAllowedRoomIds(
            Array.isArray(existing.allowedRoomIds) && existing.allowedRoomIds.length > 0
              ? existing.allowedRoomIds
              : branchRooms.map((r) => r.id)
          );
        } else {
          setOvMode('closed');
          setOvAllowedRoomIds(branchRooms.map((r) => r.id));
        }
        setOvLabelKo(existing.labelKo || '');
        setOvLabelEn(existing.labelEn || '');
      } else {
        const defaultHours = getBranchHoursForDate(targetBranch, targetDate, scheduleMap);
        setOvMode('open');
        setOvOpenMin(defaultHours?.openMin ?? 10 * 60);
        setOvCloseMin(defaultHours?.closeMin ?? 18 * 60);
        setOvAllowedRoomIds(branchRooms.map((r) => r.id));
        setOvLabelKo('');
        setOvLabelEn('');
      }
      initWeeklyEditor(targetBranch, scheduleMap, weeklySchedulesList);
    }
    setScheduleOpen(true);
  };

  const handleSelectWeeklyBranch = (bId: BranchId) => {
    initWeeklyEditor(bId, scheduleMap, weeklySchedulesList);
    setScheduleErrorMsg('');
    setScheduleSuccessMsg('');
    setScheduleConflicts([]);
  };

  const handleSaveDateOverride = async (overridePayload?: {
    branchId?: 'all' | BranchId;
    dateKey?: string;
    endDateKey?: string;
    mode?: ScheduleOverrideMode | 'reset';
  }) => {
    setScheduleSaving(true);
    setScheduleSuccessMsg('');
    setScheduleErrorMsg('');
    setScheduleConflicts([]);
    const targetBranch = overridePayload?.branchId ?? ovBranchTarget;
    const targetDate = overridePayload?.dateKey ?? (ovStartDate || activeDate);
    const targetMode = overridePayload?.mode ?? ovMode;
    try {
      const res = await fetch('/api/bookings/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-staff-pin': staffPin,
          ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
        },
        body: JSON.stringify({
          type: 'schedule_override',
          branchId: targetBranch,
          dateKey: targetDate,
          endDateKey: overridePayload?.endDateKey ?? (ovEndDate || undefined),
          mode: targetMode,
          hours: targetMode === 'open' ? { openMin: ovOpenMin, closeMin: ovCloseMin } : null,
          allowedRoomIds:
            targetMode === 'open' && targetBranch !== 'all' ? ovAllowedRoomIds : undefined,
          labelKo: overridePayload ? undefined : ovLabelKo.trim() || undefined,
          labelEn: overridePayload ? undefined : ovLabelEn.trim() || undefined,
          updatedBy: managerEmail || 'Staff',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setScheduleErrorMsg(
          data.error || (lang === 'ko' ? '일정 변경 저장 실패' : 'Failed to save schedule override')
        );
        if (Array.isArray(data.conflicts)) {
          setScheduleConflicts(data.conflicts as ScheduleConflictItem[]);
        }
        return;
      }
      applyScheduleResponse(data.schedule);
      setScheduleSuccessMsg(
        lang === 'ko'
          ? `일정 설정이 저장되었습니다. (${targetDate})`
          : `Schedule override saved (${targetDate}).`
      );
      triggerReload();
    } catch {
      setScheduleErrorMsg(lang === 'ko' ? '네트워크 오류' : 'Network error');
    } finally {
      setScheduleSaving(false);
    }
  };

  const handleSaveWeeklySchedule = async () => {
    setScheduleSaving(true);
    setScheduleSuccessMsg('');
    setScheduleErrorMsg('');
    setScheduleConflicts([]);
    const unionWeekly = computeUnionWeeklyHoursFromRooms(wkBranch, wkRoomHours);
    try {
      const res = await fetch('/api/bookings/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-staff-pin': staffPin,
          ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
        },
        body: JSON.stringify({
          type: 'weekly_schedule',
          branchId: wkBranch,
          weeklyHours: unionWeekly,
          roomWeeklyHours: wkRoomHours,
          hoursLabelEn: wkLabelEn.trim() || undefined,
          hoursLabelKo: wkLabelKo.trim() || undefined,
          updatedBy: managerEmail || 'Staff',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setScheduleErrorMsg(
          data.error || (lang === 'ko' ? '정규 영업시간 저장 실패' : 'Failed to save weekly schedule')
        );
        if (Array.isArray(data.conflicts)) {
          setScheduleConflicts(data.conflicts as ScheduleConflictItem[]);
        }
        return;
      }
      applyScheduleResponse(data.schedule);
      setScheduleSuccessMsg(
        lang === 'ko'
          ? `${BRANCHES[wkBranch].nameKo} 정규 영업시간이 업데이트되었습니다.`
          : `Updated regular weekly hours for ${BRANCHES[wkBranch].nameEn}.`
      );
      triggerReload();
    } catch {
      setScheduleErrorMsg(lang === 'ko' ? '네트워크 오류' : 'Network error');
    } finally {
      setScheduleSaving(false);
    }
  };

  const handleResetWeeklySchedule = async () => {
    setScheduleSaving(true);
    setScheduleSuccessMsg('');
    setScheduleErrorMsg('');
    setScheduleConflicts([]);
    try {
      const res = await fetch('/api/bookings/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-staff-pin': staffPin,
          ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
        },
        body: JSON.stringify({
          type: 'reset_weekly_schedule',
          branchId: wkBranch,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setScheduleErrorMsg(
          data.error || (lang === 'ko' ? '기본 영업시간 복원 실패' : 'Failed to reset weekly schedule')
        );
        if (Array.isArray(data.conflicts)) {
          setScheduleConflicts(data.conflicts as ScheduleConflictItem[]);
        }
        return;
      }
      applyScheduleResponse(data.schedule);
      const nextMap = (data.schedule?.scheduleMap || {}) as DynamicScheduleMap;
      const nextList = Array.isArray(data.schedule?.weeklySchedules)
        ? (data.schedule.weeklySchedules as BranchWeeklyScheduleRecord[])
        : [];
      initWeeklyEditor(wkBranch, nextMap, nextList);
      setScheduleSuccessMsg(
        lang === 'ko'
          ? `${BRANCHES[wkBranch].nameKo} 정규 영업시간이 기본값으로 복원되었습니다.`
          : `Reset weekly hours for ${BRANCHES[wkBranch].nameEn} to default.`
      );
      triggerReload();
    } catch {
      setScheduleErrorMsg(lang === 'ko' ? '네트워크 오류' : 'Network error');
    } finally {
      setScheduleSaving(false);
    }
  };

  const isManualSlotAvailable = (
    startMin: number,
    branchOverride?: BranchId,
    serviceOverride?: string,
    dateOverride?: string
  ): boolean => {
    const targetBranch = branchOverride || manualBranch;
    const targetServiceId = serviceOverride || manualServiceId;
    const targetDate = dateOverride || activeDate;
    const svc = getServicesForBranch(targetBranch).find((s) => s.id === targetServiceId);
    const treatmentDur = svc ? svc.durationMin : 60;
    const dur = svc ? svc.durationMin + svc.bufferMin : 75;
    const endMin = startMin + dur;
    const branchRooms = getBranchRoomsForDate(targetBranch, targetDate, scheduleMap);
    const requiredRooms = getRequiredRoomsForServices(targetBranch, [targetServiceId]);
    let availableRoomsCount = 0;
    for (const room of branchRooms) {
      const roomHours = getRoomHoursForDate(targetBranch, room.id, targetDate, scheduleMap);
      if (
        !roomHours ||
        startMin < roomHours.openMin ||
        startMin + treatmentDur > roomHours.closeMin
      ) {
        continue;
      }
      const hasBooking = bookings.some(
        (b) =>
          b.roomId === room.id &&
          (b.status === 'CONFIRMED' || b.status === 'HOLD' || b.status === 'COMPLETED') &&
          startMin < b.occupiedEndMin &&
          b.startMin < endMin
      );
      const hasBlock = blocks.some(
        (blk) =>
          blk.roomId === room.id &&
          startMin < blk.endMin &&
          blk.startMin < endMin
      );
      if (!hasBooking && !hasBlock) {
        availableRoomsCount += 1;
      }
    }
    return availableRoomsCount >= requiredRooms;
  };

  const getManualTimeSlots = (
    branchOverride?: BranchId,
    serviceOverride?: string,
    dateOverride?: string
  ): number[] => {
    const targetBranch = branchOverride || manualBranch;
    const targetServiceId = serviceOverride || manualServiceId;
    const targetDate = dateOverride || activeDate;
    const hours = getBranchHoursForDate(targetBranch, targetDate, scheduleMap);
    if (!hours) return [];
    const svc = getServicesForBranch(targetBranch).find((s) => s.id === targetServiceId);
    const treatmentDur = svc ? svc.durationMin : 60;
    const list: number[] = [];
    for (let m = hours.openMin; m + treatmentDur <= hours.closeMin; m += SLOT_INTERVAL_MIN) {
      list.push(m);
    }
    return list;
  };

  const findFirstAvailableManualSlot = (
    branchOverride?: BranchId,
    serviceOverride?: string,
    dateOverride?: string
  ): number => {
    const candidates = getManualTimeSlots(branchOverride, serviceOverride, dateOverride);
    for (const m of candidates) {
      if (isManualSlotAvailable(m, branchOverride, serviceOverride, dateOverride)) {
        return m;
      }
    }
    return -1;
  };

  const visibleRooms =
    branchFilter === 'all' ? ROOMS : getBranchRooms(branchFilter);
  const visibleRoomIdSet = new Set(visibleRooms.map((r) => r.id));

  // Filter summary metrics strictly to the active branchFilter (All 5 Rooms vs single studio)
  const filteredBookingsForScope = bookings.filter((b) =>
    branchFilter === 'all' ? true : b.branchId === branchFilter || visibleRoomIdSet.has(b.roomId)
  );
  const primaryScopedBookings = filteredBookingsForScope.filter(
    (b) => b.bookingRole !== 'companion'
  );
  const activePrimaryScoped = primaryScopedBookings.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED'
  );
  const activeAllScoped = filteredBookingsForScope.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED'
  );
  const displaySummary =
    branchFilter === 'all'
      ? summary
      : {
          totalBookings: primaryScopedBookings.length,
          activeCount: activePrimaryScoped.length,
          canceledCount: primaryScopedBookings.filter((b) => b.status === 'CANCELED').length,
          noShowCount: primaryScopedBookings.filter((b) => b.status === 'NO_SHOW').length,
          occupiedRoomSlots: activeAllScoped.length,
          totalRevenueCents: activePrimaryScoped.reduce((acc, b) => acc + b.subtotalCents, 0),
        };

  const navigateStep = (deltaDays: number) => {
    const nextDate = shiftDateKey(activeDate, deltaDays);
    setLoading(true);
    setSelectedDate(nextDate);
    if (manualOpen) {
      setManualStartMin(findFirstAvailableManualSlot(manualBranch, manualServiceId, nextDate));
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8]">
        <div className="flex flex-wrap items-center gap-2">
          {/* 일간 / 주간 보기 전환 토글 */}
          <div
            data-testid="room-view-toggle"
            className="inline-flex p-0.5 rounded-xl bg-white border border-[#d6c9bf] text-xs font-semibold"
          >
            <button
              type="button"
              data-testid="room-view-day"
              onClick={() => {
                if (viewMode !== 'day') {
                  setLoading(true);
                  setViewMode('day');
                }
              }}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                viewMode === 'day'
                  ? 'bg-[#061910] text-white shadow-sm'
                  : 'text-[#424844] hover:text-[#061910]'
              }`}
            >
              {lang === 'ko' ? '일간' : 'Daily'}
            </button>
            <button
              type="button"
              data-testid="room-view-week"
              onClick={() => {
                if (viewMode !== 'week') {
                  setLoading(true);
                  setViewMode('week');
                }
              }}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                viewMode === 'week'
                  ? 'bg-[#061910] text-white shadow-sm'
                  : 'text-[#424844] hover:text-[#061910]'
              }`}
            >
              {lang === 'ko' ? '주간 (월~일)' : 'Weekly (Mon–Sun)'}
            </button>
          </div>

          {/* 이전 / 날짜 선택 / 다음 / 오늘 */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="room-nav-prev"
              onClick={() => navigateStep(viewMode === 'week' ? -7 : -1)}
              className="p-2 rounded-xl border border-[#d6c9bf] bg-white hover:bg-stone-50 cursor-pointer"
              title={viewMode === 'week' ? (lang === 'ko' ? '이전 주' : 'Previous week') : (lang === 'ko' ? '이전 날' : 'Previous day')}
            >
              <ChevronLeft className="w-4 h-4 text-[#061910]" />
            </button>

            <div className="flex items-center gap-1.5 bg-white px-3 py-2 rounded-xl border border-[#d6c9bf]">
              <Calendar className="w-4 h-4 text-[#775a19]" />
              <input
                type="date"
                value={activeDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setLoading(true);
                  setSelectedDate(nextDate);
                  if (manualOpen) {
                    setManualStartMin(
                      findFirstAvailableManualSlot(manualBranch, manualServiceId, nextDate)
                    );
                  }
                }}
                className="text-xs font-semibold text-[#061910] focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="room-nav-next"
              onClick={() => navigateStep(viewMode === 'week' ? 7 : 1)}
              className="p-2 rounded-xl border border-[#d6c9bf] bg-white hover:bg-stone-50 cursor-pointer"
              title={viewMode === 'week' ? (lang === 'ko' ? '다음 주' : 'Next week') : (lang === 'ko' ? '다음 날' : 'Next day')}
            >
              <ChevronRight className="w-4 h-4 text-[#061910]" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeDate !== todayKey) {
                  setLoading(true);
                  setSelectedDate(todayKey);
                }
              }}
              className="px-2.5 py-2 rounded-xl border border-[#d6c9bf] bg-white hover:bg-stone-50 text-[11px] font-semibold text-[#061910] cursor-pointer"
            >
              {viewMode === 'week' ? (lang === 'ko' ? '이번 주' : 'This Week') : (lang === 'ko' ? '오늘' : 'Today')}
            </button>
          </div>

          <select
            data-testid="room-branch-filter"
            value={branchFilter}
            onChange={(e) => {
              setLoading(true);
              setBranchFilter(e.target.value as 'all' | BranchId);
            }}
            className="px-3 py-2 rounded-xl border border-[#d6c9bf] bg-white text-xs font-semibold"
          >
            <option value="all">{lang === 'ko' ? '전체 5개 방 보기' : 'All 5 Rooms'}</option>
            <option value="manhattan">{lang === 'ko' ? '맨해튼 (2개 방)' : 'Manhattan (2 Rooms)'}</option>
            <option value="fort-lee">{lang === 'ko' ? '포트리 (2개 방)' : 'Fort Lee (2 Rooms)'}</option>
            <option value="norwood">{lang === 'ko' ? '노우드 (1개 방)' : 'Norwood (1 Room)'}</option>
          </select>

          <button
            type="button"
            onClick={triggerReload}
            className="p-2 rounded-xl border border-[#d6c9bf] bg-white hover:bg-stone-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-[#5c6560]">
              {viewMode === 'week'
                ? lang === 'ko'
                  ? '주간 확정/완료: '
                  : 'Weekly Active: '
                : lang === 'ko'
                  ? '확정/완료: '
                  : 'Active: '}
            </span>
            <strong className="text-[#061910]">{displaySummary.activeCount}</strong>
          </div>
          <div>
            <span className="text-[#5c6560]">{lang === 'ko' ? '취소/노쇼: ' : 'Canceled/No-Show: '}</span>
            <strong className="text-rose-700">
              {displaySummary.canceledCount + displaySummary.noShowCount}
            </strong>
          </div>
          <div>
            <span className="text-[#5c6560]">
              {viewMode === 'week'
                ? lang === 'ko'
                  ? '주간 매출: '
                  : 'Weekly Revenue: '
                : lang === 'ko'
                  ? '매출: '
                  : 'Revenue: '}
            </span>
            <strong className="text-emerald-800">
              {formatCentsUsd(displaySummary.totalRevenueCents)}
            </strong>
          </div>
          <button
            type="button"
            onClick={() => setShowCanceled((v) => !v)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
              showCanceled
                ? 'bg-stone-800 text-white border-stone-800'
                : 'bg-white text-[#5c6560] border-[#d6c9bf]'
            }`}
          >
            {lang === 'ko'
              ? `취소 건 ${showCanceled ? '숨기기' : '보기'} (${displaySummary.canceledCount})`
              : `${showCanceled ? 'Hide' : 'Show'} Canceled (${displaySummary.canceledCount})`}
          </button>
          <button
            type="button"
            onClick={() => {
              if (scheduleOpen) {
                setScheduleOpen(false);
              } else {
                openScheduleDrawer();
              }
            }}
            data-testid="toggle-schedule-drawer"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
              scheduleOpen
                ? 'bg-[#775a19] text-white border-[#775a19]'
                : 'bg-white text-[#775a19] border-[#d6c9bf] hover:bg-amber-50'
            }`}
          >
            <CalendarCog className="w-3.5 h-3.5" />
            <span>{lang === 'ko' ? '영업/휴일 설정' : 'Schedule & Holidays'}</span>
            {dateOverridesList.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  scheduleOpen ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'
                }`}
              >
                {dateOverridesList.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              const nextOpen = !manualOpen;
              if (nextOpen) {
                setManualStartMin(findFirstAvailableManualSlot());
              }
              setManualOpen(nextOpen);
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#061910] text-white font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'ko' ? '수동 예약' : 'Walk-In Booking'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      )}

      {/* Schedule & Holiday Override Drawer */}
      {scheduleOpen && (() => {
        const unionWeeklyPreviewHours = computeUnionWeeklyHoursFromRooms(wkBranch, wkRoomHours);
        const weeklyPreview = buildWeeklyHoursLabels(
          unionWeeklyPreviewHours,
          wkRoomHours,
          wkBranch
        );
        const wkBranchRooms = getBranchRooms(wkBranch);
        const targetRoomIdsForEdit =
          wkRoomScope === 'all' ? wkBranchRooms.map((r) => r.id) : [wkRoomScope];
        const primaryEditedRoomId = targetRoomIdsForEdit[0] || wkBranchRooms[0]?.id;
        const updateWeeklyDayForScope = (dow: number, nextWin: BusinessHoursWindow | null) => {
          setWkRoomHours((prev) => {
            const next = { ...prev };
            for (const rId of targetRoomIdsForEdit) {
              next[rId] = {
                ...(next[rId] || {}),
                [dow]: nextWin ? { openMin: nextWin.openMin, closeMin: nextWin.closeMin } : null,
              };
            }
            return next;
          });
        };
        const staticHolidayItems = STUDIO_IDS.flatMap((bId) => {
          const ovMap = BRANCHES[bId].dateOverrides || {};
          return Object.entries(ovMap)
            .filter(([dk]) => !dateOverridesList.some((d) => d.branchId === bId && d.dateKey === dk))
            .map(([dk, ov]) => ({ branchId: bId, dateKey: dk, override: ov }));
        });
        const selectedBranchRooms =
          ovBranchTarget === 'all' ? [] : getBranchRooms(ovBranchTarget);

        return (
          <div
            data-testid="admin-schedule-drawer"
            className="p-5 rounded-2xl bg-white border border-[#d6c9bf] shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#ece0d8]">
              <div className="flex items-center gap-2">
                <CalendarCog className="w-4 h-4 text-[#775a19]" />
                <h3 className="text-sm font-bold text-[#061910]">
                  {lang === 'ko'
                    ? '휴일 · 특별 오픈 · 정규 영업시간 관리'
                    : 'Holidays, Special Hours & Weekly Schedule'}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-[#fef1e9] p-1 border border-[#ece0d8]">
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleTab('date');
                      setScheduleErrorMsg('');
                      setScheduleSuccessMsg('');
                      setScheduleConflicts([]);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      scheduleTab === 'date'
                        ? 'bg-[#061910] text-white'
                        : 'text-[#5c6560]'
                    }`}
                  >
                    {lang === 'ko' ? '특정 날짜 예외' : 'Date Overrides'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleTab('weekly');
                      setScheduleErrorMsg('');
                      setScheduleSuccessMsg('');
                      setScheduleConflicts([]);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      scheduleTab === 'weekly'
                        ? 'bg-[#061910] text-white'
                        : 'text-[#5c6560]'
                    }`}
                  >
                    {lang === 'ko' ? '정규 요일 영업시간' : 'Weekly Hours'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setScheduleOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-stone-100 text-[#5c6560] cursor-pointer"
                  aria-label="Close schedule drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {scheduleSuccessMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                <span>{scheduleSuccessMsg}</span>
              </div>
            )}

            {scheduleErrorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-2">
                <div className="font-semibold flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-rose-700" />
                  <span>{scheduleErrorMsg}</span>
                </div>
                {scheduleConflicts.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {scheduleConflicts.map((c) => (
                      <div
                        key={c.bookingId}
                        className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white border border-rose-200 text-[11px]"
                      >
                        <div>
                          <strong className="text-rose-900">{c.bookingCode}</strong> ·{' '}
                          <span>{c.dateKey}</span> ·{' '}
                          <span>{formatMinutesLabel(c.startMin)}</span> ·{' '}
                          <span>{c.roomName}</span> · <span>{c.customerName}</span>
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
                            {c.reason === 'branch_closed'
                              ? lang === 'ko'
                                ? '지점 휴무 충돌'
                                : 'Studio Closed'
                              : c.reason === 'outside_hours'
                                ? lang === 'ko'
                                  ? '영업시간 외'
                                  : 'Outside Hours'
                                : lang === 'ko'
                                  ? '미운영 룸'
                                  : 'Room Closed'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setLoading(true);
                            setSelectedDate(c.dateKey);
                          }}
                          className="px-2 py-1 rounded bg-[#061910] text-white text-[10px] font-semibold cursor-pointer"
                        >
                          {lang === 'ko' ? '해당 날짜 보기' : 'Jump to Date'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {scheduleTab === 'date' ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1 text-[#061910]">
                      {lang === 'ko' ? '대상 지점' : 'Studio'}
                    </label>
                    <select
                      value={ovBranchTarget}
                      onChange={(e) => {
                        const val = e.target.value as 'all' | BranchId;
                        setOvBranchTarget(val);
                        if (val !== 'all') {
                          setOvAllowedRoomIds(getBranchRooms(val).map((r) => r.id));
                        }
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs bg-white"
                    >
                      <option value="manhattan">{lang === 'ko' ? '맨해튼' : 'Manhattan'}</option>
                      <option value="fort-lee">{lang === 'ko' ? '포트리' : 'Fort Lee'}</option>
                      <option value="norwood">{lang === 'ko' ? '노우드' : 'Norwood'}</option>
                      <option value="all">
                        {lang === 'ko' ? '전체 3개 지점 일괄' : 'All 3 Studios'}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold mb-1 text-[#061910]">
                      {lang === 'ko' ? '적용 날짜 (시작일)' : 'Date (Start)'}
                    </label>
                    <input
                      type="date"
                      value={ovStartDate || activeDate}
                      onChange={(e) => setOvStartDate(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold mb-1 text-[#061910]">
                      {lang === 'ko' ? '종료일 (연휴 일괄 선택)' : 'End Date (Optional Range)'}
                    </label>
                    <input
                      type="date"
                      value={ovEndDate}
                      min={ovStartDate || activeDate}
                      onChange={(e) => setOvEndDate(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold mb-1 text-[#061910]">
                      {lang === 'ko' ? '운영 상태' : 'Schedule Mode'}
                    </label>
                    <select
                      value={ovMode}
                      onChange={(e) => setOvMode(e.target.value as ScheduleOverrideMode)}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs bg-white font-semibold"
                    >
                      <option value="open">
                        {lang === 'ko' ? '특별 오픈 / 영업시간 변경' : 'Special Open / Custom Hours'}
                      </option>
                      <option value="closed">
                        {lang === 'ko' ? '임시 휴무 (예약 차단)' : 'Special Closure (Closed)'}
                      </option>
                      <option value="inherit_weekly">
                        {lang === 'ko'
                          ? '정규 요일 일정 적용 (기본 휴일 해제)'
                          : 'Use Regular Weekly Hours (Override Holiday)'}
                      </option>
                    </select>
                  </div>
                </div>

                {ovMode === 'open' && (
                  <div className="p-4 rounded-xl bg-[#fff8f5] border border-[#ece0d8] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">
                          {lang === 'ko' ? '오픈 시간' : 'Open Time'}
                        </label>
                        <select
                          value={ovOpenMin}
                          onChange={(e) => setOvOpenMin(Number(e.target.value))}
                          className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs bg-white"
                        >
                          {SCHEDULE_TIME_OPTIONS.slice(0, -4).map((m) => (
                            <option key={m} value={m}>
                              {formatMinutesLabel(m)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">
                          {lang === 'ko' ? '마감 시간' : 'Close Time'}
                        </label>
                        <select
                          value={ovCloseMin}
                          onChange={(e) => setOvCloseMin(Number(e.target.value))}
                          className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs bg-white"
                        >
                          {SCHEDULE_TIME_OPTIONS.slice(4).map((m) => (
                            <option key={m} value={m}>
                              {formatMinutesLabel(m)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {selectedBranchRooms.length > 1 && (
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold mb-1">
                            {lang === 'ko' ? '오픈할 룸 선택' : 'Open Rooms'}
                          </label>
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            {selectedBranchRooms.map((rm) => {
                              const checked = ovAllowedRoomIds.includes(rm.id);
                              return (
                                <label
                                  key={rm.id}
                                  className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const next = e.target.checked
                                        ? [...ovAllowedRoomIds, rm.id]
                                        : ovAllowedRoomIds.filter((id) => id !== rm.id);
                                      setOvAllowedRoomIds(next);
                                    }}
                                  />
                                  <span>{rm.name}</span>
                                </label>
                              );
                            })}
                          </div>
                          {ovAllowedRoomIds.length === 1 && (
                            <p className="text-[10px] text-amber-800 mt-1">
                              {lang === 'ko'
                                ? '※ 1개 룸만 오픈 시 2인(for Two) 동시 시술은 자동 비활성화됩니다.'
                                : '※ With 1 room open, 2-guest (for Two) treatments are automatically blocked.'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {ovMode !== 'inherit_weekly' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        {lang === 'ko'
                          ? '한국어 안내 문구 (선택 · 미입력 시 자동 생성)'
                          : 'Korean Notice Label (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={ovLabelKo}
                        onChange={(e) => setOvLabelKo(e.target.value)}
                        placeholder={
                          ovMode === 'closed'
                            ? '예: 설날 임시 휴무'
                            : '예: 연휴 특별 오픈 (오전 10시–오후 6시)'
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        {lang === 'ko'
                          ? '영어 안내 문구 (선택 · 미입력 시 자동 생성)'
                          : 'English Notice Label (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={ovLabelEn}
                        onChange={(e) => setOvLabelEn(e.target.value)}
                        placeholder={
                          ovMode === 'closed'
                            ? 'e.g., Closed for Holiday'
                            : 'e.g., Special Holiday Hours (10 AM–6 PM)'
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] text-xs"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={scheduleSaving}
                    onClick={() => handleSaveDateOverride()}
                    className="px-4 py-2 rounded-xl bg-[#061910] text-white text-xs font-semibold hover:bg-[#1b2e24] disabled:opacity-50 cursor-pointer"
                  >
                    {scheduleSaving
                      ? lang === 'ko'
                        ? '저장 중...'
                        : 'Saving...'
                      : lang === 'ko'
                        ? '날짜 설정 저장'
                        : 'Save Date Override'}
                  </button>
                  <button
                    type="button"
                    disabled={scheduleSaving}
                    onClick={() => handleSaveDateOverride({ mode: 'reset' })}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#d6c9bf] bg-white text-xs font-semibold text-[#5c6560] hover:bg-stone-50 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{lang === 'ko' ? '기본 설정으로 복원' : 'Reset to Default'}</span>
                  </button>
                </div>

                {/* Active Overrides & Built-in Holidays */}
                <div className="pt-3 border-t border-[#ece0d8] space-y-2">
                  <div className="text-xs font-bold text-[#061910]">
                    {lang === 'ko'
                      ? `등록된 날짜 예외 (${dateOverridesList.length}건)`
                      : `Configured Date Overrides (${dateOverridesList.length})`}
                  </div>
                  {dateOverridesList.length === 0 && staticHolidayItems.length === 0 ? (
                    <p className="text-[11px] text-[#737874]">
                      {lang === 'ko'
                        ? '등록된 날짜 예외가 없습니다.'
                        : 'No date overrides configured.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {dateOverridesList.map((ov) => (
                        <div
                          key={ov.id}
                          className="p-3 rounded-xl border border-[#ece0d8] bg-[#fffaf6] flex items-start justify-between gap-2 text-[11px]"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <strong className="text-[#061910]">
                                {lang === 'ko'
                                  ? BRANCHES[ov.branchId].nameKo
                                  : BRANCHES[ov.branchId].nameEn}
                              </strong>
                              <span className="font-mono text-[#775a19] font-semibold">
                                {ov.dateKey}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  ov.mode === 'open'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : ov.mode === 'closed'
                                      ? 'bg-rose-100 text-rose-900'
                                      : 'bg-sky-100 text-sky-900'
                                }`}
                              >
                                {ov.mode === 'open'
                                  ? lang === 'ko'
                                    ? '특별오픈'
                                    : 'Special Open'
                                  : ov.mode === 'closed'
                                    ? lang === 'ko'
                                      ? '임시휴무'
                                      : 'Closed'
                                    : lang === 'ko'
                                      ? '정규일정적용'
                                      : 'Weekly Hours'}
                              </span>
                            </div>
                            <div className="text-[#424844] truncate">
                              {lang === 'ko' ? ov.labelKo : ov.labelEn}
                            </div>
                            <div className="text-[10px] text-[#8a8078]">
                              {ov.hours
                                ? `${formatMinutesLabel(ov.hours.openMin)}–${formatMinutesLabel(ov.hours.closeMin)}`
                                : lang === 'ko'
                                  ? '휴무'
                                  : 'Closed'}{' '}
                              · {ov.updatedBy}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setLoading(true);
                                setSelectedDate(ov.dateKey);
                                openScheduleDrawer(ov.dateKey, ov.branchId);
                              }}
                              className="px-2 py-1 rounded border border-[#d6c9bf] bg-white text-[10px] font-semibold cursor-pointer"
                            >
                              {lang === 'ko' ? '수정' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              disabled={scheduleSaving}
                              onClick={() =>
                                handleSaveDateOverride({
                                  branchId: ov.branchId,
                                  dateKey: ov.dateKey,
                                  endDateKey: '',
                                  mode: 'reset',
                                })
                              }
                              className="px-2 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[10px] font-semibold cursor-pointer"
                            >
                              {lang === 'ko' ? '복원' : 'Reset'}
                            </button>
                          </div>
                        </div>
                      ))}
                      {staticHolidayItems.map((item) => (
                        <div
                          key={`static-${item.branchId}-${item.dateKey}`}
                          className="p-3 rounded-xl border border-stone-200 bg-stone-50 flex items-start justify-between gap-2 text-[11px]"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <strong className="text-[#061910]">
                                {lang === 'ko'
                                  ? BRANCHES[item.branchId].nameKo
                                  : BRANCHES[item.branchId].nameEn}
                              </strong>
                              <span className="font-mono text-stone-700 font-semibold">
                                {item.dateKey}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 text-[10px] font-semibold">
                                {lang === 'ko' ? '기본 공휴일' : 'Default Holiday'}
                              </span>
                            </div>
                            <div className="text-stone-600 truncate">
                              {lang === 'ko' ? item.override.labelKo : item.override.labelEn}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setOvBranchTarget(item.branchId);
                              setOvStartDate(item.dateKey);
                              setOvEndDate('');
                              setOvMode('open');
                              setOvOpenMin(10 * 60);
                              setOvCloseMin(18 * 60);
                              setOvAllowedRoomIds(getBranchRooms(item.branchId).map((r) => r.id));
                            }}
                            className="px-2 py-1 rounded border border-[#d6c9bf] bg-white text-[10px] font-semibold cursor-pointer shrink-0"
                          >
                            {lang === 'ko' ? '오픈으로 변경' : 'Open Instead'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {STUDIO_IDS.map((bId) => {
                    const active = wkBranch === bId;
                    const hasCustom = weeklySchedulesList.some((w) => w.branchId === bId);
                    return (
                      <button
                        key={bId}
                        type="button"
                        onClick={() => handleSelectWeeklyBranch(bId)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                          active
                            ? 'bg-[#061910] text-white border-[#061910]'
                            : 'bg-white text-[#424844] border-[#d6c9bf]'
                        }`}
                      >
                        <span>{lang === 'ko' ? BRANCHES[bId].nameKo : BRANCHES[bId].nameEn}</span>
                        {hasCustom && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              active ? 'bg-amber-400 text-[#061910]' : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {lang === 'ko' ? '수정됨' : 'Custom'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {wkBranchRooms.length > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#fef1e9]/60 border border-[#ece0d8]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-[#775a19] mr-1">
                        {lang === 'ko' ? '설정 대상 룸:' : 'Edit Room:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setWkRoomScope('all')}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          wkRoomScope === 'all'
                            ? 'bg-[#061910] text-white border-[#061910]'
                            : 'bg-white text-[#424844] border-[#d6c9bf]'
                        }`}
                      >
                        {lang === 'ko' ? '전체 룸 공통' : 'All Rooms'}
                      </button>
                      {wkBranchRooms.map((rm) => (
                        <button
                          key={rm.id}
                          type="button"
                          onClick={() => setWkRoomScope(rm.id)}
                          data-testid={`weekly-room-tab-${rm.id}`}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            wkRoomScope === rm.id
                              ? 'bg-[#775a19] text-white border-[#775a19]'
                              : 'bg-white text-[#424844] border-[#d6c9bf]'
                          }`}
                        >
                          {rm.name}
                        </button>
                      ))}
                    </div>
                    {wkRoomScope !== 'all' && (
                      <button
                        type="button"
                        onClick={() => {
                          const src = wkRoomHours[wkRoomScope] || {};
                          setWkRoomHours((prev) => {
                            const next = { ...prev };
                            for (const rm of wkBranchRooms) {
                              const cloned: Record<number, BusinessHoursWindow | null> = {};
                              for (let d = 0; d <= 6; d += 1) {
                                const w = src[d];
                                cloned[d] = w ? { openMin: w.openMin, closeMin: w.closeMin } : null;
                              }
                              next[rm.id] = cloned;
                            }
                            return next;
                          });
                        }}
                        className="px-2.5 py-1 rounded-lg border border-[#d6c9bf] bg-white text-[10px] font-semibold text-[#5c6560] hover:bg-stone-50 cursor-pointer"
                      >
                        {lang === 'ko' ? '이 룸 설정을 전체 룸에 복사' : 'Copy to All Rooms'}
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {WEEKDAY_ROWS.map((row) => {
                    const win = (primaryEditedRoomId && wkRoomHours[primaryEditedRoomId]?.[row.dow]) ?? null;
                    const isOpen = Boolean(win);
                    const openRoomCount = wkBranchRooms.filter((r) =>
                      Boolean(wkRoomHours[r.id]?.[row.dow])
                    ).length;
                    const roomsDifferOnDay =
                      wkBranchRooms.length > 1 &&
                      wkBranchRooms.some((r) => {
                        const a = wkRoomHours[wkBranchRooms[0].id]?.[row.dow] ?? null;
                        const b = wkRoomHours[r.id]?.[row.dow] ?? null;
                        return (
                          Boolean(a) !== Boolean(b) ||
                          (a && b && (a.openMin !== b.openMin || a.closeMin !== b.closeMin))
                        );
                      });
                    return (
                      <div
                        key={row.dow}
                        className="p-2.5 rounded-xl border border-[#ece0d8] bg-[#fffaf6] space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 font-semibold text-[#061910] min-w-[92px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isOpen}
                              onChange={(e) => {
                                const nextChecked = e.target.checked;
                                updateWeeklyDayForScope(
                                  row.dow,
                                  nextChecked
                                    ? { openMin: 10 * 60, closeMin: 18 * 60 }
                                    : null
                                );
                              }}
                            />
                            <span>{lang === 'ko' ? row.ko : row.en}</span>
                          </label>

                          {isOpen && win ? (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={win.openMin}
                                onChange={(e) => {
                                  const openMin = Number(e.target.value);
                                  updateWeeklyDayForScope(row.dow, {
                                    openMin,
                                    closeMin: win.closeMin,
                                  });
                                }}
                                className="px-2 py-1 rounded-lg border border-[#d6c9bf] bg-white text-[11px]"
                              >
                                {SCHEDULE_TIME_OPTIONS.slice(0, -4).map((m) => (
                                  <option key={m} value={m}>
                                    {formatMinutesLabel(m)}
                                  </option>
                                ))}
                              </select>
                              <span className="text-[#737874]">–</span>
                              <select
                                value={win.closeMin}
                                onChange={(e) => {
                                  const closeMin = Number(e.target.value);
                                  updateWeeklyDayForScope(row.dow, {
                                    openMin: win.openMin,
                                    closeMin,
                                  });
                                }}
                                className="px-2 py-1 rounded-lg border border-[#d6c9bf] bg-white text-[11px]"
                              >
                                {SCHEDULE_TIME_OPTIONS.slice(4).map((m) => (
                                  <option key={m} value={m}>
                                    {formatMinutesLabel(m)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-stone-500">
                              {lang === 'ko' ? '정기 휴무' : 'Closed'}
                            </span>
                          )}
                        </div>
                        {wkBranchRooms.length > 1 && (
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#737874] pl-5">
                            <span>
                              {wkBranchRooms
                                .map((r) => {
                                  const rw = wkRoomHours[r.id]?.[row.dow];
                                  const shortName = r.name.replace(/^.*(Room \d+).*$/, '$1');
                                  return rw
                                    ? `${shortName}: ${formatMinutesLabel(rw.openMin)}–${formatMinutesLabel(rw.closeMin)}`
                                    : `${shortName}: ${lang === 'ko' ? '휴무' : 'Closed'}`;
                                })
                                .join(' · ')}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-semibold ${
                                openRoomCount >= 2
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : openRoomCount === 1
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-stone-200 text-stone-700'
                              }`}
                            >
                              {openRoomCount >= 2
                                ? lang === 'ko'
                                  ? '2룸 (2인 가능)'
                                  : '2 Rooms (Duo OK)'
                                : openRoomCount === 1
                                  ? lang === 'ko'
                                    ? '1룸 (1인 전용)'
                                    : '1 Room (Single Only)'
                                  : lang === 'ko'
                                    ? '전체 휴무'
                                    : 'Closed'}
                              {wkRoomScope === 'all' && roomsDifferOnDay
                                ? lang === 'ko'
                                  ? ' · 상이'
                                  : ' · Varies'
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="p-3 rounded-xl bg-[#fef1e9]/60 border border-[#ece0d8] space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#775a19]">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ko' ? '고객 화면 영업시간 안내 문구' : 'Displayed Hours Summary'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={wkLabelKo}
                      onChange={(e) => setWkLabelKo(e.target.value)}
                      placeholder={weeklyPreview.hoursLabelKo}
                      className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white text-[11px]"
                    />
                    <input
                      type="text"
                      value={wkLabelEn}
                      onChange={(e) => setWkLabelEn(e.target.value)}
                      placeholder={weeklyPreview.hoursLabelEn}
                      className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf] bg-white text-[11px]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={scheduleSaving}
                    onClick={handleSaveWeeklySchedule}
                    className="px-4 py-2 rounded-xl bg-[#061910] text-white text-xs font-semibold hover:bg-[#1b2e24] disabled:opacity-50 cursor-pointer"
                  >
                    {scheduleSaving
                      ? lang === 'ko'
                        ? '저장 중...'
                        : 'Saving...'
                      : lang === 'ko'
                        ? '정규 영업시간 저장'
                        : 'Save Weekly Hours'}
                  </button>
                  <button
                    type="button"
                    disabled={scheduleSaving}
                    onClick={handleResetWeeklySchedule}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#d6c9bf] bg-white text-xs font-semibold text-[#5c6560] hover:bg-stone-50 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{lang === 'ko' ? '기본 영업시간으로 복원' : 'Reset to Default'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Manual Booking Drawer */}
      {manualOpen && (
        <div className="p-4 rounded-2xl bg-white border border-[#d6c9bf] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
          <div>
            <label className="block text-[11px] font-semibold mb-1">
              {lang === 'ko' ? '지점' : 'Studio'}
            </label>
            <select
              value={manualBranch}
              onChange={(e) => {
                const b = e.target.value as BranchId;
                setManualBranch(b);
                const svcs = getServicesForBranch(b).filter((s) => !s.isAddon);
                const nextSvcId = svcs[0]?.id || manualServiceId;
                if (svcs[0]) setManualServiceId(nextSvcId);
                setManualStartMin(findFirstAvailableManualSlot(b, nextSvcId));
              }}
              className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs"
            >
              <option value="manhattan">{lang === 'ko' ? '맨해튼' : 'Manhattan'}</option>
              <option value="fort-lee">{lang === 'ko' ? '포트리' : 'Fort Lee'}</option>
              <option value="norwood">{lang === 'ko' ? '노우드' : 'Norwood'}</option>
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-[11px] font-semibold mb-1">
              {lang === 'ko' ? '시술' : 'Service'}
            </label>
            <select
              value={manualServiceId}
              onChange={(e) => {
                const nextSvcId = e.target.value;
                setManualServiceId(nextSvcId);
                setManualStartMin(findFirstAvailableManualSlot(manualBranch, nextSvcId));
              }}
              className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs"
            >
              {getServicesForBranch(manualBranch)
                .filter((s) => !s.isAddon)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === 'ko' ? s.nameKo : s.nameEn}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">
              {lang === 'ko' ? '시간' : 'Time'}
            </label>
            <select
              value={manualStartMin}
              onChange={(e) => setManualStartMin(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs"
            >
              {manualStartMin === -1 && (
                <option value={-1} disabled>
                  {isBranchClosedOnDate(manualBranch, activeDate, scheduleMap)
                    ? lang === 'ko'
                      ? '지점 휴무일 (예약 불가)'
                      : 'Studio Closed on this date'
                    : lang === 'ko'
                      ? '예약 가능 시간 없음'
                      : 'No available times'}
                </option>
              )}
              {getManualTimeSlots().map((m) => {
                const avail = isManualSlotAvailable(m);
                return (
                  <option key={m} value={m} disabled={!avail}>
                    {formatMinutesLabel(m)}
                    {!avail ? (lang === 'ko' ? ' (만실/차단)' : ' (Full/Blocked)') : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">
              {lang === 'ko' ? '고객 성함' : 'Guest Name'}
            </label>
            <input
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder={lang === 'ko' ? '현장 방문 고객 (Walk-in)' : 'Walk-in Guest'}
              className="w-full px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs"
            />
          </div>
          <button
            type="button"
            disabled={manualStartMin < 0}
            onClick={handleManualBooking}
            className="py-2 px-4 rounded-lg bg-[#061910] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            {lang === 'ko' ? '등록' : 'Create'}
          </button>
          {isBranchClosedOnDate(manualBranch, activeDate, scheduleMap) && (() => {
            const notice = getBranchHoursNoticeForDate(manualBranch, activeDate, scheduleMap);
            return (
              <div className="sm:col-span-2 lg:col-span-6 text-[11px] px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium">
                {lang === 'ko'
                  ? `선택한 날짜(${activeDate})는 ${BRANCHES[manualBranch].nameKo} 휴무일입니다. (${notice.labelKo})`
                  : `${BRANCHES[manualBranch].nameEn} is closed on ${activeDate}. (${notice.labelEn})`}
              </div>
            );
          })()}
          {(() => {
            const selectedManualSvc = getServicesForBranch(manualBranch).find(
              (s) => s.id === manualServiceId
            );
            if (!selectedManualSvc?.isForTwo) return null;
            const openRoomsForDate = getBranchRoomsForDate(manualBranch, activeDate, scheduleMap);
            if (openRoomsForDate.length < 2 && !isBranchClosedOnDate(manualBranch, activeDate, scheduleMap)) {
              const notice = getBranchHoursNoticeForDate(manualBranch, activeDate, scheduleMap);
              return (
                <div className="sm:col-span-2 lg:col-span-6 text-[11px] px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {lang === 'ko'
                      ? `선택한 날짜(${activeDate})는 ${openRoomsForDate.length}개 방만 운영되어 2인(for Two) 동시 시술을 등록할 수 없습니다. (${notice.labelKo})`
                      : `Only ${openRoomsForDate.length} room is open on ${activeDate}, so 2-room 'for Two' bookings cannot be created. (${notice.labelEn})`}
                  </span>
                </div>
              );
            }
            return (
              <div className="sm:col-span-2 lg:col-span-6 text-[11px] px-3 py-2 rounded-lg bg-[#fef1e9] border border-[#e5c9a8] text-[#775a19] font-medium flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lang === 'ko'
                    ? '2인(for Two) 90분 시술: 가용 룸 2개(대표 예약 + $0 동반 룸)가 동시에 자동 생성됩니다.'
                    : 'For Two (90 min): Automatically books 2 rooms (Primary + $0 Duo Companion Room).'}
                </span>
              </div>
            );
          })()}
        </div>
      )}

      {/* Weekly View (5 Rooms x Mon-Sun 7 Days) OR Daily View (5-Room Columns) */}
      {viewMode === 'week' ? (
        <div data-testid="weekly-room-calendar" className="space-y-4">
          {/* Weekly Range & Totals Strip */}
          <div
            data-testid="weekly-summary-bar"
            className="p-3.5 rounded-2xl bg-[#f4f8f5] border border-[#d1e8d9] flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-[#061910] text-white text-[10px] font-bold uppercase tracking-wider">
                {lang === 'ko' ? '주간 보기' : 'Weekly View'}
              </span>
              <strong className="text-[#061910]">
                {formatDateKeyUs(weekStartKey)} – {formatDateKeyUs(weekEndKey)}
              </strong>
              <span className="text-[#5c6560]">
                ({lang === 'ko'
                  ? `월~일 · ${visibleRooms.length}개 룸`
                  : `Mon–Sun · ${visibleRooms.length} ${visibleRooms.length === 1 ? 'Room' : 'Rooms'}`})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span>
                <span className="text-[#5c6560]">{lang === 'ko' ? '주간 예약: ' : 'Weekly Bookings: '}</span>
                <strong className="text-[#061910]">{displaySummary.activeCount}</strong>
              </span>
              <span>
                <span className="text-[#5c6560]">{lang === 'ko' ? '룸 슬롯: ' : 'Room Slots: '}</span>
                <strong className="text-[#061910]">{displaySummary.occupiedRoomSlots}</strong>
              </span>
              <span>
                <span className="text-[#5c6560]">{lang === 'ko' ? '주간 총 매출: ' : 'Weekly Total: '}</span>
                <strong className="text-emerald-800">
                  {formatCentsUsd(displaySummary.totalRevenueCents)}
                </strong>
              </span>
            </div>
          </div>

          {/* 5 Rooms x Mon-Sun 7-Day Matrix */}
          <div className="overflow-x-auto rounded-2xl border border-[#ece0d8] bg-white">
            <table className="w-full min-w-[960px] text-left border-collapse table-fixed">
              <thead>
                <tr className="bg-[#fef1e9] border-b border-[#ece0d8] text-[11px] text-[#061910]">
                  <th className="w-[155px] py-3 px-3 font-bold border-r border-[#ece0d8] sticky left-0 z-10 bg-[#fef1e9]">
                    {lang === 'ko' ? '룸 / 지점' : 'Room / Studio'}
                  </th>
                  {weekDateKeys.map((dk, idx) => {
                    const isToday = dk === todayKey;
                    const dayActiveCount = filteredBookingsForScope.filter(
                      (b) =>
                        b.dateKey === dk &&
                        b.bookingRole !== 'companion' &&
                        (b.status === 'CONFIRMED' || b.status === 'COMPLETED')
                    ).length;
                    return (
                      <th
                        key={dk}
                        className={`py-2.5 px-2 font-bold border-r border-[#ece0d8] text-center ${
                          isToday ? 'bg-[#ffdea5]/45' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setLoading(true);
                            setSelectedDate(dk);
                            setViewMode('day');
                          }}
                          className="w-full flex flex-col items-center gap-0.5 hover:text-[#775a19] transition cursor-pointer"
                          title={lang === 'ko' ? '일간 보기로 열기' : 'Open daily view'}
                        >
                          <span className="text-[10px] uppercase tracking-wider text-[#775a19]">
                            {lang === 'ko' ? WEEKDAY_LABELS_KO[idx] : WEEKDAY_LABELS_EN[idx]}
                          </span>
                          <span className="text-xs font-bold text-[#061910]">
                            {formatShortMonthDay(dk)}
                          </span>
                          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-white/80 border border-[#ece0d8] text-[#5c6560]">
                            {lang === 'ko' ? `${dayActiveCount}건` : `${dayActiveCount} bk`}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                  <th className="w-[115px] py-3 px-2.5 font-bold text-right bg-[#f8ece4]">
                    {lang === 'ko' ? '주간 합계' : 'Weekly Total'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ece0d8] text-[11px]">
                {visibleRooms.map((room) => {
                  const roomWeekBookingsAll = bookings.filter((b) => b.roomId === room.id);
                  const roomWeekActiveSlots = roomWeekBookingsAll.filter(
                    (b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED'
                  );
                  const roomWeekRevenueCents = roomWeekActiveSlots
                    .filter((b) => b.bookingRole !== 'companion')
                    .reduce((acc, b) => acc + b.subtotalCents, 0);

                  return (
                    <tr key={room.id} data-testid={`weekly-room-row-${room.id}`} className="align-top">
                      <td className="py-3 px-3 border-r border-[#ece0d8] sticky left-0 z-10 bg-white">
                        <div className="font-bold text-[#061910] flex items-center gap-1">
                          <DoorOpen className="w-3.5 h-3.5 text-[#775a19] shrink-0" />
                          <span className="truncate">{room.name}</span>
                        </div>
                        <div className="text-[10px] text-[#737874] mt-0.5">
                          {lang === 'ko' ? BRANCHES[room.branchId].nameKo : BRANCHES[room.branchId].nameEn}
                        </div>
                      </td>

                      {weekDateKeys.map((dk) => {
                        const cellBookings = bookings.filter(
                          (b) =>
                            b.roomId === room.id &&
                            b.dateKey === dk &&
                            (showCanceled || b.status !== 'CANCELED')
                        );
                        const cellBlocks = blocks.filter(
                          (blk) => blk.roomId === room.id && blk.dateKey === dk
                        );
                        const closed =
                          dk !== '2026-01-01' && isRoomClosedOnDate(room.branchId, room.id, dk);
                        const isToday = dk === todayKey;

                        return (
                          <td
                            key={dk}
                            data-room-closed={closed ? 'true' : 'false'}
                            className={`p-1.5 border-r border-[#ece0d8] min-h-[84px] ${
                              closed
                                ? 'bg-stone-50/90'
                                : isToday
                                  ? 'bg-[#fff8f0]'
                                  : 'bg-white'
                            }`}
                          >
                            <div className="space-y-1">
                              {cellBlocks.map((blk) => (
                                <div
                                  key={blk.id}
                                  className="px-1.5 py-1 rounded-lg bg-stone-100 border border-stone-300 text-[10px] flex items-center justify-between gap-1"
                                >
                                  <span className="truncate text-stone-700 font-semibold">
                                    {formatMinutesLabel(blk.startMin)} {blk.reason}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBlock(blk.id)}
                                    className="text-rose-600 cursor-pointer shrink-0"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ))}

                              {cellBookings.length === 0 && cellBlocks.length === 0 ? (
                                closed ? (
                                  <div className="py-3 text-center text-[10px] font-medium text-stone-400">
                                    {lang === 'ko' ? '휴무' : 'Closed'}
                                  </div>
                                ) : (
                                  <div className="py-3 text-center text-[10px] text-stone-300">
                                    —
                                  </div>
                                )
                              ) : (
                                cellBookings.map((bk) => {
                                  const isCompanion = bk.bookingRole === 'companion';
                                  const pillTone = isCompanion
                                    ? bk.status === 'CONFIRMED'
                                      ? 'bg-indigo-50 border-dashed border-indigo-300 text-indigo-950 hover:border-indigo-500'
                                      : bk.status === 'COMPLETED'
                                        ? 'bg-amber-50 border-dashed border-amber-300 text-amber-950'
                                        : 'bg-stone-100 border-dashed border-stone-300 text-stone-500 opacity-65'
                                    : bk.status === 'CONFIRMED'
                                      ? 'bg-emerald-50 border-emerald-200 text-[#061910] hover:border-emerald-500'
                                      : bk.status === 'COMPLETED'
                                        ? 'bg-amber-50 border-amber-200 text-[#061910]'
                                        : 'bg-stone-100 border-stone-200 text-stone-500 opacity-65';
                                  return (
                                    <button
                                      key={bk.id}
                                      type="button"
                                      onClick={() => setSelectedBooking(bk)}
                                      className={`w-full text-left px-1.5 py-1 rounded-lg border text-[10px] leading-tight space-y-0.5 cursor-pointer transition ${pillTone}`}
                                    >
                                      <div className="flex items-center justify-between gap-1 font-bold">
                                        <span className="truncate">{formatMinutesLabel(bk.startMin)}</span>
                                        {isCompanion && <Link2 className="w-2.5 h-2.5 text-indigo-700 shrink-0" />}
                                      </div>
                                      <div className="font-semibold truncate">{bk.customerName}</div>
                                      <div className="text-[9px] text-[#5c6560] truncate">
                                        {bk.items[0]?.nameEn || ''}
                                      </div>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </td>
                        );
                      })}

                      <td className="py-3 px-2.5 text-right bg-[#fef1e9]/45 whitespace-nowrap">
                        <div className="font-bold text-[#061910]">
                          {lang === 'ko'
                            ? `${roomWeekActiveSlots.length}슬롯`
                            : `${roomWeekActiveSlots.length} ${roomWeekActiveSlots.length === 1 ? 'slot' : 'slots'}`}
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-800 mt-0.5">
                          {formatCentsUsd(roomWeekRevenueCents)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr
                  data-testid="weekly-totals-row"
                  className="bg-[#f8ece4] border-t-2 border-[#e5c9a8] text-[11px] font-bold text-[#061910]"
                >
                  <td className="py-2.5 px-3 border-r border-[#ece0d8] sticky left-0 z-10 bg-[#f8ece4]">
                    {lang === 'ko' ? '일별 합계' : 'Daily Totals'}
                  </td>
                  {weekDateKeys.map((dk) => {
                    const dayPrimaryActive = primaryScopedBookings.filter(
                      (b) =>
                        b.dateKey === dk &&
                        (b.status === 'CONFIRMED' || b.status === 'COMPLETED')
                    );
                    const dayRev = dayPrimaryActive.reduce((acc, b) => acc + b.subtotalCents, 0);
                    return (
                      <td key={dk} className="py-2.5 px-2 border-r border-[#ece0d8] text-center">
                        <div className="text-[#061910]">
                          {lang === 'ko' ? `${dayPrimaryActive.length}건` : `${dayPrimaryActive.length}`}
                        </div>
                        <div className="text-[10px] text-emerald-800 font-semibold">
                          {formatCentsUsd(dayRev)}
                        </div>
                      </td>
                    );
                  })}
                  <td className="py-2.5 px-2.5 text-right bg-[#ffdea5]/45 whitespace-nowrap">
                    <div className="text-[#061910]">
                      {lang === 'ko' ? `총 ${displaySummary.activeCount}건` : `${displaySummary.activeCount} Total`}
                    </div>
                    <div className="text-[11px] text-emerald-900 font-extrabold">
                      {formatCentsUsd(displaySummary.totalRevenueCents)}
                    </div>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
      /* 5-Room Columns (Daily View) */
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {visibleRooms.map((room) => {
          const roomBookings = bookings.filter(
            (b) => b.roomId === room.id && (showCanceled || b.status !== 'CANCELED')
          );
          const roomBlocks = blocks.filter((blk) => blk.roomId === room.id);
          const branchHours =
            activeDate !== '2026-01-01'
              ? getBranchHoursForDate(room.branchId, activeDate, scheduleMap)
              : null;
          const roomHours =
            activeDate !== '2026-01-01'
              ? getRoomHoursForDate(room.branchId, room.id, activeDate, scheduleMap)
              : null;
          const roomDateOverride =
            activeDate !== '2026-01-01'
              ? getBranchDateOverride(room.branchId, activeDate, scheduleMap)
              : null;
          const isRoomClosed =
            activeDate !== '2026-01-01' &&
            isRoomClosedOnDate(room.branchId, room.id, activeDate, scheduleMap);
          const isRoomSpecialOpen = !isRoomClosed && Boolean(roomDateOverride?.hours);
          return (
            <div
              key={room.id}
              data-room-closed={isRoomClosed ? 'true' : 'false'}
              className={`rounded-2xl border p-3 space-y-2.5 min-h-[240px] ${
                isRoomClosed
                  ? 'border-stone-200 bg-stone-50/90'
                  : 'border-[#ece0d8] bg-white'
              }`}
            >
              <div className="pb-2 border-b border-[#ece0d8] space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-[#061910] flex items-center gap-1">
                    <DoorOpen className="w-3.5 h-3.5 text-[#775a19]" />
                    {room.name}
                  </span>
                  {isRoomClosed ? (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 font-semibold">
                      {lang === 'ko' ? '휴무' : 'Closed'}
                    </span>
                  ) : (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#fef1e9] text-[#775a19] font-semibold">
                      {roomBookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED').length}
                    </span>
                  )}
                </div>
                {!isRoomClosed && roomHours && (
                  <div className="flex items-center justify-between gap-1 text-[10px] text-[#737874] font-medium">
                    <span>
                      {formatMinutesLabel(roomHours.openMin)} – {formatMinutesLabel(roomHours.closeMin)}
                    </span>
                    {isRoomSpecialOpen && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                        {lang === 'ko' ? '특별' : 'Special'}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {roomBlocks.map((blk) => (
                <div
                  key={blk.id}
                  className="p-2.5 rounded-xl bg-stone-100 border border-stone-300 text-[11px] space-y-1"
                >
                  <div className="flex items-center justify-between font-bold text-stone-700">
                    <span>
                      {formatMinutesLabel(blk.startMin)} – {formatMinutesLabel(blk.endMin)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteBlock(blk.id)}
                      className="text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-stone-600">{blk.reason}</div>
                </div>
              ))}

              {roomBookings.length === 0 && roomBlocks.length === 0 ? (
                isRoomClosed ? (
                  <div className="py-6 text-center space-y-1">
                    <p className="text-[11px] font-semibold text-stone-500">
                      {branchHours
                        ? lang === 'ko'
                          ? '당일 미운영 룸'
                          : 'Room Closed Today'
                        : lang === 'ko'
                          ? '지점 휴무일'
                          : 'Studio Closed'}
                    </p>
                    <p className="text-[10px] text-stone-400 leading-snug">
                      {roomDateOverride
                        ? lang === 'ko'
                          ? roomDateOverride.labelKo
                          : roomDateOverride.labelEn
                        : lang === 'ko'
                          ? getEffectiveBranchConfig(room.branchId, scheduleMap).hoursLabelKo
                          : getEffectiveBranchConfig(room.branchId, scheduleMap).hoursLabelEn}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#8d9691] py-6 text-center">
                    {lang === 'ko' ? '예약 없음' : 'No bookings'}
                  </p>
                )
              ) : (
                roomBookings.map((bk) => {
                  const isCompanion = bk.bookingRole === 'companion';
                  const hasCompanions =
                    !isCompanion &&
                    Array.isArray(bk.companionBookingIds) &&
                    bk.companionBookingIds.length > 0;
                  const cardTone = isCompanion
                    ? bk.status === 'CONFIRMED'
                      ? 'bg-indigo-50/70 border-dashed border-indigo-300 hover:border-indigo-500'
                      : bk.status === 'COMPLETED'
                        ? 'bg-amber-50/70 border-dashed border-amber-300'
                        : 'bg-stone-100 border-dashed border-stone-300 opacity-60'
                    : bk.status === 'CONFIRMED'
                      ? 'bg-emerald-50 border-emerald-200 hover:border-emerald-500'
                      : bk.status === 'COMPLETED'
                        ? 'bg-amber-50 border-amber-200'
                        : 'bg-stone-100 border-stone-200 opacity-60';
                  return (
                    <button
                      key={bk.id}
                      type="button"
                      onClick={() => setSelectedBooking(bk)}
                      className={`w-full text-left p-2.5 rounded-xl border text-[11px] space-y-1 cursor-pointer transition-all ${cardTone}`}
                    >
                      <div className="flex items-center justify-between font-bold text-[#061910]">
                        <span>{formatMinutesLabel(bk.startMin)}</span>
                        <span className="text-[9px] uppercase">{formatBookingStatusLabel(bk.status)}</span>
                      </div>
                      {(isCompanion || hasCompanions || bk.isForTwo) && (
                        <div className="flex flex-wrap items-center gap-1">
                          {isCompanion ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[9px] font-bold">
                              <Link2 className="w-2.5 h-2.5" />
                              {lang === 'ko' ? '2인 동반 룸 ($0)' : 'Duo Companion ($0)'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#fef1e9] text-[#775a19] border border-[#e5c9a8] text-[9px] font-bold">
                              <Users className="w-2.5 h-2.5" />
                              {lang === 'ko' ? '2인 (2룸)' : 'For Two (2 Rooms)'}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="font-semibold truncate">{bk.customerName}</div>
                      <div className="text-[10px] text-[#5c6560] truncate">
                        {bk.items.map((i) => i.nameEn).join(', ')}
                      </div>
                      <div className="text-[10px] font-semibold text-[#775a19]">
                        {bk.durationMin}m (+{bk.bufferMin}m buf) ·{' '}
                        {isCompanion
                          ? lang === 'ko'
                            ? '$0.00 (연동)'
                            : '$0.00 (Linked)'
                          : formatCentsUsd(bk.subtotalCents)}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
      )}

      {/* Room Block Quick Tool */}
      <div className="p-4 rounded-2xl bg-white border border-[#ece0d8] flex flex-wrap items-end gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#061910] mr-2 self-center">
          <Ban className="w-4 h-4 text-[#775a19]" />
          <span>{lang === 'ko' ? '방 사용 중지 블록' : 'Block Room'}</span>
        </div>
        <select
          value={blockRoomId}
          onChange={(e) => setBlockRoomId(e.target.value)}
          className="px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs"
        >
          {ROOMS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <select
          value={blockStartHour}
          onChange={(e) => setBlockStartHour(Number(e.target.value))}
          className="px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs"
        >
          {[9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((h) => (
            <option key={h} value={h}>
              {formatMinutesLabel(h * 60)}
            </option>
          ))}
        </select>
        <select
          value={blockDurationMin}
          onChange={(e) => setBlockDurationMin(Number(e.target.value))}
          className="px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs"
        >
          <option value={30}>30 min</option>
          <option value={60}>60 min</option>
          <option value={120}>120 min</option>
        </select>
        <input
          type="text"
          value={blockReason}
          onChange={(e) => setBlockReason(e.target.value)}
          className="px-2.5 py-2 rounded-lg border border-[#d6c9bf] text-xs flex-1 min-w-[140px]"
        />
        <button
          type="button"
          onClick={handleCreateBlock}
          className="px-4 py-2 rounded-lg bg-[#061910] text-white text-xs font-semibold cursor-pointer"
        >
          {lang === 'ko' ? '차단 등록' : 'Add Block'}
        </button>
      </div>

      {/* Selected Booking Detail Modal/Panel */}
      {selectedBooking && (() => {
        const isCompanionSelected = selectedBooking.bookingRole === 'companion';
        const linkedPrimary =
          isCompanionSelected && selectedBooking.parentBookingId
            ? bookings.find((b) => b.id === selectedBooking.parentBookingId) || null
            : null;
        const linkedCompanions = !isCompanionSelected
          ? bookings.filter(
              (b) =>
                b.parentBookingId === selectedBooking.id ||
                (selectedBooking.companionBookingIds || []).includes(b.id)
            )
          : [];
        const isPairedBooking = Boolean(linkedPrimary || linkedCompanions.length > 0);

        return (
        <div className="p-5 rounded-2xl bg-[#fffaf6] border border-[#d6c9bf] space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#775a19]">{selectedBooking.bookingCode}</span>
                {isCompanionSelected && (
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-bold">
                    {lang === 'ko' ? '2인 동반 룸 ($0)' : 'Duo Companion Room ($0)'}
                  </span>
                )}
              </div>
              <h3 className="text-base font-bold text-[#061910]">
                {selectedBooking.customerName} ({selectedBooking.customerEmail})
              </h3>
              <p className="text-xs text-[#5c6560]">
                {lang === 'ko'
                  ? BRANCHES[selectedBooking.branchId].nameKo
                  : BRANCHES[selectedBooking.branchId].nameEn}{' '}
                · {selectedBooking.roomName} · {formatDateKeyUs(selectedBooking.dateKey)} ·{' '}
                {formatMinutesLabel(selectedBooking.startMin)} ({selectedBooking.durationMin}
                {lang === 'ko' ? '분' : ' min'})
              </p>

              {/* Paired Duo Room Cross-Link */}
              {linkedPrimary && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBooking(linkedPrimary)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-semibold hover:bg-indigo-100 cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>
                      {lang === 'ko'
                        ? `원 예약(대표자) 보기: ${linkedPrimary.roomName} (${linkedPrimary.bookingCode}) →`
                        : `View Primary Booking: ${linkedPrimary.roomName} (${linkedPrimary.bookingCode}) →`}
                    </span>
                  </button>
                </div>
              )}
              {linkedCompanions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {linkedCompanions.map((comp) => (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => setSelectedBooking(comp)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-semibold hover:bg-indigo-100 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>
                        {lang === 'ko'
                          ? `연결된 동반 룸 ($0): ${comp.roomName} (${comp.bookingCode}) →`
                          : `Linked Companion Room ($0): ${comp.roomName} (${comp.bookingCode}) →`}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-white border border-[#d6c9bf] font-semibold">
                  {selectedBooking.items.map((i) => i.nameEn).join(' + ')}
                </span>
                {selectedBooking.promoApplied && (selectedBooking.discountCents || 0) > 0 && (
                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                    {typeof selectedBooking.originalSubtotalCents === 'number' && (
                      <s className="text-[#8a8078] mr-1.5">
                        {formatCentsUsd(selectedBooking.originalSubtotalCents)}
                      </s>
                    )}
                    {selectedBooking.promoApplied.percent}% Off (-{formatCentsUsd(selectedBooking.discountCents || 0)}) →{' '}
                    {formatCentsUsd(selectedBooking.subtotalCents)}
                  </span>
                )}
                {selectedBooking.notificationPrefs && (
                  <span className="px-2 py-0.5 rounded bg-[#fef1e9] border border-[#e5c9a8] text-[#775a19]">
                    Reminder: {selectedBooking.notificationPrefs.appointmentReminder} · Promo: {selectedBooking.notificationPrefs.promotionalEmail}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800 font-semibold">
                  {isCompanionSelected
                    ? lang === 'ko'
                      ? '2인 동반 룸 ($0 · 대표 예약 합산 결제)'
                      : 'Linked Duo Room ($0 · Billed on Primary)'
                    : selectedBooking.paymentMethod === 'card_on_file' ||
                        selectedBooking.paymentStatus === 'card_on_file' ||
                        selectedBooking.paymentStatus === 'demo_card_on_file'
                      ? `Card on File ($0 today · Due: ${formatCentsUsd(selectedBooking.subtotalCents)})`
                      : `${selectedBooking.paymentMethod}: ${formatCentsUsd(selectedBooking.totalChargedCents)}`}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBooking(null)}
              className="text-xs font-semibold text-[#5c6560] cursor-pointer"
            >
              {lang === 'ko' ? '닫기' : 'Close'}
            </button>
          </div>

          {/* Room Move */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold">{lang === 'ko' ? '방 이동:' : 'Move Room:'}</span>
            {getBranchRooms(selectedBooking.branchId).map((r) => {
              const targetClosed = isRoomClosedOnDate(
                selectedBooking.branchId,
                r.id,
                selectedBooking.dateKey,
                scheduleMap
              );
              return (
                <button
                  key={r.id}
                  type="button"
                  disabled={r.id === selectedBooking.roomId || targetClosed}
                  onClick={() =>
                    handleUpdateBooking(selectedBooking.id, { newRoomId: r.id })
                  }
                  className="px-3 py-1.5 rounded-lg border border-[#d6c9bf] bg-white disabled:opacity-40 cursor-pointer"
                >
                  {r.name}
                  {targetClosed ? (lang === 'ko' ? ' (휴무)' : ' (Closed)') : ''}
                </button>
              );
            })}
            {isPairedBooking && (
              <span className="text-[11px] text-[#775a19]">
                {lang === 'ko'
                  ? '(2룸 연동 예약: 방 선택 시 두 방이 자동 스왑됩니다)'
                  : '(Paired 2-room booking: automatically swaps rooms)'}
              </span>
            )}
          </div>

          {/* Status Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setViewingIntakeFromCompanion(isCompanionSelected);
                setViewingIntakeBooking(linkedPrimary || selectedBooking);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1b2e24] hover:bg-[#061910] text-[#ffdea5] text-xs font-semibold cursor-pointer shadow-xs transition"
            >
              <FileText className="w-3.5 h-3.5 text-[#ffdea5]" />
              <span>
                {isCompanionSelected
                  ? lang === 'ko'
                    ? '📋 대표자 Intake Form 문진·서명 조회'
                    : '📋 View Primary Intake & Signature'
                  : lang === 'ko'
                    ? '📋 Intake Form 문진·서명 조회'
                    : '📋 View Intake & Signature'}
              </span>
            </button>
            {onOpenPosCheckout && selectedBooking.status !== 'CANCELED' && (
              <button
                type="button"
                data-testid="booking-open-pos-btn"
                onClick={() => onOpenPosCheckout(linkedPrimary || selectedBooking)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#775a19] hover:bg-[#5e4612] text-white text-xs font-semibold cursor-pointer shadow-xs transition"
              >
                <span>{lang === 'ko' ? 'POS 체크아웃 →' : 'Open in POS →'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                handleUpdateBooking(selectedBooking.id, { newStatus: 'COMPLETED' })
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '시술 완료' : 'Mark Completed'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleUpdateBooking(selectedBooking.id, { newStatus: 'NO_SHOW' })
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-semibold cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '노쇼 처리' : 'Mark No-Show'}</span>
            </button>
            {selectedBooking.status !== 'CANCELED' && (
              cancelConfirmId === selectedBooking.id ? (
                <div className="inline-flex items-center gap-2 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg">
                  <span className="text-xs font-semibold text-rose-800">
                    {isPairedBooking
                      ? lang === 'ko'
                        ? '연결된 2개 룸을 함께 취소하시겠습니까?'
                        : 'Cancel both linked rooms?'
                      : lang === 'ko'
                        ? '정말 취소하시겠습니까?'
                        : 'Confirm cancel?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCancelConfirmId(null);
                      handleUpdateBooking(selectedBooking.id, { newStatus: 'CANCELED' });
                    }}
                    className="px-2.5 py-1 rounded bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    {lang === 'ko' ? '예, 취소' : 'Yes, Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelConfirmId(null)}
                    className="px-2 py-1 rounded border border-[#d6c9bf] bg-white text-xs cursor-pointer"
                  >
                    {lang === 'ko' ? '유지' : 'Keep'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCancelConfirmId(selectedBooking.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{lang === 'ko' ? '예약 취소' : 'Cancel Booking'}</span>
                </button>
              )
            )}
          </div>
          {isPairedBooking && (
            <p className="text-[11px] text-[#775a19]">
              {lang === 'ko'
                ? '※ 2인 연동 예약의 상태 변경(완료·노쇼·취소)은 연결된 두 룸에 동시에 반영됩니다.'
                : '※ Status updates and cancellations automatically sync across both linked duo rooms.'}
            </p>
          )}
        </div>
        );
      })()}

      {/* Intake Detail Modal */}
      {viewingIntakeBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewingIntakeBooking(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] bg-white rounded-3xl border border-[#ece0d8] shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#fff8f5] border-b border-[#ece0d8] flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#775a19]">
                  K-headspa &amp; wellness · {lang === 'ko' ? '고객 사전 문진표' : 'Customer Intake Form'}
                </div>
                <h3 className="font-serif-luxury text-lg font-semibold text-[#061910] mt-0.5">
                  {viewingIntakeBooking.customerName} ({viewingIntakeBooking.bookingCode})
                </h3>
                <p className="text-xs text-[#5c6560] mt-0.5">
                  {viewingIntakeBooking.customerEmail} · {viewingIntakeBooking.customerPhone || 'No phone'} ·{' '}
                  {viewingIntakeBooking.dateKey} {formatMinutesLabel(viewingIntakeBooking.startMin)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingIntakeBooking(null)}
                className="p-1.5 rounded-full hover:bg-[#fef1e9] text-[#424844] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="p-6 overflow-y-auto space-y-5 text-xs text-[#061910]">
              {viewingIntakeFromCompanion && (
                <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs">
                  <p className="font-semibold">
                    {lang === 'ko'
                      ? 'ℹ️ 2인 예약 대표자 문진표 연동 표시'
                      : "ℹ️ Showing Primary Guest's Intake Form"}
                  </p>
                  <p className="text-[11px] text-indigo-800 mt-0.5">
                    {lang === 'ko'
                      ? '온라인 예약 시 대표자 1회 문진이 작성되었습니다. 동반 고객 1인은 시술 전 현장 추가 문진을 권장합니다.'
                      : 'Online intake is submitted once by the primary guest. Please conduct a brief consultation for the second guest before treatment.'}
                  </p>
                </div>
              )}
              {!viewingIntakeBooking.intake ||
              !viewingIntakeBooking.intake.answers ||
              Object.keys(viewingIntakeBooking.intake.answers).length === 0 ||
              viewingIntakeBooking.intake.signatureDataUrl === 'data:image/png;base64,MANUAL' ? (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
                  <p className="font-semibold">
                    {lang === 'ko'
                      ? '⚠️ 사전 문진표가 작성되지 않은 예약입니다.'
                      : '⚠️ No pre-visit intake form was submitted for this appointment.'}
                  </p>
                  <p className="text-[11px] text-amber-800 mt-1">
                    {lang === 'ko'
                      ? '매장 현장 등록(Walk-in) 예약이거나 온라인 문진 건너뜀 상태입니다. 시술 전 구두 문진을 진행해 주세요.'
                      : 'This appointment was registered as a walk-in or without online intake. Please conduct a verbal consultation before treatment.'}
                  </p>
                </div>
              ) : (
                <>
                  {/* 10 Questions */}
                  <div className="space-y-3">
                    <h4 className="font-bold uppercase tracking-wider text-[#775a19] text-[11px] pb-1 border-b border-[#ece0d8]">
                      {lang === 'ko' ? '사전 설문 답변 내역 (10문항)' : 'Consultation Answers (10 Questions)'}
                    </h4>
                    {INTAKE_QUESTIONS.map((q) => {
                      const answer = viewingIntakeBooking.intake.answers[q.id];
                      const followUpAnswer = q.conditionalFollowUp
                        ? viewingIntakeBooking.intake.answers[q.conditionalFollowUp.fieldId]
                        : null;

                      return (
                        <div key={q.id} className="p-3.5 rounded-xl border border-[#ece0d8] bg-[#fffaf6] space-y-1.5">
                          <div className="font-semibold text-[#061910] flex items-start gap-1.5">
                            <span className="text-[#775a19] font-mono">{q.number}.</span>
                            <span>{lang === 'ko' ? q.labelKo : q.labelEn}</span>
                          </div>

                          <div className="pl-4">
                            {Array.isArray(answer) ? (
                              <div className="flex flex-wrap gap-1.5">
                                {answer.length > 0 ? (
                                  answer.map((item, idx) => {
                                    const matchedOpt = q.options?.find((o) => o.value === item);
                                    const display = matchedOpt
                                      ? lang === 'ko'
                                        ? matchedOpt.labelKo
                                        : matchedOpt.labelEn
                                      : String(item);
                                    return (
                                      <span
                                        key={idx}
                                        className="px-2.5 py-0.5 rounded-md bg-[#1b2e24] text-[#ffdea5] text-[11px] font-medium"
                                      >
                                        {display}
                                      </span>
                                    );
                                  })
                                ) : (
                                  <span className="text-[#8a8078] italic">
                                    {lang === 'ko' ? '(선택 없음)' : '(None selected)'}
                                  </span>
                                )}
                              </div>
                            ) : typeof answer === 'string' && answer.trim() ? (
                              <div className="font-medium text-[#1b2e24]">
                                {(() => {
                                  const opt = q.options?.find((o) => o.value === answer);
                                  return opt ? (lang === 'ko' ? opt.labelKo : opt.labelEn) : answer;
                                })()}
                              </div>
                            ) : (
                              <span className="text-[#8a8078] italic">
                                {lang === 'ko' ? '(미입력 / 없음)' : '(Not provided)'}
                              </span>
                            )}

                            {followUpAnswer && (
                              <div className="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                                <strong className="block text-amber-950">
                                  {lang === 'ko' ? q.conditionalFollowUp?.labelKo : q.conditionalFollowUp?.labelEn}:
                                </strong>
                                <span className="whitespace-pre-wrap">{String(followUpAnswer)}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Consents */}
                  <div className="p-4 rounded-2xl bg-[#fef1e9]/60 border border-[#e5c9a8] space-y-2">
                    <h4 className="font-bold uppercase tracking-wider text-[#775a19] text-[11px]">
                      {lang === 'ko' ? '고객 동의 및 서약 내역' : 'Customer Consents & Acknowledgements'}
                    </h4>
                    <div className="space-y-1.5 text-[11px] text-[#424844]">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>
                          {lang === 'ko'
                            ? '작성 정보의 사실 확인 동의 완료'
                            : 'Confirmed accuracy of all provided answers'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>
                          {lang === 'ko'
                            ? '개인 소지품 분실·파손 면책 안내 동의 완료'
                            : 'Acknowledged personal belongings policy'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>
                          {lang === 'ko'
                            ? '전자 문서 및 전자 서명 사용 동의 완료'
                            : 'Agreed to use electronic records and signatures'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Digital Signature */}
                  <div className="p-4 rounded-2xl bg-white border border-[#ece0d8] space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold uppercase tracking-wider text-[#775a19] text-[11px]">
                        {lang === 'ko' ? '고객 전자 서명 (Digital Signature)' : 'Customer Digital Signature'}
                      </h4>
                      <span className="text-[10px] text-[#737874] font-mono">
                        {viewingIntakeBooking.createdAt}
                      </span>
                    </div>
                    {viewingIntakeBooking.intake.signatureDataUrl &&
                    viewingIntakeBooking.intake.signatureDataUrl.startsWith('data:image/') ? (
                      <div className="p-3 rounded-xl border border-[#d6c9bf] bg-white flex items-center justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={viewingIntakeBooking.intake.signatureDataUrl}
                          alt="Customer Signature"
                          className="max-h-24 object-contain"
                        />
                      </div>
                    ) : (
                      <div className="p-3 text-center text-xs text-[#8a8078] italic">
                        {lang === 'ko' ? '등록된 서명 이미지가 없습니다.' : 'No signature image recorded.'}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-[#fff8f5] border-t border-[#ece0d8] flex justify-end">
              <button
                type="button"
                onClick={() => setViewingIntakeBooking(null)}
                className="px-4 py-2 rounded-xl bg-[#061910] hover:bg-[#1b2e24] text-white text-xs font-semibold cursor-pointer transition"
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
