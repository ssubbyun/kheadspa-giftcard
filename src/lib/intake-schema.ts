export type IntakeFieldType =
  | 'date'
  | 'single_select'
  | 'multi_select'
  | 'text'
  | 'textarea'
  | 'checkbox';

export interface IntakeQuestionOption {
  value: string;
  labelEn: string;
  labelKo: string;
}

export interface IntakeQuestion {
  id: string;
  number: number;
  section: 'profile' | 'scalp' | 'medical' | 'preferences';
  labelEn: string;
  labelKo: string;
  noteEn?: string;
  noteKo?: string;
  type: IntakeFieldType;
  required: boolean;
  maxSelections?: number;
  exclusiveOption?: string;
  options?: IntakeQuestionOption[];
  helperEn?: string;
  helperKo?: string;
  conditionalFollowUp?: {
    triggerValue: string;
    fieldId: string;
    labelEn: string;
    labelKo: string;
    helperEn: string;
    helperKo: string;
    required: boolean;
  };
}

export const INTAKE_FORM_VERSION = 'v2-10q';

export const INTAKE_HEADER = {
  titleEn: 'K Head Spa & Wellness · Before Your Visit',
  titleKo: 'K Head Spa & Wellness · 방문 전 사전 설문',
  subtitleEn:
    'Tell us a little about yourself so we can prepare for your visit and personalize your treatment.',
  subtitleKo:
    '맞춤형 케어와 편안한 시술 준비를 위해 아래 내용을 간단히 작성해 주세요.',
};

export const INTAKE_BEFORE_YOU_SIGN = {
  headingEn: 'Before You Sign',
  headingKo: '서명 전 확인 사항',
  accuracyId: 'consent_accurate',
  accuracyEn:
    'I’ve reviewed my answers and confirm they’re accurate to the best of my knowledge.',
  accuracyKo: '작성한 답변을 확인하였으며, 본인이 아는 한 사실과 다름없음을 확인합니다.',
  belongingsId: 'consent_belongings',
  belongingsEn:
    'Personal Belongings Acknowledgement — I understand K-headspa & wellness is not responsible for lost, stolen, or damaged personal items.',
  belongingsKo: '개인 소지품 분실·도난·파손 면책 안내에 동의합니다.',
  electronicEn: 'I agree to use electronic records and signatures.',
  electronicKo: '전자 문서 및 전자 서명 사용에 동의합니다.',
};

