import { getAuth } from 'firebase-admin/auth';
import {
  BRANCHES,
  DEFAULT_TURNOVER_BUFFER_MIN,
  OPENING_PROMO_CONFIG,
  SLOT_INTERVAL_MIN,
  STUDIO_CONTACT_PHONE_DISPLAY,
  STUDIO_CONTACT_PHONE_E164,
  getBranchHoursForDate,
  getBranchHoursNoticeForDate,
  getBranchRoomsForDate,
  getEffectiveBranchConfig,
  getNyTodayDateKey,
  getRequiredRoomsForServices,
  getSameDayEarliestStartMin,
  getSameDayMinLeadMinutes,
  getServicesForBranch,
  isBranchClosedOnDate,
  isForTwoServiceSelection,
  isForTwoSupportedAtBranch,
  isOpeningPromoActive,
  isValidBranchId,
  isValidDateKey,
} from './booking-catalog';
import { isFirebaseConfigured } from './firebase';
import {
  calculateBookingPricing,
  cancelBooking,
  createConfirmedBooking,
  createRoomBlock,
  deleteRoomBlock,
  getAdminBookingsForDate,
  getAdminBookingsForDateRange,
  getAvailabilityForDate,
  getBookingById,
  getCompanionBookingsForPrimary,
  getDynamicScheduleConfig,
  lookupBookingByCode,
  resetWeeklySchedule,
  sendBookingCancellationEmail,
  sendBookingConfirmationEmail,
  sendBookingConfirmationSms,
  sendBookingCancellationSms,
  sendBookingEmailOtp,
  sendAdminBookingNotificationEmail,
  updateBookingAdmin,
  upsertDateScheduleOverrides,
  upsertWeeklySchedule,
  verifyBookingEmailOtp,
  verifyEmailVerifiedToken,
} from './booking-engine';
import { INTAKE_FORM_VERSION, validateIntakeAnswers } from './intake-schema';
import { getExternalBookingUrl, isInternalBookingEnabled } from './booking-config';
import { getGiftCardByCodeAsync, redeemGiftCardAsync } from './storage';
import {
  createStripeSetupIntent,
  isDemoCheckoutAllowed,
  verifySucceededPaymentIntent,
  verifySucceededSetupIntent,
} from './stripe';
import { getErrorMessage, isValidEmail, normalizeGiftCardCode } from './barcode';
import {
  BookingAuthProvider,
  BookingNotificationPrefs,
  BookingPaymentMethod,
  BookingPaymentStatus,
  BookingRecord,
  BookingStatus,
  BranchConfig,
  BranchId,
  BusinessHoursWindow,
  ScheduleConflictItem,
  ScheduleOverrideMode,
} from '@/types/booking';

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

function internalBookingDisabledResult(): HandlerResult {
  return {
    status: 404,
    body: {
      error: 'Online booking is managed externally via GlossGenius.',
      bookingUrl: getExternalBookingUrl(),
    },
  };
}

function sanitizeBookingForCustomer(b: BookingRecord) {
  // Customer view omits internal roomId/roomName assignment and internal idempotency keys
  return {
    id: b.id,
    bookingCode: b.bookingCode,
    branchId: b.branchId,
    branchNameEn: BRANCHES[b.branchId].nameEn,
    branchNameKo: BRANCHES[b.branchId].nameKo,
    branchAddress: BRANCHES[b.branchId].address,
    dateKey: b.dateKey,
    startMin: b.startMin,
    durationMin: b.durationMin,
    status: b.status,
    customerName: b.customerName,
    customerEmail: b.customerEmail,
    items: b.items,
    blowoutAddonOption: b.blowoutAddonOption,
    blowoutPriceCents: b.blowoutPriceCents,
    originalSubtotalCents: b.originalSubtotalCents,
    discountCents: b.discountCents,
    promoApplied: b.promoApplied,
    subtotalCents: b.subtotalCents,
    giftCardCode: b.giftCardCode,
    giftCardAppliedCents: b.giftCardAppliedCents,
    totalChargedCents: b.totalChargedCents,
    paymentMethod: b.paymentMethod,
    paymentStatus: b.paymentStatus,
    authProvider: b.authProvider,
    notificationPrefs: b.notificationPrefs,
    policyAcceptedAtIso: b.policyAcceptedAtIso,
    createdAt: b.createdAt,
    canceledAt: b.canceledAt,
  };
}

export async function handleGetPublicSchedule(query: {
  branchId?: string | null;
}): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    const branchId = isValidBranchId(query.branchId) ? query.branchId : undefined;
    if (query.branchId && !branchId) {
      return { status: 400, body: { error: '유효하지 않은 지점(branchId)입니다.' } };
    }
    const { scheduleMap } = await getDynamicScheduleConfig(branchId);
    const branchIds: BranchId[] = branchId ? [branchId] : ['manhattan', 'fort-lee', 'norwood'];
    const branches: Partial<Record<BranchId, BranchConfig>> = {};
    for (const id of branchIds) {
      branches[id] = getEffectiveBranchConfig(id, scheduleMap);
    }
    return {
      status: 200,
      body: {
        scheduleMap,
        branches,
      },
    };
  } catch (err) {
    return {
      status: 400,
      body: { error: getErrorMessage(err, '영업일정 조회 실패') },
    };
  }
}

export async function handleGetAvailability(
  query: {
    branchId?: string | null;
    date?: string | null;
    durationMin?: string | null;
    requiredRooms?: string | null;
    serviceIds?: string | null;
  },
  options?: { nowMs?: number }
): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    const branchId = query.branchId;
    const dateKey = query.date;
    if (!isValidBranchId(branchId)) {
      return { status: 400, body: { error: '유효하지 않은 지점(branchId)입니다.' } };
    }
    if (!isValidDateKey(dateKey)) {
      return { status: 400, body: { error: '유효하지 않은 날짜(YYYY-MM-DD)입니다.' } };
    }
    const durationMin = Number(query.durationMin || 60);
    const parsedRequiredRooms = Number(query.requiredRooms || 1);
    const serviceIds =
      typeof query.serviceIds === 'string' && query.serviceIds.trim().length > 0
        ? query.serviceIds
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    const result = await getAvailabilityForDate({
      branchId,
      dateKey,
      durationMin: Number.isFinite(durationMin) ? durationMin : 60,
      bufferMin: DEFAULT_TURNOVER_BUFFER_MIN,
      requiredRooms: Number.isFinite(parsedRequiredRooms) ? parsedRequiredRooms : 1,
      serviceIds,
      allowSameDay: false,
      nowMs: options?.nowMs,
    });
    return {
      status: 200,
      body: {
        ...result,
        branch: result.effectiveBranch,
        services: getServicesForBranch(branchId),
        promo: {
          active: isOpeningPromoActive(),
          id: OPENING_PROMO_CONFIG.id,
          labelEn: OPENING_PROMO_CONFIG.labelEn,
          labelKo: OPENING_PROMO_CONFIG.labelKo,
          percent: OPENING_PROMO_CONFIG.percent,
          endsAtDateKey: OPENING_PROMO_CONFIG.endsAtDateKey,
        },
        demoCheckoutAvailable: isDemoCheckoutAllowed(),
      },
    };
  } catch (err) {
    const rawCode = (err as Error & { code?: string }).code;
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, '가용 시간 조회 실패'),
        ...(rawCode ? { code: rawCode } : {}),
      },
    };
  }
}

