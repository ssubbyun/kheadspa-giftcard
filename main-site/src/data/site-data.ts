import extractedData from './extracted-data.json';

export type Locale = 'en' | 'ko';
export type StudioId = 'manhattan' | 'norwood' | 'fort-lee';

export interface ServiceItem {
  id: string;
  name: string;
  nameOriginal?: string;
  duration: string;
  priceKicker: string;
  priceValue: string;
  priceIsInquiry: boolean;
  priceQualifier?: string;
  description: string;
  included: string[];
  bestFor: string;
  flow: string[];
  actionType: 'link' | 'modal';
  actionHref?: string;
  actionLabel: string;
}

export interface ServiceGroup {
  open: boolean;
  imgSrc: string;
  title: string;
  summary: string;
  desc: string;
  services: ServiceItem[];
}

export interface StudioMenu {
  groups: ServiceGroup[];
  addonsSection: {
    title: string;
    summaryCopy: string;
    intro: string;
    items: ServiceItem[];
  };
}

export interface LocationCatalogItem {
  name: string;
  duration: string;
  priceKicker: string;
  priceValue: string;
  priceQualifier?: string;
  description: string;
  bestFor: string;
  included: string[];
  flow: string[];
}

export interface LocationCatalogGroup {
  title: string;
  description: string;
  items: LocationCatalogItem[];
}

export interface LocationPageData {
  title: string;
  description: string;
  eyebrow: string;
  h1: string;
  intro: string;
  facts: { label: string; value: string }[];
  bookHref: string;
  bookLabel: string;
  dirHref: string;
  dirLabel: string;
  catalogHeading: string;
  catalogIntro: string;
  catalogNote: string;
  fullMenuH2: string;
  fullMenuP: string;
  fullMenuCta: string;
  otherTitle: string;
  otherLinks: { href: string; name: string; address: string }[];
  catalogGroups: LocationCatalogGroup[];
}

export const SITE_URL = 'https://kheadspawellness.com';
export const GIFT_CARD_URL = 'https://gift.kheadspawellness.com';
export const INSTAGRAM_URL = 'https://www.instagram.com/kheadspawellness/';
export const TIKTOK_URL = 'https://www.tiktok.com/@kheadspawellness.ny';
export const TIKTOK_HANDLE = '@kheadspawellness.ny';
export const YOUTUBE_URL = 'https://www.youtube.com/@kheadspawellness';
export const YOUTUBE_HANDLE = '@kheadspawellness';
export const PHONE_DISPLAY = '(551) 305-4770';
export const PHONE_HREF = 'tel:+15513054770';
export const EMAIL_DISPLAY = 'kheadspawellness@gmail.com';
export const EMAIL_PLAIN_HREF = 'mailto:kheadspawellness@gmail.com';

export const EMAIL_INQUIRY_HREF: Record<Locale, string> = {
  en: 'mailto:kheadspawellness@gmail.com?subject=Appointment%20inquiry%20%7C%20K-headspa%20%26%20wellness&body=Hello%2C%0A%0AI%E2%80%99m%20planning%20a%20visit%20to%20K-headspa%20%26%20wellness.%20Could%20you%20recommend%20a%20treatment%20and%20location%20for%20me%3F%0A%0AThank%20you.',
  ko: 'mailto:kheadspawellness@gmail.com?subject=K-headspa%20%26%20wellness%20%EB%B0%A9%EB%AC%B8%20%EC%98%88%EC%95%BD%20%EB%AC%B8%EC%9D%98&body=%EC%95%88%EB%85%95%ED%95%98%EC%84%B8%EC%9A%94.%0A%0AK-headspa%20%26%20wellness%20%EB%B0%A9%EB%AC%B8%EC%9D%84%20%EA%B3%84%ED%9A%8D%ED%95%98%EA%B3%A0%20%EC%9E%88%EC%8A%B5%EB%8B%88%EB%8B%A4.%20%EC%84%9C%EB%B9%84%EC%8A%A4%EC%99%80%20%EC%A7%80%EC%A0%90%20%EC%84%A0%ED%83%9D%EC%9D%84%20%EB%8F%84%EC%99%80%EC%A3%BC%EC%8B%9C%EA%B2%A0%EC%96%B4%EC%9A%94%3F%0A%0A%EA%B0%90%EC%82%AC%ED%95%A9%EB%8B%88%EB%8B%A4.',
};

