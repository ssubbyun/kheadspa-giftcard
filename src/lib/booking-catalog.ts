import {
  BookingServiceItem,
  BranchConfig,
  BranchDateOverride,
  BranchId,
  BusinessHoursWindow,
  DynamicScheduleMap,
  RoomConfig,
} from '@/types/booking';

export const SLOT_INTERVAL_MIN = 15;
export const DEFAULT_TURNOVER_BUFFER_MIN = 15;
export const BOOKING_POLICY_VERSION = 'v1-24h-50pct';
export const STUDIO_CONTACT_PHONE_DISPLAY = '(551) 305-4770';
export const STUDIO_CONTACT_PHONE_E164 = '+15513054770';

export const SAME_DAY_MIN_LEAD_MINUTES_BY_BRANCH: Partial<Record<BranchId, number>> = {
  manhattan: 180,
};

export function getSameDayMinLeadMinutes(branchId: BranchId): number | null {
  const lead = SAME_DAY_MIN_LEAD_MINUTES_BY_BRANCH[branchId];
  return typeof lead === 'number' && lead > 0 ? lead : null;
}

export function isSameDayOnlineBookingAllowed(branchId: BranchId): boolean {
  return getSameDayMinLeadMinutes(branchId) !== null;
}

export const OPENING_PROMO_CONFIG = {
  enabled: true,
  id: 'opening-15-nov30',
  labelEn: 'Grand Opening 15% Off (Through Nov 30)',
  labelKo: '오픈 기념 전 메뉴 15% 할인 (11월 30일까지)',
  percent: 15,
  endsAtDateKey: '2026-11-30',
  appliesToAddons: true,
} as const;

export function isOpeningPromoActive(nowMs: number = Date.now()): boolean {
  if (!OPENING_PROMO_CONFIG.enabled) return false;
  const todayKey = getNyTodayDateKey(nowMs);
  return todayKey <= OPENING_PROMO_CONFIG.endsAtDateKey;
}

export function applyBookingPromoDiscount(
  cents: number,
  promoActive: boolean,
  percent: number = OPENING_PROMO_CONFIG.percent
): number {
  if (!promoActive || percent <= 0 || cents <= 0) return cents;
  return Math.round((cents * (100 - percent)) / 100);
}

export const BLOWOUT_ADDON_OPTIONS = {
  none: { labelEn: 'No Blowout Add-On', labelKo: '추가 안 함', priceCents: 0, durationMin: 0 },
  'short-medium': {
    labelEn: 'Blowout Add-On — Short/Medium Hair (+$60)',
    labelKo: '블로우아웃 애드온 — 단발/중단발 (+$60)',
    priceCents: 6000,
    durationMin: 30,
  },
  long: {
    labelEn: 'Blowout Add-On — Long/Thick Hair (+$80)',
    labelKo: '블로우아웃 애드온 — 긴머리/숱많음 (+$80)',
    priceCents: 8000,
    durationMin: 30,
  },
} as const;

export const BRANCHES: Record<BranchId, BranchConfig> = {
  manhattan: {
    id: 'manhattan',
    slug: 'manhattan',
    nameEn: 'Manhattan Flagship',
    nameKo: '맨해튼 플래그십',
    address: 'Suite 16 & 25, 94 Gansevoort Street, New York, NY 10014',
    timezone: 'America/New_York',
    roomCount: 2,
    hoursLabelEn: 'Mon–Sat · 10 AM–6 PM · Sun · 1 PM–7 PM (Room 2 & Duo: Tue, Fri & Sat)',
    hoursLabelKo: '월–토 오전 10시–오후 6시 · 일 오후 1시–오후 7시 (Room 2·2인 예약: 화·금·토)',
    weeklyHours: {
      0: { openMin: 13 * 60, closeMin: 19 * 60 },
      1: { openMin: 10 * 60, closeMin: 18 * 60 },
      2: { openMin: 10 * 60, closeMin: 18 * 60 },
      3: { openMin: 10 * 60, closeMin: 18 * 60 },
      4: { openMin: 10 * 60, closeMin: 18 * 60 },
      5: { openMin: 10 * 60, closeMin: 18 * 60 },
      6: { openMin: 10 * 60, closeMin: 18 * 60 },
    },
    roomWeeklyHours: {
      'manhattan-r1': {
        0: { openMin: 13 * 60, closeMin: 19 * 60 },
        1: { openMin: 10 * 60, closeMin: 18 * 60 },
        2: { openMin: 10 * 60, closeMin: 18 * 60 },
        3: { openMin: 10 * 60, closeMin: 18 * 60 },
        4: { openMin: 10 * 60, closeMin: 18 * 60 },
        5: { openMin: 10 * 60, closeMin: 18 * 60 },
        6: { openMin: 10 * 60, closeMin: 18 * 60 },
      },
      'manhattan-r2': {
        0: null,
        1: null,
        2: { openMin: 10 * 60, closeMin: 18 * 60 },
        3: null,
        4: null,
        5: { openMin: 10 * 60, closeMin: 18 * 60 },
        6: { openMin: 10 * 60, closeMin: 18 * 60 },
      },
    },
    dateOverrides: {
      '2026-11-26': {
        hours: null,
        labelEn: 'Closed for Thanksgiving Day (Nov 26)',
        labelKo: '추수감사절 당일 휴무 (11월 26일)',
      },
    },
  },
  'fort-lee': {
    id: 'fort-lee',
    slug: 'fort-lee',
    nameEn: 'Fort Lee Studio',
    nameKo: '포트리 스튜디오',
    address: '2175 Lemoine Avenue #103, Fort Lee, NJ 07024',
    timezone: 'America/New_York',
    roomCount: 2,
    hoursLabelEn: 'Daily · 9 AM–6 PM',
    hoursLabelKo: '매일 오전 9시–오후 6시',
    weeklyHours: {
      0: { openMin: 9 * 60, closeMin: 18 * 60 },
      1: { openMin: 9 * 60, closeMin: 18 * 60 },
      2: { openMin: 9 * 60, closeMin: 18 * 60 },
      3: { openMin: 9 * 60, closeMin: 18 * 60 },
      4: { openMin: 9 * 60, closeMin: 18 * 60 },
      5: { openMin: 9 * 60, closeMin: 18 * 60 },
      6: { openMin: 9 * 60, closeMin: 18 * 60 },
    },
    dateOverrides: {
      '2026-11-26': {
        hours: null,
        labelEn: 'Closed for Thanksgiving Day (Nov 26)',
        labelKo: '추수감사절 당일 휴무 (11월 26일)',
      },
    },
  },
  norwood: {
    id: 'norwood',
    slug: 'norwood',
    nameEn: 'Norwood Studio',
    nameKo: '노우드 스튜디오',
    address: '521 Livingston Street, #14, Norwood, NJ 07648',
    timezone: 'America/New_York',
    roomCount: 1,
    hoursLabelEn: 'Daily · 9 AM–6 PM',
    hoursLabelKo: '매일 오전 9시–오후 6시',
    weeklyHours: {
      0: { openMin: 9 * 60, closeMin: 18 * 60 },
      1: { openMin: 9 * 60, closeMin: 18 * 60 },
      2: { openMin: 9 * 60, closeMin: 18 * 60 },
      3: { openMin: 9 * 60, closeMin: 18 * 60 },
      4: { openMin: 9 * 60, closeMin: 18 * 60 },
      5: { openMin: 9 * 60, closeMin: 18 * 60 },
      6: { openMin: 9 * 60, closeMin: 18 * 60 },
    },
    dateOverrides: {
      '2026-11-26': {
        hours: null,
        labelEn: 'Closed for Thanksgiving Day (Nov 26)',
        labelKo: '추수감사절 당일 휴무 (11월 26일)',
      },
    },
  },
};