export async function handleEmailOtp(payload: {
  action?: string;
  email?: string;
  code?: string;
}): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    const action = payload.action;
    const email = (payload.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return { status: 400, body: { error: '유효한 이메일 주소를 입력해 주세요.' } };
    }

    if (action === 'send') {
      const res = await sendBookingEmailOtp(email);
      return { status: 200, body: { ok: true, ...res } };
    }
    if (action === 'verify') {
      const res = await verifyBookingEmailOtp(email, payload.code || '');
      if (!res.verified) {
        return { status: 400, body: { ok: false, error: res.error || '인증에 실패했습니다.' } };
      }
      return { status: 200, body: { ok: true, verified: true, token: res.token } };
    }
    return { status: 400, body: { error: '유효하지 않은 action입니다. (send | verify)' } };
  } catch (err) {
    return { status: 400, body: { error: getErrorMessage(err, '이메일 인증 처리 실패') } };
  }
}

export async function handleCreateBookingPaymentIntent(
  payload: {
    branchId?: unknown;
    dateKey?: unknown;
    startMin?: unknown;
    serviceIds?: unknown;
    blowoutOption?: 'none' | 'short-medium' | 'long';
    customerEmail?: string;
    customerName?: string;
    giftCardCode?: string;
    demoMode?: boolean;
  },
  options?: { nowMs?: number }
): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    if (!isValidBranchId(payload.branchId)) {
      return { status: 400, body: { error: '유효하지 않은 지점입니다.' } };
    }
    const { scheduleMap } = await getDynamicScheduleConfig(payload.branchId);
    const nowMs = options?.nowMs ?? Date.now();
    const todayKey = getNyTodayDateKey(nowMs);
    let parsedStartMin: number | null = null;
    if (payload.startMin !== undefined && payload.startMin !== null && payload.startMin !== '') {
      const candidate = Number(payload.startMin);
      if (!Number.isFinite(candidate) || candidate < 0 || candidate > 1440) {
        return { status: 400, body: { error: '유효하지 않은 예약 시간입니다.' } };
      }
      parsedStartMin = candidate;
    }
    let sameDayEarliestStartMin: number | null = null;
    if (payload.dateKey !== undefined && payload.dateKey !== null && payload.dateKey !== '') {
      if (!isValidDateKey(payload.dateKey)) {
        return { status: 400, body: { error: '유효하지 않은 날짜입니다.' } };
      }
      if (payload.dateKey < todayKey) {
        return {
          status: 400,
          body: {
            error: '지난 날짜는 예약할 수 없습니다.',
            code: 'PAST_DATE_BLOCKED',
            contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
            contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
          },
        };
      }
      if (isBranchClosedOnDate(payload.branchId, payload.dateKey, scheduleMap)) {
        const branch = BRANCHES[payload.branchId];
        const notice = getBranchHoursNoticeForDate(payload.branchId, payload.dateKey, scheduleMap);
        return {
          status: 400,
          body: {
            error: `선택한 날짜는 ${branch.nameKo} 휴무일입니다. (${notice.labelKo})`,
            code: 'BRANCH_CLOSED_DAY',
            hoursLabelEn: notice.labelEn,
            hoursLabelKo: notice.labelKo,
          },
        };
      }
      if (payload.dateKey === todayKey) {
        sameDayEarliestStartMin = getSameDayEarliestStartMin(payload.branchId, nowMs);
        if (sameDayEarliestStartMin === null) {
          return {
            status: 400,
            body: {
              error: `당일 예약은 온라인으로 진행할 수 없습니다. ${STUDIO_CONTACT_PHONE_DISPLAY}로 전화 또는 문자 문의해 주세요.`,
              code: 'SAME_DAY_BOOKING_BLOCKED',
              contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
              contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
            },
          };
        }
        if (parsedStartMin !== null && parsedStartMin < sameDayEarliestStartMin) {
          const branch = BRANCHES[payload.branchId];
          const minLeadMin = getSameDayMinLeadMinutes(payload.branchId) ?? 180;
          const minLeadHours = Math.round(minLeadMin / 60);
          return {
            status: 400,
            body: {
              error: `${branch.nameKo} 당일 예약은 현재 시각(ET) 기준 최소 ${minLeadHours}시간 이후 시간대부터 가능합니다. 긴급 당일 문의는 ${STUDIO_CONTACT_PHONE_DISPLAY}로 전화 또는 문자 문의해 주세요.`,
              code: 'SAME_DAY_LEAD_TIME_REQUIRED',
              sameDayMinLeadMin: minLeadMin,
              sameDayEarliestStartMin,
              contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
              contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
            },
          };
        }
      }
    }
    const serviceIds = Array.isArray(payload.serviceIds)
      ? payload.serviceIds.map(String)
      : [];
    const pricing = calculateBookingPricing({
      branchId: payload.branchId,
      serviceIds,
      blowoutOption: payload.blowoutOption,
      nowMs,
    });
    if (isValidDateKey(payload.dateKey)) {
      const hours = getBranchHoursForDate(payload.branchId, payload.dateKey, scheduleMap);
      if (hours) {
        if (
          parsedStartMin !== null &&
          (parsedStartMin < hours.openMin || parsedStartMin + pricing.durationMin > hours.closeMin)
        ) {
          return {
            status: 400,
            body: {
              error: '지점 영업시간을 벗어난 시간입니다.',
              code: 'OUTSIDE_BUSINESS_HOURS',
            },
          };
        }
        if (payload.dateKey === todayKey && sameDayEarliestStartMin !== null) {
          const maxStartMin = hours.closeMin - pricing.durationMin;
          const alignedMaxStartMin =
            maxStartMin >= hours.openMin
              ? hours.openMin +
                Math.floor((maxStartMin - hours.openMin) / SLOT_INTERVAL_MIN) * SLOT_INTERVAL_MIN
              : -1;
          if (alignedMaxStartMin < hours.openMin || sameDayEarliestStartMin > alignedMaxStartMin) {
            const branch = BRANCHES[payload.branchId];
            const minLeadMin = getSameDayMinLeadMinutes(payload.branchId) ?? 180;
            const minLeadHours = Math.round(minLeadMin / 60);
            return {
              status: 400,
              body: {
                error: `${branch.nameKo} 당일 예약은 현재 시각(ET) 기준 최소 ${minLeadHours}시간 이후 시간대부터 가능합니다. 오늘은 예약 가능한 잔여 시간대가 없습니다.`,
                code: 'SAME_DAY_LEAD_TIME_REQUIRED',
                sameDayMinLeadMin: minLeadMin,
                sameDayEarliestStartMin,
                contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
                contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
              },
            };
          }
        }
      }
      const requiredRooms = getRequiredRoomsForServices(payload.branchId, serviceIds);
      const activeDateRooms = getBranchRoomsForDate(payload.branchId, payload.dateKey, scheduleMap);
      if (activeDateRooms.length < requiredRooms) {
        const branch = BRANCHES[payload.branchId];
        const notice = getBranchHoursNoticeForDate(payload.branchId, payload.dateKey, scheduleMap);
        return {
          status: 400,
          body: {
            error: `선택한 날짜(${payload.dateKey})는 ${branch.nameKo}에서 ${activeDateRooms.length}개 방만 운영되어 2인(for Two) 동시 시술을 예약할 수 없습니다. (${notice.labelKo})`,
            code: 'SLOT_UNAVAILABLE',
            hoursLabelEn: notice.labelEn,
            hoursLabelKo: notice.labelKo,
          },
        };
      }
    }

    const email = (payload.customerEmail || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return { status: 400, body: { error: '결제 수단 등록을 위해 유효한 이메일 주소를 입력해 주세요.' } };
    }

    let giftCardAppliedCents = 0;
    if (payload.giftCardCode && payload.giftCardCode.trim().length > 0) {
      const normalizedGiftCode = normalizeGiftCardCode(payload.giftCardCode);
      const { card } = await getGiftCardByCodeAsync(normalizedGiftCode);
      if (!card || card.status !== 'ACTIVE' || card.currentBalance <= 0) {
        return { status: 400, body: { error: '사용할 수 없는 기프트 카드 코드입니다.' } };
      }
      const cardBalanceCents = Math.round(card.currentBalance * 100);
      giftCardAppliedCents = Math.min(cardBalanceCents, pricing.subtotalCents);
    }

    const setup = await createStripeSetupIntent({
      customerEmail: email,
      customerName: payload.customerName,
      demoMode: Boolean(payload.demoMode),
      metadata: {
        type: 'appointment_card_on_file',
        branchId: payload.branchId,
        serviceIds: serviceIds.join(','),
        estimatedTotalCents: String(pricing.subtotalCents),
      },
    });

    return {
      status: 200,
      body: {
        intentType: 'setup',
        coveredByGiftCard: false,
        clientSecret: setup.clientSecret,
        setupIntentId: setup.setupIntentId,
        paymentIntentId: setup.setupIntentId,
        customerId: setup.customerId,
        demoMode: setup.demoMode,
        subtotalCents: pricing.subtotalCents,
        estimatedTotalCents: pricing.subtotalCents,
        noShowFeeCents: Math.round(pricing.subtotalCents * 0.2),
        giftCardAppliedCents,
        chargeCents: 0,
      },
    };
  } catch (err) {
    const rawCode = (err as Error & { code?: string }).code;
    return {
      status: 400,
      body: {
        error: getErrorMessage(err, '카드 등록 준비 실패'),
        ...(rawCode ? { code: rawCode } : {}),
      },
    };
  }
}

