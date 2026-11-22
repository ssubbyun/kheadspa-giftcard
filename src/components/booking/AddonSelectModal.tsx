'use client';

import React, { useState } from 'react';
import { CheckCircle2, Clock, Sparkles, X } from 'lucide-react';
import { BookingServiceItem, BranchId } from '@/types/booking';
import { formatCentsUsd } from '@/lib/booking-catalog';

interface AddonSelectModalProps {
  open: boolean;
  lang: 'ko' | 'en';
  branchId: BranchId;
  mainService: BookingServiceItem | null;
  matchedAddons: BookingServiceItem[];
  initialAddonId: string | null;
  promoPercent: number;
  promoActive: boolean;
  onClose: () => void;
  onConfirm: (addonId: string | null) => void;
}

function getEffectiveAddonPriceCents(
  mainService: BookingServiceItem,
  addon: BookingServiceItem,
  branchId: BranchId
): number {
  const override = mainService.addonPriceCentsOverride?.[addon.id]?.[branchId];
  if (typeof override === 'number') return override;
  return addon.priceCentsByBranch[branchId] || 0;
}

function applyPromoDiscount(cents: number, promoActive: boolean, promoPercent: number): number {
  if (!promoActive || promoPercent <= 0) return cents;
  return Math.round((cents * (100 - promoPercent)) / 100);
}