export const ROOMS: RoomConfig[] = [
  { id: 'manhattan-r1', branchId: 'manhattan', name: 'Manhattan Room 1', sortOrder: 1, isActive: true },
  { id: 'manhattan-r2', branchId: 'manhattan', name: 'Manhattan Room 2', sortOrder: 2, isActive: true },
  { id: 'fort-lee-r1', branchId: 'fort-lee', name: 'Fort Lee Room 1', sortOrder: 1, isActive: true },
  { id: 'fort-lee-r2', branchId: 'fort-lee', name: 'Fort Lee Room 2', sortOrder: 2, isActive: true },
  { id: 'norwood-r1', branchId: 'norwood', name: 'Norwood Room 1', sortOrder: 1, isActive: true },
];

const HEAD_SPA_ADDON_IDS = [
  'service-addon-dewy-glow-facial',
  'service-addon-ellab-quantum-back-shoulder',
  'service-addon-aroma-glow-facial',
];

const FACIAL_ADDON_IDS = [
  'service-addon-ellab-quantum-back-shoulder',
  'service-addon-aroma-dry-head-spa',
];

const BODY_ADDON_IDS = [
  'service-addon-shin-ki-chong',
  'service-addon-dewy-glow-facial',
  'service-addon-aroma-glow-facial',
];