export async function handleConfirmBooking(
  payload: {
    branchId?: unknown;
    dateKey?: unknown;
    startMin?: unknown;
    serviceIds?: unknown;
    blowoutOption?: 'none' | 'short-medium' | 'long';
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    emailVerificationToken?: string;
    firebaseIdToken?: string;
    notificationPrefs?: Partial<BookingNotificationPrefs>;
    lang?: 'ko' | 'en';
    intakeAnswers?: Record<string, string | string[] | boolean>;
    consentElectronic?: boolean;
    signatureDataUrl?: string;
    policyAccepted?: boolean;
    giftCardCode?: string;
    stripePaymentIntentId?: string;
    stripeSetupIntentId?: string;
    demoMode?: boolean;
    idempotencyKey?: string;
    notes?: string;
  },
  clientIp?: string,
  options?: { nowMs?: number }
): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    if (!isValidBranchId(payload.branchId)) {
      return { status: 400, body: { error: '유효하지 않은 지점입니다.' } };
    }
    if (!isValidDateKey(payload.dateKey)) {
      return { status: 400, body: { error: '유효하지 않은 날짜입니다.' } };
    }
    const { scheduleMap } = await getDynamicScheduleConfig(payload.branchId);
    const nowMs = options?.nowMs ?? Date.now();
    const todayKey = getNyTodayDateKey(nowMs);
    if (payload.dateKey < todayKey) {
      return {
        status: 400,
        body: {
          error: '지난 날짜는 예약할 수 없습니다.',
          code: 'PAST_DATE_BLOCKED',
          contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
          contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
        },
      };
    }
    if (isBranchClosedOnDate(payload.branchId, payload.dateKey, scheduleMap)) {
      const branch = BRANCHES[payload.branchId];
      const notice = getBranchHoursNoticeForDate(payload.branchId, payload.dateKey, scheduleMap);
      return {
        status: 400,
        body: {
          error: `선택한 날짜는 ${branch.nameKo} 휴무일입니다. (${notice.labelKo})`,
          code: 'BRANCH_CLOSED_DAY',
          hoursLabelEn: notice.labelEn,
          hoursLabelKo: notice.labelKo,
        },
      };
    }
    const startMin = Number(payload.startMin);
    if (payload.dateKey === todayKey) {
      const earliestStartMin = getSameDayEarliestStartMin(payload.branchId, nowMs);
      if (earliestStartMin === null) {
        return {
          status: 400,
          body: {
            error: `당일 예약은 온라인으로 진행할 수 없습니다. ${STUDIO_CONTACT_PHONE_DISPLAY}로 전화 또는 문자 문의해 주세요.`,
            code: 'SAME_DAY_BOOKING_BLOCKED',
            contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
            contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
          },
        };
      }
      if (!Number.isFinite(startMin) || startMin < 0 || startMin > 1440) {
        return { status: 400, body: { error: '유효하지 않은 예약 시간입니다.' } };
      }
      if (startMin < earliestStartMin) {
        const branch = BRANCHES[payload.branchId];
        const minLeadMin = getSameDayMinLeadMinutes(payload.branchId) ?? 180;
        const minLeadHours = Math.round(minLeadMin / 60);
        return {
          status: 400,
          body: {
            error: `${branch.nameKo} 당일 예약은 현재 시각(ET) 기준 최소 ${minLeadHours}시간 이후 시간대부터 가능합니다. 긴급 당일 문의는 ${STUDIO_CONTACT_PHONE_DISPLAY}로 전화 또는 문자 문의해 주세요.`,
            code: 'SAME_DAY_LEAD_TIME_REQUIRED',
            sameDayMinLeadMin: minLeadMin,
            sameDayEarliestStartMin: earliestStartMin,
            contactPhoneDisplay: STUDIO_CONTACT_PHONE_DISPLAY,
            contactPhoneE164: STUDIO_CONTACT_PHONE_E164,
          },
        };
      }
    }
    if (!Number.isFinite(startMin) || startMin < 0 || startMin > 1440) {
      return { status: 400, body: { error: '유효하지 않은 예약 시간입니다.' } };
    }
    const requestedServiceIds = Array.isArray(payload.serviceIds)
      ? payload.serviceIds.map(String)
      : [];
    if (
      isForTwoServiceSelection(requestedServiceIds) &&
      !isForTwoSupportedAtBranch(payload.branchId)
    ) {
      const branch = BRANCHES[payload.branchId];
      return {
        status: 400,
        body: {
          error: `${branch.nameKo} 지점은 단일 베드(1룸) 스튜디오로 2인(for Two) 시술을 제공하지 않습니다. 맨해튼 또는 포트리 지점을 이용해 주세요.`,
          code: 'FOR_TWO_NOT_SUPPORTED_AT_BRANCH',
        },
      };
    }
    const requiredRoomsOnConfirm = getRequiredRoomsForServices(
      payload.branchId,
      requestedServiceIds
    );
    const activeRoomsOnConfirm = getBranchRoomsForDate(payload.branchId, payload.dateKey, scheduleMap);
    if (activeRoomsOnConfirm.length < requiredRoomsOnConfirm) {
      const branch = BRANCHES[payload.branchId];
      const notice = getBranchHoursNoticeForDate(payload.branchId, payload.dateKey, scheduleMap);
      return {
        status: 400,
        body: {
          error: `선택한 날짜(${payload.dateKey})는 ${branch.nameKo}에서 ${activeRoomsOnConfirm.length}개 방만 운영되어 2인(for Two) 동시 시술을 예약할 수 없습니다. (${notice.labelKo})`,
          code: 'SLOT_UNAVAILABLE',
          hoursLabelEn: notice.labelEn,
          hoursLabelKo: notice.labelKo,
        },
      };
    }
    const customerName = (payload.customerName || '').trim();
    const customerEmail = (payload.customerEmail || '').trim().toLowerCase();
    const customerPhone = (payload.customerPhone || '').trim();
    if (!customerName || !isValidEmail(customerEmail)) {
      return { status: 400, body: { error: '예약자 이름과 유효한 이메일을 입력해 주세요.' } };
    }
    if (customerPhone.replace(/\D/g, '').length < 7) {
      return { status: 400, body: { error: '유효한 휴대폰 번호를 입력해 주세요.' } };
    }

    let authProvider: BookingAuthProvider = 'email_otp';
    let authUid: string | undefined;

    if (payload.firebaseIdToken && payload.firebaseIdToken.trim().length > 0) {
      if (!isFirebaseConfigured()) {
        return { status: 401, body: { error: 'Firebase Auth 검증이 구성되지 않았습니다.' } };
      }
      try {
        const decoded = await getAuth().verifyIdToken(payload.firebaseIdToken.trim());
        const tokenEmail = (decoded.email || '').trim().toLowerCase();
        if (!tokenEmail || tokenEmail !== customerEmail) {
          return {
            status: 401,
            body: { error: 'Google 로그인 이메일과 입력한 이메일이 일치하지 않습니다.' },
          };
        }
        authProvider = 'google';
        authUid = decoded.uid;
      } catch {
        return {
          status: 401,
          body: { error: 'Google 로그인 인증 토큰이 만료되었거나 유효하지 않습니다.' },
        };
      }
    } else if (!verifyEmailVerifiedToken(payload.emailVerificationToken, customerEmail)) {
      return { status: 401, body: { error: 'Google 로그인 또는 이메일 6자리 인증을 완료해 주세요.' } };
    }

    const rawReminder = payload.notificationPrefs?.appointmentReminder;
    const rawPromo = payload.notificationPrefs?.promotionalEmail;
    const resolvedReminder: BookingNotificationPrefs['appointmentReminder'] =
      rawReminder === 'both' ||
      rawReminder === 'email' ||
      rawReminder === 'text' ||
      rawReminder === 'none'
        ? rawReminder
        : 'both';
    const notificationPrefs: BookingNotificationPrefs = {
      appointmentReminder: resolvedReminder,
      appointmentReminderEmail:
        payload.notificationPrefs?.appointmentReminderEmail ??
        (resolvedReminder === 'both' || resolvedReminder === 'email'),
      appointmentReminderText:
        payload.notificationPrefs?.appointmentReminderText ??
        (resolvedReminder === 'both' || resolvedReminder === 'text'),
      promotionalEmail: rawPromo === 'email' || rawPromo === 'none' ? rawPromo : 'none',
      termsAcceptedAtIso: new Date().toISOString(),
    };
    if (payload.policyAccepted !== true) {
      return { status: 400, body: { error: '취소 및 노쇼 정책에 동의해 주세요.' } };
    }
    if (payload.consentElectronic !== true || !payload.signatureDataUrl?.startsWith('data:image/')) {
      return { status: 400, body: { error: '전자서명 및 전자문서 동의를 완료해 주세요.' } };
    }

    const reqLang: 'ko' | 'en' = payload.lang === 'en' ? 'en' : 'ko';
    const intakeValidation = validateIntakeAnswers(payload.intakeAnswers, reqLang);
    if (!intakeValidation.valid) {
      return {
        status: 400,
        body: {
          error:
            intakeValidation.errorDetail ||
            (reqLang === 'ko'
              ? '사전 설문(Intake Form) 필수 항목을 모두 입력해 주세요.'
              : 'Please complete all required Intake Form items.'),
        },
      };
    }

    const serviceIds = Array.isArray(payload.serviceIds)
      ? payload.serviceIds.map(String)
      : [];
    const pricing = calculateBookingPricing({
      branchId: payload.branchId,
      serviceIds,
      blowoutOption: payload.blowoutOption,
      nowMs,
    });

    let giftCardAppliedCents = 0;
    let normalizedGiftCode: string | undefined;
    if (payload.giftCardCode && payload.giftCardCode.trim().length > 0) {
      normalizedGiftCode = normalizeGiftCardCode(payload.giftCardCode);
      const { card } = await getGiftCardByCodeAsync(normalizedGiftCode);
      if (!card || card.status !== 'ACTIVE' || card.currentBalance <= 0) {
        return { status: 400, body: { error: '유효하지 않거나 잔액이 부족한 기프트 카드입니다.' } };
      }
      giftCardAppliedCents = Math.min(
        Math.round(card.currentBalance * 100),
        pricing.subtotalCents
      );
    }

    const expectedChargeCents = Math.max(0, pricing.subtotalCents - giftCardAppliedCents);
    let paymentMethod: BookingPaymentMethod = 'card_on_file';
    let paymentStatus: BookingPaymentStatus = 'card_on_file';
    let totalChargedNowCents = 0;
    let verifiedSetupIntentId: string | undefined;
    let verifiedCustomerId: string | undefined;
    let verifiedPaymentMethodId: string | undefined;
    let verifiedPaymentIntentId: string | undefined;

    const suppliedIntentId = (payload.stripeSetupIntentId || payload.stripePaymentIntentId || '').trim();

    if (suppliedIntentId.startsWith('seti_') || suppliedIntentId.startsWith('seti_demo_')) {
      const setupInfo = await verifySucceededSetupIntent({ setupIntentId: suppliedIntentId });
      verifiedSetupIntentId = setupInfo.setupIntentId;
      verifiedCustomerId = setupInfo.customerId;
      verifiedPaymentMethodId = setupInfo.paymentMethodId;
      paymentMethod = setupInfo.demoMode ? 'demo' : 'card_on_file';
      paymentStatus = setupInfo.demoMode ? 'demo_card_on_file' : 'card_on_file';
      totalChargedNowCents = 0;
    } else if (expectedChargeCents === 0 && !suppliedIntentId) {
      paymentMethod = 'giftcard';
      paymentStatus = 'paid';
      totalChargedNowCents = 0;
    } else if (suppliedIntentId) {
      await verifySucceededPaymentIntent({
        paymentIntentId: suppliedIntentId,
        expectedChargeDollars: expectedChargeCents / 100,
        expectedFaceValue: pricing.subtotalCents / 100,
      });
      verifiedPaymentIntentId = suppliedIntentId;
      paymentMethod = payload.demoMode ? 'demo' : 'stripe';
      paymentStatus = 'paid';
      totalChargedNowCents = expectedChargeCents;
    } else {
      return { status: 400, body: { error: '카드 등록 정보(SetupIntent ID)가 누락되었습니다.' } };
    }

    const idempotencyKey =
      (payload.idempotencyKey || '').trim() ||
      `${customerEmail}:${payload.branchId}:${payload.dateKey}:${startMin}`;

    const nowIso = new Date().toISOString();
    const { booking, companionBookings, deduplicated } = await createConfirmedBooking({
      branchId: payload.branchId,
      dateKey: payload.dateKey,
      startMin,
      serviceIds,
      blowoutOption: payload.blowoutOption,
      customerName,
      customerEmail,
      customerPhone,
      emailVerified: true,
      authProvider,
      authUid,
      notificationPrefs,
      intake: {
        formVersion: INTAKE_FORM_VERSION,
        answers: payload.intakeAnswers || {},
        consentElectronic: true,
        signatureDataUrl: payload.signatureDataUrl,
        signedAtIso: nowIso,
        signedIp: clientIp,
      },
      paymentMethod,
      paymentStatus,
      stripePaymentIntentId: verifiedPaymentIntentId,
      stripeSetupIntentId: verifiedSetupIntentId,
      stripeCustomerId: verifiedCustomerId,
      stripePaymentMethodId: verifiedPaymentMethodId,
      giftCardCode: normalizedGiftCode,
      giftCardAppliedCents,
      totalChargedCents: totalChargedNowCents,
      idempotencyKey,
      policyAcceptedAtIso: nowIso,
      notes: payload.notes,
      allowSameDay: false,
      nowMs,
    });

    const locationMap: Record<BranchId, 'Manhattan' | 'Norwood' | 'Fort Lee'> = {
      manhattan: 'Manhattan',
      norwood: 'Norwood',
      'fort-lee': 'Fort Lee',
    };

    if (!deduplicated && normalizedGiftCode && giftCardAppliedCents > 0 && paymentStatus === 'paid') {
      await redeemGiftCardAsync({
        code: normalizedGiftCode,
        redeemAmount: giftCardAppliedCents / 100,
        location: locationMap[payload.branchId],
        staffName: 'Online Booking',
        staffNote: `Booking ${booking.bookingCode}`,
      }).catch(() => {});
    }

    let notifications: {
      email: { sent: boolean; skipped?: boolean; reason?: string; error?: string };
      sms: { sent: boolean; skipped?: boolean; reason?: string; error?: string };
    } | null = null;

    if (!deduplicated) {
      const [emailSettled, smsSettled] = await Promise.allSettled([
        sendBookingConfirmationEmail(booking),
        sendBookingConfirmationSms(booking),
        sendAdminBookingNotificationEmail({
          event: 'created',
          booking,
          companionBookings,
          actor: 'customer',
        }),
      ]);
      notifications = {
        email:
          emailSettled.status === 'fulfilled'
            ? emailSettled.value
            : { sent: false, error: getErrorMessage(emailSettled.reason, 'Email dispatch failed') },
        sms:
          smsSettled.status === 'fulfilled'
            ? smsSettled.value
            : { sent: false, error: getErrorMessage(smsSettled.reason, 'SMS dispatch failed') },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        deduplicated,
        booking: sanitizeBookingForCustomer(booking),
        roomsReserved: 1 + companionBookings.length,
        ...(notifications ? { notifications } : {}),
      },
    };
  } catch (err) {
    const rawCode = (err as Error & { code?: string }).code;
    const isUnavailable =
      rawCode === 'SLOT_UNAVAILABLE' ||
      (err instanceof Error && err.message.includes('마감되었습니다'));
    return {
      status: isUnavailable ? 409 : 400,
      body: {
        error: getErrorMessage(err, '예약 확정 실패'),
        code: isUnavailable ? 'SLOT_UNAVAILABLE' : rawCode,
      },
    };
  }
}

