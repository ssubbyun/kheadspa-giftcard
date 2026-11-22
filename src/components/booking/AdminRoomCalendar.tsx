'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Ban,
  Calendar,
  CheckCircle2,
  DoorOpen,
  FileText,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { INTAKE_QUESTIONS } from '@/lib/intake-schema';
import {
  BRANCHES,
  ROOMS,
  SLOT_INTERVAL_MIN,
  formatCentsUsd,
  formatMinutesLabel,
  getBranchRooms,
  getDayOfWeekFromDateKey,
  getNyTodayDateKey,
  getServicesForBranch,
} from '@/lib/booking-catalog';
import { BookingRecord, BranchId, RoomBlockRecord } from '@/types/booking';

function subscribeNoop() {
  return () => {};
}

function getTodayClient() {
  return typeof window !== 'undefined' ? getNyTodayDateKey() : '2026-01-01';
}

interface AdminRoomCalendarProps {
  staffPin: string;
  lang: 'ko' | 'en';
  managerEmail?: string | null;
}

export default function AdminRoomCalendar({
  staffPin,
  lang,
  managerEmail,
}: AdminRoomCalendarProps) {
  const todayKey = useSyncExternalStore(subscribeNoop, getTodayClient, () => '2026-01-01');
  const [selectedDate, setSelectedDate] = useState('');
  const [branchFilter, setBranchFilter] = useState<'all' | BranchId>('all');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [blocks, setBlocks] = useState<RoomBlockRecord[]>([]);
  const [summary, setSummary] = useState({
    totalBookings: 0,
    activeCount: 0,
    canceledCount: 0,
    noShowCount: 0,
    totalRevenueCents: 0,
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [viewingIntakeBooking, setViewingIntakeBooking] = useState<BookingRecord | null>(null);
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

  const activeDate = selectedDate || todayKey;

  useEffect(() => {
    if (!staffPin || activeDate === '2026-01-01') return;
    let cancelled = false;
    const qs = new URLSearchParams({ date: activeDate });

    fetch(`/api/bookings/admin?${qs.toString()}`, {
      cache: 'no-store',
      headers: {
        'x-staff-pin': staffPin,
        ...(managerEmail ? { 'x-admin-email': managerEmail } : {}),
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
        if (data.summary) setSummary(data.summary);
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
  }, [staffPin, activeDate, branchFilter, reloadTick, lang]);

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
      setBookings((prev) => [...prev, created]);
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

  const isManualSlotAvailable = (
    startMin: number,
    branchOverride?: BranchId,
    serviceOverride?: string
  ): boolean => {
    const targetBranch = branchOverride || manualBranch;
    const targetServiceId = serviceOverride || manualServiceId;
    const svc = getServicesForBranch(targetBranch).find((s) => s.id === targetServiceId);
    const dur = svc ? svc.durationMin + svc.bufferMin : 75;
    const endMin = startMin + dur;
    const branchRooms = getBranchRooms(targetBranch);
    return branchRooms.some((room) => {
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
      return !hasBooking && !hasBlock;
    });
  };

  const getManualTimeSlots = (
    branchOverride?: BranchId,
    serviceOverride?: string,
    dateOverride?: string
  ): number[] => {
    const targetBranch = branchOverride || manualBranch;
    const targetServiceId = serviceOverride || manualServiceId;
    const targetDate = dateOverride || activeDate;
    const dow = getDayOfWeekFromDateKey(targetDate);
    const hours = BRANCHES[targetBranch].weeklyHours[dow];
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
      if (isManualSlotAvailable(m, branchOverride, serviceOverride)) {
        return m;
      }
    }
    return -1;
  };

  const visibleRooms =
    branchFilter === 'all' ? ROOMS : getBranchRooms(branchFilter);

  return (
    <div className="space-y-6">
      {/* Controls & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8]">
        <div className="flex flex-wrap items-center gap-2">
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

          <select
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
            <span className="text-[#5c6560]">{lang === 'ko' ? '확정/완료: ' : 'Active: '}</span>
            <strong className="text-[#061910]">{summary.activeCount}</strong>
          </div>
          <div>
            <span className="text-[#5c6560]">{lang === 'ko' ? '취소/노쇼: ' : 'Canceled/No-Show: '}</span>
            <strong className="text-rose-700">
              {summary.canceledCount + summary.noShowCount}
            </strong>
          </div>
          <div>
            <span className="text-[#5c6560]">{lang === 'ko' ? '매출: ' : 'Revenue: '}</span>
            <strong className="text-emerald-800">{formatCentsUsd(summary.totalRevenueCents)}</strong>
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
              ? `취소 건 ${showCanceled ? '숨기기' : '보기'} (${summary.canceledCount})`
              : `${showCanceled ? 'Hide' : 'Show'} Canceled (${summary.canceledCount})`}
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
                  {lang === 'ko' ? '예약 가능 시간 없음' : 'No available times'}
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
        </div>
      )}

      {/* 5-Room Columns */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {visibleRooms.map((room) => {
          const roomBookings = bookings.filter(
            (b) => b.roomId === room.id && (showCanceled || b.status !== 'CANCELED')
          );
          const roomBlocks = blocks.filter((blk) => blk.roomId === room.id);
          return (
            <div
              key={room.id}
              className="rounded-2xl border border-[#ece0d8] bg-white p-3 space-y-2.5 min-h-[240px]"
            >
              <div className="pb-2 border-b border-[#ece0d8] flex items-center justify-between">
                <span className="text-xs font-bold text-[#061910] flex items-center gap-1">
                  <DoorOpen className="w-3.5 h-3.5 text-[#775a19]" />
                  {room.name}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#fef1e9] text-[#775a19] font-semibold">
                  {roomBookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED').length}
                </span>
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
                <p className="text-[11px] text-[#8d9691] py-6 text-center">
                  {lang === 'ko' ? '예약 없음' : 'No bookings'}
                </p>
              ) : (
                roomBookings.map((bk) => (
                  <button
                    key={bk.id}
                    type="button"
                    onClick={() => setSelectedBooking(bk)}
                    className={`w-full text-left p-2.5 rounded-xl border text-[11px] space-y-1 cursor-pointer transition-all ${
                      bk.status === 'CONFIRMED'
                        ? 'bg-emerald-50 border-emerald-200 hover:border-emerald-500'
                        : bk.status === 'COMPLETED'
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-stone-100 border-stone-200 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-[#061910]">
                      <span>{formatMinutesLabel(bk.startMin)}</span>
                      <span className="text-[9px] uppercase">{formatBookingStatusLabel(bk.status)}</span>
                    </div>
                    <div className="font-semibold truncate">{bk.customerName}</div>
                    <div className="text-[10px] text-[#5c6560] truncate">
                      {bk.items.map((i) => i.nameEn).join(', ')}
                    </div>
                    <div className="text-[10px] font-semibold text-[#775a19]">
                      {bk.durationMin}m (+{bk.bufferMin}m buf) · {formatCentsUsd(bk.subtotalCents)}
                    </div>
                  </button>
                ))
              )}
            </div>
          );
        })}
      </div>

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
          {[9, 10, 11, 12, 13, 14, 15, 16, 17].map((h) => (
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
      {selectedBooking && (
        <div className="p-5 rounded-2xl bg-[#fffaf6] border border-[#d6c9bf] space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-[#775a19]">{selectedBooking.bookingCode}</div>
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
                  {selectedBooking.paymentMethod === 'card_on_file' ||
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
            {getBranchRooms(selectedBooking.branchId).map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={r.id === selectedBooking.roomId}
                onClick={() =>
                  handleUpdateBooking(selectedBooking.id, { newRoomId: r.id })
                }
                className="px-3 py-1.5 rounded-lg border border-[#d6c9bf] bg-white disabled:opacity-40 cursor-pointer"
              >
                {r.name}
              </button>
            ))}
          </div>

          {/* Status Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewingIntakeBooking(selectedBooking)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1b2e24] hover:bg-[#061910] text-[#ffdea5] text-xs font-semibold cursor-pointer shadow-xs transition"
            >
              <FileText className="w-3.5 h-3.5 text-[#ffdea5]" />
              <span>
                {lang === 'ko'
                  ? '📋 Intake Form 문진·서명 조회'
                  : '📋 View Intake & Signature'}
              </span>
            </button>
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
                    {lang === 'ko' ? '정말 취소하시겠습니까?' : 'Confirm cancel?'}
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
        </div>
      )}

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
