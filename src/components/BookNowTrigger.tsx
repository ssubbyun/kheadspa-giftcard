'use client';

import React, { useEffect, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { getEffectiveBranchConfig } from '@/lib/booking-catalog';
import { getBookingHref, isInternalBookingEnabled } from '@/lib/booking-config';
import { BranchId, DynamicScheduleMap } from '@/types/booking';

interface BookNowTriggerProps {
  lang: 'ko' | 'en';
  className?: string;
  children: React.ReactNode;
}

const STUDIO_ORDER: BranchId[] = ['manhattan', 'fort-lee', 'norwood'];

export default function BookNowTrigger({ lang, className, children }: BookNowTriggerProps) {
  const [open, setOpen] = useState(false);
  const [dynamicSchedules, setDynamicSchedules] = useState<DynamicScheduleMap>({});

  useEffect(() => {
    if (!open || !isInternalBookingEnabled()) return;
    let cancelled = false;
    fetch('/api/bookings/schedule', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.scheduleMap) {
          setDynamicSchedules(data.scheduleMap as DynamicScheduleMap);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!isInternalBookingEnabled()) {
    return (
      <a
        href={getBookingHref()}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {children}
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${className || ''} cursor-pointer`}
      >
        {children}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="studio-picker-title"
          onClick={() => setOpen(false)}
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
                  id="studio-picker-title"
                  className="font-serif-luxury text-lg font-semibold text-[#061910] mt-0.5"
                >
                  {lang === 'ko' ? '예약하실 지점을 선택해 주세요' : 'Choose a Studio to Book'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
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
                  <a
                    key={bId}
                    href={getBookingHref(bId)}
                    className="block p-4 rounded-2xl border border-[#ece0d8] bg-white hover:border-[#061910] hover:bg-[#fef1e9]/40 transition-all"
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
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
