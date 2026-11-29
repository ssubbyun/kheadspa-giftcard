const CODE128_PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 실행 환경(production / staging / development)을 판별합니다.
 */
export type AppEnv = 'production' | 'staging' | 'development';

export function getAppEnv(): AppEnv {
  const raw = (process.env.APP_ENV || process.env.NEXT_PUBLIC_APP_ENV || '')
    .trim()
    .toLowerCase();
  if (raw === 'staging' || raw === 'test') return 'staging';
  if (raw === 'development' || raw === 'dev') return 'development';
  return 'production';
}

export function isTestEnvironment(): boolean {
  return getAppEnv() !== 'production';
}

export function getGiftCardCodePrefix(): 'TEST' | 'KSPA' {
  return isTestEnvironment() ? 'TEST' : 'KSPA';
}

/**
 * 현재 서버 환경과 기프트 카드 코드 접두어(TEST- vs KSPA-) 일치 여부를 검증합니다.
 */
export function validateCodeEnvironmentMatch(code: string): {
  allowed: boolean;
  reason?: string;
} {
  const normalized = normalizeGiftCardCode(code);
  if (!normalized) {
    return { allowed: false, reason: '기프트 카드 코드를 입력해 주세요.' };
  }
  const env = getAppEnv();
  if (env === 'production' && normalized.startsWith('TEST-')) {
    return {
      allowed: false,
      reason: '테스트 환경(TEST-)에서 발급된 기프트 카드는 실운영 매장에서 사용할 수 없습니다.',
    };
  }
  if (env === 'staging' && normalized.startsWith('KSPA-')) {
    return {
      allowed: false,
      reason: '실운영(KSPA-) 기프트 카드는 스테이징 테스트 서버에서 조회하거나 차감할 수 없습니다.',
    };
  }
  return { allowed: true };
}

/**
 * 스캐너 입력(하이픈 생략, 전체 바우처 URL 등)을 표준 기프트 카드 코드(KSPA-/TEST-)로 정규화합니다.
 */
export function normalizeGiftCardCode(raw: string): string {
  let value = (raw || '').trim();
  if (!value) return '';

  // 바우처 URL인 경우 ?card= 파라미터 추출
  if (/^https?:\/\//i.test(value) || value.includes('card=')) {
    try {
      const parsed = new URL(value.startsWith('http') ? value : `https://example.com/${value.replace(/^\/+/, '')}`);
      const cardParam = parsed.searchParams.get('card');
      if (cardParam) {
        value = cardParam.trim();
      }
    } catch {
      const match = value.match(/[?&]card=([^&]+)/i);
      if (match?.[1]) {
        value = decodeURIComponent(match[1]).trim();
      }
    }
  }

  const compact = value.replace(/\s+/g, '').toUpperCase();
  const compact16 = compact.match(/^(KSPA|TEST)([A-Z0-9]{4})([A-Z0-9]{4})([A-Z0-9]{4})$/);
  if (compact16) {
    return `${compact16[1]}-${compact16[2]}-${compact16[3]}-${compact16[4]}`;
  }

  return compact;
}

/**
 * 미국/국제 전화번호를 E.164(+1XXXXXXXXXX) 형식으로 정규화합니다.
 */