export const BOOKING_SERVICES: BookingServiceItem[] = [
  // Wet Head Spa (Manhattan & Norwood)
  {
    id: 'service-the-reset',
    branchIds: ['manhattan', 'norwood'],
    category: 'Wet Head Spa',
    nameEn: 'Korean Head Spa — The Reset',
    nameKo: '코리안 헤드스파 — 더 리셋 (50분)',
    descriptionEn:
      'A 50-minute private sanctuary to reset a tired scalp and heavy mind. Includes warm décolleté & neck/shoulder acupressure, botanical scalp scaling & micro-bubble shampoo, signature Golden Halo rain ring & ultrasonic mist, and rebalancing scalp tonic.',
    descriptionKo:
      '지친 두피와 무거운 마음을 빠르게 리셋하는 50분 프라이빗 케어입니다. 데콜테·목·어깨 지압으로 긴장을 풀고, 보태니컬 두피 스케일링·마이크로 버블 샴푸, 시그니처 골든 헤일로 워터폴 테라피와 초음파 미스트, 두피 밸런싱 토닉 및 기본 드라이가 포함됩니다.',
    perfectForEn: 'First-timers, busy professionals, and a quick midday recharge.',
    perfectForKo: '첫 방문 고객, 바쁜 직장인, 짧은 시간 내 집중 리프레시',
    noteEn: 'Includes basic rough dry (full blowout styling not included).',
    noteKo: '기본 거친 드라이(Rough Dry)가 포함됩니다.',
    durationMin: 50,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: HEAD_SPA_ADDON_IDS,
    priceCentsByBranch: { manhattan: 17000, norwood: 13000 },
    processSteps: ['Tension Release', 'Scalp Detox', 'Waterfall Therapy', 'Nourish & Finish'],
  },
  {
    id: 'service-the-unwind',
    branchIds: ['manhattan', 'norwood'],
    category: 'Wet Head Spa',
    nameEn: 'Korean Head Spa — The Unwind',
    nameKo: '코리안 헤드스파 — 더 언와인드 (70분)',
    descriptionEn:
      'Our most popular signature Korean head spa experience. Begins with warm décolleté, shoulder, and upper trapezius tension release. Features deep botanical scalp exfoliation with gentle nano-steam, relaxing acupressure massage, deep foam cleanse, restorative hair mask, extended Golden Halo waterfall immersion, and rebalancing scalp tonic. Includes basic hair rough dry.',
    descriptionKo:
      '가장 사랑받는 시그니처 코리안 헤드스파 프로그램입니다. 따뜻한 데콜테·어깨·승모근 이완으로 시작해, 부드러운 나노 스팀과 보태니컬 두피 각질 케어, 릴랙싱 지압, 딥 폼 클렌징, 영양 헤어 마스크, 연장된 골든 헤일로 워터폴 및 두피 밸런싱 토닉, 기본 드라이가 제공됩니다.',
    durationMin: 70,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: HEAD_SPA_ADDON_IDS,
    priceCentsByBranch: { manhattan: 22000, norwood: 17000 },
    processSteps: ['Neck & Shoulder Release', 'Scalp Scaling & Nano-Steam', 'Acupressure & Hair Mask', 'Waterfall Rinse'],
  },
  {
    id: 'service-the-restore',
    branchIds: ['manhattan', 'norwood'],
    category: 'Wet Head Spa',
    nameEn: 'Korean Head Spa — The Restore',
    nameKo: '코리안 헤드스파 — 더 리스토어 (90분)',
    descriptionEn:
      'The ultimate unhurried head spa sanctuary. Enjoy our complete Signature care with 30 minutes of focused hands-on décolleté, scapula, and cervical decompression. Features precision botanical scaling, nano-mist steam, customized bio-cellular ampoule infusion, intensive nourishing hair mask, long-cycle Golden Halo waterfall immersion, and revitalizing scalp tonic. Includes basic hair rough dry.',
    descriptionKo:
      '여유롭고 깊은 회복을 위한 90분 프리미엄 헤드스파입니다. 30분간의 집중 데콜테·견갑·경추 이완 테라피와 정밀 보태니컬 스케일링, 나노 미스트 스팀, 맞춤형 바이오 셀룰러 앰플 침투, 고영양 헤어 마스크, 롱 사이클 골든 헤일로 워터폴이 진행됩니다.',
    perfectForEn:
      'Severe fatigue, tight scalp fascia, chronic tension headaches, or anyone seeking an extended sanctuary.',
    perfectForKo: '극심한 피로, 두피 근막 뭉침, 만성 긴장성 두통 완화',
    durationMin: 90,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: HEAD_SPA_ADDON_IDS,
    priceCentsByBranch: { manhattan: 27000, norwood: 22000 },
    processSteps: ['30m Upper-Body Decompression', 'Botanical Exfoliation', 'Bio-Cellular Ampoule', 'Long Waterfall'],
  },
  {
    id: 'service-root-revival',
    branchIds: ['manhattan', 'norwood'],
    category: 'Wet Head Spa',
    nameEn: 'K Head Spa — The Root Revival',
    nameKo: 'K 헤드스파 — 루트 리바이벌 (100분)',
    descriptionEn:
      'A targeted scalp program for hair-thinning and root concerns, combining a scalp check, tailored scalp care for your hair and scalp type, ampoule application, and scalp stimulation.',
    descriptionKo:
      '모발 가늘어짐과 모근 고민을 위한 집중 두피 프로그램으로, 두피 체크와 모발·두피 타입별 맞춤 케어, 앰플 도포, 두피 자극 케어를 함께 진행합니다.',
    perfectForEn:
      'Targeted hair-thinning and root care combining a scalp check, tailored scalp care, ampoule application, and scalp stimulation.',
    perfectForKo:
      '두피 체크, 맞춤 두피 케어, 앰플 도포, 두피 자극 케어로 모발 가늘어짐과 모근 고민을 집중 관리하고 싶은 분',
    durationMin: 100,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: HEAD_SPA_ADDON_IDS,
    priceCentsByBranch: { manhattan: 33000, norwood: 28000 },
    processSteps: [
      'Scalp check',
      'Tailored scalp care for your hair and scalp type',
      'Ampoule application',
      'Scalp stimulation',
    ],
  },
  {
    id: 'service-aroma-scalp-back-detox',
    branchIds: ['manhattan', 'norwood'],
    category: 'Wet Head Spa',
    nameEn: 'The Aroma Scalp & Back Detox',
    nameKo: '아로마 스칼프 & 백 디톡스 (120분)',
    descriptionEn:
      'The pinnacle of Korean holistic spa care: a full back tension melt seamlessly fused with our premier wet head spa. Begins face-down on a heated wellness table with warm herbal oil back massage and heated black basalt river stones along the spine and neck. Transition to the head spa basin for botanical scalp scaling, nano-mist steam, deep acupressure cleanse, intensive hair repair mask, and extended Golden Halo waterfall immersion.',
    descriptionKo:
      '전신 등 이완 케어와 프리미어 웻 헤드스파가 결합된 홀리스틱 스파 프로그램입니다. 온열 웰니스 베드에서 따뜻한 허브 오일 백 마사지와 현무암 스톤 테라피로 척추·목 긴장을 먼저 녹인 뒤, 헤드스파 베드에서 보태니컬 두피 스케일링과 워터폴 케어를 진행합니다.',
    durationMin: 120,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: HEAD_SPA_ADDON_IDS,
    priceCentsByBranch: { manhattan: 35000, norwood: 30000 },
    processSteps: ['Warm Herbal Back Massage', 'Heated Basalt Stones', 'Botanical Scalp Scaling', 'Extended Waterfall'],
  },
  {
    id: 'service-head-spa-for-two',
    branchIds: ['manhattan'],
    category: 'Wet Head Spa',
    nameEn: 'Luxury Head Spa for Two',
    nameKo: '럭셔리 헤드스파 2인 (90분 · 2인)',
    descriptionEn:
      'Share our luxury head spa ritual side-by-side in our private couple’s suite. Two guests enjoy simultaneous, individually tailored treatments featuring welcoming organic tea, décolleté and shoulder tension release, botanical scalp scaling, synchronized acupressure massage and cleanse, restorative hair mask with dual Golden Halo waterfalls, and revitalizing scalp tonics. Price reflects total for two guests.',
    descriptionKo:
      '프라이빗 커플 스위트에서 두 분이 나란히 동시에 즐기시는 럭셔리 2인 헤드스파입니다. 웰컴 오가닉 티, 데콜테·어깨 이완, 맞춤 두피 스케일링, 동시 지압 클렌징, 듀얼 골든 헤일로 워터폴 케어가 제공됩니다. (2인 합산 금액)',
    durationMin: 90,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    isForTwo: true,
    addonIds: HEAD_SPA_ADDON_IDS,
    addonPriceCentsOverride: {
      'service-addon-dewy-glow-facial': { manhattan: 18000 },
      'service-addon-aroma-glow-facial': { manhattan: 0 },
      'service-addon-ellab-quantum-back-shoulder': { manhattan: 18000 },
    },
    priceCentsByBranch: { manhattan: 50000 },
    processSteps: ['Private Duo Suite', 'Simultaneous Scalp Care', 'Dual Golden Halo Waterfalls'],
  },

  // Dry Head Spa (All 3 branches)
  {
    id: 'service-stillness-ritual',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Dry Head Spa',
    nameEn: 'K Head Spa — The Stillness Ritual',
    nameKo: 'K 헤드스파 — 스틸니스 리추얼 드라이 (60분)',
    descriptionEn:
      'An invitation to pause, unplug, and deeply reset—performed completely without water so your blowout and makeup remain camera-ready. Begins with custom aroma breathwork, followed by clothed décolleté and trapezius acupressure, slow cranial fascia release, and jawline (TMJ) stress relief. Ideal for busy workdays, screen fatigue, and tension headaches. Concludes with awakening organic herbal tea.',
    descriptionKo:
      '물 없이 진행되어 헤어 스타일링과 메이크업을 그대로 유지할 수 있는 60분 드라이 헤드스파입니다. 맞춤 아로마 호흡을 시작으로 데콜테·승모근 지압, 두개 근막 이완, 턱관절(TMJ) 긴장 완화 케어가 진행되며 허브 티로 마무리됩니다.',
    durationMin: 60,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: HEAD_SPA_ADDON_IDS,
    priceCentsByBranch: { manhattan: 18000, 'fort-lee': 13000, norwood: 13000 },
    processSteps: ['Aroma Breathwork', 'Cranial Fascia Release', 'TMJ & Neck Relief'],
  },
  {
    id: 'service-deep-stillness',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Dry Head Spa',
    nameEn: 'K Head Spa — The Deep Stillness',
    nameKo: 'K 헤드스파 — 딥 스틸니스 드라이 (80분)',
    descriptionEn:
      'An extended meditative escape featuring 20 additional minutes of focused cranial, cervical, and shoulder touch without water or shampoo. Incorporates chakra aromatherapy, extended upper back and scapula acupressure, deep myofascial cranial unwinding, suboccipital ridge traction, and 432Hz sound resonance therapy. Leaves you feeling deeply grounded, mentally light, and completely recharged.',
    descriptionKo:
      '물과 샴푸 없이 두개·경추·어깨 집중 케어가 20분 추가된 80분 딥 메디테이션 드라이 헤드스파입니다. 차크라 아로마테라피, 상부 등·견갑 지압, 깊은 근막 이완, 후두하근 견인 및 432Hz 사운드 공명 테라피가 포함됩니다.',
    durationMin: 80,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: HEAD_SPA_ADDON_IDS,
    priceCentsByBranch: { manhattan: 23000, 'fort-lee': 18000, norwood: 18000 },
    processSteps: ['Chakra Aromatherapy', 'Suboccipital Traction', '432Hz Sound Resonance'],
  },

  // K-Facial (All 3 branches)
  {
    id: 'service-dewy-glow-facial',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'K-Facial',
    nameEn: 'Korean Dewy Glow Facial',
    nameKo: '코리안 듀이 글로우 페이셜 (60분)',
    descriptionEn:
      'The quintessential Korean “Glass Skin” hydration facial. Features double botanical cleansing, gentle papaya enzyme exfoliation to polish skin texture without irritation, and ultrasound infusion of triple low-molecular hyaluronic acid. Includes relaxing facial, décolleté, and shoulder contouring massage paired with dry scalp acupressure, finishing with an intensive velvet hydration mask for an unmistakable dewy bounce.',
    descriptionKo:
      '한국식 물광 “글래스 스킨” 수분 페이셜입니다. 보태니컬 이중 세안, 자극 없는 파파야 효소 필링, 3중 저분자 히알루론산 초음파 침투, 페이셜·데콜테·어깨 컨투어링 마사지 및 벨벳 수분 마스크로 촉촉하고 탄력 있는 광채 피부를 완성합니다.',
    durationMin: 60,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: FACIAL_ADDON_IDS,
    priceCentsByBranch: { manhattan: 19000, 'fort-lee': 14000, norwood: 14000 },
    processSteps: ['Double Cleanse', 'Enzyme Exfoliation', 'Ultrasound Hydration', 'Velvet Mask'],
  },
  {
    id: 'service-pore-balance-facial',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'K-Facial',
    nameEn: 'Korean Pore & Balance Facial',
    nameKo: '코리안 포어 & 밸런스 페이셜 (70분)',
    descriptionEn:
      'A targeted purifying treatment engineered to deeply decongest pores and balance excess sebum without drying the skin. Begins with sebum-melting botanical cleansing and gentle warm steam, followed by meticulous, hygienic selective extractions. High-potency niacinamide and tea tree serums purify pore walls, sealed with a cooling herbal modeling rubber mask and blue phototherapy to tighten pores and refine texture.',
    descriptionKo:
      '피부를 건조하게 하지 않으면서 모공 노폐물과 과잉 피지를 정교하게 정돈하는 70분 퓨리파잉 페이셜입니다. 피지 연화 클렌징·스팀, 위생적인 맞춤 압출, 나이아신아마이드·티트리 세럼 진정, 쿨링 모델링 고무 마스크와 블루 광선 테라피가 진행됩니다.',
    durationMin: 70,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: FACIAL_ADDON_IDS,
    priceCentsByBranch: { manhattan: 22000, 'fort-lee': 17000, norwood: 17000 },
    processSteps: ['Botanical Steam', 'Selective Extractions', 'Herbal Modeling Mask', 'Blue LED'],
  },
  {
    id: 'service-signature-sculpt-lift-glow',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'K-Facial',
    nameEn: 'K Signature Lift & Glow Facial',
    nameKo: 'K 시그니처 리프트 & 글로우 페이셜 (90분)',
    descriptionEn:
      'Our flagship 90-minute Gangnam aesthetic transformation connecting face, neck, décolleté, and cranial meridians. Incorporates diamond micro-peel exfoliation, Korean manual contouring massage to define the jawline and cheek contours, and ellaB Quantum cellular energy wave therapy. A full vial of medical-grade PDRN (salmon DNA) and multi-peptide firming ampoule is infused deep into the skin, completed by a 24K gold collagen lifting mask.',
    descriptionKo:
      '얼굴·목·데콜테·두피 경락을 연결하는 90분 강남 에스테틱 플래그십 리프팅 페이셜입니다. 다이아몬드 마이크로 필링, 윤곽 수기 컨투어링, ellaB 퀀텀 에너지 파동 케어, PDRN·멀티 펩타이드 앰플 풀 바이알 침투 및 24K 골드 콜라겐 리프팅 마스크가 포함됩니다.',
    durationMin: 90,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: FACIAL_ADDON_IDS,
    priceCentsByBranch: { manhattan: 35000, 'fort-lee': 30000, norwood: 30000 },
    processSteps: ['Diamond Micro-Peel', 'Korean Contouring', 'ellaB Quantum & PDRN', '24K Gold Mask'],
  },
  {
    id: 'service-signature-sculpt-lift-glow-for-two',
    branchIds: ['manhattan', 'fort-lee'],
    category: 'K-Facial',
    nameEn: 'K Signature Lift & Glow for Two',
    nameKo: 'K 시그니처 리프트 & 글로우 2인 (90분 · 2인)',
    descriptionEn:
      'Share our premier 90-minute medical aesthetic facial side-by-side in our private duo suite. Both guests receive synchronized diamond micro-peels, intensive Korean sculpting massage, full-vial medical-grade PDRN & peptide infusions powered by ellaB Quantum cellular wave therapy, and opulent 24K gold collagen lifting masks. Perfect for wedding prep, anniversaries, or celebratory mother-daughter escapes. Total for two.',
    descriptionKo:
      '프라이빗 듀오 스위트에서 두 분이 동시에 받으시는 90분 프리미엄 안티에이징 페이셜입니다. 두 분 모두에게 다이아몬드 마이크로 필, 윤곽 스컬프팅, PDRN·펩타이드 앰플, ellaB 퀀텀 테라피 및 24K 골드 콜라겐 마스크가 제공됩니다. (2인 합산 금액)',
    durationMin: 90,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    isForTwo: true,
    addonIds: FACIAL_ADDON_IDS,
    addonPriceCentsOverride: {
      'service-addon-ellab-quantum-back-shoulder': { manhattan: 18000, 'fort-lee': 12000 },
      'service-addon-aroma-dry-head-spa': { manhattan: 18000, 'fort-lee': 12000 },
    },
    priceCentsByBranch: { manhattan: 66000, 'fort-lee': 56000 },
    processSteps: ['Private Duo Suite', 'PDRN & Peptide Infusion', '24K Gold Collagen Mask'],
  },

  // Aroma Renewal & K-Body Wellness
  {
    id: 'service-aroma-face-scalp-reset',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Aroma Renewal',
    nameEn: 'Korean Aroma Face & Scalp Reset',
    nameKo: '코리안 아로마 페이스 & 스칼프 리셋 (60분)',
    descriptionEn:
      'An intensive 60-minute luxury ceremony dedicated entirely to the face and scalp—omitting full-body wrapping for concentrated, unhurried cranial and facial renewal. Combines bespoke Korean aromatherapy, gentle botanical micro-peeling, and rhythmic lymphatic sculpting with theta-wave brain detox acupressure and ellaB Quantum cellular energy therapy.',
    descriptionKo:
      '바디 랩핑 없이 얼굴과 두피 집중 리뉴얼에 온전히 투자하는 60분 럭셔리 세레모니입니다. 맞춤 한국 아로마테라피, 보태니컬 마이크로 필링, 림프 스컬프팅, 세타파 브레인 디톡스 지압 및 ellaB 퀀텀 셀룰러 테라피가 결합됩니다.',
    durationMin: 60,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: FACIAL_ADDON_IDS,
    priceCentsByBranch: { manhattan: 28000, 'fort-lee': 23000, norwood: 23000 },
    processSteps: ['Bespoke Aromatherapy', 'Lymphatic Sculpting', 'Brain Detox & ellaB Quantum'],
  },
  {
    id: 'service-aroma-body-mind-unwind',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Aroma Renewal',
    nameEn: 'Korean Aroma Body & Mind Unwind',
    nameKo: '코리안 아로마 바디 & 마인드 언와인드 (60분)',
    descriptionEn:
      'A restorative 60-minute sensory sanctuary designed to calm an overworked nervous system. Features our signature POI Aroma silk brush lymphatic drainage technique, tracing warm botanical oils over the body with exquisite gentleness, followed by a soothing warm herbal linen wrap, cranial acupressure, and aroma brain detox. Leaves your body feeling feather-light and wrapped in restorative warmth.',
    descriptionKo:
      '과도한 긴장과 피로를 겪는 신경계를 부드럽게 진정시키는 60분 감각 회복 케어입니다. POI 아로마 실크 브러시 림프 드레나지 테라피, 온열 허브 린넨 랩, 두개 지압 및 아로마 브레인 디톡스로 몸이 깃털처럼 가벼워지는 휴식을 선사합니다.',
    durationMin: 60,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: BODY_ADDON_IDS,
    priceCentsByBranch: { manhattan: 28000, 'fort-lee': 23000, norwood: 23000 },
    processSteps: ['POI Silk Brush Drainage', 'Warm Herbal Linen Wrap', 'Aroma Brain Detox'],
  },
  {
    id: 'service-aroma-complete-body-master',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Aroma Renewal',
    nameEn: 'K Aroma Complete Body Master',
    nameKo: 'K 아로마 컴플리트 바디 마스터 (90분)',
    descriptionEn:
      'Our all-inclusive, five-modality full-body aromatherapy ceremony. Combines full-body silk brush contouring, a soothing warm herbal wrap, botanical facial peeling, deep cranial brain detox acupressure, ellaB Quantum cellular energy therapy, and rhythmic Tornado sculpting. The ultimate head-to-toe rebirth designed for discerning executives and clients recovering from intense physical and mental depletion.',
    descriptionKo:
      '5가지 모달리티가 모두 통합된 90분 올인원 전신 아로마테라피 세레모니입니다. 전신 실크 브러시 컨투어링, 온열 허브 랩, 보태니컬 페이셜 필링, 브레인 디톡스 지압, ellaB 퀀텀 테라피 및 토네이도 스컬프팅이 포함됩니다.',
    durationMin: 90,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: [],
    priceCentsByBranch: { manhattan: 40000, 'fort-lee': 35000, norwood: 35000 },
    processSteps: ['Silk Brush & Herbal Wrap', 'Facial Peeling', 'ellaB Quantum & Tornado'],
  },
  {
    id: 'service-complete-body-master-for-two',
    branchIds: ['manhattan', 'fort-lee'],
    category: 'Aroma Renewal',
    nameEn: 'K Aroma VIP Body Master for Two',
    nameKo: 'K 아로마 VIP 바디 마스터 2인 (90분 · 2인)',
    descriptionEn:
      'The pinnacle of shared luxury wellness. Two guests escape into an immersive 90-minute aromatic journey in our private duo sanctuary. Features synchronized full-body silk brush lymphatic brushing, warm herbal wraps, botanical facial peeling, theta-wave cranial detox, ellaB Quantum energy therapy, and rhythmic Tornado sculpting, concluding with a Tibetan singing bowl alignment and herbal tea ceremony. Total for two.',
    descriptionKo:
      '프라이빗 듀오 생추어리에서 두 분이 함께 경험하시는 최상위 90분 VIP 웰니스 프로그램입니다. 전신 실크 브러시 림프 순환, 온열 허브 랩, 페이셜 필링, 세타파 두피 디톡스, ellaB 퀀텀·토네이도 케어 후 싱잉볼과 허브 티 세레모니로 마무리됩니다. (2인 합산 금액)',
    durationMin: 90,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    isForTwo: true,
    addonIds: [],
    priceCentsByBranch: { manhattan: 76000, 'fort-lee': 60000 },
    processSteps: ['Private Duo Sanctuary', '5-Modality Body Master', 'Singing Bowl & Tea'],
  },
  {
    id: 'service-bespoke-thermal-body-reset',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'K-Body Wellness',
    nameEn: 'K Bespoke Thermal Body Reset',
    nameKo: 'K 비스포크 써멀 바디 리셋 (60분)',
    descriptionEn:
      'An unhurried, high-performance Korean body ritual combining targeted manual contouring with advanced aesthetic technology. Following a 1-on-1 tension and circulation assessment, your master therapist tailors the treatment using one of three non-invasive modalities tailored to your body’s specific need: Thermal Vacuum Decompression, Deep Thermal Energy Wave, or Micro-Vibrational Bio-Resonance.',
    descriptionKo:
      '1:1 근육 긴장 및 순환 평가 후 고객 컨디션에 맞춰 수기 컨투어링과 3가지 비침습 에스테틱 테크놀로지(써멀 석션, 딥 써멀 에너지 파동, 마이크로 바이브레이션 바이오 레조넌스) 중 최적의 모달리티를 적용하는 60분 맞춤 바디 리셋 케어입니다.',
    durationMin: 60,
    bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
    isAddon: false,
    addonIds: BODY_ADDON_IDS,
    priceCentsByBranch: { manhattan: 27000, 'fort-lee': 22000, norwood: 22000 },
    processSteps: ['1:1 Circulation Assessment', 'Manual Contouring', 'Targeted Thermal Modality'],
  },

  // Add-ons (5종, 전부 20분 — 모달 전용)
  {
    id: 'service-addon-shin-ki-chong',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Add-Ons',
    nameEn: 'Korean Shin Ki Chong — Full-Body Ki & Hyul Circulation',
    nameKo: '신기총 기혈 순환 애드온 (20분)',
    descriptionEn:
      'An authentic Korean meridian pressurizer ritual activating the circulation of Ki (vital energy) and Hyul (blood). Utilizing a precision burnished brass instrument combining thermotherapy, magnetic energy, and acupressure points, this ritual targets the crown, occiput, and neck to relieve deep tension knots and melt away muscular tightness.',
    descriptionKo:
      '온열·자기·지압이 결합된 정밀 유기(황동) 기구로 정수리·후두부·목의 경혈을 자극해 기혈 순환을 돕고 깊은 근육 뭉침을 빠르게 풀어주는 20분 한국 전통 경락 테라피입니다.',
    durationMin: 20,
    bufferMin: 0,
    isAddon: true,
    priceCentsByBranch: { manhattan: 6000, 'fort-lee': 3000, norwood: 3000 },
  },
  {
    id: 'service-addon-dewy-glow-facial',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Add-Ons',
    nameEn: 'Korean Dewy Glow Facial Add-On',
    nameKo: '코리안 듀이 글로우 페이셜 애드온 (20분)',
    descriptionEn:
      'Enhance your head spa or body ritual with a quick, intensive burst of facial radiance. Includes gentle double cleansing, mild enzyme exfoliation, concentrated hyaluronic acid ampoule infusion, and a deeply hydrating velvet mask for an instant post-treatment dewy glow.',
    descriptionKo:
      '헤드스파 또는 바디 케어에 추가하는 20분 집중 물광 페이셜 부스터입니다. 부드러운 이중 세안, 순한 효소 각질 정돈, 고농축 히알루론산 앰플 및 고보습 벨벳 마스크가 포함됩니다.',
    durationMin: 20,
    bufferMin: 0,
    isAddon: true,
    priceCentsByBranch: { manhattan: 9000, 'fort-lee': 6000, norwood: 6000 },
  },
  {
    id: 'service-addon-aroma-glow-facial',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Add-Ons',
    nameEn: 'Korean Aroma Glow Facial Add-On',
    nameKo: '코리안 아로마 글로우 페이셜 애드온 (20분)',
    descriptionEn:
      'A luxurious 20-minute sensory facial booster featuring personalized Korean aromatherapy, a honey-toned botanical enzyme glow peel, targeted brightening ampoule infusion, and a soothing cryo-calming mask. Leaves skin radiant, silky, and luminous.',
    descriptionKo:
      '맞춤 한국 아로마테라피, 허니 보태니컬 엔자임 글로우 필, 집중 브라이트닝 앰플 침투 및 쿨링 진정 마스크로 피부에 화사한 윤기를 더하는 20분 럭셔리 페이셜 부스터입니다.',
    durationMin: 20,
    bufferMin: 0,
    isAddon: true,
    priceCentsByBranch: { manhattan: 0, 'fort-lee': 0, norwood: 0 },
  },
  {
    id: 'service-addon-ellab-quantum-back-shoulder',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Add-Ons',
    nameEn: 'EllaB Quantum/Terranova Back & Shoulder Therapy',
    nameKo: '엘라비 퀀텀 등·어깨 테라피 애드온 (20분)',
    descriptionEn:
      'Devote 20 focused minutes to stubborn muscular knots across the neck, shoulders, and upper trapezius. Combines therapeutic hands-on massage with Terranova or EllaB Quantum cellular micro-resonance and gentle soothing light to release chronic tightness from desk posture and stress.',
    descriptionKo:
      '목·어깨·상부 승모근의 만성적인 뭉침에 20분간 집중하는 케어입니다. 수기 마사지와 ellaB 퀀텀·테라노바 셀룰러 마이크로 공명 테라피를 결합해 깊은 피로를 풀어드립니다.',
    durationMin: 20,
    bufferMin: 0,
    isAddon: true,
    priceCentsByBranch: { manhattan: 9000, 'fort-lee': 6000, norwood: 6000 },
  },
  {
    id: 'service-addon-aroma-dry-head-spa',
    branchIds: ['manhattan', 'fort-lee', 'norwood'],
    category: 'Add-Ons',
    nameEn: 'Korean Aroma Dry Head Spa Add-On',
    nameKo: '코리안 아로마 드라이 헤드스파 애드온 (20분)',
    descriptionEn:
      'Elevate your facial ritual with a transcendent, waterless dry scalp sanctuary. Performed right on the facial bed while your mask cures, bespoke organic aroma oils are applied along the crown and cranial meridians, followed by deep rhythmic acupressure and suboccipital release.',
    descriptionKo:
      '페이셜 베드에서 마스크가 흡수되는 동안 물 없이 진행되는 20분 드라이 두피 케어입니다. 두정·두개 경락에 오가닉 아로마 오일을 도포하고 리드미컬한 지압과 후두하근 이완을 제공합니다.',
    durationMin: 20,
    bufferMin: 0,
    isAddon: true,
    priceCentsByBranch: { manhattan: 9000, 'fort-lee': 6000, norwood: 6000 },
  },
];

