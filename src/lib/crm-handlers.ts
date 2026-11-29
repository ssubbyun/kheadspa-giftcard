import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getAppEnv,
  getErrorMessage,
  isValidEmail,
  maskName,
  normalizeUsPhone,
} from '@/lib/barcode';
import { isValidBranchId } from '@/lib/booking-catalog';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import {
  assertLocationScope,
  verifyStaffPinHeadersWithRbac,
  type AdminHandlerResult,
} from '@/lib/rbac';
import type {
  AdminClientContactPii,
  AdminClientProfile,
  AdminClientView,
  ScalpChartRecord,
  ScalpType,
} from '@/types/admin';
import type { BranchId } from '@/types/booking';

const LOCAL_CRM_STORE_PATH = path.join(process.cwd(), 'data', 'crm_store.json');
const DEFAULT_FRANCHISE_ID = 'kheadspa-corp';
const VALID_SCALP_TYPES: ReadonlySet<string> = new Set([
  'oily',
  'dry',
  'sensitive',
  'combination',
  'normal',
]);

interface LocalCrmStore {
  clients: AdminClientProfile[];
  privatePiiByClientId: Record<string, AdminClientContactPii>;
  chartsByClientId: Record<string, ScalpChartRecord[]>;
}

function readLocalCrmStore(): LocalCrmStore {
  try {
    if (fs.existsSync(LOCAL_CRM_STORE_PATH)) {
      const raw = fs.readFileSync(LOCAL_CRM_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalCrmStore>;
      return {
        clients: Array.isArray(parsed.clients) ? parsed.clients : [],
        privatePiiByClientId:
          parsed.privatePiiByClientId && typeof parsed.privatePiiByClientId === 'object'
            ? parsed.privatePiiByClientId
            : {},
        chartsByClientId:
          parsed.chartsByClientId && typeof parsed.chartsByClientId === 'object'
            ? parsed.chartsByClientId
            : {},
      };
    }
  } catch {
    // ignore corrupt local cache in test/dev
  }
  return { clients: [], privatePiiByClientId: {}, chartsByClientId: {} };
}

function writeLocalCrmStore(store: LocalCrmStore): void {
  const dir = path.dirname(LOCAL_CRM_STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(LOCAL_CRM_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

/**
 * Reset local JSON CRM store during automated tests.
 */
export function resetLocalCrmStoreForTests(): void {
  if (fs.existsSync(LOCAL_CRM_STORE_PATH)) {
    fs.rmSync(LOCAL_CRM_STORE_PATH, { force: true });
  }
}

export function maskClientEmail(email?: string): string {
  const clean = (email || '').trim().toLowerCase();
  if (!clean || !clean.includes('@')) return '***';
  const [local, domain] = clean.split('@');
  if (!local || !domain) return '***';
  const prefix = local.slice(0, 1);
  return `${prefix}***@${domain}`;
}

export function maskClientPhone(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 4) return '***-****';
  return `(***) ***-${digits.slice(-4)}`;
}

function normalizeStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((x) => String(x || '').trim()).filter(Boolean))
    ).slice(0, 20);
  }
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
      )
    ).slice(0, 20);
  }
  return [];
}

function toClientView(
  profile: AdminClientProfile,
  contact: AdminClientContactPii | null | undefined,
  canReadClientPii: boolean
): AdminClientView {
  if (!canReadClientPii || !contact) {
    return {
      ...profile,
      piiMasked: true,
    };
  }
  return {
    ...profile,
    piiMasked: false,
    contact: {
      fullName: contact.fullName,
      email: contact.email,
      phone: contact.phone,
    },
  };
}

