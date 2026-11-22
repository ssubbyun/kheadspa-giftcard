'use client';

import React from 'react';
import { Calendar, CheckCircle2, QrCode, Building2 } from 'lucide-react';
import { GiftCardDesignId } from '@/types/gift-card';
import { getCardDesign } from '@/lib/card-designs';
import { formatUsd } from '@/lib/barcode';
import GiftCardArtwork from './GiftCardArtwork';

interface GiftCardHeroProps {
  amount: number;
  discountRate?: number;
  recipientName: string;
  designId?: GiftCardDesignId;
  lang: 'ko' | 'en';
  appEnv?: 'production' | 'staging' | 'development';
}

export default function GiftCardHero({
  amount,
  recipientName,
  designId,
  lang,
  appEnv = 'production',
}: GiftCardHeroProps) {
  const design = getCardDesign(designId);
  const passPrefix = appEnv === 'production' ? 'KSPA' : 'TEST';
  const headline = lang === 'ko' ? design.headlineKo : design.headlineEn;
  const subtitle = lang === 'ko' ? design.subtitleKo : design.subtitleEn;

  return (
    <div className="space-y-6">
      {/* Live Pass Status Strip */}
      <div className="flex items-center justify-between px-1">
        <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#061910]">
          <span className="w-2 h-2 rounded-full bg-[#c5a059] animate-pulse" />
          {lang === 'ko' ? '실시간 디지털 바우처 미리보기' : 'Live Sanctuary Pass Preview'}
        </span>
        <span className="text-[11px] font-mono text-[#737874]">
          {passPrefix} · DIGITAL PASS
        </span>
      </div>

      {/* 3D Tactile Luxury Gift Card Canvas */}
      <div className="relative group">
        {/* Ambient Halo Backglow */}
        <div className="absolute -inset-2 bg-gradient-to-tr from-[#c5a059]/30 via-[#1b2e24]/15 to-[#e9c176]/30 rounded-3xl blur-xl opacity-65 group-hover:opacity-95 transition-opacity duration-500 pointer-events-none" />

        <div
          className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${design.gradientClass} p-6 sm:p-8 border ${design.borderClass} aspect-[1.58/1] flex flex-col justify-between luxury-gold-glow transition-all duration-300`}
        >
          <GiftCardArtwork motif={design.motif} isLightSurface={design.isLightSurface} />

          {/* 상단: 강조된 메시지 & 가치(Value) 금액 */}
          <div className="relative z-10 flex justify-between items-start gap-3">
            <div className="min-w-0 flex-1">
              <span className={`text-[10px] font-bold uppercase tracking-[0.16em] ${design.accentTextClass} block`}>
                {lang === 'ko' ? design.badgeKo : design.badgeEn}
              </span>
              <h3
                className={`font-serif-luxury text-2xl sm:text-3xl font-semibold leading-tight mt-1 ${design.headlineTextClass}`}
              >
                {headline}
              </h3>
              <p className={`text-xs sm:text-sm italic mt-1 ${design.mutedTextClass}`}>
                {subtitle}
              </p>
            </div>
            <div className="text-right shrink-0">
              <span className={`font-serif-luxury text-3xl sm:text-4xl font-semibold tracking-tight ${design.headlineTextClass}`}>
                ${formatUsd(amount)}
              </span>
            </div>
          </div>

          {/* 하단: 받는 분 / 작은 K-headspa & wellness 브랜드 / 유효기간 */}
          <div
            className={`relative z-10 flex justify-between items-end text-xs border-t pt-3 ${
              design.isLightSurface ? 'border-[#8c6229]/20' : 'border-[#ffdea5]/20'
            }`}
          >
            <div className="min-w-0">
              <span className={`text-[9px] uppercase tracking-[0.16em] block ${design.mutedTextClass}`}>
                {lang === 'ko' ? '받는 분' : 'For'}
              </span>
              <span className={`font-semibold truncate max-w-[160px] block mt-0.5 ${design.headlineTextClass}`}>
                {recipientName || (lang === 'ko' ? '소중한 분께' : 'Valued Guest')}
              </span>
              <span className={`text-[9px] uppercase tracking-[0.18em] font-semibold mt-1 block ${design.accentTextClass}`}>
                K-headspa &amp; wellness
              </span>
            </div>

            <div className="text-right shrink-0">
              <span className={`text-[9px] uppercase tracking-[0.16em] flex items-center justify-end gap-1 ${design.mutedTextClass}`}>
                <Calendar className={`w-2.5 h-2.5 ${design.accentTextClass}`} />
                {lang === 'ko' ? '유효기간' : 'Validity'}
              </span>
              <span className={`font-mono text-[10px] font-semibold mt-0.5 block ${design.isLightSurface ? design.headlineTextClass : design.accentTextClass}`}>
                {lang === 'ko' ? '무제한 (만료 없음)' : 'No Expiration'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Checkout Barcode & QR Pass Pill Banner */}
      <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1b2e24] text-[#ffdea5] flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#061910]">
              {lang === 'ko' ? '1D 바코드 · QR 모바일 바우처 포함' : 'Scannable Barcode & QR Voucher'}
            </p>
            <p className="text-[11px] text-[#424844]">
              {lang === 'ko' ? '결제 완료 즉시 이메일로 디지털 바우처 발급' : 'Delivered instantly via Email'}
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-[#d1e8d9] text-[#0c1f16] text-[10px] font-bold uppercase tracking-wider shrink-0">
          {lang === 'ko' ? '기본 포함' : 'Included'}
        </span>
      </div>

      {/* Sanctuary Guarantees Bento Trust Cards */}
      <div className="grid grid-cols-1 gap-3">
        <div className="p-4 rounded-2xl bg-[#f8ece4]/75 border border-[#ece0d8] flex items-start gap-3">
          <CheckCircle2 className="w-4 h-4 text-[#1b2e24] shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <strong className="text-[#061910] block">
              {lang === 'ko' ? '유효기간 무제한 · 분할 사용 보장' : 'Never Expires · Multi-Visit Balance'}
            </strong>
            <span className="text-[#424844] leading-relaxed block">
              {lang === 'ko'
                ? '만료일이나 휴면 수수료 없이 잔액 소진 시까지 언제든 나누어 사용할 수 있습니다.'
                : 'Balances never expire and carry over across multiple spa visits with zero dormancy fees.'}
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#f8ece4]/75 border border-[#ece0d8] flex items-start gap-3">
          <Building2 className="w-4 h-4 text-[#775a19] shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <strong className="text-[#061910] block">
              {lang === 'ko' ? 'Manhattan · Norwood · Fort Lee 전 지점 호환' : 'Redeemable Across All 3 NY & NJ Studios'}
            </strong>
            <span className="text-[#424844] leading-relaxed block">
              {lang === 'ko'
                ? '받는 분이 원하는 지점과 시술 프로그램을 자유롭게 선택해 예약하실 수 있습니다.'
                : 'Recipients may apply the balance toward any head spa or wellness treatment at any studio.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
