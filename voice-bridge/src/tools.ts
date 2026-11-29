import { FunctionDeclaration, Type } from '@google/genai';
import { queryStudioCatalog } from './catalog.js';
import { VoiceBridgeConfig } from './config.js';

export interface VoiceToolContext {
  config: VoiceBridgeConfig;
  callerNumber: string;
  callSid: string;
  smsSentCount: number;
  callbackLoggedCount?: number;
  toolCallCount: number;
  dryRun?: boolean;
  onRequestHangup?: (reason: string) => void;
}

export type SmsLinkType =
  | 'booking_manhattan'
  | 'booking_fort_lee'
  | 'booking_norwood'
  | 'booking_general'
  | 'gift_card_buy'
  | 'gift_card_check';

export function normalizeUsE164(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return null;
}

export function buildWhitelistedSmsUrl(
  bookingBaseUrl: string,
  linkType: SmsLinkType
): string {
  const base = bookingBaseUrl.replace(/\/+$/, '');
  switch (linkType) {
    case 'booking_manhattan':
      return `${base}/book?branch=manhattan`;
    case 'booking_fort_lee':
      return `${base}/book?branch=fort-lee`;
    case 'booking_norwood':
      return `${base}/book?branch=norwood`;
    case 'booking_general':
      return `${base}/book`;
    case 'gift_card_buy':
      return `${base}/#gift-card-builder`;
    case 'gift_card_check':
      return `${base}/#balance-check`;
  }
}

export const VOICE_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_studio_catalog',
    description:
      'Look up K-headspa & wellness studio locations, hours, services, durations, USD prices by branch, add-ons, and gift card/booking policies.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        branchId: {
          type: Type.STRING,
          description: 'Optional studio ID: "manhattan", "fort-lee", or "norwood".',
        },
        category: {
          type: Type.STRING,
          description:
            'Optional category filter such as "Wet Head Spa", "Dry Head Spa", "K-Facial", "Aroma Renewal", "K-Body Wellness", or "Add-Ons".',
        },
        keyword: {
          type: Type.STRING,
          description: 'Optional keyword like "Root Revival", "facial", "two", or "detox".',
        },
      },
    },
  },
  {
    name: 'check_booking_availability',
    description:
      'Check live open appointment time slots for a specific K-headspa studio and date (Manhattan supports today >= 3h ahead ET; all studios support tomorrow ET onward).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        branchId: {
          type: Type.STRING,
          description: 'Required studio ID: "manhattan", "fort-lee", or "norwood".',
        },
        date: {
          type: Type.STRING,
          description:
            'Required date in YYYY-MM-DD format (today ET for Manhattan >= 3h slots, or tomorrow NY time onward for all studios).',
        },
        serviceId: {
          type: Type.STRING,
          description: 'Optional service ID from get_studio_catalog (e.g., "service-the-unwind").',
        },
        durationMin: {
          type: Type.INTEGER,
          description: 'Optional total treatment duration in minutes (defaults to 60).',
        },
      },
      required: ['branchId', 'date'],
    },
  },
  {
    name: 'get_active_promotions',
    description:
      'Fetch currently active K-headspa & wellness gift card and studio promotions/discounts.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'check_gift_card_balance',
    description:
      'Check the remaining balance and status of a K-headspa gift card using its 16-digit code.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: {
          type: Type.STRING,
          description: '16-digit gift card code (e.g., KSPA-XXXX-XXXX-XXXX).',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'lookup_booking',
    description:
      'Look up an existing appointment using booking confirmation code and customer email.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: {
          type: Type.STRING,
          description: 'Booking confirmation code.',
        },
        email: {
          type: Type.STRING,
          description: 'Customer email address used when booking.',
        },
      },
      required: ['code', 'email'],
    },
  },
  {
    name: 'send_quo_sms_link',
    description:
      'Send an SMS text message from K-headspa official Quo number with a direct booking or gift card link to the caller.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        linkType: {
          type: Type.STRING,
          description:
            'Allowed values: "booking_manhattan", "booking_fort_lee", "booking_norwood", "booking_general", "gift_card_buy", "gift_card_check".',
        },
        lang: {
          type: Type.STRING,
          description: 'Preferred language for SMS text: "ko" or "en".',
        },
        recipientPhone: {
          type: Type.STRING,
          description:
            'Optional US phone number; if omitted, uses the caller phone number.',
        },
      },
      required: ['linkType', 'lang'],
    },
  },
  {
    name: 'log_callback_request',
    description:
      'Record a callback request for same-day appointments, refunds, complaints, or custom requests requiring a human manager.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: {
          type: Type.STRING,
          description: 'Customer name.',
        },
        callbackPhone: {
          type: Type.STRING,
          description: 'Phone number to call or text back.',
        },
        branchId: {
          type: Type.STRING,
          description: 'Preferred studio: "manhattan", "fort-lee", "norwood", or "unspecified".',
        },
        topic: {
          type: Type.STRING,
          description: 'Reason such as "same_day_booking", "gift_card_issue", or "general_inquiry".',
        },
        preferredTime: {
          type: Type.STRING,
          description: 'Requested service/time details.',
        },
        notes: {
          type: Type.STRING,
          description: 'Additional summary notes for studio staff.',
        },
        lang: {
          type: Type.STRING,
          description: 'Caller language: "ko" or "en".',
        },
      },
      required: ['topic', 'notes'],
    },
  },
  {
    name: 'end_call',
    description:
      'Politely end and disconnect the phone call when the caller says goodbye or after repeating off-topic/prank/abusive requests.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description:
            'Reason for ending: "completed", "off_topic_abuse", "caller_silent", or "duration_limit".',
        },
      },
      required: ['reason'],
    },
  },
];

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<{
  status: number;
  ok: boolean;
  data: Record<string, unknown>;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

function formatSlotSample(slots: unknown[]): string[] {
  return slots.slice(0, 6).map((slot) => {
    if (typeof slot === 'number') {
      const h = Math.floor(slot / 60);
      const m = slot % 60;
      const period = h >= 12 ? 'PM' : 'AM';
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${h12}:${String(m).padStart(2, '0')} ${period}`;
    }
    if (slot && typeof slot === 'object') {
      const s = slot as Record<string, unknown>;
      if (typeof s.labelEn === 'string') return s.labelEn;
      if (typeof s.startLabel === 'string') return s.startLabel;
      if (typeof s.label === 'string') return s.label;
      if (typeof s.startMin === 'number') {
        const h = Math.floor(s.startMin / 60);
        const m = s.startMin % 60;
        const period = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${h12}:${String(m).padStart(2, '0')} ${period}`;
      }
    }
    return String(slot);
  });
}

