export type BranchId = 'manhattan' | 'fort-lee' | 'norwood';

export interface StudioBranchInfo {
  id: BranchId;
  nameEn: string;
  nameKo: string;
  address: string;
  hoursEn: string;
  hoursKo: string;
  roomCount: number;
  hasWetHeadSpa: boolean;
}

export interface StudioServiceInfo {
  id: string;
  category: string;
  nameEn: string;
  nameKo: string;
  durationMin: number;
  isAddon: boolean;
  isForTwo?: boolean;
  pricesUsdByBranch: Partial<Record<BranchId, number>>;
  addonIds?: string[];
  summaryEn: string;
  summaryKo: string;
}

export const STUDIO_BRANCHES: Record<BranchId, StudioBranchInfo> = {
  manhattan: {
    id: 'manhattan',
    nameEn: 'Manhattan Flagship',
    nameKo: '맨해튼 플래그십',
    address: 'Suite 16 & 25, 94 Gansevoort Street, New York, NY 10014',
    hoursEn:
      'Mon-Sat 10 AM - 6 PM, Sun 1 PM - 7 PM (Room 1 daily; Room 2 & for-Two treatments: Tue, Fri & Sat 10 AM - 6 PM)',
    hoursKo:
      '월–토 오전 10시–오후 6시, 일요일 오후 1시–오후 7시 (Room 1 매일 운영 / Room 2·2인 동시 시술은 화·금·토 오전 10시–오후 6시)',
    roomCount: 2,
    hasWetHeadSpa: true,
  },
  'fort-lee': {
    id: 'fort-lee',
    nameEn: 'Fort Lee Studio',
    nameKo: '포트리 스튜디오',
    address: '2175 Lemoine Avenue #103, Fort Lee, NJ 07024',
    hoursEn: 'Daily 9 AM - 6 PM',
    hoursKo: '매일 오전 9시 - 오후 6시',
    roomCount: 2,
    hasWetHeadSpa: false,
  },
  norwood: {
    id: 'norwood',
    nameEn: 'Norwood Studio',
    nameKo: '노우드 스튜디오',
    address: '521 Livingston Street, #14, Norwood, NJ 07648',
    hoursEn: 'Daily 9 AM - 6 PM',
    hoursKo: '매일 오전 9시 - 오후 6시',
    roomCount: 1,
    hasWetHeadSpa: true,
  },
};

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