export const INTAKE_QUESTIONS: IntakeQuestion[] = [
  {
    id: 'q1_dob',
    number: 1,
    section: 'profile',
    labelEn: 'What’s your date of birth?',
    labelKo: '생년월일을 입력해 주세요.',
    helperEn: 'MM/DD/YYYY (numbers only — slashes added automatically)',
    helperKo: 'MM/DD/YYYY (숫자만 입력하면 /가 자동 입력됩니다)',
    type: 'date',
    required: false,
  },
  {
    id: 'q2_referral',
    number: 2,
    section: 'profile',
    labelEn: 'How did you find K Head Spa & Wellness?',
    labelKo: 'K Head Spa & Wellness를 어떻게 알게 되셨나요?',
    noteEn: 'Optional',
    noteKo: '선택 사항',
    type: 'single_select',
    required: false,
    options: [
      { value: 'Google or Google Maps', labelEn: 'Google or Google Maps', labelKo: 'Google 또는 Google 지도' },
      { value: 'Instagram', labelEn: 'Instagram', labelKo: 'Instagram' },
      { value: 'TikTok', labelEn: 'TikTok', labelKo: 'TikTok' },
      { value: 'Friend or family', labelEn: 'Friend or family', labelKo: '지인 또는 가족 추천' },
      { value: 'Walked by', labelEn: 'Walked by', labelKo: '지나가다 방문' },
      { value: 'Other', labelEn: 'Other', labelKo: '기타' },
    ],
  },
  {
    id: 'q3_visit_goal',
    number: 3,
    section: 'scalp',
    labelEn: 'What would you like to get out of your visit?',
    labelKo: '이번 방문에서 어떤 효과를 가장 원하시나요?',
    noteEn: 'Optional · Choose up to two',
    noteKo: '선택 사항 · 최대 2개 선택',
    type: 'multi_select',
    required: false,
    maxSelections: 2,
    options: [
      { value: 'Time to relax', labelEn: 'Time to relax', labelKo: '편안한 휴식 시간' },
      {
        value: 'Less tension in my head, neck, or shoulders',
        labelEn: 'Less tension in my head, neck, or shoulders',
        labelKo: '두피·목·어깨 긴장 완화',
      },
      { value: 'A fresher-feeling scalp', labelEn: 'A fresher-feeling scalp', labelKo: '상쾌하고 개운한 두피' },
      {
        value: 'Help with dryness, flakes, or buildup',
        labelEn: 'Help with dryness, flakes, or buildup',
        labelKo: '건조함·각질·노폐물 개선',
      },
      {
        value: 'A more hydrated, radiant look',
        labelEn: 'A more hydrated, radiant look',
        labelKo: '촉촉하고 윤기 있는 피부·모발',
      },
      {
        value: 'I’d like your recommendation',
        labelEn: 'I’d like your recommendation',
        labelKo: '테라피스트 추천을 받고 싶어요',
      },
    ],
  },
  {
    id: 'q4_scalp_type',
    number: 4,
    section: 'scalp',
    labelEn: 'Scalp Type',
    labelKo: '두피 타입',
    noteEn: 'Choose one',
    noteKo: '필수 · 1개 선택',
    type: 'single_select',
    required: true,
    options: [
      { value: 'Dry', labelEn: 'Dry', labelKo: '건성' },
      { value: 'Oily', labelEn: 'Oily', labelKo: '지성' },
      { value: 'Balanced', labelEn: 'Balanced', labelKo: '중성(밸런스)' },
      { value: 'Combination', labelEn: 'Combination', labelKo: '복합성' },
      { value: 'Not sure', labelEn: 'Not sure', labelKo: '잘 모르겠음' },
    ],
  },
  {
    id: 'q5_hair_type',
    number: 5,
    section: 'scalp',
    labelEn: 'Hair Type & Condition',
    labelKo: '모발 타입 및 상태',
    noteEn: 'Select all that apply',
    noteKo: '해당 항목 모두 선택',
    type: 'multi_select',
    required: false,
    options: [
      { value: 'Straight', labelEn: 'Straight', labelKo: '직모' },
      { value: 'Wavy', labelEn: 'Wavy', labelKo: '웨이브' },
      { value: 'Curly', labelEn: 'Curly', labelKo: '곱슬' },
      { value: 'Coily', labelEn: 'Coily', labelKo: '강한 곱슬' },
      { value: 'Color-treated or lightened', labelEn: 'Color-treated or lightened', labelKo: '염색 또는 탈색 모발' },
      { value: 'Recently chemically treated', labelEn: 'Recently chemically treated', labelKo: '최근 펌/매직 등 화학 시술' },
      { value: 'Extensions', labelEn: 'Extensions', labelKo: '붙임머리' },
      { value: 'Wig', labelEn: 'Wig', labelKo: '가발' },
      { value: 'Other', labelEn: 'Other', labelKo: '기타' },
    ],
  },
  {
    id: 'q6_concerns',
    number: 6,
    section: 'scalp',
    labelEn: 'Main Scalp & Hair Concerns',
    labelKo: '주요 두피 및 모발 고민',
    noteEn: 'Optional · Select all that apply',
    noteKo: '선택 사항 · 해당 항목 모두 선택',
    type: 'multi_select',
    required: false,
    exclusiveOption: 'No specific concerns',
    options: [
      { value: 'Hair loss or thinning', labelEn: 'Hair loss or thinning', labelKo: '탈모 또는 모발 가늘어짐' },
      { value: 'Increased shedding', labelEn: 'Increased shedding', labelKo: '모발 빠짐 증가' },
      { value: 'Dryness or flakes', labelEn: 'Dryness or flakes', labelKo: '건조함 또는 각질' },
      { value: 'Oily roots or scalp buildup', labelEn: 'Oily roots or scalp buildup', labelKo: '유분기 또는 두피 노폐물' },
      { value: 'Itching or sensitivity', labelEn: 'Itching or sensitivity', labelKo: '가려움 또는 민감성' },
      { value: 'Redness or irritation', labelEn: 'Redness or irritation', labelKo: '붉어짐 또는 자극감' },
      { value: 'Scalp tightness or tension', labelEn: 'Scalp tightness or tension', labelKo: '두피 뭉침 또는 긴장' },
      { value: 'Headaches', labelEn: 'Headaches', labelKo: '두통' },
      { value: 'Lack of shine or hair damage', labelEn: 'Lack of shine or hair damage', labelKo: '윤기 부족 또는 모발 손상' },
      { value: 'No specific concerns', labelEn: 'No specific concerns', labelKo: '특별한 고민 없음' },
    ],
  },
  {
    id: 'q7_pressure',
    number: 7,
    section: 'preferences',
    labelEn: 'Massage Pressure',
    labelKo: '마사지 압력 강도',
    noteEn: 'Optional',
    noteKo: '선택 사항',
    type: 'single_select',
    required: false,
    options: [
      { value: 'Gentle', labelEn: 'Gentle', labelKo: '부드럽게' },
      { value: 'Medium', labelEn: 'Medium', labelKo: '보통' },
      { value: 'Firm', labelEn: 'Firm', labelKo: '시원하고 강하게' },
      { value: 'Let’s decide together', labelEn: 'Let’s decide together', labelKo: '상담 후 함께 결정' },
    ],
  },
  {
    id: 'q8_allergies',
    number: 8,
    section: 'medical',
    labelEn: 'Any allergies or sensitivities to products or ingredients?',
    labelKo: '제품이나 성분에 대한 알레르기 또는 민감 반응이 있나요?',
    noteEn: 'Required',
    noteKo: '필수',
    type: 'single_select',
    required: true,
    options: [
      { value: 'Yes', labelEn: 'Yes', labelKo: '예 (Yes)' },
      { value: 'No', labelEn: 'No', labelKo: '아니오 (No)' },
      { value: 'I’m not sure', labelEn: 'I’m not sure', labelKo: '잘 모르겠음' },
    ],
    conditionalFollowUp: {
      triggerValue: 'Yes',
      fieldId: 'q8_allergies_details',
      labelEn: 'Which products or ingredients should we avoid?',
      labelKo: '피해야 할 제품이나 성분을 알려주세요.',
      helperEn:
        'Please list any you know, such as fragrances, essential oils, or specific hair or skincare products. If you’re unsure which ingredient caused a reaction, just tell us the product name.',
      helperKo:
        '향료, 에센셜 오일, 특정 헤어·스킨케어 제품 등 알고 계신 내용을 적어주세요. 성분을 정확히 모르시면 제품명만 적어주셔도 됩니다.',
      required: true,
    },
  },
  {
    id: 'q9_focus_notes',
    number: 9,
    section: 'medical',
    labelEn: 'Is there anything you’d like us to focus on or keep in mind during your treatment?',
    labelKo: '시술 중 특별히 집중하거나 유의해야 할 사항이 있나요?',
    noteEn: 'Required',
    noteKo: '필수',
    helperEn:
      'Please tell us about any area you’d like us to focus on or avoid, skin or scalp concerns, open sores or infections, recent surgery or cosmetic procedures, or any health condition that may affect your treatment.',
    helperKo:
      '집중 케어나 피해야 할 부위, 피부·두피 트러블, 상처·감염 여부, 최근 수술이나 미용 시술, 또는 시술에 영향을 줄 수 있는 건강 상태를 알려주세요.',
    type: 'single_select',
    required: true,
    options: [
      { value: 'Nothing to add', labelEn: 'Nothing to add', labelKo: '특이사항 없음' },
      {
        value: 'Yes, I’ll share a few details',
        labelEn: 'Yes, I’ll share a few details',
        labelKo: '예, 세부 내용을 입력할게요',
      },
      {
        value: 'I’d prefer to discuss this before my treatment',
        labelEn: 'I’d prefer to discuss this before my treatment',
        labelKo: '방문 시 시술 전 직접 상담하고 싶어요',
      },
    ],
    conditionalFollowUp: {
      triggerValue: 'Yes, I’ll share a few details',
      fieldId: 'q9_focus_details',
      labelEn: 'What would you like us to know?',
      labelKo: '미리 알려주실 내용을 적어주세요.',
      helperEn: 'If you’ve had a recent procedure, please tell us what it was and when.',
      helperKo: '최근 시술을 받으셨다면 시술 종류와 시기를 함께 적어주세요.',
      required: true,
    },
  },
  {
    id: 'q10_drying',
    number: 10,
    section: 'preferences',
    labelEn: 'How would you like to dry your hair after your treatment?',
    labelKo: '시술 후 모발 건조 방식을 선택해 주세요.',
    noteEn: 'Required',
    noteKo: '필수',
    type: 'single_select',
    required: true,
    options: [
      { value: 'Self-Dry', labelEn: 'Self-Dry', labelKo: '셀프 드라이 (Self-Dry)' },
      { value: 'Staff Dry', labelEn: 'Staff Dry', labelKo: '스태프 드라이 (Staff Dry)' },
    ],
  },
];

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const maxDays = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= maxDays;
}