function buildSmsContent(linkType: SmsLinkType, url: string, lang: 'ko' | 'en'): string {
  const isGift = linkType === 'gift_card_buy' || linkType === 'gift_card_check';
  if (lang === 'ko') {
    return isGift
      ? `[K-headspa & wellness] 요청하신 기프트카드 안내 링크입니다: ${url}`
      : `[K-headspa & wellness] 요청하신 온라인 예약 링크입니다: ${url}`;
  }
  return isGift
    ? `[K-headspa & wellness] Here is your Gift Card link: ${url}`
    : `[K-headspa & wellness] Here is your online booking link: ${url}`;
}

export async function executeVoiceTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: VoiceToolContext
): Promise<Record<string, unknown>> {
  if (name !== 'end_call' && ctx.toolCallCount >= ctx.config.maxToolCallsPerCall) {
    return {
      ok: false,
      error: `Maximum tool calls per call (${ctx.config.maxToolCallsPerCall}) reached.`,
    };
  }
  ctx.toolCallCount += 1;

  switch (name) {
    case 'get_studio_catalog': {
      const requestedBranch =
        typeof rawArgs.branchId === 'string' ? rawArgs.branchId.trim().toLowerCase() : undefined;
      const catalog = queryStudioCatalog({
        branchId: requestedBranch,
        category: typeof rawArgs.category === 'string' ? rawArgs.category : undefined,
        keyword: typeof rawArgs.keyword === 'string' ? rawArgs.keyword : undefined,
      });

      let branches = catalog.branches;
      let liveScheduleSynced = false;
      let dateOverridesByBranch: Record<string, unknown> | undefined;

      try {
        const qs =
          requestedBranch === 'manhattan' ||
          requestedBranch === 'fort-lee' ||
          requestedBranch === 'norwood'
            ? `?branchId=${encodeURIComponent(requestedBranch)}`
            : '';
        const schedRes = await fetchJsonWithTimeout(
          `${ctx.config.kheadspaApiBaseUrl}/api/bookings/schedule${qs}`,
          3000
        );
        if (schedRes.ok && schedRes.data && typeof schedRes.data.branches === 'object') {
          const liveBranches = schedRes.data.branches as Record<string, Record<string, unknown>>;
          branches = catalog.branches.map((b) => {
            const live = liveBranches[b.id];
            if (!live || typeof live !== 'object') return b;
            return {
              ...b,
              hoursEn:
                typeof live.hoursLabelEn === 'string' && live.hoursLabelEn.trim()
                  ? live.hoursLabelEn.trim()
                  : b.hoursEn,
              hoursKo:
                typeof live.hoursLabelKo === 'string' && live.hoursLabelKo.trim()
                  ? live.hoursLabelKo.trim()
                  : b.hoursKo,
            };
          });
          liveScheduleSynced = true;
          if (schedRes.data.scheduleMap && typeof schedRes.data.scheduleMap === 'object') {
            const overrides: Record<string, unknown> = {};
            const sMap = schedRes.data.scheduleMap as Record<string, Record<string, unknown>>;
            for (const b of branches) {
              if (sMap[b.id]?.dateOverrides) {
                overrides[b.id] = sMap[b.id].dateOverrides;
              }
            }
            if (Object.keys(overrides).length > 0) {
              dateOverridesByBranch = overrides;
            }
          }
        }
      } catch {
        // Silently keep static baseline catalog if live schedule endpoint times out
      }

      return {
        ok: true,
        ...catalog,
        branches,
        liveScheduleSynced,
        ...(dateOverridesByBranch ? { dateOverridesByBranch } : {}),
      };
    }

    case 'check_booking_availability': {
      const branchId = typeof rawArgs.branchId === 'string' ? rawArgs.branchId.trim() : '';
      const date = typeof rawArgs.date === 'string' ? rawArgs.date.trim() : '';
      if (!branchId || !date) {
        return { ok: false, error: 'branchId and date (YYYY-MM-DD) are required.' };
      }
      const qs = new URLSearchParams({ branchId, date });
      if (typeof rawArgs.durationMin === 'number' && Number.isFinite(rawArgs.durationMin)) {
        qs.set('durationMin', String(rawArgs.durationMin));
      }
      if (typeof rawArgs.serviceId === 'string' && rawArgs.serviceId.trim()) {
        qs.set('serviceIds', rawArgs.serviceId.trim());
      }

      const url = `${ctx.config.kheadspaApiBaseUrl}/api/bookings/availability?${qs.toString()}`;
      const res = await fetchJsonWithTimeout(url);
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: (res.data.error as string) || 'Availability lookup failed',
          code: res.data.code,
        };
      }

      const rawSlots = Array.isArray(res.data.slots)
        ? res.data.slots
        : Array.isArray(res.data.availableSlots)
          ? res.data.availableSlots
          : [];

      const availableSlots = rawSlots.filter((s) => {
        if (s && typeof s === 'object' && 'available' in (s as Record<string, unknown>)) {
          return Boolean((s as Record<string, unknown>).available);
        }
        return true;
      });

      return {
        ok: true,
        branchId,
        date,
        isClosed: Boolean(res.data.closed || res.data.isClosed),
        closedReason: res.data.closedReason || res.data.hoursNotice || null,
        sameDayBlocked: Boolean(res.data.sameDayBlocked),
        sameDayMinLeadMin:
          typeof res.data.sameDayMinLeadMin === 'number' ? res.data.sameDayMinLeadMin : null,
        sameDayEarliestStartMin:
          typeof res.data.sameDayEarliestStartMin === 'number'
            ? res.data.sameDayEarliestStartMin
            : null,
        dateOverride: res.data.dateOverride ?? null,
        totalAvailableCount: availableSlots.length,
        sampleOpenTimes: formatSlotSample(availableSlots),
        promo: res.data.promo || null,
      };
    }

    case 'get_active_promotions': {
      const url = `${ctx.config.kheadspaApiBaseUrl}/api/promotions`;
      const res = await fetchJsonWithTimeout(url);
      if (!res.ok) {
        return { ok: false, status: res.status, error: 'Failed to fetch promotions' };
      }
      return {
        ok: true,
        isPromoActive: Boolean(res.data.isPromoActive),
        promotion: res.data.promotion || null,
        sampleCalculation: res.data.sampleCalculation || null,
      };
    }

    case 'check_gift_card_balance': {
      const code = typeof rawArgs.code === 'string' ? rawArgs.code.trim() : '';
      if (!code) {
        return { ok: false, error: 'Gift card code is required.' };
      }
      const url = `${ctx.config.kheadspaApiBaseUrl}/api/gift-cards/check?code=${encodeURIComponent(code)}`;
      const res = await fetchJsonWithTimeout(url);
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: (res.data.error as string) || 'Gift card not found',
        };
      }
      const card = (res.data.card || res.data) as Record<string, unknown>;
      return {
        ok: true,
        code: card.code,
        status: card.status,
        currentBalanceUsd: card.currentBalance,
        initialBalanceUsd: card.initialBalance,
        expiresAt: null,
      };
    }

    case 'lookup_booking': {
      const code = typeof rawArgs.code === 'string' ? rawArgs.code.trim() : '';
      const email = typeof rawArgs.email === 'string' ? rawArgs.email.trim() : '';
      if (!code || !email) {
        return { ok: false, error: 'Booking code and email are required.' };
      }
      const qs = new URLSearchParams({ code, email });
      const url = `${ctx.config.kheadspaApiBaseUrl}/api/bookings/lookup?${qs.toString()}`;
      const res = await fetchJsonWithTimeout(url);
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: (res.data.error as string) || 'Booking not found',
        };
      }
      return {
        ok: true,
        booking: res.data.booking || res.data,
      };
    }

    case 'send_quo_sms_link': {
      if (ctx.smsSentCount >= ctx.config.maxSmsPerCall) {
        return {
          ok: false,
          error: `Maximum SMS limit (${ctx.config.maxSmsPerCall} per call) reached.`,
        };
      }

      const rawLinkType = typeof rawArgs.linkType === 'string' ? rawArgs.linkType.trim() : '';
      const allowedLinkTypes: SmsLinkType[] = [
        'booking_manhattan',
        'booking_fort_lee',
        'booking_norwood',
        'booking_general',
        'gift_card_buy',
        'gift_card_check',
      ];
      if (!allowedLinkTypes.includes(rawLinkType as SmsLinkType)) {
        return { ok: false, error: `Unsupported linkType: ${rawLinkType}` };
      }
      const linkType = rawLinkType as SmsLinkType;

      const lang: 'ko' | 'en' = rawArgs.lang === 'ko' ? 'ko' : 'en';
      const phoneInput =
        typeof rawArgs.recipientPhone === 'string' && rawArgs.recipientPhone.trim()
          ? rawArgs.recipientPhone
          : ctx.callerNumber;
      const toNumber = normalizeUsE164(phoneInput);
      if (!toNumber) {
        return {
          ok: false,
          error: 'Valid 10-digit US/Canada mobile number (+1) is required to send SMS.',
        };
      }

      const targetUrl = buildWhitelistedSmsUrl(ctx.config.bookingBaseUrl, linkType);
      const content = buildSmsContent(linkType, targetUrl, lang);

      if (ctx.dryRun) {
        ctx.smsSentCount += 1;
        return {
          ok: true,
          dryRun: true,
          to: toNumber,
          from: ctx.config.quoFromNumber,
          url: targetUrl,
          content,
          smsSentCount: ctx.smsSentCount,
        };
      }

      if (!ctx.config.quoApiKey || !ctx.config.quoFromNumber) {
        return { ok: false, error: 'Quo SMS credentials are not configured.' };
      }

      const payload: Record<string, unknown> = {
        content,
        from: ctx.config.quoFromNumber,
        to: [toNumber],
        ...(ctx.config.quoPhoneNumberId ? { phoneNumberId: ctx.config.quoPhoneNumberId } : {}),
        ...(ctx.config.quoUserId ? { userId: ctx.config.quoUserId } : {}),
      };

      const res = await fetch(`${ctx.config.quoBaseUrl}/messages`, {
        method: 'POST',
        headers: {
          Authorization: ctx.config.quoApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status,
          error: `Quo SMS API error ${res.status}: ${errText.slice(0, 200)}`,
        };
      }

      ctx.smsSentCount += 1;
      return {
        ok: true,
        sent: true,
        to: toNumber,
        url: targetUrl,
        smsSentCount: ctx.smsSentCount,
      };
    }

    case 'log_callback_request': {
      const currentCallbacks = ctx.callbackLoggedCount ?? 0;
      if (currentCallbacks >= ctx.config.maxCallbacksPerCall) {
        return {
          ok: false,
          error: 'A callback request has already been recorded for this call.',
        };
      }
      const topic = typeof rawArgs.topic === 'string' ? rawArgs.topic.trim() : 'general_inquiry';
      const notes = typeof rawArgs.notes === 'string' ? rawArgs.notes.trim() : '';
      const customerName =
        typeof rawArgs.customerName === 'string' ? rawArgs.customerName.trim() : 'Guest';
      const branchId =
        typeof rawArgs.branchId === 'string' ? rawArgs.branchId.trim() : 'unspecified';
      const preferredTime =
        typeof rawArgs.preferredTime === 'string' ? rawArgs.preferredTime.trim() : '';
      const lang = rawArgs.lang === 'ko' ? 'ko' : 'en';
      const callbackPhone =
        normalizeUsE164(
          typeof rawArgs.callbackPhone === 'string' ? rawArgs.callbackPhone : ctx.callerNumber
        ) ||
        (typeof rawArgs.callbackPhone === 'string' ? rawArgs.callbackPhone.trim() : '') ||
        ctx.callerNumber ||
        'unknown';

      const record = {
        event: 'voice_callback_request',
        timestamp: new Date().toISOString(),
        callSid: ctx.callSid,
        customerName,
        callbackPhone,
        branchId,
        topic,
        preferredTime,
        notes,
        lang,
      };

      console.log(JSON.stringify(record));

      let emailSent = false;
      if (!ctx.dryRun && ctx.config.resendApiKey && ctx.config.adminNotificationEmail) {
        try {
          const emailRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${ctx.config.resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: ctx.config.emailFrom,
              to: [ctx.config.adminNotificationEmail],
              subject: `[AI Phone Callback] ${topic} (${branchId}) - ${customerName}`,
              html: `<h3>K-headspa AI Receptionist Callback Request</h3>
                <ul>
                  <li><strong>Customer:</strong> ${customerName}</li>
                  <li><strong>Phone:</strong> ${callbackPhone}</li>
                  <li><strong>Studio:</strong> ${branchId}</li>
                  <li><strong>Topic:</strong> ${topic}</li>
                  <li><strong>Preferred Time:</strong> ${preferredTime || '-'}</li>
                  <li><strong>Language:</strong> ${lang}</li>
                  <li><strong>Notes:</strong> ${notes || '-'}</li>
                </ul>`,
            }),
          });
          emailSent = emailRes.ok;
        } catch (err) {
          console.warn('Callback email alert failed:', err);
        }
      }

      ctx.callbackLoggedCount = (ctx.callbackLoggedCount ?? 0) + 1;

      return {
        ok: true,
        recorded: true,
        dryRun: Boolean(ctx.dryRun),
        emailAlertSent: emailSent,
        callbackPhone,
        branchId,
      };
    }

    case 'end_call': {
      const reason =
        typeof rawArgs.reason === 'string' && rawArgs.reason.trim()
          ? rawArgs.reason.trim()
          : 'completed';
      ctx.onRequestHangup?.(reason);
      return {
        ok: true,
        ending: true,
        reason,
      };
    }

    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}