export function normalizeUsPhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 15) {
      return `+${digits}`;
    }
    return undefined;
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+1${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+${digits}`;
  }
  if (digits.length >= 8 && digits.length <= 15) {
    return `+${digits}`;
  }
  return undefined;
}

export interface EncodedCode128B {
  cleanText: string;
  barPatterns: string[];
  quietModules: number;
  totalModules: number;
}

/**
 * ISO/IEC 15417 Code 128B 심볼 및 모듈 폭 시퀀스를 인코딩합니다.
 */
export function encodeCode128B(text: string): EncodedCode128B {
  const cleanText = (text || '').trim();
  if (!cleanText) {
    return { cleanText: '', barPatterns: [], quietModules: 10, totalModules: 0 };
  }

  const START_CODE_B = 104;
  const STOP_CODE = 106;

  const symbols: number[] = [START_CODE_B];
  let checksum = START_CODE_B;

  for (let i = 0; i < cleanText.length; i++) {
    const charCode = cleanText.charCodeAt(i);
    if (charCode < 32 || charCode > 126) {
      throw new Error(`Unsupported character for Code 128B: "${cleanText[i]}"`);
    }
    const code = charCode - 32;
    symbols.push(code);
    checksum += code * (i + 1);
  }

  symbols.push(checksum % 103);
  symbols.push(STOP_CODE);

  const quietModules = 10;
  const barPatterns = symbols.map((idx) => CODE128_PATTERNS[idx]);
  let totalModules = quietModules * 2;
  for (const pat of barPatterns) {
    for (let i = 0; i < pat.length; i++) {
      totalModules += Number(pat[i]);
    }
  }

  return { cleanText, barPatterns, quietModules, totalModules };
}

/**
 * ISO/IEC 15417 Code 128B 규격 1D 바코드 SVG 문자열을 생성합니다.
 */
export function generateCode128Svg(
  text: string,
  opts?: { height?: number; moduleWidth?: number; showText?: boolean }
): string {
  const height = opts?.height ?? 68;
  const moduleWidth = opts?.moduleWidth ?? 2;
  const showText = opts?.showText ?? true;

  const encoded = encodeCode128B(text);
  if (!encoded.cleanText) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40"></svg>';
  }

  const { cleanText, barPatterns, quietModules, totalModules } = encoded;
  const totalWidth = totalModules * moduleWidth;
  const paddingTop = 8;
  const textHeight = showText ? 22 : 8;
  const totalHeight = paddingTop + height + textHeight;

  const rects: string[] = [];
  let cursor = quietModules;

  for (const pat of barPatterns) {
    for (let i = 0; i < pat.length; i++) {
      const widthModules = Number(pat[i]);
      const isBar = i % 2 === 0;
      if (isBar) {
        rects.push(
          `<rect x="${cursor * moduleWidth}" y="${paddingTop}" width="${widthModules * moduleWidth}" height="${height}" fill="#111111" />`
        );
      }
      cursor += widthModules;
    }
  }

  const textNode = showText
    ? `<text x="${totalWidth / 2}" y="${paddingTop + height + 16}" text-anchor="middle" font-family="monospace" font-size="13" font-weight="700" letter-spacing="1.5" fill="#1A1816">${escapeXml(cleanText)}</text>`
    : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}" role="img" aria-label="${escapeXml(cleanText)}">`,
    `<rect x="0" y="0" width="${totalWidth}" height="${totalHeight}" fill="#FFFFFF" />`,
    ...rects,
    textNode,
    `</svg>`,
  ]
    .filter(Boolean)
    .join('');
}

/**
 * Code 128B 바코드의 base64 SVG Data URL을 생성합니다.
 */
export function generateCode128DataUrl(
  text: string,
  opts?: { height?: number; moduleWidth?: number; showText?: boolean }
): string {
  const svg = generateCode128Svg(text, opts);
  if (typeof Buffer !== 'undefined') {
    return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
  }
  const encoded = encodeURIComponent(svg);
  return `data:image/svg+xml;charset=utf-8,${encoded}`;
}

/**
 * 달러 금액이 유효한 유한수이며 센트(소수점 둘째 자리) 정밀도와 범위를 만족하는지 검증합니다.
 */
export function isValidDollarCents(
  amount: unknown,
  min = 0.01,
  max = 100000
): amount is number {
  return (
    typeof amount === 'number' &&
    Number.isFinite(amount) &&
    amount >= min &&
    amount <= max &&
    Math.abs(Math.round(amount * 100) - amount * 100) < 1e-6
  );
}

/**
 * 이메일 형식의 기본 유효성을 검증합니다.
 */
export function isValidEmail(email?: string): boolean {
  return Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));
}

/**
 * 재발송 API의 선택적 수신자 이메일·전화번호 오입력을 검증하고 정규화합니다.
 */
export function validateResendContacts(
  rawEmail?: string,
  rawPhone?: string
): {
  valid: boolean;
  error?: string;
  recipientEmail?: string;
  recipientPhone?: string;
} {
  const emailTrimmed = (rawEmail || '').trim();
  if (emailTrimmed && !isValidEmail(emailTrimmed)) {
    return {
      valid: false,
      error: '유효한 수신 이메일 형식이 아닙니다.',
    };
  }

  const phoneTrimmed = (rawPhone || '').trim();
  let normalizedPhone: string | undefined;
  if (phoneTrimmed) {
    normalizedPhone = normalizeUsPhone(phoneTrimmed);
    if (!normalizedPhone) {
      return {
        valid: false,
        error: '유효한 전화번호 형식이 아닙니다. (예: +1 201-555-0123)',
      };
    }
  }

  return {
    valid: true,
    recipientEmail: emailTrimmed || undefined,
    recipientPhone: normalizedPhone,
  };
}