export interface StudioMeta {
  id: StudioId;
  name: Record<Locale, string>;
  bookAtLabel: Record<Locale, string>;
  address: string;
  hours: Record<Locale, string>;
  bookingUrl: string;
  directionsUrl: string;
  mapEmbedUrl: string;
}

export const STUDIOS: StudioMeta[] = [
  {
    id: 'manhattan',
    name: { en: 'Manhattan', ko: '맨해튼' },
    bookAtLabel: { en: 'Book at Manhattan', ko: '맨해튼 예약하기' },
    address: 'Suite 16 & 25, 94 Gansevoort Street, New York, NY 10014',
    hours: {
      en: 'Mon–Sat · 10 AM–6 PM · Sun · 1 PM–7 PM (Room 2 & Duo: Tue, Fri & Sat)',
      ko: '월–토 오전 10시–오후 6시 · 일 오후 1시–오후 7시 (Room 2·2인 예약: 화·금·토)',
    },
    bookingUrl: 'https://gift.kheadspawellness.com/book?branch=manhattan',
    directionsUrl:
      'https://www.google.com/maps/dir/?api=1&destination=Suite%2016%20%26%2025%2C%2094%20Gansevoort%20Street%2C%20New%20York%2C%20NY%2010014',
    mapEmbedUrl:
      'https://www.google.com/maps?q=Suite%2016%20%26%2025%2C%2094%20Gansevoort%20Street%2C%20New%20York%2C%20NY%2010014&output=embed',
  },
  {
    id: 'norwood',
    name: { en: 'Norwood', ko: '노우드' },
    bookAtLabel: { en: 'Book at Norwood', ko: '노우드 예약하기' },
    address: '521 Livingston Street, #14, Norwood, NJ 07648',
    hours: {
      en: 'Daily · 9 AM–6 PM',
      ko: '매일 오전 9시–오후 6시',
    },
    bookingUrl: 'https://gift.kheadspawellness.com/book?branch=norwood',
    directionsUrl:
      'https://www.google.com/maps/dir/?api=1&destination=521%20Livingston%20Street%20%2314%2C%20Norwood%2C%20NJ%2007648',
    mapEmbedUrl:
      'https://www.google.com/maps?q=521%20Livingston%20Street%20%2314%2C%20Norwood%2C%20NJ%2007648&output=embed',
  },
  {
    id: 'fort-lee',
    name: { en: 'Fort Lee', ko: '포트리' },
    bookAtLabel: { en: 'Book at Fort Lee', ko: '포트리 예약하기' },
    address: '2175 Lemoine Avenue #103, Fort Lee, NJ 07024',
    hours: {
      en: 'Daily · 9 AM–6 PM',
      ko: '매일 오전 9시–오후 6시',
    },
    bookingUrl: 'https://gift.kheadspawellness.com/book?branch=fort-lee',
    directionsUrl:
      'https://www.google.com/maps/dir/?api=1&destination=2175%20Lemoine%20Avenue%20%23103%2C%20Fort%20Lee%2C%20NJ%2007024',
    mapEmbedUrl:
      'https://www.google.com/maps?q=2175%20Lemoine%20Avenue%20%23103%2C%20Fort%20Lee%2C%20NJ%2007024&output=embed',
  },
];

export const HERO_IMAGE_SRC = '/images/head-spa-hero-v13.webp';
export const HERO_IMAGE_SRCSET =
  '/images/head-spa-hero-v13-640.webp 640w, /images/head-spa-hero-v13-768.webp 768w, /images/head-spa-hero-v13-960.webp 960w, /images/head-spa-hero-v13-1280.webp 1280w, /images/head-spa-hero-v13.webp 1536w';