export const STUDIO_SERVICES: StudioServiceInfo[] = [
  // Wet Head Spa (Manhattan & Norwood only)
  {
    id: 'service-the-reset',
    category: 'Wet Head Spa',
    nameEn: 'Korean Head Spa — The Reset',
    nameKo: '코리안 헤드스파 — 더 리셋',
    durationMin: 50,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 170, norwood: 130 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn: '50-min private wet head spa with scalp scaling, Golden Halo rain ring, ultrasonic mist, and basic rough dry.',
    summaryKo: '50분 프라이빗 습식 헤드스파 (두피 스케일링, 골든 헤일로 워터폴, 초음파 미스트, 기본 드라이 포함).',
  },
  {
    id: 'service-the-unwind',
    category: 'Wet Head Spa',
    nameEn: 'Korean Head Spa — The Unwind',
    nameKo: '코리안 헤드스파 — 더 언와인드',
    durationMin: 70,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 220, norwood: 170 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn: '70-min signature wet head spa with nano-steam scalp exfoliation, acupressure, hair mask, extended waterfall, and rough dry.',
    summaryKo: '70분 대표 시그니처 습식 헤드스파 (나노 스팀 두피 각질 케어, 지압, 헤어 마스크, 연장 워터폴, 기본 드라이).',
  },
  {
    id: 'service-the-restore',
    category: 'Wet Head Spa',
    nameEn: 'Korean Head Spa — The Restore',
    nameKo: '코리안 헤드스파 — 더 리스토어',
    durationMin: 90,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 270, norwood: 220 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn: '90-min ultimate head spa with 30-min focused neck/shoulder decompression, bio-cellular ampoule, and long-cycle waterfall.',
    summaryKo: '90분 프리미엄 헤드스파 (30분 집중 목·어깨 이완, 바이오 셀룰러 앰플, 롱 사이클 워터폴).',
  },
  {
    id: 'service-root-revival',
    category: 'Wet Head Spa',
    nameEn: 'K Head Spa — The Root Revival',
    nameKo: 'K 헤드스파 — 루트 리바이벌',
    durationMin: 100,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 330, norwood: 280 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn:
      '100-min targeted scalp program for hair-thinning and root concerns, combining a scalp check, tailored scalp care for your hair and scalp type, ampoule application, and scalp stimulation.',
    summaryKo:
      '100분 집중 두피 프로그램 (두피 체크, 모발·두피 타입별 맞춤 케어, 앰플 도포, 두피 자극 케어).',
  },
  {
    id: 'service-aroma-scalp-back-detox',
    category: 'Wet Head Spa',
    nameEn: 'The Aroma Scalp & Back Detox',
    nameKo: '아로마 스칼프 & 백 디톡스',
    durationMin: 120,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 350, norwood: 300 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn: '120-min full back and shoulder aroma detoxification combined with our complete wet head spa ritual.',
    summaryKo: '120분 등·어깨 아로마 디톡스 마사지와 풀 습식 헤드스파 결합 프로그램.',
  },
  {
    id: 'service-head-spa-for-two',
    category: 'Wet Head Spa',
    nameEn: 'Luxury Head Spa for Two',
    nameKo: '럭셔리 헤드스파 2인',
    durationMin: 90,
    isAddon: false,
    isForTwo: true,
    pricesUsdByBranch: { manhattan: 500 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn: 'Private 2-guest wet head spa ritual in Manhattan only (requires 2 rooms).',
    summaryKo: '맨해튼 전용 2인 프라이빗 습식 헤드스파 패키지.',
  },
  // Dry Head Spa (All 3 branches)
  {
    id: 'service-stillness-ritual',
    category: 'Dry Head Spa',
    nameEn: 'K Head Spa — The Stillness Ritual',
    nameKo: 'K 헤드스파 — 스틸니스 리추얼 드라이',
    durationMin: 60,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 180, 'fort-lee': 130, norwood: 130 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn: '60-min waterless dry head spa focusing on acupressure, fascia release, and stress relief.',
    summaryKo: '60분 물 없이 진행하는 건식 두피·목·어깨 지압 및 근막 이완 케어.',
  },
  {
    id: 'service-deep-stillness',
    category: 'Dry Head Spa',
    nameEn: 'K Head Spa — The Deep Stillness',
    nameKo: 'K 헤드스파 — 딥 스틸니스 드라이',
    durationMin: 80,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 230, 'fort-lee': 180, norwood: 180 },
    addonIds: HEAD_SPA_ADDON_IDS,
    summaryEn: '80-min extended waterless dry head spa with deeper cranial and upper-body tension release.',
    summaryKo: '80분 심화 건식 헤드스파 (두개골·상체 깊은 긴장 완화).',
  },
  // K-Facial
  {
    id: 'service-dewy-glow-facial',
    category: 'K-Facial',
    nameEn: 'Korean Dewy Glow Facial',
    nameKo: '코리안 듀이 글로우 페이셜',
    durationMin: 60,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 190, 'fort-lee': 140, norwood: 140 },
    addonIds: FACIAL_ADDON_IDS,
    summaryEn: '60-min Korean glass-skin hydration facial for radiance and barrier repair.',
    summaryKo: '60분 한국식 물광 수분·피부 장벽 집중 페이셜 케어.',
  },
  {
    id: 'service-pore-balance-facial',
    category: 'K-Facial',
    nameEn: 'Korean Pore & Balance Facial',
    nameKo: '코리안 포어 & 밸런스 페이셜',
    durationMin: 70,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 220, 'fort-lee': 170, norwood: 170 },
    addonIds: FACIAL_ADDON_IDS,
    summaryEn: '70-min deep pore purification and sebum-balancing Korean facial.',
    summaryKo: '70분 모공 딥 클렌징 및 유수분 밸런스 페이셜.',
  },
  {
    id: 'service-signature-sculpt-lift-glow',
    category: 'K-Facial',
    nameEn: 'K Signature Lift & Glow Facial',
    nameKo: 'K 시그니처 리프트 & 글로우 페이셜',
    durationMin: 90,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 350, 'fort-lee': 300, norwood: 300 },
    addonIds: FACIAL_ADDON_IDS,
    summaryEn: '90-min luxury sculpting, lifting, and luminous anti-aging facial.',
    summaryKo: '90분 프리미엄 윤곽 리프팅 및 안티에이징 광채 페이셜.',
  },
  {
    id: 'service-signature-sculpt-lift-glow-for-two',
    category: 'K-Facial',
    nameEn: 'K Signature Lift & Glow for Two',
    nameKo: 'K 시그니처 리프트 & 글로우 2인',
    durationMin: 90,
    isAddon: false,
    isForTwo: true,
    pricesUsdByBranch: { manhattan: 660, 'fort-lee': 560 },
    addonIds: FACIAL_ADDON_IDS,
    summaryEn: '2-guest signature lifting facial in Manhattan or Fort Lee.',
    summaryKo: '맨해튼·포트리 지점 2인 시그니처 리프팅 페이셜.',
  },
  // Aroma Renewal & K-Body Wellness
  {
    id: 'service-aroma-face-scalp-reset',
    category: 'Aroma Renewal',
    nameEn: 'Korean Aroma Face & Scalp Reset',
    nameKo: '코리안 아로마 페이스 & 스칼프 리셋',
    durationMin: 60,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 280, 'fort-lee': 230, norwood: 230 },
    addonIds: FACIAL_ADDON_IDS,
    summaryEn: '60-min holistic aroma therapy combining facial renewal and scalp reset.',
    summaryKo: '60분 아로마 페이셜과 두피 리셋을 결합한 홀리스틱 케어.',
  },
  {
    id: 'service-aroma-body-mind-unwind',
    category: 'Aroma Renewal',
    nameEn: 'Korean Aroma Body & Mind Unwind',
    nameKo: '코리안 아로마 바디 & 마인드 언와인드',
    durationMin: 60,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 280, 'fort-lee': 230, norwood: 230 },
    addonIds: BODY_ADDON_IDS,
    summaryEn: '60-min personalized aroma body therapy for nervous-system calm and tension relief.',
    summaryKo: '60분 맞춤형 아로마 바디 테라피 및 심신 이완 프로그램.',
  },
  {
    id: 'service-aroma-complete-body-master',
    category: 'Aroma Renewal',
    nameEn: 'K Aroma Complete Body Master',
    nameKo: 'K 아로마 컴플리트 바디 마스터',
    durationMin: 90,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 400, 'fort-lee': 350, norwood: 350 },
    addonIds: [],
    summaryEn: '90-min full-body master aroma ritual (no optional add-on needed).',
    summaryKo: '90분 전신 마스터 아로마 풀 바디 케어.',
  },
  {
    id: 'service-complete-body-master-for-two',
    category: 'Aroma Renewal',
    nameEn: 'K Aroma VIP Body Master for Two',
    nameKo: 'K 아로마 VIP 바디 마스터 2인',
    durationMin: 90,
    isAddon: false,
    isForTwo: true,
    pricesUsdByBranch: { manhattan: 760, 'fort-lee': 600 },
    addonIds: [],
    summaryEn: 'VIP 2-guest full-body aroma ritual in Manhattan or Fort Lee.',
    summaryKo: '맨해튼·포트리 2인 VIP 아로마 전신 케어.',
  },
  {
    id: 'service-bespoke-thermal-body-reset',
    category: 'K-Body Wellness',
    nameEn: 'K Bespoke Thermal Body Reset',
    nameKo: 'K 비스포크 써멀 바디 리셋',
    durationMin: 60,
    isAddon: false,
    pricesUsdByBranch: { manhattan: 270, 'fort-lee': 220, norwood: 220 },
    addonIds: BODY_ADDON_IDS,
    summaryEn: '60-min warming thermal body therapy targeting deep muscle tightness and circulation.',
    summaryKo: '60분 온열 테라피를 활용한 심부 근육 이완 및 순환 케어.',
  },
  // Add-ons (+20 min)
  {
    id: 'service-addon-shin-ki-chong',
    category: 'Add-Ons',
    nameEn: 'Korean Shin Ki Chong — Full-Body Ki & Hyul Circulation',
    nameKo: '신기총 기혈 순환 애드온',
    durationMin: 20,
    isAddon: true,
    pricesUsdByBranch: { manhattan: 60, 'fort-lee': 30, norwood: 30 },
    summaryEn: '20-min add-on boosting full-body Ki & Hyul circulation.',
    summaryKo: '20분 신기총 전신 기혈 순환 추가 옵션.',
  },
  {
    id: 'service-addon-dewy-glow-facial',
    category: 'Add-Ons',
    nameEn: 'Korean Dewy Glow Facial Add-On',
    nameKo: '코리안 듀이 글로우 페이셜 애드온',
    durationMin: 20,
    isAddon: true,
    pricesUsdByBranch: { manhattan: 90, 'fort-lee': 60, norwood: 60 },
    summaryEn: '20-min hydrating glow facial add-on ($180 for 2-guest rituals).',
    summaryKo: '20분 물광 수분 페이셜 추가 옵션.',
  },
  {
    id: 'service-addon-aroma-glow-facial',
    category: 'Add-Ons',
    nameEn: 'Korean Aroma Glow Facial Add-On',
    nameKo: '코리안 아로마 글로우 페이셜 애드온',
    durationMin: 20,
    isAddon: true,
    pricesUsdByBranch: { manhattan: 100, 'fort-lee': 70, norwood: 70 },
    summaryEn: '20-min aromatic glow facial add-on.',
    summaryKo: '20분 아로마 글로우 페이셜 추가 옵션.',
  },
  {
    id: 'service-addon-ellab-quantum-back-shoulder',
    category: 'Add-Ons',
    nameEn: 'EllaB Quantum Back & Shoulder Therapy',
    nameKo: '엘라비 퀀텀 등·어깨 테라피 애드온',
    durationMin: 20,
    isAddon: true,
    pricesUsdByBranch: { manhattan: 90, 'fort-lee': 60, norwood: 60 },
    summaryEn: '20-min targeted back and shoulder tension-release add-on.',
    summaryKo: '20분 등·어깨 집중 이완 추가 옵션.',
  },
  {
    id: 'service-addon-aroma-dry-head-spa',
    category: 'Add-Ons',
    nameEn: 'Korean Aroma Dry Head Spa Add-On',
    nameKo: '코리안 아로마 드라이 헤드스파 애드온',
    durationMin: 20,
    isAddon: true,
    pricesUsdByBranch: { manhattan: 90, 'fort-lee': 60, norwood: 60 },
    summaryEn: '20-min waterless aroma scalp massage add-on.',
    summaryKo: '20분 아로마 건식 헤드스파 추가 옵션.',
  },
];