export function isValidBranchId(val: unknown): val is BranchId {
  return val === 'manhattan' || val === 'fort-lee' || val === 'norwood';
}

export function getBranchRooms(branchId: BranchId): RoomConfig[] {
  return ROOMS.filter((r) => r.branchId === branchId && r.isActive).sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
}

export const FREE_OPENING_ADDON_ID = 'service-addon-aroma-glow-facial';

export function getServicesForBranch(branchId: BranchId): BookingServiceItem[] {
  return BOOKING_SERVICES.filter(
    (s) => s.branchIds.includes(branchId) && typeof s.priceCentsByBranch[branchId] === 'number'
  );
}

export function isForTwoServiceSelection(serviceIds: string[]): boolean {
  return serviceIds.some((id) => {
    const svc = BOOKING_SERVICES.find((s) => s.id === id);
    return Boolean(svc?.isForTwo);
  });
}

export function isForTwoSupportedAtBranch(branchId: BranchId): boolean {
  return getBranchRooms(branchId).length >= 2;
}

export function getRequiredRoomsForServices(branchId: BranchId, serviceIds: string[]): number {
  void branchId;
  if (!isForTwoServiceSelection(serviceIds)) return 1;
  // All for Two treatments require 2 rooms simultaneously (Manhattan & Fort Lee only; Norwood is single-bed).
  return 2;
}