export function formatIntakeDateInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Support pasting ISO YYYY-MM-DD -> MM/DD/YYYY
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (iso) {
    const mm = iso[2].padStart(2, '0').slice(0, 2);
    const dd = iso[3].padStart(2, '0').slice(0, 2);
    return `${mm}/${dd}/${iso[1]}`;
  }

  // Support pasting/editing full slash format like "5/3/1992" or "05 / 12 / 1992"
  const fullSlash = /^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{1,4})$/.exec(trimmed);
  if (fullSlash) {
    const mm = fullSlash[1].padStart(2, '0');
    const dd = fullSlash[2].padStart(2, '0');
    return `${mm}/${dd}/${fullSlash[3]}`;
  }

  // Support desktop typing single-digit month + "/" (e.g. "5/" -> "05/")
  const singleMonthSlash = /^([1-9])\s*\/$/.exec(trimmed);
  if (singleMonthSlash) {
    return `0${singleMonthSlash[1]}/`;
  }

  // Support desktop typing single-digit day + "/" (e.g. "05/3/" -> "05/03/")
  const singleDaySlash = /^(\d{2})\s*\/\s*([1-9])\s*\/$/.exec(trimmed);
  if (singleDaySlash) {
    return `${singleDaySlash[1]}/0${singleDaySlash[2]}/`;
  }

  // Digits-only auto-format to MM/DD/YYYY (no trailing slash on 2 or 4 digits so Backspace never traps)
  const digits = trimmed.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function isValidIntakeDateInput(val: unknown): boolean {
  if (typeof val !== 'string' || !val.trim()) return true; // Q1 is optional
  const trimmed = val.trim();

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (iso) {
    return isValidCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
  if (compact) {
    return isValidCalendarDate(Number(compact[3]), Number(compact[1]), Number(compact[2]));
  }

  const mdy = /^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/.exec(trimmed);
  if (!mdy) return false;
  return isValidCalendarDate(Number(mdy[3]), Number(mdy[1]), Number(mdy[2]));
}

export function validateIntakeAnswers(
  answers: Record<string, string | string[] | boolean> | undefined,
  lang: 'ko' | 'en' = 'en'
): {
  valid: boolean;
  missingQuestionNumbers: number[];
  missingCheckboxes: ('accuracy' | 'belongings')[];
  errorDetail?: string;
} {
  const safeAnswers = answers || {};
  const missing: number[] = [];
  const missingLabels: string[] = [];
  const missingCheckboxes: ('accuracy' | 'belongings')[] = [];

  if (!isValidIntakeDateInput(safeAnswers.q1_dob)) {
    return {
      valid: false,
      missingQuestionNumbers: [1],
      missingCheckboxes: [],
      errorDetail:
        lang === 'ko'
          ? '1번(생년월일)은 MM/DD/YYYY 형식의 유효한 날짜로 입력해 주세요.'
          : 'Question #1 (Date of Birth) must be a valid date in MM/DD/YYYY format.',
    };
  }

  for (const q of INTAKE_QUESTIONS) {
    const val = safeAnswers[q.id];
    let qMissing = false;
    if (q.required) {
      if (q.type === 'multi_select') {
        if (!Array.isArray(val) || val.length === 0) qMissing = true;
      } else if (typeof val !== 'string' || val.trim().length === 0) {
        qMissing = true;
      }
    }

    if (qMissing) {
      missing.push(q.number);
      missingLabels.push(lang === 'ko' ? `${q.number}번(${q.labelKo})` : `#${q.number} (${q.labelEn})`);
    }

    if (q.maxSelections && Array.isArray(val) && val.length > q.maxSelections) {
      return {
        valid: false,
        missingQuestionNumbers: [q.number],
        missingCheckboxes: [],
        errorDetail:
          lang === 'ko'
            ? `${q.number}번 문항은 최대 ${q.maxSelections}개까지만 선택할 수 있습니다.`
            : `Question #${q.number} allows up to ${q.maxSelections} selections.`,
      };
    }

    if (q.conditionalFollowUp && val === q.conditionalFollowUp.triggerValue) {
      const followUpVal = safeAnswers[q.conditionalFollowUp.fieldId];
      if (
        q.conditionalFollowUp.required &&
        (typeof followUpVal !== 'string' || followUpVal.trim().length === 0)
      ) {
        missing.push(q.number);
        missingLabels.push(
          lang === 'ko'
            ? `${q.number}번 상세 내용(${q.conditionalFollowUp.labelKo})`
            : `#${q.number} details (${q.conditionalFollowUp.labelEn})`
        );
      }
    }
  }

  if (safeAnswers[INTAKE_BEFORE_YOU_SIGN.accuracyId] !== true) {
    missingCheckboxes.push('accuracy');
  }
  if (safeAnswers[INTAKE_BEFORE_YOU_SIGN.belongingsId] !== true) {
    missingCheckboxes.push('belongings');
  }

  const valid = missing.length === 0 && missingCheckboxes.length === 0;
  let errorDetail: string | undefined;
  if (!valid) {
    const parts: string[] = [];
    if (missingLabels.length > 0) {
      parts.push(
        lang === 'ko'
          ? `필수 문항을 입력해 주세요: ${missingLabels.join(', ')}`
          : `Please complete required questions: ${missingLabels.join(', ')}`
      );
    }
    if (missingCheckboxes.length > 0) {
      parts.push(
        lang === 'ko'
          ? '서명 전 필수 확인 체크(답변 정확성 확인, 개인 소지품 안내 확인)를 모두 체크해 주세요.'
          : 'Please check the required confirmations under Before You Sign.'
      );
    }
    errorDetail = parts.join(' / ');
  }

  return { valid, missingQuestionNumbers: missing, missingCheckboxes, errorDetail };
}
