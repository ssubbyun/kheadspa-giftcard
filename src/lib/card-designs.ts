import { GiftCardDesignId } from '@/types/gift-card';

export type SeasonalEventKey =
  | 'thanksgiving'
  | 'christmas'
  | 'new-year'
  | 'valentines-day'
  | 'mothers-day'
  | 'fathers-day';

export type CardMotif =
  | 'autumn'
  | 'christmas'
  | 'fireworks'
  | 'valentines'
  | 'silk-gold'
  | 'lavender-floral'
  | 'navy-ribbon'
  | 'blush-camellia'
  | 'birthday-gold'
  | 'celebration'
  | 'healing-botanical'
  | 'signature';

export interface CardDesign {
  id: GiftCardDesignId;
  category: 'seasonal' | 'general';
  seasonalEvent?: SeasonalEventKey;
  motif: CardMotif;
  isLightSurface?: boolean;
  labelEn: string;
  labelKo: string;
  badgeEn: string;
  badgeKo: string;
  headlineEn: string;
  headlineKo: string;
  subtitleEn: string;
  subtitleKo: string;
  gradientClass: string;
  borderClass: string;
  accentTextClass: string;
  headlineTextClass: string;
  mutedTextClass: string;
  emailBgGradient: string;
  emailTextColor: string;
  emailAccentColor: string;
}