async function loadClientById(clientId: string): Promise<{
  profile: AdminClientProfile;
  contact: AdminClientContactPii | null;
} | null> {
  const env = getAppEnv();
  if (isFirebaseConfigured() && db) {
    const ref = db.collection('clients').doc(clientId);
    const [snap, piiSnap] = await Promise.all([
      ref.get(),
      ref.collection('privatePii').doc('contact').get(),
    ]);
    if (!snap.exists) return null;
    const profile = snap.data() as AdminClientProfile;
    if (profile.env !== env) return null;
    const contact = piiSnap.exists ? (piiSnap.data() as AdminClientContactPii) : null;
    return { profile, contact };
  }

  const store = readLocalCrmStore();
  const profile = store.clients.find((c) => c.id === clientId && c.env === env);
  if (!profile) return null;
  const contact = store.privatePiiByClientId[clientId] || null;
  return { profile, contact };
}

/**
 * List role- and location-scoped clients with strict server-side PII masking.
 */
export async function handleAdminListClients(params: {
  getHeader: (name: string) => string | undefined;
  locationId?: string | null;
  search?: string | null;
}): Promise<AdminHandlerResult> {
  try {
    const reqLocRaw = (params.locationId || '').trim();
    if (reqLocRaw && reqLocRaw !== 'all' && !isValidBranchId(reqLocRaw)) {
      return { status: 400, body: { error: `유효하지 않은 지점 ID(${reqLocRaw})입니다.` } };
    }
    const requestedLocation = reqLocRaw && reqLocRaw !== 'all' ? (reqLocRaw as BranchId) : null;

    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'clients',
      requiredLocationId: requestedLocation,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || '인증에 실패했습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const ctx = auth.context;
    const env = getAppEnv();
    const search = (params.search || '').trim().toLowerCase();

    let profiles: AdminClientProfile[] = [];
    const piiMap = new Map<string, AdminClientContactPii>();

    if (isFirebaseConfigured() && db) {
      // PITFALL-003: Single-field .where('env', '==', env) only + in-memory sort/filter.
      const snap = await db.collection('clients').where('env', '==', env).get();
      profiles = snap.docs
        .map((d) => d.data() as AdminClientProfile)
        .filter((c) => c.env === env);
    } else {
      const store = readLocalCrmStore();
      profiles = store.clients.filter((c) => c.env === env);
      for (const [cid, pii] of Object.entries(store.privatePiiByClientId)) {
        piiMap.set(cid, pii);
      }
    }

    const scopedProfiles = profiles.filter((client) => {
      const homeScoped = assertLocationScope(ctx, client.homeLocationId, client.franchiseId);
      const anyVisitedScoped = (client.visitedLocationIds || []).some((locId) =>
        assertLocationScope(ctx, locId, client.franchiseId)
      );
      if (!homeScoped && !anyVisitedScoped) return false;
      if (requestedLocation) {
        return (
          client.homeLocationId === requestedLocation ||
          (client.visitedLocationIds || []).includes(requestedLocation)
        );
      }
      return true;
    });

    if (isFirebaseConfigured() && db && ctx.canReadClientPii && scopedProfiles.length > 0) {
      const piiSnaps = await Promise.all(
        scopedProfiles.map((c) =>
          db!.collection('clients').doc(c.id).collection('privatePii').doc('contact').get()
        )
      );
      scopedProfiles.forEach((c, idx) => {
        const piiDoc = piiSnaps[idx];
        if (piiDoc?.exists) {
          piiMap.set(c.id, piiDoc.data() as AdminClientContactPii);
        }
      });
    }

    const views: AdminClientView[] = scopedProfiles
      .map((client) => {
        const contact = ctx.canReadClientPii ? piiMap.get(client.id) : undefined;
        return toClientView(client, contact, ctx.canReadClientPii);
      })
      .filter((view) => {
        if (!search) return true;
        // Strictly prevent searching raw PII when caller does not have canReadClientPii
        const searchableParts = [
          view.id,
          view.maskedLabel,
          view.scalpSummary,
          ...(view.allergies || []),
        ];
        if (ctx.canReadClientPii && view.contact) {
          searchableParts.push(view.contact.fullName, view.contact.email, view.contact.phone);
        }
        return searchableParts.some((part) => String(part || '').toLowerCase().includes(search));
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return {
      status: 200,
      body: {
        clients: views,
        piiMasked: !ctx.canReadClientPii,
        totalCount: views.length,
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, '고객 목록 조회 중 오류가 발생했습니다.') },
    };
  }
}

/**
 * Create a new client profile storing contact PII isolated in privatePii/contact.
 */
export async function handleAdminCreateClient(params: {
  getHeader: (name: string) => string | undefined;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const rawLoc = params.body.homeLocationId;
    const requestedLoc = isValidBranchId(rawLoc) ? rawLoc : null;
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'clients',
      requiredLocationId: requestedLoc,
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || '권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const ctx = auth.context;
    const resolvedLocation: BranchId =
      requestedLoc || ctx.assignedLocationId || 'manhattan';
    if (!assertLocationScope(ctx, resolvedLocation, ctx.franchiseId)) {
      return {
        status: 403,
        body: {
          error: `'${resolvedLocation}' 지점에 고객을 등록할 권한이 없습니다.`,
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    const fullName = typeof params.body.fullName === 'string' ? params.body.fullName.trim() : '';
    if (!fullName || fullName.length > 100) {
      return {
        status: 400,
        body: { error: '고객 성함(1~100자)을 입력해 주세요.' },
      };
    }

    const rawEmail = typeof params.body.email === 'string' ? params.body.email.trim().toLowerCase() : '';
    if (rawEmail && !isValidEmail(rawEmail)) {
      return {
        status: 400,
        body: { error: '올바른 이메일 주소 형식을 입력해 주세요.' },
      };
    }

    const rawPhone = typeof params.body.phone === 'string' ? params.body.phone.trim() : '';
    const normalizedPhone = rawPhone ? normalizeUsPhone(rawPhone) || rawPhone : '';
    if (rawPhone && rawPhone.replace(/\D/g, '').length < 7) {
      return {
        status: 400,
        body: { error: '유효한 연락처(최소 7자리 이상 숫자)를 입력해 주세요.' },
      };
    }

    const rawPackageCredits =
      params.body.packageCredits !== undefined ? Number(params.body.packageCredits) : 0;
    if (!Number.isInteger(rawPackageCredits) || rawPackageCredits < 0 || rawPackageCredits > 500) {
      return {
        status: 400,
        body: { error: '패키지 크레딧은 0~500 범위의 정수여야 합니다.' },
      };
    }

    const allergies = normalizeStringArray(params.body.allergies);
    const scalpSummary =
      typeof params.body.scalpSummary === 'string' ? params.body.scalpSummary.trim().slice(0, 500) : '';
    const notes = typeof params.body.notes === 'string' ? params.body.notes.trim().slice(0, 1000) : undefined;

    const nowIso = new Date().toISOString();
    const env = getAppEnv();
    const clientId = `cli_${crypto.randomUUID()}`;

    const profile: AdminClientProfile = {
      id: clientId,
      env,
      franchiseId: ctx.franchiseId || DEFAULT_FRANCHISE_ID,
      homeLocationId: resolvedLocation,
      visitedLocationIds: [resolvedLocation],
      maskedLabel: maskName(fullName),
      maskedEmail: maskClientEmail(rawEmail),
      maskedPhone: maskClientPhone(normalizedPhone),
      allergies,
      scalpSummary,
      ...(notes ? { notes } : {}),
      noShowCount: 0,
      onlineBookingBlocked: false,
      packageCredits: rawPackageCredits,
      totalVisits: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const contact: AdminClientContactPii = {
      fullName,
      email: rawEmail,
      phone: normalizedPhone,
      updatedAt: nowIso,
    };

    if (isFirebaseConfigured() && db) {
      const ref = db.collection('clients').doc(clientId);
      await Promise.all([
        ref.set(profile),
        ref.collection('privatePii').doc('contact').set(contact),
      ]);
    } else {
      const store = readLocalCrmStore();
      store.clients.push(profile);
      store.privatePiiByClientId[clientId] = contact;
      writeLocalCrmStore(store);
    }

    return {
      status: 201,
      body: {
        ok: true,
        client: toClientView(profile, contact, ctx.canReadClientPii),
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, '고객 등록 중 오류가 발생했습니다.') },
    };
  }
}

/**
 * Retrieve a single client's profile (masked or unmasked per RBAC) + scalp SOAP charts.
 */
export async function handleAdminGetClientDetail(params: {
  getHeader: (name: string) => string | undefined;
  clientId: string;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'clients',
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || '인증에 실패했습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const clientId = (params.clientId || '').trim();
    if (!clientId) {
      return { status: 400, body: { error: '고객 ID가 필요합니다.' } };
    }

    const loaded = await loadClientById(clientId);
    if (!loaded) {
      return { status: 404, body: { error: '고객 프로필을 찾을 수 없습니다.' } };
    }

    const ctx = auth.context;
    if (!assertLocationScope(ctx, loaded.profile.homeLocationId, loaded.profile.franchiseId)) {
      return {
        status: 403,
        body: {
          error: '타 지점 소속 고객 정보에 접근할 수 없습니다.',
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    const env = getAppEnv();
    let charts: ScalpChartRecord[] = [];
    if (isFirebaseConfigured() && db) {
      const snap = await db
        .collection('clients')
        .doc(clientId)
        .collection('scalpCharts')
        .where('env', '==', env)
        .get();
      charts = snap.docs
        .map((d) => d.data() as ScalpChartRecord)
        .filter((ch) => ch.env === env);
    } else {
      const store = readLocalCrmStore();
      charts = (store.chartsByClientId[clientId] || []).filter((ch) => ch.env === env);
    }
    charts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      status: 200,
      body: {
        client: toClientView(
          loaded.profile,
          ctx.canReadClientPii ? loaded.contact : null,
          ctx.canReadClientPii
        ),
        charts,
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, '고객 상세 조회 중 오류가 발생했습니다.') },
    };
  }
}

/**
 * Update client clinical attributes (allergies, no-show, block, credits) and contact PII (if permitted).
 */
export async function handleAdminUpdateClient(params: {
  getHeader: (name: string) => string | undefined;
  clientId: string;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'clients',
      requireWriteAccess: true,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || '고객 정보 수정 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const clientId = (params.clientId || '').trim();
    if (!clientId) {
      return { status: 400, body: { error: '고객 ID가 필요합니다.' } };
    }

    const loaded = await loadClientById(clientId);
    if (!loaded) {
      return { status: 404, body: { error: '고객 프로필을 찾을 수 없습니다.' } };
    }

    const ctx = auth.context;
    if (!assertLocationScope(ctx, loaded.profile.homeLocationId, loaded.profile.franchiseId)) {
      return {
        status: 403,
        body: {
          error: '타 지점 고객 정보를 수정할 권한이 없습니다.',
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    const nextProfile: AdminClientProfile = { ...loaded.profile };
    const nextContact: AdminClientContactPii = loaded.contact
      ? { ...loaded.contact }
      : { fullName: loaded.profile.maskedLabel, email: '', phone: '', updatedAt: loaded.profile.updatedAt };

    if (params.body.allergies !== undefined) {
      nextProfile.allergies = normalizeStringArray(params.body.allergies);
    }
    if (typeof params.body.scalpSummary === 'string') {
      nextProfile.scalpSummary = params.body.scalpSummary.trim().slice(0, 500);
    }
    if (typeof params.body.notes === 'string') {
      nextProfile.notes = params.body.notes.trim().slice(0, 1000);
    }
    if (params.body.noShowCount !== undefined) {
      const noShowCount = Number(params.body.noShowCount);
      if (!Number.isInteger(noShowCount) || noShowCount < 0 || noShowCount > 100) {
        return { status: 400, body: { error: '노쇼 횟수는 0~100 사이의 정수여야 합니다.' } };
      }
      nextProfile.noShowCount = noShowCount;
    }
    if (typeof params.body.onlineBookingBlocked === 'boolean') {
      nextProfile.onlineBookingBlocked = params.body.onlineBookingBlocked;
    }
    if (params.body.packageCredits !== undefined) {
      const credits = Number(params.body.packageCredits);
      if (!Number.isInteger(credits) || credits < 0 || credits > 500) {
        return { status: 400, body: { error: '패키지 크레딧은 0~500 사이의 정수여야 합니다.' } };
      }
      nextProfile.packageCredits = credits;
    }

    const wantsPiiUpdate =
      params.body.fullName !== undefined ||
      params.body.email !== undefined ||
      params.body.phone !== undefined;
    if (wantsPiiUpdate && !ctx.canReadClientPii) {
      return {
        status: 403,
        body: {
          error: '연락처 PII 수정 권한(canReadClientPii)이 없는 계정입니다.',
          code: 'FORBIDDEN_PII_WRITE',
        },
      };
    }

    const nowIso = new Date().toISOString();
    let contactChanged = false;
    if (wantsPiiUpdate) {
      if (typeof params.body.fullName === 'string') {
        const fn = params.body.fullName.trim();
        if (!fn) return { status: 400, body: { error: '고객 성함은 비워둘 수 없습니다.' } };
        nextContact.fullName = fn;
        nextProfile.maskedLabel = maskName(fn);
        contactChanged = true;
      }
      if (typeof params.body.email === 'string') {
        const em = params.body.email.trim().toLowerCase();
        if (em && !isValidEmail(em)) {
          return { status: 400, body: { error: '올바른 이메일 형식이 아닙니다.' } };
        }
        nextContact.email = em;
        nextProfile.maskedEmail = maskClientEmail(em);
        contactChanged = true;
      }
      if (typeof params.body.phone === 'string') {
        const ph = params.body.phone.trim();
        if (ph && ph.replace(/\D/g, '').length < 7) {
          return { status: 400, body: { error: '유효한 휴대폰 번호를 입력해 주세요.' } };
        }
        nextContact.phone = ph ? normalizeUsPhone(ph) || ph : '';
        nextProfile.maskedPhone = maskClientPhone(nextContact.phone);
        contactChanged = true;
      }
      if (contactChanged) {
        nextContact.updatedAt = nowIso;
      }
    }

    nextProfile.updatedAt = nowIso;

    if (isFirebaseConfigured() && db) {
      const ref = db.collection('clients').doc(clientId);
      const writes: Promise<unknown>[] = [ref.set(nextProfile)];
      if (contactChanged) {
        writes.push(ref.collection('privatePii').doc('contact').set(nextContact));
      }
      await Promise.all(writes);
    } else {
      const store = readLocalCrmStore();
      store.clients = store.clients.map((c) => (c.id === clientId ? nextProfile : c));
      if (contactChanged) {
        store.privatePiiByClientId[clientId] = nextContact;
      }
      writeLocalCrmStore(store);
    }

    return {
      status: 200,
      body: {
        ok: true,
        client: toClientView(
          nextProfile,
          ctx.canReadClientPii ? nextContact : null,
          ctx.canReadClientPii
        ),
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, '고객 정보 업데이트 중 오류가 발생했습니다.') },
    };
  }
}

/**
 * Append a Scalp SOAP Chart entry to a client (permitted for TECHNICIAN as well as managers/desk).
 */
export async function handleAdminCreateScalpChart(params: {
  getHeader: (name: string) => string | undefined;
  clientId: string;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await verifyStaffPinHeadersWithRbac({
      getHeader: params.getHeader,
      requiredTab: 'clients',
      requireWriteAccess: false,
    });
    if (!auth.authorized || !auth.context) {
      return {
        status: auth.status || 401,
        retryAfterSec: auth.retryAfterSec,
        body: {
          error: auth.error || '두피 차트 작성 권한이 없습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
      };
    }

    const clientId = (params.clientId || '').trim();
    if (!clientId) {
      return { status: 400, body: { error: '고객 ID가 필요합니다.' } };
    }

    const loaded = await loadClientById(clientId);
    if (!loaded) {
      return { status: 404, body: { error: '고객 프로필을 찾을 수 없습니다.' } };
    }

    const ctx = auth.context;
    const rawLoc = params.body.locationId;
    const chartLocation: BranchId = isValidBranchId(rawLoc)
      ? rawLoc
      : loaded.profile.homeLocationId;

    if (
      !assertLocationScope(ctx, loaded.profile.homeLocationId, loaded.profile.franchiseId) ||
      !assertLocationScope(ctx, chartLocation, loaded.profile.franchiseId)
    ) {
      return {
        status: 403,
        body: {
          error: '타 지점 고객의 두피 차트를 작성할 수 없습니다.',
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    const subjective =
      typeof params.body.subjective === 'string' ? params.body.subjective.trim().slice(0, 1000) : '';
    const objective =
      typeof params.body.objective === 'string' ? params.body.objective.trim().slice(0, 1000) : '';
    const assessment =
      typeof params.body.assessment === 'string' ? params.body.assessment.trim().slice(0, 1000) : '';
    const plan =
      typeof params.body.plan === 'string' ? params.body.plan.trim().slice(0, 1000) : '';

    if (!subjective && !objective && !assessment && !plan) {
      return {
        status: 400,
        body: { error: 'SOAP 차트 항목(S/O/A/P) 중 최소 1개 이상 입력해 주세요.' },
      };
    }

    const rawScalpType = typeof params.body.scalpType === 'string' ? params.body.scalpType.trim() : '';
    if (rawScalpType && !VALID_SCALP_TYPES.has(rawScalpType)) {
      return { status: 400, body: { error: `유효하지 않은 두피 타입(${rawScalpType})입니다.` } };
    }

    let rednessLevel: 0 | 1 | 2 | 3 | undefined;
    if (params.body.rednessLevel !== undefined && params.body.rednessLevel !== null) {
      const rl = Number(params.body.rednessLevel);
      if (!Number.isInteger(rl) || rl < 0 || rl > 3) {
        return { status: 400, body: { error: '발적 지수(rednessLevel)는 0~3 사이의 정수여야 합니다.' } };
      }
      rednessLevel = rl as 0 | 1 | 2 | 3;
    }

    const productRecommendations = normalizeStringArray(params.body.productRecommendations);
    const bookingId =
      typeof params.body.bookingId === 'string' && params.body.bookingId.trim()
        ? params.body.bookingId.trim()
        : undefined;

    const nowIso = new Date().toISOString();
    const env = getAppEnv();
    const chart: ScalpChartRecord = {
      id: `chart_${crypto.randomUUID()}`,
      env,
      clientId,
      locationId: chartLocation,
      ...(bookingId ? { bookingId } : {}),
      technicianStaffId: ctx.staffProfile?.id || ctx.uid,
      technicianName: ctx.displayName,
      subjective,
      objective,
      assessment,
      plan,
      ...(rawScalpType ? { scalpType: rawScalpType as ScalpType } : {}),
      ...(rednessLevel !== undefined ? { rednessLevel } : {}),
      ...(productRecommendations.length > 0 ? { productRecommendations } : {}),
      createdAt: nowIso,
    };

    const nextVisited = Array.from(
      new Set([...(loaded.profile.visitedLocationIds || []), chartLocation])
    );
    const updatedProfile: AdminClientProfile = {
      ...loaded.profile,
      visitedLocationIds: nextVisited,
      totalVisits: loaded.profile.totalVisits + 1,
      lastVisitAt: nowIso,
      updatedAt: nowIso,
    };

    if (isFirebaseConfigured() && db) {
      const ref = db.collection('clients').doc(clientId);
      await Promise.all([
        ref.collection('scalpCharts').doc(chart.id).set(chart),
        ref.set(updatedProfile),
      ]);
    } else {
      const store = readLocalCrmStore();
      const existingCharts = store.chartsByClientId[clientId] || [];
      store.chartsByClientId[clientId] = [chart, ...existingCharts];
      store.clients = store.clients.map((c) => (c.id === clientId ? updatedProfile : c));
      writeLocalCrmStore(store);
    }

    return {
      status: 201,
      body: {
        ok: true,
        chart,
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, '두피 차트 저장 중 오류가 발생했습니다.') },
    };
  }
}