export function getEffectiveAddonPriceCents(
  mainService: BookingServiceItem,
  addonService: BookingServiceItem,
  branchId: BranchId
): number {
  const override = mainService.addonPriceCentsOverride?.[addonService.id]?.[branchId];
  if (typeof override === 'number') return override;
  return addonService.priceCentsByBranch[branchId] || 0;
}

export function formatMinutesLabel(totalMin: number): string {
  const h24 = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function getSlotPeriod(startMin: number): 'morning' | 'afternoon' | 'evening' {
  if (startMin < 12 * 60) return 'morning';
  if (startMin < 17 * 60) return 'afternoon';
  return 'evening';
}

export function getDayOfWeekFromDateKey(dateKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return 1;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();
}

export function formatShortHourEn(totalMin: number): string {
  const h24 = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatShortHourKo(totalMin: number): string {
  const h24 = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const period = h24 >= 12 ? '오후' : '오전';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${period} ${h12}시` : `${period} ${h12}시 ${m}분`;
}

const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

function joinEnList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} & ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
}

function formatDayRangeEn(dows: number[]): string {
  if (dows.length === 0) return '';
  const groups: number[][] = [];
  for (const d of dows) {
    const prev = groups[groups.length - 1];
    if (prev && prev[prev.length - 1] + 1 === d) {
      prev.push(d);
    } else if (prev && prev[prev.length - 1] === 6 && d === 0) {
      prev.push(d);
    } else {
      groups.push([d]);
    }
  }
  const tokens = groups.map((g) =>
    g.length >= 3 ? `${WEEKDAY_EN[g[0]]}–${WEEKDAY_EN[g[g.length - 1]]}` : joinEnList(g.map((x) => WEEKDAY_EN[x]))
  );
  return tokens.join(', ');
}

function formatDayRangeKo(dows: number[]): string {
  if (dows.length === 0) return '';
  const groups: number[][] = [];
  for (const d of dows) {
    const prev = groups[groups.length - 1];
    if (prev && prev[prev.length - 1] + 1 === d) {
      prev.push(d);
    } else if (prev && prev[prev.length - 1] === 6 && d === 0) {
      prev.push(d);
    } else {
      groups.push([d]);
    }
  }
  const tokens = groups.map((g) =>
    g.length >= 3 ? `${WEEKDAY_KO[g[0]]}–${WEEKDAY_KO[g[g.length - 1]]}` : g.map((x) => WEEKDAY_KO[x]).join('·')
  );
  return tokens.join('·');
}

export function buildWeeklyHoursLabels(
  weeklyHours: Record<number, BusinessHoursWindow | null>,
  roomWeeklyHours?: Record<string, Record<number, BusinessHoursWindow | null>>,
  branchId?: BranchId
): { hoursLabelEn: string; hoursLabelKo: string } {
  const dowOrder = [1, 2, 3, 4, 5, 6, 0];
  const openDays: { dow: number; hours: BusinessHoursWindow }[] = [];
  const closedDows: number[] = [];

  for (const dow of dowOrder) {
    const win = weeklyHours[dow] ?? null;
    if (win && Number.isFinite(win.openMin) && Number.isFinite(win.closeMin) && win.openMin < win.closeMin) {
      openDays.push({ dow, hours: win });
    } else {
      closedDows.push(dow);
    }
  }

  if (openDays.length === 0) {
    return {
      hoursLabelEn: 'Temporarily Closed',
      hoursLabelKo: '임시 휴무 (운영 요일 없음)',
    };
  }

  let baseEn = '';
  let baseKo = '';

  const firstWin = openDays[0].hours;
  const allSameHours = openDays.every(
    (d) => d.hours.openMin === firstWin.openMin && d.hours.closeMin === firstWin.closeMin
  );

  if (allSameHours) {
    const rangeEn = `${formatShortHourEn(firstWin.openMin)}–${formatShortHourEn(firstWin.closeMin)}`;
    const rangeKo = `${formatShortHourKo(firstWin.openMin)}–${formatShortHourKo(firstWin.closeMin)}`;

    if (openDays.length === 7) {
      baseEn = `Daily · ${rangeEn}`;
      baseKo = `매일 ${rangeKo}`;
    } else {
      const openEnList = joinEnList(openDays.map((d) => WEEKDAY_EN[d.dow]));
      const closedEnList = closedDows.map((d) => WEEKDAY_EN[d]).join(', ');
      const openKoList = openDays.map((d) => WEEKDAY_KO[d.dow]).join('·');
      const closedKoList = closedDows.map((d) => WEEKDAY_KO[d]).join('·');

      baseEn = `${openEnList} · ${rangeEn} (Closed ${closedEnList})`;
      baseKo = `${openKoList} ${rangeKo} (${closedKoList} 휴무)`;
    }
  } else {
    // Group consecutive days in Mon..Sun order sharing identical hours
    const segments: { dows: number[]; hours: BusinessHoursWindow }[] = [];
    for (const item of openDays) {
      const prevSeg = segments[segments.length - 1];
      if (
        prevSeg &&
        prevSeg.hours.openMin === item.hours.openMin &&
        prevSeg.hours.closeMin === item.hours.closeMin &&
        ((prevSeg.dows[prevSeg.dows.length - 1] + 1) % 7 === item.dow)
      ) {
        prevSeg.dows.push(item.dow);
      } else {
        segments.push({ dows: [item.dow], hours: item.hours });
      }
    }

    const partsEn = segments.map(
      (seg) =>
        `${formatDayRangeEn(seg.dows)} · ${formatShortHourEn(seg.hours.openMin)}–${formatShortHourEn(seg.hours.closeMin)}`
    );
    const partsKo = segments.map(
      (seg) =>
        `${formatDayRangeKo(seg.dows)} ${formatShortHourKo(seg.hours.openMin)}–${formatShortHourKo(seg.hours.closeMin)}`
    );
    const closedEnSuffix =
      closedDows.length > 0 ? ` (Closed ${closedDows.map((d) => WEEKDAY_EN[d]).join(', ')})` : '';
    const closedKoSuffix =
      closedDows.length > 0 ? ` (${closedDows.map((d) => WEEKDAY_KO[d]).join('·')} 휴무)` : '';

    baseEn = `${partsEn.join(' · ')}${closedEnSuffix}`;
    baseKo = `${partsKo.join(' · ')}${closedKoSuffix}`;
  }

  if (roomWeeklyHours && branchId) {
    const rooms = getBranchRooms(branchId);
    if (rooms.length >= 2) {
      const twoRoomDows = dowOrder.filter((dow) => {
        const openCount = rooms.filter((r) => Boolean(roomWeeklyHours[r.id]?.[dow])).length;
        return openCount >= 2;
      });
      const anyRoomDiffers = dowOrder.some((dow) => {
        const wins = rooms.map((r) => roomWeeklyHours[r.id]?.[dow] ?? null);
        const first = wins[0];
        return wins.some(
          (w) =>
            Boolean(w) !== Boolean(first) ||
            (w && first && (w.openMin !== first.openMin || w.closeMin !== first.closeMin))
        );
      });

      if (anyRoomDiffers) {
        if (twoRoomDows.length === 0) {
          baseEn += ' (Single-room schedule · Duo unavailable)';
          baseKo += ' (1룸 운영 · 2인 예약 불가)';
        } else if (twoRoomDows.length < openDays.length) {
          const duoEn = joinEnList(twoRoomDows.map((d) => WEEKDAY_EN[d]));
          const duoKo = twoRoomDows.map((d) => WEEKDAY_KO[d]).join('·');
          baseEn += ` (Room 2 & Duo: ${duoEn})`;
          baseKo += ` (Room 2·2인 예약: ${duoKo})`;
        } else {
          baseEn += ' (Room hours vary)';
          baseKo += ' (룸별 운영시간 상이)';
        }
      }
    }
  }

  return {
    hoursLabelEn: baseEn,
    hoursLabelKo: baseKo,
  };
}

export function buildDefaultOverrideLabels(params: {
  mode: 'open' | 'closed';
  branchId: BranchId;
  dateKey: string;
  hours: BusinessHoursWindow | null;
  allowedRoomIds?: string[];
}): { labelEn: string; labelKo: string } {
  if (params.mode === 'closed' || !params.hours) {
    return {
      labelEn: `Special Closure (${params.dateKey})`,
      labelKo: `임시 휴무 (${params.dateKey})`,
    };
  }
  const rangeEn = `${formatShortHourEn(params.hours.openMin)}–${formatShortHourEn(params.hours.closeMin)}`;
  const rangeKo = `${formatShortHourKo(params.hours.openMin)}–${formatShortHourKo(params.hours.closeMin)}`;
  const allRooms = getBranchRooms(params.branchId);
  const hasRoomRestriction =
    Array.isArray(params.allowedRoomIds) &&
    params.allowedRoomIds.length > 0 &&
    params.allowedRoomIds.length < allRooms.length;
  const roomSuffixEn = hasRoomRestriction ? ` · ${params.allowedRoomIds!.length} Room Open` : '';
  const roomSuffixKo = hasRoomRestriction ? ` · ${params.allowedRoomIds!.length}개 룸만 운영` : '';
  return {
    labelEn: `Special Hours (${params.dateKey}) · ${rangeEn}${roomSuffixEn}`,
    labelKo: `특별 운영 (${params.dateKey}) · ${rangeKo}${roomSuffixKo}`,
  };
}

export function computeUnionWeeklyHoursFromRooms(
  branchId: BranchId,
  roomWeeklyHours: Record<string, Record<number, BusinessHoursWindow | null>>
): Record<number, BusinessHoursWindow | null> {
  const rooms = getBranchRooms(branchId);
  const out: Record<number, BusinessHoursWindow | null> = {};
  for (let dow = 0; dow <= 6; dow += 1) {
    const windows = rooms
      .map((r) => roomWeeklyHours[r.id]?.[dow] ?? null)
      .filter((w): w is BusinessHoursWindow => Boolean(w && w.openMin < w.closeMin));
    if (windows.length === 0) {
      out[dow] = null;
    } else {
      out[dow] = {
        openMin: Math.min(...windows.map((w) => w.openMin)),
        closeMin: Math.max(...windows.map((w) => w.closeMin)),
      };
    }
  }
  return out;
}

export function getEffectiveBranchConfig(
  branchId: BranchId,
  dynamicSchedules?: DynamicScheduleMap
): BranchConfig {
  const base = BRANCHES[branchId];
  const dyn = dynamicSchedules?.[branchId];
  if (!dyn) return base;

  const hasRoomWeekly = Boolean(dyn.roomWeeklyHours && Object.keys(dyn.roomWeeklyHours).length > 0);
  const roomWeeklyHours = hasRoomWeekly
    ? dyn.roomWeeklyHours
    : dyn.weeklyHours
      ? undefined
      : base.roomWeeklyHours;
  const weeklyHours = hasRoomWeekly
    ? dyn.weeklyHours ?? computeUnionWeeklyHoursFromRooms(branchId, dyn.roomWeeklyHours!)
    : dyn.weeklyHours ?? base.weeklyHours;

  return {
    ...base,
    weeklyHours,
    roomWeeklyHours,
    hoursLabelEn: dyn.hoursLabelEn ?? base.hoursLabelEn,
    hoursLabelKo: dyn.hoursLabelKo ?? base.hoursLabelKo,
  };
}

export function getEffectiveRoomWeeklyHoursMap(
  branchId: BranchId,
  dynamicSchedules?: DynamicScheduleMap
): Record<string, Record<number, BusinessHoursWindow | null>> {
  const effective = getEffectiveBranchConfig(branchId, dynamicSchedules);
  const rooms = getBranchRooms(branchId);
  const result: Record<string, Record<number, BusinessHoursWindow | null>> = {};
  for (const room of rooms) {
    const src = effective.roomWeeklyHours?.[room.id] ?? effective.weeklyHours;
    const cloned: Record<number, BusinessHoursWindow | null> = {};
    for (let dow = 0; dow <= 6; dow += 1) {
      const win = src?.[dow] ?? null;
      cloned[dow] = win ? { openMin: win.openMin, closeMin: win.closeMin } : null;
    }
    result[room.id] = cloned;
  }
  return result;
}

export function getBranchDateOverride(
  branchId: BranchId,
  dateKey: string,
  dynamicSchedules?: DynamicScheduleMap
): BranchDateOverride | null {
  const dynOverrides = dynamicSchedules?.[branchId]?.dateOverrides;
  if (dynOverrides && Object.prototype.hasOwnProperty.call(dynOverrides, dateKey)) {
    return dynOverrides[dateKey] ?? null;
  }
  const branch = BRANCHES[branchId];
  if (!branch?.dateOverrides) return null;
  return branch.dateOverrides[dateKey] ?? null;
}

export function getRoomHoursForDate(
  branchId: BranchId,
  roomId: string,
  dateKey: string,
  dynamicSchedules?: DynamicScheduleMap
): BusinessHoursWindow | null {
  const dynOverrides = dynamicSchedules?.[branchId]?.dateOverrides;
  if (dynOverrides && Object.prototype.hasOwnProperty.call(dynOverrides, dateKey)) {
    const dynOverride = dynOverrides[dateKey];
    if (dynOverride !== null && dynOverride !== undefined) {
      if (!dynOverride.hours) return null;
      if (Array.isArray(dynOverride.allowedRoomIds) && !dynOverride.allowedRoomIds.includes(roomId)) {
        return null;
      }
      return dynOverride.hours;
    }
    // null explicitly inherits weekly hours and ignores static dateOverrides
    const effective = getEffectiveBranchConfig(branchId, dynamicSchedules);
    const dow = getDayOfWeekFromDateKey(dateKey);
    if (
      effective.roomWeeklyHours &&
      Object.prototype.hasOwnProperty.call(effective.roomWeeklyHours, roomId)
    ) {
      return effective.roomWeeklyHours[roomId]?.[dow] ?? null;
    }
    return effective.weeklyHours[dow] ?? null;
  }

  const branch = BRANCHES[branchId];
  if (!branch) return null;
  if (branch.dateOverrides && Object.prototype.hasOwnProperty.call(branch.dateOverrides, dateKey)) {
    const st = branch.dateOverrides[dateKey];
    if (!st?.hours) return null;
    if (Array.isArray(st.allowedRoomIds) && !st.allowedRoomIds.includes(roomId)) {
      return null;
    }
    return st.hours;
  }

  const effective = getEffectiveBranchConfig(branchId, dynamicSchedules);
  const dow = getDayOfWeekFromDateKey(dateKey);
  if (
    effective.roomWeeklyHours &&
    Object.prototype.hasOwnProperty.call(effective.roomWeeklyHours, roomId)
  ) {
    return effective.roomWeeklyHours[roomId]?.[dow] ?? null;
  }
  return effective.weeklyHours[dow] ?? null;
}

export function getBranchHoursForDate(
  branchId: BranchId,
  dateKey: string,
  dynamicSchedules?: DynamicScheduleMap
): BusinessHoursWindow | null {
  const rooms = getBranchRooms(branchId);
  const windows = rooms
    .map((r) => getRoomHoursForDate(branchId, r.id, dateKey, dynamicSchedules))
    .filter((w): w is BusinessHoursWindow => Boolean(w && w.openMin < w.closeMin));
  if (windows.length === 0) return null;
  return {
    openMin: Math.min(...windows.map((w) => w.openMin)),
    closeMin: Math.max(...windows.map((w) => w.closeMin)),
  };
}

export function getBranchRoomsForDate(
  branchId: BranchId,
  dateKey?: string,
  dynamicSchedules?: DynamicScheduleMap
): RoomConfig[] {
  const rooms = getBranchRooms(branchId);
  if (!dateKey) return rooms;
  return rooms.filter((r) => getRoomHoursForDate(branchId, r.id, dateKey, dynamicSchedules) !== null);
}

export function isRoomClosedOnDate(
  branchId: BranchId,
  roomId: string,
  dateKey: string,
  dynamicSchedules?: DynamicScheduleMap
): boolean {
  if (isBranchClosedOnDate(branchId, dateKey, dynamicSchedules)) return true;
  const openRooms = getBranchRoomsForDate(branchId, dateKey, dynamicSchedules);
  return !openRooms.some((r) => r.id === roomId);
}

export function getBranchHoursNoticeForDate(
  branchId: BranchId,
  dateKey: string,
  dynamicSchedules?: DynamicScheduleMap
): { labelEn: string; labelKo: string; isOverride: boolean } {
  const override = getBranchDateOverride(branchId, dateKey, dynamicSchedules);
  if (override) {
    return {
      labelEn: override.labelEn,
      labelKo: override.labelKo,
      isOverride: true,
    };
  }
  const effective = getEffectiveBranchConfig(branchId, dynamicSchedules);
  return {
    labelEn: effective?.hoursLabelEn || '',
    labelKo: effective?.hoursLabelKo || '',
    isOverride: false,
  };
}

export function isBranchClosedOnDate(
  branchId: BranchId,
  dateKey: string,
  dynamicSchedules?: DynamicScheduleMap
): boolean {
  return !getBranchHoursForDate(branchId, dateKey, dynamicSchedules);
}

export function getNextOpenDateKey(
  branchId: BranchId,
  fromDateKey: string,
  includeFrom: boolean = false,
  dynamicSchedules?: DynamicScheduleMap
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromDateKey);
  if (!match) return fromDateKey;
  const baseYear = Number(match[1]);
  const baseMonth = Number(match[2]);
  const baseDay = Number(match[3]);
  const startOffset = includeFrom ? 0 : 1;
  for (let offset = startOffset; offset <= 60; offset += 1) {
    const candidate = new Date(Date.UTC(baseYear, baseMonth - 1, baseDay + offset, 12, 0, 0))
      .toISOString()
      .slice(0, 10);
    if (!isBranchClosedOnDate(branchId, candidate, dynamicSchedules)) {
      return candidate;
    }
  }
  return fromDateKey;
}

export function isValidDateKey(dateKey: unknown): dateKey is string {
  return typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
}

export function getNyTodayDateKey(nowMs: number = Date.now()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(nowMs));
}

export function getNyCurrentMinutes(nowMs: number = Date.now()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(nowMs));
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

export function getNyCurrentSeconds(nowMs: number = Date.now()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(nowMs));
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
  return hour * 3600 + minute * 60 + second;
}

export function getSameDayEarliestStartMin(
  branchId: BranchId,
  nowMs: number = Date.now()
): number | null {
  const leadMin = getSameDayMinLeadMinutes(branchId);
  if (leadMin === null) return null;
  const currentNySec = getNyCurrentSeconds(nowMs);
  const subSecMs = ((nowMs % 1000) + 1000) % 1000;
  return Math.ceil((currentNySec * 1000 + subSecMs + leadMin * 60_000) / 60_000);
}

export function getSlotKeysForRange(startMin: number, occupiedEndMin: number): number[] {
  const keys: number[] = [];
  const alignedStart = Math.floor(startMin / SLOT_INTERVAL_MIN) * SLOT_INTERVAL_MIN;
  for (let m = alignedStart; m < occupiedEndMin; m += SLOT_INTERVAL_MIN) {
    keys.push(m);
  }
  return keys;
}

export function formatCentsUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