export const CARD_DESIGNS: CardDesign[] = [
  // ================= SEASONAL EDITIONS (+60 days) =================
  {
    id: 'thanksgiving',
    category: 'seasonal',
    seasonalEvent: 'thanksgiving',
    motif: 'autumn',
    labelEn: 'Happy Thanksgiving',
    labelKo: '추수감사절',
    badgeEn: 'Season Edition',
    badgeKo: '시즌 에디션',
    headlineEn: 'With Gratitude',
    headlineKo: 'With Gratitude',
    subtitleEn: 'Give the Gift of Pure Rest',
    subtitleKo: '감사를 담아 — 순수한 휴식을 선물합니다',
    gradientClass: 'from-[#3A141A] via-[#52211A] to-[#220B0F]',
    borderClass: 'border-[#E5B574]/60',
    accentTextClass: 'text-[#FDE68A]',
    headlineTextClass: 'text-[#FFF8F0]',
    mutedTextClass: 'text-[#FED7AA]/90',
    emailBgGradient: 'linear-gradient(135deg, #3A141A 0%, #52211A 52%, #220B0F 100%)',
    emailTextColor: '#FFF8F0',
    emailAccentColor: '#FBBF24',
  },
  {
    id: 'christmas',
    category: 'seasonal',
    seasonalEvent: 'christmas',
    motif: 'christmas',
    labelEn: 'Merry Christmas',
    labelKo: '크리스마스',
    badgeEn: 'Holiday Season',
    badgeKo: '크리스마스 에디션',
    headlineEn: 'Merry Christmas',
    headlineKo: 'Merry Christmas',
    subtitleEn: 'Wishing You Peace, Joy & Glow',
    subtitleKo: '평온하고 빛나는 홀리데이 보내세요',
    gradientClass: 'from-[#0E2B22] via-[#1B4332] to-[#3B1518]',
    borderClass: 'border-emerald-900',
    accentTextClass: 'text-[#FDE68A]',
    headlineTextClass: 'text-[#FEF3C7]',
    mutedTextClass: 'text-stone-200/85',
    emailBgGradient: 'linear-gradient(135deg, #0E2B22 0%, #1B4332 55%, #3B1518 100%)',
    emailTextColor: '#FFFBEB',
    emailAccentColor: '#FCD34D',
  },
  {
    id: 'new-year',
    category: 'seasonal',
    seasonalEvent: 'new-year',
    motif: 'fireworks',
    labelEn: 'Happy New Year',
    labelKo: '새해 인사',
    badgeEn: 'New Year Edition',
    badgeKo: '새해 에디션',
    headlineEn: 'Happy New Year',
    headlineKo: 'Happy New Year',
    subtitleEn: 'A Luminous Beginning & Renewal',
    subtitleKo: '빛나는 새해의 시작을 응원합니다',
    gradientClass: 'from-[#091F18] via-[#103528] to-[#06130E]',
    borderClass: 'border-amber-700/60',
    accentTextClass: 'text-[#FCD34D]',
    headlineTextClass: 'text-[#FDE68A]',
    mutedTextClass: 'text-amber-100/80',
    emailBgGradient: 'linear-gradient(135deg, #091F18 0%, #103528 55%, #06130E 100%)',
    emailTextColor: '#FEF3C7',
    emailAccentColor: '#FCD34D',
  },
  {
    id: 'valentines-day',
    category: 'seasonal',
    seasonalEvent: 'valentines-day',
    motif: 'valentines',
    labelEn: "Valentine's Day",
    labelKo: '발렌타인데이 (Valentine)',
    badgeEn: 'Season Edition',
    badgeKo: '시즌 에디션',
    headlineEn: 'With Love',
    headlineKo: "Happy Valentine's Day",
    subtitleEn: 'A Romantic Spa Escape Just for You',
    subtitleKo: '사랑을 담은 달콤한 휴식 선물',
    gradientClass: 'from-[#4A1C28] via-[#6B2737] to-[#2F1018]',
    borderClass: 'border-rose-900/70',
    accentTextClass: 'text-rose-200',
    headlineTextClass: 'text-[#FFF1F2]',
    mutedTextClass: 'text-rose-100/85',
    emailBgGradient: 'linear-gradient(135deg, #4A1C28 0%, #6B2737 55%, #2F1018 100%)',
    emailTextColor: '#FFF1F2',
    emailAccentColor: '#FECDD3',
  },
  {
    id: 'mothers-day',
    category: 'seasonal',
    seasonalEvent: 'mothers-day',
    motif: 'blush-camellia',
    isLightSurface: true,
    labelEn: "Happy Mother's Day",
    labelKo: '어머니의 날 (Mother’s Day)',
    badgeEn: 'Season Edition',
    badgeKo: '시즌 에디션',
    headlineEn: "Happy Mother's Day",
    headlineKo: '어머니 감사합니다',
    subtitleEn: 'Thank You for Your Endless Warmth',
    subtitleKo: '언제나 감사한 마음을 담아',
    gradientClass: 'from-[#F9EBE4] via-[#F3DDD3] to-[#EAD0C4]',
    borderClass: 'border-[#D8B4A6]',
    accentTextClass: 'text-[#7C4D3A]',
    headlineTextClass: 'text-[#3F241A]',
    mutedTextClass: 'text-[#6A4A3D]',
    emailBgGradient: 'linear-gradient(135deg, #F9EBE4 0%, #F3DDD3 55%, #EAD0C4 100%)',
    emailTextColor: '#3F241A',
    emailAccentColor: '#8B5A2B',
  },
  {
    id: 'fathers-day',
    category: 'seasonal',
    seasonalEvent: 'fathers-day',
    motif: 'navy-ribbon',
    labelEn: "Happy Father's Day",
    labelKo: '아버지의 날 (Father’s Day)',
    badgeEn: 'Season Edition',
    badgeKo: '시즌 에디션',
    headlineEn: "Happy Father's Day",
    headlineKo: '아버지 감사합니다',
    subtitleEn: 'A Well-Deserved Moment of Rest',
    subtitleKo: '깊은 휴식과 감사의 마음을 전합니다',
    gradientClass: 'from-[#0F1E33] via-[#1B2F4B] to-[#0B1524]',
    borderClass: 'border-amber-700/50',
    accentTextClass: 'text-[#FDE68A]',
    headlineTextClass: 'text-[#FEF3C7]',
    mutedTextClass: 'text-slate-200/85',
    emailBgGradient: 'linear-gradient(135deg, #0F1E33 0%, #1B2F4B 55%, #0B1524 100%)',
    emailTextColor: '#FEF3C7',
    emailAccentColor: '#FCD34D',
  },

  // ================= GENERAL / EVERYDAY EDITIONS =================
  {
    id: 'with-love',
    category: 'general',
    motif: 'silk-gold',
    isLightSurface: true,
    labelEn: 'With Love',
    labelKo: '사랑을 담아',
    badgeEn: 'Warm Wishes',
    badgeKo: '따뜻한 마음',
    headlineEn: 'With Love',
    headlineKo: 'With Love',
    subtitleEn: 'A Gift of Rest & Radiance',
    subtitleKo: '포근한 휴식과 빛나는 시간을 선물해요',
    gradientClass: 'from-[#FDF8F0] via-[#F6EBDC] to-[#EBD8BF]',
    borderClass: 'border-[#D4B483]',
    accentTextClass: 'text-[#8C6229]',
    headlineTextClass: 'text-[#5C3D14]',
    mutedTextClass: 'text-[#6E5434]',
    emailBgGradient: 'linear-gradient(135deg, #FDF8F0 0%, #F6EBDC 55%, #EBD8BF 100%)',
    emailTextColor: '#5C3D14',
    emailAccentColor: '#8C6229',
  },
  {
    id: 'thinking-of-you',
    category: 'general',
    motif: 'lavender-floral',
    isLightSurface: true,
    labelEn: 'Thinking of You',
    labelKo: '당신을 생각하며',
    badgeEn: 'Warm Wishes',
    badgeKo: '따뜻한 위로',
    headlineEn: 'Thinking of You',
    headlineKo: 'Thinking of You',
    subtitleEn: 'A Little Care, Just for You',
    subtitleKo: '오직 당신만을 위한 작은 휴식',
    gradientClass: 'from-[#F6F3F9] via-[#EFEAF5] to-[#E5DDF0]',
    borderClass: 'border-[#C5B4D9]',
    accentTextClass: 'text-[#5D4A73]',
    headlineTextClass: 'text-[#3A2D4A]',
    mutedTextClass: 'text-[#5E516E]',
    emailBgGradient: 'linear-gradient(135deg, #F6F3F9 0%, #EFEAF5 55%, #E5DDF0 100%)',
    emailTextColor: '#3A2D4A',
    emailAccentColor: '#6D558A',
  },
  {
    id: 'with-appreciation',
    category: 'general',
    motif: 'navy-ribbon',
    labelEn: 'With Appreciation',
    labelKo: '감사의 마음',
    badgeEn: 'Thank You',
    badgeKo: '감사 선물',
    headlineEn: 'With Appreciation',
    headlineKo: 'With Appreciation',
    subtitleEn: 'Thank You for All That You Do',
    subtitleKo: '늘 감사한 마음을 담아 전합니다',
    gradientClass: 'from-[#0D1B2A] via-[#1B263B] to-[#0A111B]',
    borderClass: 'border-amber-700/50',
    accentTextClass: 'text-[#FDE68A]',
    headlineTextClass: 'text-[#FDE68A]',
    mutedTextClass: 'text-slate-200/85',
    emailBgGradient: 'linear-gradient(135deg, #0D1B2A 0%, #1B263B 55%, #0A111B 100%)',
    emailTextColor: '#FEF3C7',
    emailAccentColor: '#FCD34D',
  },
  {
    id: 'happy-birthday-blush',
    category: 'general',
    motif: 'blush-camellia',
    isLightSurface: true,
    labelEn: 'Birthday Blush',
    labelKo: '생일 축하 · 플로럴',
    badgeEn: 'Birthday Gift',
    badgeKo: '생일 축하',
    headlineEn: 'HAPPY BIRTHDAY',
    headlineKo: 'HAPPY BIRTHDAY',
    subtitleEn: 'Wishing You a Radiant Day of Peace',
    subtitleKo: '가장 아름답고 평온한 생일 되세요',
    gradientClass: 'from-[#FDF2EE] via-[#F8E2DA] to-[#EFCFC3]',
    borderClass: 'border-[#DFB2A4]',
    accentTextClass: 'text-[#8F5A45]',
    headlineTextClass: 'text-[#6A3F23]',
    mutedTextClass: 'text-[#735042]',
    emailBgGradient: 'linear-gradient(135deg, #FDF2EE 0%, #F8E2DA 55%, #EFCFC3 100%)',
    emailTextColor: '#6A3F23',
    emailAccentColor: '#9C6B32',
  },
  {
    id: 'happy-birthday-gold',
    category: 'general',
    motif: 'birthday-gold',
    labelEn: 'Birthday Gold',
    labelKo: '생일 축하 · 골드',
    badgeEn: 'Birthday Celebration',
    badgeKo: '생일 축하',
    headlineEn: 'Happy Birthday',
    headlineKo: 'Happy Birthday',
    subtitleEn: 'Celebrate You. Indulge in Something Extraordinary.',
    subtitleKo: '특별한 당신을 위한 가장 빛나는 하루',
    gradientClass: 'from-[#14110F] via-[#231D16] to-[#0C0A08]',
    borderClass: 'border-amber-600/60',
    accentTextClass: 'text-[#FDE68A]',
    headlineTextClass: 'text-[#FEF3C7]',
    mutedTextClass: 'text-amber-100/80',
    emailBgGradient: 'linear-gradient(135deg, #14110F 0%, #231D16 55%, #0C0A08 100%)',
    emailTextColor: '#FEF3C7',
    emailAccentColor: '#FCD34D',
  },
  {
    id: 'congratulations',
    category: 'general',
    motif: 'celebration',
    labelEn: 'Congratulations',
    labelKo: '축하합니다',
    badgeEn: 'Celebration',
    badgeKo: '축하 선물',
    headlineEn: 'Congratulations',
    headlineKo: 'Congratulations',
    subtitleEn: 'Celebrating Your Special Milestone',
    subtitleKo: '기쁜 날을 진심으로 축하드립니다',
    gradientClass: 'from-[#1B253B] via-[#2B3B5E] to-[#111827]',
    borderClass: 'border-amber-500/50',
    accentTextClass: 'text-[#FDE68A]',
    headlineTextClass: 'text-[#FEF3C7]',
    mutedTextClass: 'text-slate-200/85',
    emailBgGradient: 'linear-gradient(135deg, #1B253B 0%, #2B3B5E 55%, #111827 100%)',
    emailTextColor: '#F8FAFC',
    emailAccentColor: '#FDE68A',
  },
  {
    id: 'get-well-soon',
    category: 'general',
    motif: 'healing-botanical',
    isLightSurface: true,
    labelEn: 'Get Well Soon',
    labelKo: '빨리 회복되세요',
    badgeEn: 'Healing Care',
    badgeKo: '쾌유 기원',
    headlineEn: 'Get Well Soon',
    headlineKo: '빨리 회복되세요',
    subtitleEn: 'Wishing You Comfort, Calm & Healing',
    subtitleKo: '하루빨리 건강과 활력을 되찾으시길 바랍니다',
    gradientClass: 'from-[#EFF6F1] via-[#E1EFE6] to-[#CFE4D7]',
    borderClass: 'border-[#A7C9B5]',
    accentTextClass: 'text-[#24543D]',
    headlineTextClass: 'text-[#133A27]',
    mutedTextClass: 'text-[#345C48]',
    emailBgGradient: 'linear-gradient(135deg, #EFF6F1 0%, #E1EFE6 55%, #CFE4D7 100%)',
    emailTextColor: '#133A27',
    emailAccentColor: '#24543D',
  },
  {
    id: 'signature-gold',
    category: 'general',
    motif: 'signature',
    labelEn: 'Signature Gold',
    labelKo: '시그니처 블랙골드',
    badgeEn: 'Signature Pass',
    badgeKo: '시그니처',
    headlineEn: 'A Gift of Sanctuary',
    headlineKo: 'A Gift of Sanctuary',
    subtitleEn: 'Luxury Korean Head Spa & Wellness',
    subtitleKo: '깊은 휴식과 두피 테라피의 시간',
    gradientClass: 'from-[#1C1917] via-[#2A2624] to-[#141211]',
    borderClass: 'border-stone-800',
    accentTextClass: 'text-amber-200',
    headlineTextClass: 'text-[#FFFBEB]',
    mutedTextClass: 'text-stone-300/85',
    emailBgGradient: 'linear-gradient(135deg, #1C1917 0%, #2A2624 55%, #141211 100%)',
    emailTextColor: '#FBF9F5',
    emailAccentColor: '#FCD34D',
  },
];