export async function handleLookupBooking(query: {
  code?: string | null;
  email?: string | null;
}): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    const code = (query.code || '').trim();
    const email = (query.email || '').trim().toLowerCase();
    if (!code || !isValidEmail(email)) {
      return { status: 400, body: { error: '예약 번호와 예약자 이메일을 모두 입력해 주세요.' } };
    }
    const booking = await lookupBookingByCode(code, email);
    if (!booking) {
      return { status: 404, body: { error: '일치하는 예약 내역을 찾을 수 없습니다.' } };
    }
    return { status: 200, body: { booking: sanitizeBookingForCustomer(booking) } };
  } catch (err) {
    return { status: 400, body: { error: getErrorMessage(err, '예약 조회 실패') } };
  }
}

export async function handleCancelBookingCustomer(payload: {
  code?: string;
  email?: string;
  reason?: string;
}): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    const updated = await cancelBooking({
      bookingCode: payload.code,
      email: payload.email,
      reason: payload.reason,
      byAdmin: false,
    });
    const companionBookings = await getCompanionBookingsForPrimary(updated).catch(() => []);
    await Promise.allSettled([
      sendBookingCancellationEmail(updated),
      sendBookingCancellationSms(updated),
      sendAdminBookingNotificationEmail({
        event: 'cancelled',
        booking: updated,
        companionBookings,
        cancelReason: payload.reason,
        actor: 'customer',
      }),
    ]);
    return { status: 200, body: { ok: true, booking: sanitizeBookingForCustomer(updated) } };
  } catch (err) {
    return { status: 400, body: { error: getErrorMessage(err, '예약 취소 실패') } };
  }
}