export function getCategoryImageSrcSet(imgSrc: string): string {
  const base = imgSrc.replace(/\.webp$/i, '');
  return `${base}-80.webp 80w, ${base}-160.webp 160w, ${base}-320.webp 320w, ${base}-640.webp 640w, ${base}-960.webp 960w, ${base}-1280.webp 1280w, ${base}.webp 1536w`;
}

export const LOCALE_COPY = {
  en: {
    brandHomeAria: 'K-headspa & wellness home',
    utilityAria: 'Contact, social, and visit information',
    bookingPolicy: 'Booking policy',
    locationsBarText: 'Manhattan · Norwood · Fort Lee',
    mainNavAria: 'Main navigation',
    navTreatments: 'Treatments',
    navLocations: 'Locations',
    navContact: 'Contact',
    navGiftCards: 'Gift Cards',
    themeLabel: 'Change color mode',
    switchLangLabel: 'KO',
    switchLangTitle: 'View this page in Korean',
    openMenuAria: 'Open menu',
    closeMenuAria: 'Close menu',
    drawerTitle: 'Menu',
    drawerPreferences: 'Preferences',
    drawerAppearance: 'Appearance',
    drawerSocialTitle: 'Follow us',
    callUs: 'Call us',
    bookNow: 'Book now',
    giftCardsButton: 'GIFT CARDS',
    heroTitle: 'Korean Head Spa in Manhattan, NYC',
    heroTagline: 'A little time to reset, from scalp to body.',
    heroBody:
      'Take a moment to reset at our Korean head spa in Manhattan’s Meatpacking District, across from the Whitney Museum of American Art. Explore scalp, facial, and body care, then choose a studio to book.',
    heroViewTreatments: 'VIEW TREATMENTS',
    heroBookNow: 'BOOK NOW',
    heroChooseStudio: 'Choose a studio to book',
    heroImageAlt: 'A client receiving a Korean head spa and waterfall scalp rinse at a spa basin',
    differenceTitle: 'Thoughtful care for your scalp, skin, and body.',
    differenceIntro:
      'Explore Korean head spa, facial, aroma, and body treatments. Each has a different focus, so you can choose the kind of care that suits you today.',
    differencePoints: [
      {
        title: 'A little more time for your scalp.',
        body: 'Water-based head spa sessions may include scalp exfoliation, cleansing massage, a hair mask, ultrasonic mist, and a flowing water rinse.',
      },
      {
        title: 'Choose what you’d like to focus on.',
        body: 'Browse water or dry head spa, facial care, aroma massage, and body sessions.',
      },
      {
        title: 'Make time for yourself—or share it.',
        body: 'Choose a shorter scalp session, a longer body treatment, or a service for two.',
      },
    ],
    servicesTitle: 'Find the care that feels right for you.',
    servicesIntro:
      'Compare what each treatment includes, how long it takes, and current prices by studio. When you’re ready, choose a location to see available booking times.',
    chooseStudioLabel: 'Choose a studio',
    fortLeeMenuNote:
      'Fort Lee offers dry head spa, facial, aroma, and body care (11 treatments). For water-based head spa, select Manhattan or Norwood.',
    norwoodMenuNote:
      'Norwood is a single-bed private studio offering 14 individual treatments. For Two treatments are available at Manhattan and Fort Lee.',
    servicesDurationNote:
      'Note on services for two: Each guest enjoys a simultaneous 90-minute treatment. On our booking page, 2-guest sessions appear as 180 minutes total to reserve both 90-minute slots.',
    whatIncludedLabel: 'What’s included',
    treatmentDetailsLabel: 'Treatment details',
    treatmentDetailsPrefix: 'Treatment details:',
    bestForHeading: 'Best for',
    whatToExpectHeading: 'What to expect',
    collapseCategoryLabel: 'Collapse category',
    locationsTitle: 'Find your studio',
    locationsIntro:
      'Our Manhattan studio is in the Meatpacking District, across from the Whitney Museum of American Art. You can also visit us in Norwood or Fort Lee, New Jersey.',
    emailTeamLabel: 'Email our team',
    directionsLabel: 'Directions',
    policiesTitle: 'Booking, service & privacy',
    readPoliciesLabel: 'Read policies',
    policies: [
      {
        id: 'cancellation',
        title: 'Cancellations & missed appointments',
        paragraphs: [
          'Please make changes or cancel at least 24 hours before your appointment. Cancellations made later and missed appointments may incur a fee of 50% of the service price.',
        ],
      },
      {
        id: 'service-scope',
        title: 'About our services',
        paragraphs: [
          'Head spa, aroma, and facial services are for cosmetic care and relaxation. They do not diagnose or treat hair loss or skin conditions.',
        ],
      },
      {
        id: undefined,
        title: 'Feedback & product returns',
        paragraphs: [
          'If you have a concern about your visit, please contact a manager within 24 hours. Unopened botanical products may be returned within 14 days with a receipt.',
        ],
      },
      {
        id: 'privacy',
        title: 'Privacy',
        paragraphs: [
          'Your display mode is saved in this browser. If you call or email us, we use the information you share to respond. Your phone or email provider may also process your communication under its own privacy policy.',
        ],
      },
    ],
    footerLocationsAria: 'Locations',
    footerViewMenu: 'View the full menu',
    backToTop: 'Back to top',
    footerDisclaimer:
      'Some images are illustrative and may not depict our actual studio spaces, fixtures, or on-site conditions.',
    modalTitle: 'Choose a studio to book',
    modalCloseAria: 'Close location selector',
    modalDescription:
      'Choose the studio you’d like to visit. You can call us or continue to its booking page.',
    modalMapPrefix: 'Map for',
    modalDirectionsPrefix: 'Directions:',
    modalBookPrefix: 'Book now:',
    breadcrumbHome: 'Home',
    homepageTitle: 'Korean Head Spa in Manhattan, NYC | K-headspa & wellness',
    homepageDescription:
      'Discover a Korean head spa in Manhattan, NYC’s Meatpacking District, across from the Whitney Museum of American Art. Explore treatments, prices, and booking options.',
    ogTitle: 'Korean Head Spa in Manhattan, NYC',
    ogLocale: 'en_US',
  },
  ko: {
    brandHomeAria: 'K-headspa & wellness 홈',
    utilityAria: '연락처와 소셜 미디어, 방문 안내',
    bookingPolicy: '예약 안내',
    locationsBarText: '맨해튼 · 노우드 · 포트리',
    mainNavAria: '주요 메뉴',
    navTreatments: '프로그램',
    navLocations: '지점',
    navContact: '문의',
    navGiftCards: '기프트 카드',
    themeLabel: '화면 색상 모드 전환',
    switchLangLabel: 'EN',
    switchLangTitle: '영어로 보기',
    openMenuAria: '메뉴 열기',
    closeMenuAria: '메뉴 닫기',
    drawerTitle: '메뉴',
    drawerPreferences: '설정',
    drawerAppearance: '화면 모드',
    drawerSocialTitle: '공식 채널',
    callUs: '전화하기',
    bookNow: '예약하기',
    giftCardsButton: '기프트 카드',
    heroTitle: '뉴욕 맨해튼 코리안 헤드스파',
    heroTagline: '두피부터 바디까지, 나를 위한 편안한 시간.',
    heroBody:
      '휘트니 미술관 맞은편, 뉴욕 맨해튼 미트패킹 디스트릭트에서 두피와 피부를 위한 휴식 시간을 가져보세요. 헤드스파부터 페이셜·바디 케어까지 살펴보고 원하는 지점으로 예약할 수 있습니다.',
    heroViewTreatments: '프로그램 보기',
    heroBookNow: '예약하기',
    heroChooseStudio: '예약할 지점을 선택해 주세요',
    heroImageAlt: '스파 베드에 누워 헤드스파와 워터폴 린스를 받는 고객',
    differenceTitle: '두피와 피부, 바디를 위한 세심한 케어.',
    differenceIntro:
      '코리안 헤드스파부터 페이셜, 아로마 마사지, 바디 케어까지 살펴보세요. 프로그램마다 관리 부위와 구성이 달라 오늘 원하는 케어를 고르기 쉽습니다.',
    differencePoints: [
      {
        title: '두피에 여유를 더하는 시간.',
        body: '워터 헤드스파에는 두피 스케일링과 세정 마사지, 헤어 마스크, 초음파 미스트, 워터폴 린스 등이 포함될 수 있습니다.',
      },
      {
        title: '원하는 케어를 골라보세요.',
        body: '워터·드라이 헤드스파, 페이셜, 아로마 마사지, 바디 프로그램 중에서 선택할 수 있습니다.',
      },
      {
        title: '혼자 또는 함께, 나를 위한 시간.',
        body: '짧은 두피 케어부터 여유 있는 바디 프로그램까지, 두 분이 함께 받을 수 있는 옵션도 있습니다.',
      },
    ],
    servicesTitle: '오늘 나에게 맞는 케어를 찾아보세요.',
    servicesIntro:
      '프로그램별 구성과 소요 시간, 지점별 가격을 비교해 보세요. 예약할 때 지점을 선택하면 이용 가능한 시간과 프로그램을 확인할 수 있습니다.',
    chooseStudioLabel: '지점 선택',
    fortLeeMenuNote:
      '포트리 지점은 드라이 헤드스파·페이셜·아로마·바디 11개 프로그램을 운영합니다. 워터 헤드스파는 맨해튼 또는 노우드 지점을 선택해 주세요.',
    norwoodMenuNote:
      '노우드 지점은 1인 전용(단일 베드) 프라이빗 스튜디오로 14개 개인 프로그램을 운영합니다. 2인(for Two) 프로그램은 맨해튼 또는 포트리 지점을 선택해 주세요.',
    servicesDurationNote:
      '2인 프로그램 시간 안내: 두 분이 동시에 각 90분씩 관리를 받습니다. 예약 페이지에서는 2인 배정 기준 총 180분으로 표시됩니다.',
    whatIncludedLabel: '포함된 케어',
    treatmentDetailsLabel: '프로그램 자세히 보기',
    treatmentDetailsPrefix: '프로그램 자세히 보기:',
    bestForHeading: '이런 분께 추천해요',
    whatToExpectHeading: '진행 순서',
    collapseCategoryLabel: '서비스 접기',
    locationsTitle: '가까운 지점을 찾아보세요',
    locationsIntro:
      '뉴욕 맨해튼 지점은 휘트니 미술관 맞은편 미트패킹 디스트릭트에 있습니다. 뉴저지 노우드와 포트리에서도 만나실 수 있어요.',
    emailTeamLabel: '이메일 문의',
    directionsLabel: '길찾기',
    policiesTitle: '예약·서비스·개인정보 안내',
    readPoliciesLabel: '이용 안내 보기',
    policies: [
      {
        id: 'cancellation',
        title: '예약 변경·취소 및 노쇼',
        paragraphs: [
          '변경 또는 취소는 예약 시간 24시간 전까지 알려주세요. 이후 취소하거나 예약 시간에 방문하지 않으면 서비스 금액의 50%가 부과될 수 있습니다.',
        ],
      },
      {
        id: 'service-scope',
        title: '서비스 안내',
        paragraphs: [
          '헤드스파·아로마·페이셜은 미용과 휴식을 위한 서비스입니다. 탈모나 피부 질환을 진단하거나 치료하지 않습니다.',
        ],
      },
      {
        id: undefined,
        title: '이용 의견 및 제품 반품',
        paragraphs: [
          '방문 중 불편하거나 아쉬운 점이 있으시면 24시간 이내에 매니저에게 알려주세요. 미개봉 보태니컬 제품은 영수증과 함께 14일 이내 반품할 수 있습니다.',
        ],
      },
      {
        id: 'privacy',
        title: '개인정보 안내',
        paragraphs: [
          '화면 모드 설정은 이 브라우저에 저장됩니다. 전화나 이메일로 문의하시면 답변을 위해 알려주신 정보를 이용합니다. 통신사나 이메일 서비스도 각자의 개인정보 처리 방침에 따라 연락 내용을 처리할 수 있습니다.',
        ],
      },
    ],
    footerLocationsAria: '지점 안내',
    footerViewMenu: '전체 메뉴 보기',
    backToTop: '맨 위로',
    footerDisclaimer:
      '일부 이미지는 서비스 분위기를 보여주기 위한 연출 이미지로, 실제 매장 공간·비품·현장 상태와 다를 수 있습니다.',
    modalTitle: '예약할 지점을 선택해 주세요',
    modalCloseAria: '지점 선택 닫기',
    modalDescription:
      '방문할 지점을 선택해 주세요. 전화로 문의하거나 예약 페이지로 이동할 수 있습니다.',
    modalMapPrefix: '위치 지도:',
    modalDirectionsPrefix: '길찾기:',
    modalBookPrefix: '예약하기:',
    breadcrumbHome: '홈',
    homepageTitle: '뉴욕 맨해튼 코리안 헤드스파 | K-headspa & wellness',
    homepageDescription:
      '휘트니 미술관 맞은편 뉴욕 맨해튼 미트패킹 디스트릭트의 코리안 헤드스파입니다. 프로그램과 가격을 살펴보고 예약해 보세요.',
    ogTitle: '뉴욕 맨해튼 코리안 헤드스파',
    ogLocale: 'ko_KR',
  },
} as const;

