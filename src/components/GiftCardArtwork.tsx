'use client';

import React from 'react';
import { CardMotif } from '@/lib/card-designs';

interface GiftCardArtworkProps {
  motif: CardMotif;
  isLightSurface?: boolean;
}

export default function GiftCardArtwork({ motif, isLightSurface }: GiftCardArtworkProps) {
  const strokeColor = isLightSurface ? 'rgba(138, 98, 41, 0.24)' : 'rgba(255, 222, 165, 0.28)';
  const accentFill = isLightSurface ? 'rgba(138, 98, 41, 0.10)' : 'rgba(255, 222, 165, 0.10)';

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none" aria-hidden="true">
      {/* Subtle double hairline border */}
      <div
        className="absolute inset-2.5 rounded-xl border"
        style={{ borderColor: strokeColor }}
      />
      <div
        className="absolute inset-3.5 rounded-lg border"
        style={{ borderColor: isLightSurface ? 'rgba(138, 98, 41, 0.12)' : 'rgba(255, 222, 165, 0.12)' }}
      />

      {motif === 'autumn' && (
        <>
          {/* Warm glowing hearthlight ambience */}
          <div className="absolute -right-6 -top-6 w-52 h-52 rounded-full bg-gradient-to-br from-amber-400/25 via-orange-500/20 to-transparent blur-2xl" />
          <div className="absolute -left-10 -bottom-10 w-48 h-48 rounded-full bg-gradient-to-tr from-amber-600/20 via-rose-600/15 to-transparent blur-3xl" />
          <div className="absolute right-12 bottom-6 w-32 h-32 rounded-full bg-amber-300/10 blur-xl" />

          {/* Delicate autumnal harvest botanical art & gratitude wreath curves */}
          <svg
            className="absolute right-2 top-2 w-36 h-36 text-amber-200/30"
            viewBox="0 0 140 140"
            fill="none"
            stroke="currentColor"
          >
            {/* Soft decorative gratitude arc / halo */}
            <circle cx="70" cy="70" r="54" strokeWidth="0.8" strokeDasharray="3 4" opacity="0.6" />
            <circle cx="70" cy="70" r="48" strokeWidth="0.5" opacity="0.4" />

            {/* Stylized graceful maple & harvest leaves */}
            <path
              d="M70 20 C75 35 92 42 102 36 C96 48 106 62 118 64 C104 70 102 86 108 98 C94 92 84 100 80 114 C74 100 66 100 60 114 C56 100 46 92 32 98 C38 86 36 70 22 64 C34 62 44 48 38 36 C48 42 65 35 70 20 Z"
              strokeWidth="1.2"
              fill="rgba(251, 191, 36, 0.08)"
            />
            {/* Leaf central vein & ribs */}
            <path d="M70 28 V105 M70 48 L86 40 M70 56 L54 48 M70 68 L92 64 M70 76 L48 72 M70 88 L84 86 M70 94 L58 92" strokeWidth="0.8" opacity="0.5" />

            {/* Wheat/grain botanical sprigs */}
            <path d="M96 82 Q112 96 116 116" strokeWidth="1" strokeLinecap="round" opacity="0.7" />
            <ellipse cx="102" cy="88" rx="2.5" ry="5" transform="rotate(35 102 88)" fill="currentColor" opacity="0.4" />
            <ellipse cx="108" cy="98" rx="2.5" ry="5" transform="rotate(40 108 98)" fill="currentColor" opacity="0.4" />
            <ellipse cx="114" cy="108" rx="2" ry="4.5" transform="rotate(45 114 108)" fill="currentColor" opacity="0.4" />

            {/* Subtle spa water ripple / relaxation curves */}
            <path d="M10 125 Q50 115 90 128 T170 120" stroke="currentColor" strokeWidth="0.8" opacity="0.3" strokeDasharray="2 3" />
            <path d="M30 132 Q70 124 110 134 T190 128" stroke="currentColor" strokeWidth="0.6" opacity="0.2" />

            {/* Warm floating embers/sparkles */}
            <circle cx="42" cy="28" r="1.5" fill="currentColor" opacity="0.6" />
            <circle cx="108" cy="24" r="1.2" fill="currentColor" opacity="0.5" />
            <circle cx="26" cy="82" r="1.2" fill="currentColor" opacity="0.5" />
            <circle cx="124" cy="74" r="1.5" fill="currentColor" opacity="0.6" />
          </svg>
        </>
      )}

      {motif === 'christmas' && (
        <>
          <div className="absolute -left-6 -top-6 w-40 h-40 rounded-full bg-red-500/20 blur-2xl" />
          <div className="absolute -right-6 -bottom-6 w-44 h-44 rounded-full bg-amber-400/15 blur-2xl" />
          <svg className="absolute right-5 top-4 w-20 h-20 text-amber-200/30" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="50" y1="10" x2="50" y2="90" />
            <line x1="15" y1="30" x2="85" y2="70" />
            <line x1="85" y1="30" x2="15" y2="70" />
            <circle cx="50" cy="50" r="10" />
          </svg>
        </>
      )}

      {(motif === 'fireworks' || motif === 'celebration' || motif === 'birthday-gold') && (
        <>
          <div className="absolute right-6 top-4 w-36 h-36 rounded-full bg-amber-400/20 blur-2xl" />
          <svg className="absolute right-4 top-3 w-28 h-28 text-amber-200/25" viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="60" cy="60" r="6" fill="currentColor" />
            <path d="M60 12 V34 M60 86 V108 M12 60 H34 M86 60 H108 M26 26 L42 42 M78 78 L94 94 M94 26 L78 42 M42 78 L26 94" />
          </svg>
        </>
      )}

      {(motif === 'silk-gold' || motif === 'navy-ribbon') && (
        <svg className="absolute inset-0 w-full h-full" viewBox="0 0 400 250" preserveAspectRatio="none" fill="none">
          <path
            d="M-20 210 C 90 165, 220 235, 420 130"
            stroke={strokeColor}
            strokeWidth="10"
            strokeLinecap="round"
          />
          <path
            d="M-20 225 C 110 185, 240 245, 420 155"
            stroke={accentFill}
            strokeWidth="22"
            strokeLinecap="round"
          />
        </svg>
      )}

      {(motif === 'lavender-floral' || motif === 'blush-camellia' || motif === 'valentines' || motif === 'healing-botanical') && (
        <>
          <div
            className="absolute -right-8 -top-8 w-44 h-44 rounded-full blur-2xl"
            style={{ background: accentFill }}
          />
          <svg
            className="absolute -right-3 -bottom-3 w-36 h-36"
            viewBox="0 0 120 120"
            fill={accentFill}
            stroke={strokeColor}
            strokeWidth="1.5"
          >
            <circle cx="72" cy="72" r="24" />
            <circle cx="48" cy="84" r="16" />
            <circle cx="88" cy="48" r="14" />
          </svg>
        </>
      )}

      {motif === 'signature' && (
        <svg
          className="absolute -right-10 -bottom-10 w-52 h-52 text-white/[0.06]"
          fill="currentColor"
          viewBox="0 0 200 200"
        >
          <path d="M100 0 C120 40 160 80 200 100 C160 120 120 160 100 200 C80 160 40 120 0 100 C40 80 80 40 100 0 Z" />
          <circle cx="100" cy="100" fill="none" r="38" stroke="currentColor" strokeWidth="2" />
        </svg>
      )}
    </div>
  );
}