export default function AddonSelectModal({
  open,
  lang,
  branchId,
  mainService,
  matchedAddons,
  initialAddonId,
  promoPercent,
  promoActive,
  onClose,
  onConfirm,
}: AddonSelectModalProps) {
  const [selectedAddonId, setSelectedAddonId] = useState<string | null>(initialAddonId);
  const [switchedNotice, setSwitchedNotice] = useState(false);

  if (!open || !mainService) return null;

  const mainBaseCents = mainService.priceCentsByBranch[branchId] || 0;
  const mainFinalCents = applyPromoDiscount(mainBaseCents, promoActive, promoPercent);
  const selectedAddon = matchedAddons.find((a) => a.id === selectedAddonId) || null;
  const addonBaseCents = selectedAddon
    ? getEffectiveAddonPriceCents(mainService, selectedAddon, branchId)
    : 0;
  const addonFinalCents = applyPromoDiscount(addonBaseCents, promoActive, promoPercent);
  const totalMin = mainService.durationMin + (selectedAddon ? selectedAddon.durationMin : 0);
  const totalBaseCents = mainBaseCents + addonBaseCents;
  const totalFinalCents = mainFinalCents + addonFinalCents;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="addon-modal-title"
    >
      <div className="w-full sm:max-w-lg bg-[#fff8f5] rounded-t-3xl sm:rounded-3xl border border-[#ece0d8] shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#ece0d8] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#775a19]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '맞춤 애드온 선택' : 'Optional Add-Ons'}</span>
            </div>
            <h3 id="addon-modal-title" className="font-serif-luxury text-lg font-semibold text-[#061910] mt-0.5">
              {lang === 'ko' ? mainService.nameKo : mainService.nameEn}
            </h3>
            <p className="text-xs text-[#5c6560] mt-0.5">
              {lang === 'ko'
                ? '이 시술과 함께 받으실 애드온을 최대 1개까지 선택하실 수 있습니다.'
                : 'Select up to one option to enhance your ritual.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ko' ? '닫기' : 'Close'}
            className="p-1.5 rounded-full hover:bg-[#fef1e9] text-[#424844] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Add-on List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {switchedNotice && (
            <div className="p-2.5 rounded-xl bg-[#fef1e9] border border-[#e5c9a8] text-[11px] font-semibold text-[#775a19]">
              {lang === 'ko'
                ? '시술당 애드온은 최대 1개까지 선택 가능하여 선택한 애드온으로 변경되었습니다.'
                : 'Maximum 1 add-on per treatment — your selection has been updated.'}
            </div>
          )}
          {matchedAddons.map((addon) => {
            const active = selectedAddonId === addon.id;
            const baseCents = getEffectiveAddonPriceCents(mainService, addon, branchId);
            const finalCents = applyPromoDiscount(baseCents, promoActive, promoPercent);
            const desc = lang === 'ko' ? addon.descriptionKo || addon.descriptionEn : addon.descriptionEn;
            return (
              <button
                key={addon.id}
                type="button"
                onClick={() => {
                  if (active) {
                    setSelectedAddonId(null);
                    setSwitchedNotice(false);
                  } else {
                    if (selectedAddonId !== null) setSwitchedNotice(true);
                    setSelectedAddonId(addon.id);
                  }
                }}
                className={`w-full p-4 rounded-2xl border text-left transition-all cursor-pointer space-y-2 ${
                  active
                    ? 'bg-[#f4f8f5] border-[#061910] ring-1 ring-[#061910] shadow-xs'
                    : 'bg-white border-[#ece0d8] hover:border-[#061910]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#061910] flex items-center gap-1.5">
                      <span>{lang === 'ko' ? addon.nameKo : addon.nameEn}</span>
                    </div>
                    <div className="text-xs text-[#5c6560] mt-0.5 flex items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />+{addon.durationMin}
                        {lang === 'ko' ? '분' : ' min'}
                      </span>
                      {mainService.isForTwo && (
                        <span className="px-1.5 py-0.5 rounded bg-[#fef1e9] text-[#775a19] text-[10px] font-bold">
                          {lang === 'ko' ? '2인' : '2 Guests'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {baseCents === 0 ? (
                      <div className="space-y-0.5">
                        <div className="font-bold text-sm text-emerald-700">
                          $0
                        </div>
                        <div className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                          {lang === 'ko' ? '개업 이벤트 무료' : 'Opening Free'}
                        </div>
                      </div>
                    ) : promoActive && finalCents < baseCents ? (
                      <div className="space-y-0.5">
                        <div className="text-[11px] text-[#8a8078] line-through">
                          +{formatCentsUsd(baseCents)}
                        </div>
                        <div className="font-bold text-sm text-[#061910]">
                          +{formatCentsUsd(finalCents)}
                        </div>
                      </div>
                    ) : (
                      <div className="font-bold text-sm text-[#061910]">
                        +{formatCentsUsd(baseCents)}
                      </div>
                    )}
                    <div
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold mt-1 ${
                        active ? 'text-emerald-700' : 'text-[#775a19]'
                      }`}
                    >
                      {active ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ko' ? '선택됨' : 'Selected'}</span>
                        </>
                      ) : (
                        <span>{lang === 'ko' ? '선택하기' : 'Select'}</span>
                      )}
                    </div>
                  </div>
                </div>
                {desc && <p className="text-xs text-[#424844] leading-relaxed">{desc}</p>}
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 bg-white border-t border-[#ece0d8] space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#5c6560]">
              {lang === 'ko' ? '합계 (소요시간)' : 'Total'} · {totalMin} min
            </span>
            <div className="flex items-center gap-2">
              {promoActive && totalFinalCents < totalBaseCents && (
                <span className="text-[#8a8078] line-through">{formatCentsUsd(totalBaseCents)}</span>
              )}
              <span className="text-base font-bold text-[#061910]">
                {formatCentsUsd(totalFinalCents)}
              </span>
            </div>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => onConfirm(null)}
              className="flex-1 py-3 rounded-xl border border-[#d6c9bf] bg-white text-xs font-semibold text-[#424844] hover:border-[#061910] cursor-pointer"
            >
              {lang === 'ko' ? '추가 안 함 (시간 선택 →)' : 'Skip Add-On →'}
            </button>
            <button
              type="button"
              onClick={() => onConfirm(selectedAddonId)}
              className="flex-[1.4] py-3 rounded-xl bg-[#061910] text-white text-xs sm:text-sm font-semibold hover:bg-[#132f21] cursor-pointer"
            >
              {selectedAddon
                ? lang === 'ko'
                  ? 'Confirm · 시간 선택 →'
                  : 'Confirm & Choose Time →'
                : lang === 'ko'
                  ? '시간 선택으로 이동 →'
                  : 'Choose Time →'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
