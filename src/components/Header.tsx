'use client';

import React from 'react';
import { CreditCard, Search, CalendarCheck, Globe, LogOut, Leaf, Home } from 'lucide-react';
import BookNowTrigger from './BookNowTrigger';

const OFFICIAL_HOME_URL = 'https://kheadspawellness.com';

interface HeaderProps {
  activeTab: 'buy' | 'check' | 'staff';
  setActiveTab: (tab: 'buy' | 'check' | 'staff') => void;
  lang: 'ko' | 'en';
  setLang: (lang: 'ko' | 'en') => void;
  appEnv?: 'production' | 'staging' | 'development';
  onResetVoucher?: () => void;
}

export default function Header({
  activeTab,
  setActiveTab,
  lang,
  setLang,
  appEnv = 'production',
  onResetVoucher,
}: HeaderProps) {
  const handleTabChange = (tab: 'buy' | 'check' | 'staff') => {
    onResetVoucher?.();
    setActiveTab(tab);
  };

  return (
    <header className="border-b border-[#ece0d8] bg-[#fff8f5] shadow-[0_1px_10px_rgba(6,25,16,0.04)] overflow-x-clip">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 xl:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
        {/* 브랜드 락업 → 공식 홈페이지(kheadspawellness.com) 이동 링크 */}
        <a
          href={OFFICIAL_HOME_URL}
          data-testid="header-home-logo"
          aria-label={
            lang === 'ko'
              ? 'K-headspa & wellness 공식 홈페이지로 이동'
              : 'K-headspa & wellness — Visit Official Website'
          }
          title={
            lang === 'ko'
              ? '공식 홈페이지 (kheadspawellness.com)'
              : 'Official Website (kheadspawellness.com)'
          }
          className="min-w-0 flex-1 lg:flex-initial flex items-center gap-2 sm:gap-2.5 group rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c5a059]"
        >
          <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-[#1b2e24] text-[#ffdea5] flex items-center justify-center border border-[#c5a059]/40 shadow-sm shrink-0 group-hover:scale-105 transition-transform">
            <Leaf className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
              <span className="font-serif-luxury text-xs sm:text-lg xl:text-[19px] 2xl:text-[21px] font-semibold tracking-normal sm:tracking-wide text-[#061910] group-hover:text-[#1b2e24] uppercase leading-none truncate transition-colors">
                <span className="sm:hidden">K-headspa</span>
                <span className="hidden sm:inline">K-headspa &amp; wellness</span>
              </span>
              {appEnv !== 'production' && (
                <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-amber-100 border border-amber-400 text-amber-900 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider shrink-0">
                  <span className="sm:hidden">{appEnv === 'staging' ? 'TEST' : 'DEV'}</span>
                  <span className="hidden sm:inline">
                    {appEnv === 'staging' ? 'STAGING · TEST' : 'DEV · TEST'}
                  </span>
                </span>
              )}
            </div>
            <span className="block md:hidden text-[10px] font-semibold tracking-wide text-[#775a19] group-hover:text-[#061910] leading-none mt-1 truncate transition-colors">
              {lang === 'ko' ? '← 공식 홈페이지' : '← Main Site'}
            </span>
            <span className="hidden xl:block text-[10px] uppercase tracking-[0.16em] text-[#775a19] font-semibold mt-1">
              Manhattan · Norwood · Fort Lee
            </span>
          </div>
        </a>

        {/* 중앙 세그먼트 필 네비게이션 + 섹션 앵커 */}
        <div className="hidden lg:flex items-center gap-3.5 shrink-0">
          <nav className="flex items-center gap-1 bg-[#fef1e9] p-1 rounded-full border border-[#ece0d8] shadow-[inset_0_1px_2px_rgba(32,27,22,0.03)]">
            <button
              type="button"
              onClick={() => handleTabChange('buy')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'buy'
                  ? 'bg-[#061910] text-white shadow-sm'
                  : 'text-[#424844] hover:text-[#061910]'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '기프트 카드 구매' : 'Buy Gift Card'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('check')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'check'
                  ? 'bg-[#061910] text-white shadow-sm'
                  : 'text-[#424844] hover:text-[#061910]'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>{lang === 'ko' ? '잔액 조회' : 'Check Balance'}</span>
            </button>
          </nav>

          {activeTab === 'buy' && (
            <div className="hidden xl:flex items-center gap-3.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#424844]">
              <a href="#rituals" className="hover:text-[#061910] transition-colors whitespace-nowrap">
                {lang === 'ko' ? '리추얼 안내' : 'Rituals'}
              </a>
              <a href="#locations" className="hover:text-[#061910] transition-colors whitespace-nowrap">
                {lang === 'ko' ? '지점 안내' : 'Locations'}
              </a>
            </div>
          )}
        </div>

        {/* 우측 유틸리티 & CTA (모바일·태블릿 390~1023px 컴팩트 컨트롤) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* 모바일·태블릿 전용 탭 전환 (<1024px) */}
          <div className="flex lg:hidden items-center gap-0.5 sm:gap-1 bg-[#fef1e9] p-0.5 sm:p-1 rounded-full border border-[#ece0d8]">
            <button
              type="button"
              onClick={() => handleTabChange('buy')}
              className={`px-2 sm:px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'buy' ? 'bg-[#061910] text-white' : 'text-[#424844]'
              }`}
            >
              {lang === 'ko' ? '구매' : 'Buy'}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('check')}
              className={`px-2 sm:px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'check' ? 'bg-[#061910] text-white' : 'text-[#424844]'
              }`}
            >
              {lang === 'ko' ? '조회' : 'Balance'}
            </button>
          </div>

          <a
            href={OFFICIAL_HOME_URL}
            data-testid="header-home-link"
            aria-label={
              lang === 'ko'
                ? 'K-headspa 공식 홈페이지로 이동'
                : 'Return to K-headspa Official Website'
            }
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 xl:py-2 rounded-full text-xs font-semibold text-[#424844] hover:text-[#061910] bg-white/80 hover:bg-[#fef1e9] border border-[#ece0d8] hover:border-[#c5a059]/60 transition-all whitespace-nowrap shrink-0"
          >
            <Home className="w-3.5 h-3.5 text-[#775a19]" />
            <span>{lang === 'ko' ? '공식 홈' : 'Main Site'}</span>
          </a>

          <BookNowTrigger
            lang={lang}
            className="hidden xl:inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold bg-[#f2e6de] hover:bg-[#1b2e24] text-[#061910] hover:text-white border border-[#c2c8c2]/60 transition-all whitespace-nowrap"
          >
            <CalendarCheck className="w-3.5 h-3.5" />
            <span>{lang === 'ko' ? '시술 예약' : 'Book a Service'}</span>
          </BookNowTrigger>

          {activeTab === 'staff' && (
            <button
              type="button"
              onClick={() => handleTabChange('buy')}
              className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold border border-[#c5a059] bg-[#ffdea5]/40 text-[#5d4201] hover:bg-[#ffdea5] transition cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3 h-3" />
              <span className="hidden sm:inline">{lang === 'ko' ? '직원 모드 종료' : 'Exit Staff'}</span>
              <span className="sm:hidden">{lang === 'ko' ? '종료' : 'Exit'}</span>
            </button>
          )}

          {/* 언어 토글 */}
          <button
            type="button"
            onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}
            className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-full border border-[#c2c8c2]/70 bg-white/70 text-[11px] font-semibold text-[#424844] hover:text-[#061910] hover:bg-[#fef1e9] transition cursor-pointer shrink-0 whitespace-nowrap"
            title="언어 전환 / Switch Language"
          >
            <Globe className="w-3 h-3 text-[#775a19]" />
            <span>{lang === 'ko' ? 'EN' : 'KO'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