export function getMenus(locale: Locale): Record<StudioId, StudioMenu> {
  return (extractedData.menus as Record<Locale, Record<StudioId, StudioMenu>>)[locale];
}

export function getLocationPageData(locale: Locale, slug: StudioId): LocationPageData {
  return (extractedData.subpages as Record<Locale, Record<StudioId, LocationPageData>>)[locale][slug];
}

const STUDIO_JSONLD_EXTRAS: Record<
  StudioId,
  { latitude: number; longitude: number; image: string }
> = {
  manhattan: {
    latitude: 40.7388,
    longitude: -74.0088,
    image: `${SITE_URL}/og/en-manhattan.png`,
  },
  norwood: {
    latitude: 40.9963,
    longitude: -73.9613,
    image: `${SITE_URL}/og/en-norwood.png`,
  },
  'fort-lee': {
    latitude: 40.8588,
    longitude: -73.9665,
    image: `${SITE_URL}/og/en-fort-lee.png`,
  },
};

function enrichDaySpaJsonLd(doc: Record<string, unknown>): Record<string, unknown> {
  const graph = doc['@graph'];
  if (!Array.isArray(graph)) return doc;

  const enrichedGraph = graph.map((node) => {
    if (!node || typeof node !== 'object') return node;
    const entry = node as Record<string, unknown>;
    if (entry['@type'] !== 'DaySpa' || typeof entry['@id'] !== 'string') return node;

    const match = (Object.keys(STUDIO_JSONLD_EXTRAS) as StudioId[]).find((slug) =>
      (entry['@id'] as string).endsWith(`#location-${slug}`)
    );
    if (!match) return node;

    const extras = STUDIO_JSONLD_EXTRAS[match];
    return {
      ...entry,
      image: entry.image ?? extras.image,
      geo: entry.geo ?? {
        '@type': 'GeoCoordinates',
        latitude: extras.latitude,
        longitude: extras.longitude,
      },
    };
  });

  return {
    ...doc,
    '@graph': enrichedGraph,
  };
}

export function getHomepageJsonLd(locale: Locale): Record<string, unknown> {
  return enrichDaySpaJsonLd(
    (extractedData.jsonLd as Record<string, Record<string, unknown>>)[locale]
  );
}

export function getLocationJsonLd(locale: Locale, slug: StudioId): Record<string, unknown> {
  return enrichDaySpaJsonLd(
    (extractedData.jsonLd as Record<string, Record<string, unknown>>)[`${locale}-${slug}`]
  );
}