function expandDateKeyRange(startDateKey: string, endDateKey?: string): string[] {
  if (!isValidDateKey(startDateKey)) {
    throw new Error('유효하지 않은 시작 날짜(YYYY-MM-DD)입니다.');
  }
  if (!endDateKey || endDateKey === startDateKey) {
    return [startDateKey];
  }
  if (!isValidDateKey(endDateKey)) {
    throw new Error('유효하지 않은 종료 날짜(YYYY-MM-DD)입니다.');
  }
  if (endDateKey < startDateKey) {
    throw new Error('종료 날짜는 시작 날짜보다 빠를 수 없습니다.');
  }
  const sMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDateKey)!;
  const eMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDateKey)!;
  const startUtc = Date.UTC(Number(sMatch[1]), Number(sMatch[2]) - 1, Number(sMatch[3]), 12, 0, 0);
  const endUtc = Date.UTC(Number(eMatch[1]), Number(eMatch[2]) - 1, Number(eMatch[3]), 12, 0, 0);
  const diffDays = Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000));
  if (diffDays > 61) {
    throw new Error('한 번에 최대 62일 범위까지만 일괄 적용할 수 있습니다.');
  }
  const result: string[] = [];
  for (let i = 0; i <= diffDays; i += 1) {
    result.push(new Date(startUtc + i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }
  return result;
}

function enumerateDateRangeKeys(startDateKey: string, endDateKey: string): string[] {
  const sm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDateKey);
  const em = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDateKey);
  if (!sm || !em) return [];
  const startUtc = Date.UTC(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]), 12, 0, 0);
  const endUtc = Date.UTC(Number(em[1]), Number(em[2]) - 1, Number(em[3]), 12, 0, 0);
  if (endUtc < startUtc) return [];
  const diffDays = Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000));
  if (diffDays > 13) return [];
  const keys: string[] = [];
  for (let i = 0; i <= diffDays; i += 1) {
    keys.push(new Date(startUtc + i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }
  return keys;
}

function summarizeBookings(list: BookingRecord[]) {
  // Policy #4: Top summary counts actual bookings (Primary only, 1 for Two = 1),
  // while each room column badge counts occupied room slots.
  const primaryBookings = list.filter((b) => b.bookingRole !== 'companion');
  const activePrimary = primaryBookings.filter(
    (b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED'
  );
  const activeAll = list.filter((b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED');
  const totalRevenueCents = activePrimary.reduce((acc, b) => acc + b.subtotalCents, 0);
  return {
    totalBookings: primaryBookings.length,
    activeCount: activePrimary.length,
    canceledCount: primaryBookings.filter((b) => b.status === 'CANCELED').length,
    noShowCount: primaryBookings.filter((b) => b.status === 'NO_SHOW').length,
    occupiedRoomSlots: activeAll.length,
    totalRevenueCents,
  };
}

export async function handleAdminBookings(params: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  dateKey?: string | null;
  startDateKey?: string | null;
  endDateKey?: string | null;
  branchId?: string | null;
  body?: Record<string, unknown>;
  updatedBy?: string;
}): Promise<HandlerResult> {
  if (!isInternalBookingEnabled()) return internalBookingDisabledResult();
  try {
    if (params.method === 'GET') {
      const branchId = isValidBranchId(params.branchId) ? params.branchId : undefined;

      // Weekly / range mode: ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD (max 14 days)
      if (params.startDateKey && params.endDateKey) {
        if (!isValidDateKey(params.startDateKey) || !isValidDateKey(params.endDateKey)) {
          return {
            status: 400,
            body: { error: '유효한 시작일과 종료일(YYYY-MM-DD)이 필요합니다.' },
          };
        }
        const dateKeys = enumerateDateRangeKeys(params.startDateKey, params.endDateKey);
        if (dateKeys.length === 0) {
          return {
            status: 400,
            body: { error: '조회 기간은 시작일 이후 최대 14일 이내여야 합니다.' },
          };
        }
        const [data, schedule] = await Promise.all([
          getAdminBookingsForDateRange({ dateKeys, branchId }),
          getDynamicScheduleConfig(),
        ]);
        const summary = summarizeBookings(data.bookings);
        const dailySummaries: Record<string, ReturnType<typeof summarizeBookings>> = {};
        for (const dk of dateKeys) {
          dailySummaries[dk] = summarizeBookings(data.bookings.filter((b) => b.dateKey === dk));
        }
        return {
          status: 200,
          body: {
            startDate: params.startDateKey,
            endDate: params.endDateKey,
            dateKeys,
            ...data,
            schedule,
            summary,
            dailySummaries,
          },
        };
      }

      const dateKey = params.dateKey;
      if (!isValidDateKey(dateKey)) {
        return { status: 400, body: { error: '유효한 날짜(YYYY-MM-DD)가 필요합니다.' } };
      }
      const [data, schedule] = await Promise.all([
        getAdminBookingsForDate({ dateKey, branchId }),
        getDynamicScheduleConfig(),
      ]);
      return {
        status: 200,
        body: {
          ...data,
          schedule,
          summary: summarizeBookings(data.bookings),
        },
      };
    }

    const body = params.body || {};
    if (params.method === 'POST') {
      if (body.type === 'block') {
        if (!isValidBranchId(body.branchId) || !isValidDateKey(body.dateKey)) {
          return { status: 400, body: { error: '지점 및 날짜 정보가 올바르지 않습니다.' } };
        }
        const block = await createRoomBlock({
          branchId: body.branchId,
          roomId: String(body.roomId || ''),
          dateKey: body.dateKey,
          startMin: Number(body.startMin),
          endMin: Number(body.endMin),
          reason: String(body.reason || 'Maintenance / Cleaning'),
          createdBy: String(body.createdBy || 'Staff'),
        });
        return { status: 200, body: { ok: true, block } };
      }

      if (body.type === 'manual_booking') {
        if (!isValidBranchId(body.branchId) || !isValidDateKey(body.dateKey)) {
          return { status: 400, body: { error: '지점 및 날짜 정보가 올바르지 않습니다.' } };
        }
        const serviceIds = Array.isArray(body.serviceIds) ? body.serviceIds.map(String) : [];
        const pricing = calculateBookingPricing({
          branchId: body.branchId,
          serviceIds,
          blowoutOption: 'none',
        });
        const nowIso = new Date().toISOString();
        const { booking, companionBookings } = await createConfirmedBooking({
          branchId: body.branchId,
          dateKey: body.dateKey,
          startMin: Number(body.startMin),
          serviceIds,
          customerName: String(body.customerName || 'Walk-in Guest'),
          customerEmail: String(body.customerEmail || 'walkin@kheadspawellness.com'),
          customerPhone: String(body.customerPhone || '5513054770'),
          emailVerified: true,
          intake: {
            formVersion: INTAKE_FORM_VERSION,
            answers: { manualBooking: true },
            consentElectronic: true,
            signatureDataUrl: 'data:image/png;base64,MANUAL',
            signedAtIso: nowIso,
          },
          paymentMethod: 'onsite',
          totalChargedCents: pricing.subtotalCents,
          idempotencyKey: `manual_${Date.now()}_${Math.random().toString(36).slice(2)}`,
          policyAcceptedAtIso: nowIso,
          notes: String(body.notes || 'Staff manual booking'),
          allowSameDay: true,
        });
        await sendAdminBookingNotificationEmail({
          event: 'created',
          booking,
          companionBookings,
          actor: 'admin',
        }).catch(() => {});
        return { status: 200, body: { ok: true, booking, companionBookings } };
      }

      if (body.type === 'resend_confirmation_email') {
        const bookingId = String(body.bookingId || '').trim();
        if (!bookingId) {
          return { status: 400, body: { error: 'bookingId가 필요합니다.' } };
        }
        let booking = await getBookingById(bookingId);
        if (!booking) {
          return { status: 404, body: { error: '일치하는 예약을 찾을 수 없습니다.' } };
        }
        if (booking.bookingRole === 'companion' && booking.parentBookingId) {
          const primary = await getBookingById(booking.parentBookingId);
          if (primary) booking = primary;
        }
        const emailResult = await sendBookingConfirmationEmail(booking);
        return {
          status: emailResult.sent ? 200 : 502,
          body: {
            ok: emailResult.sent,
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            customerEmail: booking.customerEmail,
            email: emailResult,
          },
        };
      }
      if (body.type === 'schedule_override') {
        const branchIds: BranchId[] = Array.isArray(body.branchIds)
          ? body.branchIds.filter((id): id is BranchId => isValidBranchId(id))
          : body.branchId === 'all'
            ? ['manhattan', 'fort-lee', 'norwood']
            : isValidBranchId(body.branchId)
              ? [body.branchId]
              : [];

        const dateKeys: string[] = Array.isArray(body.dateKeys)
          ? body.dateKeys.filter((dk): dk is string => isValidDateKey(dk))
          : typeof body.dateKey === 'string'
            ? expandDateKeyRange(
                body.dateKey,
                typeof body.endDateKey === 'string' && body.endDateKey.trim()
                  ? body.endDateKey.trim()
                  : undefined
              )
            : [];

        const mode = String(body.mode || '') as ScheduleOverrideMode | 'reset';
        const hours =
          body.hours && typeof body.hours === 'object'
            ? (body.hours as BusinessHoursWindow)
            : typeof body.openMin === 'number' && typeof body.closeMin === 'number'
              ? { openMin: body.openMin, closeMin: body.closeMin }
              : null;
        const allowedRoomIds = Array.isArray(body.allowedRoomIds)
          ? body.allowedRoomIds.map(String)
          : undefined;

        const res = await upsertDateScheduleOverrides({
          branchIds,
          dateKeys,
          mode,
          hours,
          allowedRoomIds,
          labelEn: typeof body.labelEn === 'string' ? body.labelEn : undefined,
          labelKo: typeof body.labelKo === 'string' ? body.labelKo : undefined,
          updatedBy:
            (typeof body.updatedBy === 'string' ? body.updatedBy : undefined) ||
            params.updatedBy ||
            'Staff',
        });

        return {
          status: 200,
          body: {
            ok: true,
            saved: res.saved,
            deletedIds: res.deletedIds,
            schedule: {
              scheduleMap: res.scheduleMap,
              dateOverrides: res.dateOverrides,
              weeklySchedules: res.weeklySchedules,
            },
          },
        };
      }

      if (body.type === 'weekly_schedule') {
        if (!isValidBranchId(body.branchId)) {
          return { status: 400, body: { error: '유효하지 않은 지점(branchId)입니다.' } };
        }
        let weeklyHours: Record<number, BusinessHoursWindow | null> | undefined;
        if (body.weeklyHours && typeof body.weeklyHours === 'object') {
          const rawWeekly = body.weeklyHours as Record<string, BusinessHoursWindow | null>;
          weeklyHours = {};
          for (let dow = 0; dow <= 6; dow += 1) {
            weeklyHours[dow] = rawWeekly[String(dow)] ?? rawWeekly[dow as unknown as string] ?? null;
          }
        }
        let roomWeeklyHours:
          | Record<string, Record<number, BusinessHoursWindow | null>>
          | undefined;
        if (body.roomWeeklyHours && typeof body.roomWeeklyHours === 'object') {
          const rawRooms = body.roomWeeklyHours as Record<
            string,
            Record<string, BusinessHoursWindow | null>
          >;
          roomWeeklyHours = {};
          for (const [roomId, rawRoomDays] of Object.entries(rawRooms)) {
            if (!rawRoomDays || typeof rawRoomDays !== 'object') continue;
            const days: Record<number, BusinessHoursWindow | null> = {};
            for (let dow = 0; dow <= 6; dow += 1) {
              days[dow] =
                rawRoomDays[String(dow)] ?? rawRoomDays[dow as unknown as string] ?? null;
            }
            roomWeeklyHours[roomId] = days;
          }
        }
        const res = await upsertWeeklySchedule({
          branchId: body.branchId,
          weeklyHours,
          roomWeeklyHours,
          hoursLabelEn: typeof body.hoursLabelEn === 'string' ? body.hoursLabelEn : undefined,
          hoursLabelKo: typeof body.hoursLabelKo === 'string' ? body.hoursLabelKo : undefined,
          updatedBy:
            (typeof body.updatedBy === 'string' ? body.updatedBy : undefined) ||
            params.updatedBy ||
            'Staff',
        });
        return {
          status: 200,
          body: {
            ok: true,
            weeklySchedule: res.weeklySchedule,
            schedule: {
              scheduleMap: res.scheduleMap,
              dateOverrides: res.dateOverrides,
              weeklySchedules: res.weeklySchedules,
            },
          },
        };
      }

      if (body.type === 'reset_weekly_schedule') {
        if (!isValidBranchId(body.branchId)) {
          return { status: 400, body: { error: '유효하지 않은 지점(branchId)입니다.' } };
        }
        const res = await resetWeeklySchedule(body.branchId);
        return {
          status: 200,
          body: {
            ok: true,
            schedule: res,
          },
        };
      }

      return { status: 400, body: { error: '지원하지 않는 POST type입니다.' } };
    }

    if (params.method === 'PATCH') {
      const bookingId = String(body.bookingId || '');
      const prevBooking = await getBookingById(bookingId);
      const updated = await updateBookingAdmin({
        bookingId,
        newStatus: body.newStatus as BookingStatus | undefined,
        newRoomId: typeof body.newRoomId === 'string' ? body.newRoomId : undefined,
        newStartMin: typeof body.newStartMin === 'number' ? body.newStartMin : undefined,
      });

      const primaryUpdated =
        updated.bookingRole === 'companion' && updated.parentBookingId
          ? (await getBookingById(updated.parentBookingId)) || updated
          : updated;
      const companionBookings = await getCompanionBookingsForPrimary(primaryUpdated).catch(() => []);

      const statusChanged = prevBooking && prevBooking.status !== updated.status;
      const timeChanged = prevBooking && prevBooking.startMin !== updated.startMin;
      const roomChanged = prevBooking && prevBooking.roomId !== updated.roomId;

      if (prevBooking && (statusChanged || timeChanged || roomChanged)) {
        if (updated.status === 'CANCELED' && prevBooking.status !== 'CANCELED') {
          await Promise.allSettled([
            sendBookingCancellationEmail(primaryUpdated),
            sendBookingCancellationSms(primaryUpdated),
            sendAdminBookingNotificationEmail({
              event: 'cancelled',
              booking: primaryUpdated,
              companionBookings,
              cancelReason: 'Canceled by admin/staff via dashboard',
              actor: 'admin',
            }),
          ]);
        } else {
          await Promise.allSettled([
            sendAdminBookingNotificationEmail({
              event: 'updated',
              booking: primaryUpdated,
              companionBookings,
              previous: {
                status: prevBooking.status,
                roomId: prevBooking.roomId,
                roomName: prevBooking.roomName,
                startMin: prevBooking.startMin,
                dateKey: prevBooking.dateKey,
              },
              actor: 'admin',
            }),
          ]);
        }
      }

      return { status: 200, body: { ok: true, booking: updated, companionBookings } };
    }

    if (params.method === 'DELETE') {
      const blockId = String(body.blockId || '');
      if (!blockId) return { status: 400, body: { error: 'blockId가 필요합니다.' } };
      await deleteRoomBlock(blockId);
      return { status: 200, body: { ok: true } };
    }

    return { status: 405, body: { error: 'Method Not Allowed' } };
  } catch (err) {
    const typedErr = err as Error & { code?: string; conflicts?: ScheduleConflictItem[] };
    const rawCode = typedErr.code;
    if (rawCode === 'SCHEDULE_BOOKING_CONFLICT') {
      return {
        status: 409,
        body: {
          error: getErrorMessage(err, '기존 예약과 충돌하여 일정을 변경할 수 없습니다.'),
          code: 'SCHEDULE_BOOKING_CONFLICT',
          conflicts: typedErr.conflicts || [],
        },
      };
    }
    const isUnavailable =
      rawCode === 'SLOT_UNAVAILABLE' ||
      (err instanceof Error && err.message.includes('마감되었습니다'));
    return {
      status: isUnavailable ? 409 : 400,
      body: {
        error: getErrorMessage(err, '관리자 요청 처리 실패'),
        code: isUnavailable ? 'SLOT_UNAVAILABLE' : rawCode,
      },
    };
  }
}