const LEGACY_CARD_DESIGN_ALIASES: Record<string, GiftCardDesignId> = {
  'holiday-emerald': 'christmas',
  'happy-birthday': 'happy-birthday-blush',
  'thank-you': 'with-appreciation',
  'parents-day': 'with-love',
  'wellness-retreat': 'get-well-soon',
  'for-you-rose': 'thinking-of-you',
};

function nthWeekdayOfMonthUtc(
  year: number,
  month1to12: number,
  weekday0Sun: number,
  nth: number
): string {
  const firstDow = new Date(Date.UTC(year, month1to12 - 1, 1)).getUTCDay();
  const offset = (weekday0Sun - firstDow + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return `${year}-${String(month1to12).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getSeasonalTargetDateKey(event: SeasonalEventKey, year: number): string {
  switch (event) {
    case 'thanksgiving':
      // US Thanksgiving: 4th Thursday of November
      return nthWeekdayOfMonthUtc(year, 11, 4, 4);
    case 'christmas':
      return `${year}-12-25`;
    case 'new-year':
      return `${year}-01-01`;
    case 'valentines-day':
      return `${year}-02-14`;
    case 'mothers-day':
      // US Mother's Day: 2nd Sunday of May
      return nthWeekdayOfMonthUtc(year, 5, 0, 2);
    case 'fathers-day':
      // US Father's Day: 3rd Sunday of June
      return nthWeekdayOfMonthUtc(year, 6, 0, 3);
  }
}

function parseDateKeyUtcMs(dateKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function isSeasonalCardVisible(
  design: CardDesign,
  todayDateKey: string,
  windowDays = 60
): boolean {
  if (design.category !== 'seasonal' || !design.seasonalEvent) return true;
  const todayMs = parseDateKeyUtcMs(todayDateKey);
  if (!Number.isFinite(todayMs)) return false;

  const year = Number(todayDateKey.slice(0, 4));
  const candidateYears = [year, year + 1];
  for (const y of candidateYears) {
    const targetKey = getSeasonalTargetDateKey(design.seasonalEvent, y);
    const targetMs = parseDateKeyUtcMs(targetKey);
    const diffDays = Math.round((targetMs - todayMs) / 86400000);
    if (diffDays >= -2 && diffDays <= windowDays) {
      return true;
    }
  }
  return false;
}

export function getOrderedVisibleCardDesigns(todayDateKey: string): {
  seasonal: CardDesign[];
  general: CardDesign[];
  all: CardDesign[];
} {
  const seasonal = CARD_DESIGNS.filter(
    (d) => d.category === 'seasonal' && isSeasonalCardVisible(d, todayDateKey, 60)
  );
  const general = CARD_DESIGNS.filter((d) => d.category === 'general');
  return {
    seasonal,
    general,
    all: [...seasonal, ...general],
  };
}

export function isValidCardDesignId(id: string | undefined | null): id is GiftCardDesignId {
  if (!id) return false;
  return (
    CARD_DESIGNS.some((d) => d.id === id) ||
    Object.prototype.hasOwnProperty.call(LEGACY_CARD_DESIGN_ALIASES, id)
  );
}

export function getCardDesign(id?: string | null): CardDesign {
  if (id) {
    const direct = CARD_DESIGNS.find((d) => d.id === id);
    if (direct) return direct;
    const aliasedId = LEGACY_CARD_DESIGN_ALIASES[id];
    if (aliasedId) {
      const aliased = CARD_DESIGNS.find((d) => d.id === aliasedId);
      if (aliased) return aliased;
    }
  }
  return CARD_DESIGNS.find((d) => d.id === 'with-love') || CARD_DESIGNS[0];
}
