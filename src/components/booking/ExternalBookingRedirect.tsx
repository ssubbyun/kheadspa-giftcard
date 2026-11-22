'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, CalendarCheck, Leaf, MapPin } from 'lucide-react';
import {
  EXTERNAL_GLOSSGENIUS_BRANCH_URLS,
  EXTERNAL_GLOSSGENIUS_ROOT_URL,
  getExternalBookingUrl,
} from '@/lib/booking-config';

const BRANCH_ITEMS = [
  {
    key: 'manhattan' as const,
    label: 'Manhattan Flagship',
    href: EXTERNAL_GLOSSGENIUS_BRANCH_URLS.manhattan,
  },
  {
    key: 'norwood' as const,
    label: 'Norwood Studio',
    href: EXTERNAL_GLOSSGENIUS_BRANCH_URLS.norwood,
  },
  {
    key: 'fort-lee' as const,
    label: 'Fort Lee Studio',
    href: EXTERNAL_GLOSSGENIUS_BRANCH_URLS['fort-lee'],
  },
];

export default function ExternalBookingRedirect() {
  useEffect(() => {
    const branch = new URLSearchParams(window.location.search).get('branch');
    window.location.replace(getExternalBookingUrl(branch));
  }, []);

  return (
    <div className="min-h-screen bg-[#fff8f5] text-[#061910] flex items-center justify-center p-4">
      <div className="max-w-lg w-full bg-white rounded-3xl border border-[#ece0d8] p-7 sm:p-9 shadow-sm space-y-6 text-center">
        <div className="w-12 h-12 rounded-full bg-[#1b2e24] text-[#ffdea5] flex items-center justify-center mx-auto border border-[#c5a059]/40">
          <Leaf className="w-5 h-5" />
        </div>

        <div className="space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#775a19] block">
            K-headspa &amp; wellness
          </span>
          <h1 className="font-serif-luxury text-2xl sm:text-3xl font-semibold text-[#061910]">
            Redirecting to Official Booking...
          </h1>
          <p className="text-xs sm:text-sm text-[#424844] leading-relaxed">
            Reservations are managed on our official GlossGenius booking portal. If you are not
            redirected automatically, please choose your studio below.
          </p>
        </div>

        <a
          href={EXTERNAL_GLOSSGENIUS_ROOT_URL}
          className="w-full py-3.5 px-5 rounded-xl bg-[#061910] text-white text-sm font-semibold hover:bg-[#132f21] transition inline-flex items-center justify-center gap-2"
        >
          <CalendarCheck className="w-4 h-4 text-[#ffdea5]" />
          <span>Continue to GlossGenius Booking</span>
          <ArrowUpRight className="w-4 h-4" />
        </a>

        <div className="space-y-2 pt-2 border-t border-[#ece0d8]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#775a19]">
            Select by Studio
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {BRANCH_ITEMS.map((item) => (
              <a
                key={item.key}
                href={item.href}
                className="px-3 py-2.5 rounded-xl border border-[#d6c9bf] bg-[#fff8f5] hover:border-[#061910] text-xs font-semibold text-[#061910] inline-flex items-center justify-center gap-1.5 transition"
              >
                <MapPin className="w-3.5 h-3.5 text-[#775a19] shrink-0" />
                <span>{item.label}</span>
              </a>
            ))}
          </div>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#424844] hover:text-[#061910] transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Gift Cards</span>
        </Link>
      </div>
    </div>
  );
}