export const STUDIO_POLICIES = {
  booking: {
    onlineBookingWindow:
      'Manhattan allows same-day online booking at least 3 hours ahead of current New York time (ET); urgent <3h Manhattan requests and all Fort Lee / Norwood same-day requests require a staff callback check (Fort Lee & Norwood online booking starts tomorrow ET).',
    cancellationAndNoShow:
      '24-hour advance cancellation required; late cancellations or no-shows may incur a 20% fee on the card on file.',
    blowoutAddons: 'Optional Blowout Add-On: Short/Medium hair +$60 (30 min), Long/Thick hair +$80 (30 min). Basic rough dry is included with Wet Head Spa.',
  },
  giftCard: {
    expiration: 'No Expiration (Unlimited Validity) across Manhattan, Fort Lee, and Norwood studios.',
    usage: 'Redeemable with 16-digit code or barcode/QR at checkout; remaining balance carries over across visits.',
    scheduledDelivery: 'Supports immediate delivery or scheduled future delivery (8:00 AM EST on chosen date) via email and SMS.',
    refundPolicy: 'All gift card sales are final and non-refundable.',
  },
} as const;

export function queryStudioCatalog(params: {
  branchId?: string;
  category?: string;
  keyword?: string;
}) {
  const branchId = params.branchId?.trim().toLowerCase() as BranchId | undefined;
  const validBranch =
    branchId && branchId in STUDIO_BRANCHES ? STUDIO_BRANCHES[branchId] : undefined;

  const categoryFilter = params.category?.trim().toLowerCase();
  const keywordFilter = params.keyword?.trim().toLowerCase();

  let services = STUDIO_SERVICES;

  if (validBranch) {
    services = services.filter((s) => s.pricesUsdByBranch[validBranch.id] !== undefined);
  }
  if (categoryFilter) {
    services = services.filter((s) => s.category.toLowerCase().includes(categoryFilter));
  }
  if (keywordFilter) {
    services = services.filter(
      (s) =>
        s.nameEn.toLowerCase().includes(keywordFilter) ||
        s.nameKo.toLowerCase().includes(keywordFilter) ||
        s.category.toLowerCase().includes(keywordFilter) ||
        s.summaryEn.toLowerCase().includes(keywordFilter) ||
        s.summaryKo.toLowerCase().includes(keywordFilter)
    );
  }

  return {
    branches: validBranch ? [validBranch] : Object.values(STUDIO_BRANCHES),
    services: services.slice(0, 12).map((s) => ({
      id: s.id,
      category: s.category,
      nameEn: s.nameEn,
      nameKo: s.nameKo,
      durationMin: s.durationMin,
      isAddon: s.isAddon,
      isForTwo: Boolean(s.isForTwo),
      pricesUsdByBranch: s.pricesUsdByBranch,
      summaryEn: s.summaryEn,
      summaryKo: s.summaryKo,
    })),
    totalMatchingServices: services.length,
    policies: STUDIO_POLICIES,
  };
}