/**
 * unknown 타입 예외에서 안전한 에러 메시지를 추출합니다.
 */
export function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export const ALLOWED_LOCATIONS = ['Manhattan', 'Norwood', 'Fort Lee'] as const;
export type AllowedLocation = (typeof ALLOWED_LOCATIONS)[number];

export function isAllowedLocation(loc: unknown): loc is AllowedLocation {
  return typeof loc === 'string' && (ALLOWED_LOCATIONS as readonly string[]).includes(loc);
}

/**
 * USD 금액을 천단위 구분(,)과 함께 포맷합니다 (예: 1600.8 -> "1,600.80").
 */
export function formatUsd(amount: number, decimals = 2): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * 이름 중간 글자를 마스킹합니다 (예: "김민서" -> "김*서", "QA Tester" -> "Q***r").
 */
export function maskName(name?: string): string {
  if (!name) return 'Guest';
  const trimmed = name.trim();
  if (trimmed.length <= 1) return trimmed;
  if (trimmed.length === 2) return `${trimmed[0]}*`;
  return `${trimmed[0]}${'*'.repeat(Math.min(trimmed.length - 2, 3))}${trimmed[trimmed.length - 1]}`;
}

/**
 * 기프트 카드 코드 중간 세그먼트를 마스킹합니다 (예: "KSPA-AB12-CD34-EF56" -> "KSPA-****-****-EF56").
 */
export function maskGiftCardCode(code?: string): string {
  const normalized = (code || '').trim().toUpperCase();
  if (!normalized) return '****';
  const parts = normalized.split('-');
  if (parts.length >= 4) {
    return `${parts[0]}-${parts
      .slice(1, -1)
      .map(() => '****')
      .join('-')}-${parts[parts.length - 1]}`;
  }
  if (parts.length === 3) {
    return `${parts[0]}-****-${parts[2]}`;
  }
  if (normalized.length <= 8) {
    return `${normalized.slice(0, 2)}****`;
  }
  return `${normalized.slice(0, 4)}****${normalized.slice(-4)}`;
}

/**
 * 거래 일시를 현재 선택 언어의 로케일에 맞게 포맷합니다.
 */
export function formatTxTimestamp(iso: string, lang: 'ko' | 'en'): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso || '';
  return dt.toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * 거래 이력 건수를 언어 및 단·복수 규칙에 맞게 포맷합니다.
 */
export function formatRecordCount(count: number, lang: 'ko' | 'en'): string {
  if (lang === 'ko') return `총 ${count}건`;
  return `${count} ${count === 1 ? 'record' : 'records'}`;
}

/**
 * 기프트 카드 상태 라벨을 언어에 맞게 변환합니다.
 */
export function formatCardStatus(status: string, lang: 'ko' | 'en'): string {
  if (lang === 'en') return status;
  if (status === 'ACTIVE') return '사용 가능';
  if (status === 'EXHAUSTED') return '전액 소진';
  if (status === 'CANCELLED') return '취소됨';
  if (status === 'EXPIRED') return '만료됨';
  return status;
}

/**
 * 트랜잭션 요약 문구를 현재 선택 언어(ko/en)로 정규화합니다.
 */
export function localizeTxSummary(
  summary: string,
  transactionType: string,
  lang: 'ko' | 'en'
): string {
  const raw = (summary || '').trim();
  if (transactionType === 'INITIAL_PURCHASE') {
    if (!raw || raw.includes('Gift Card Issued') || /11월 20% 프로모션|기프트 카드/.test(raw)) {
      return lang === 'ko' ? '기프트 카드 충전 발급' : 'Gift Card Issued';
    }
    return raw;
  }
  if (transactionType === 'REFUND') {
    if (!raw || raw === 'Gift Card Refund' || raw === '기프트 카드 환불') {
      return lang === 'ko' ? '기프트 카드 환불' : 'Gift Card Refund';
    }
    return raw;
  }
  if (
    !raw ||
    raw === '현장 시술 차감' ||
    raw === '매장 시술 차감' ||
    raw === 'Spa Service Redemption' ||
    raw === 'Spa Service Redemption / 매장 시술 차감'
  ) {
    return lang === 'ko' ? '매장 시술 차감' : 'Spa Service Redemption';
  }
  return raw;
}
