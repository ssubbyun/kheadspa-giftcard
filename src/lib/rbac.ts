import crypto from 'crypto';
import { getApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  extractClientIp,
  getAllowedAdminEmails,
  isAllowedAdminEmail,
  verifyStaffPinHeaders,
} from '@/lib/auth';
import { getAppEnv, getErrorMessage } from '@/lib/barcode';
import { BRANCHES } from '@/lib/booking-catalog';
import { isInternalBookingEnabled } from '@/lib/booking-config';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import type {
  AdminAuthContext,
  AdminBootstrapPayload,
  AdminLocationSummary,
  AdminStaffProfile,
  AdminStaffSafe,
  AdminTabId,
  GlobalRole,
  LocationRole,
} from '@/types/admin';
import type { BranchId } from '@/types/booking';

const DEFAULT_ORG_FRANCHISE_ID = 'kheadspa-corp';
const PIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_PIN_FAILURES = 5;
const VALID_BRANCH_IDS: ReadonlySet<string> = new Set([
  'manhattan',
  'fort-lee',
  'norwood',
]);
const ALL_ADMIN_TABS: ReadonlySet<string> = new Set([
  'calendar',
  'gift-cards',
  'sales',
  'clients',
  'franchise',
  'hq',
]);

interface RateLimitState {
  count: number;
  resetAt: number;
}

const adminFailedPinAttemptsByIp = new Map<string, RateLimitState>();
const adminPinSwitchFailuresByIp = new Map<string, RateLimitState>();
let localStaffProfilesOverride: AdminStaffProfile[] | null = null;

/**
 * Hash a staff counter PIN using Node scrypt for safe at-rest storage.
 */
export function hashStaffPin(pin: string, salt?: string): string {
  const cleanPin = (pin || '').trim();
  if (cleanPin.length < 4) {
    throw new Error('Staff PIN must be at least 4 characters.');
  }
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(cleanPin, actualSalt, 32).toString('hex');
  return `scrypt$${actualSalt}$${derived}`;
}

/**
 * Timing-safe verification of a plaintext PIN against a stored scrypt hash.
 */
export function verifyStaffPinHash(pin: string, storedHash?: string | null): boolean {
  if (!pin || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(pin.trim(), salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Remove sensitive credential fields before returning staff records to clients.
 */
export function sanitizeStaffProfile(profile: AdminStaffProfile): AdminStaffSafe {
  const { pinHash: _ignoredPinHash, ...safe } = profile;
  void _ignoredPinHash;
  return safe;
}

/**
 * Resolve allowed admin console tabs from the caller's global and location roles.
 */
export function computeAllowedTabsForRole(
  globalRole: GlobalRole,
  locationRole?: LocationRole
): AdminTabId[] {
  if (globalRole === 'HQ_ADMIN') {
    return ['calendar', 'gift-cards', 'sales', 'clients', 'franchise', 'hq'];
  }
  if (globalRole === 'FRANCHISE_OWNER') {
    return ['calendar', 'gift-cards', 'sales', 'clients', 'franchise'];
  }
  if (locationRole === 'TECHNICIAN') {
    return ['clients', 'calendar'];
  }
  return ['calendar', 'gift-cards', 'sales', 'clients'];
}

/**
 * Determine whether the role is permitted to view unmasked client PII.
 */
export function computeCanReadClientPii(
  globalRole: GlobalRole,
  locationRole?: LocationRole,
  explicitFlag?: boolean
): boolean {
  if (globalRole === 'FRANCHISE_OWNER') return true;
  if (
    globalRole === 'STAFF' &&
    (locationRole === 'BRANCH_MANAGER' || locationRole === 'FRONT_DESK')
  ) {
    return explicitFlag ?? true;
  }
  return false;
}

export function assertAdminTabAccess(
  ctx: AdminAuthContext,
  tab: AdminTabId
): boolean {
  return ctx.allowedTabs.includes(tab);
}

export function assertLocationScope(
  ctx: AdminAuthContext,
  locationId: BranchId,
  locationFranchiseId: string = DEFAULT_ORG_FRANCHISE_ID
): boolean {
  if (ctx.globalRole === 'HQ_ADMIN') return true;
  if (
    ctx.globalRole === 'FRANCHISE_OWNER' &&
    ctx.ownedFranchiseIds.includes(locationFranchiseId)
  ) {
    return true;
  }
  return ctx.assignedLocationId === locationId;
}

export function assertFranchiseScope(
  ctx: AdminAuthContext,
  franchiseId: string
): boolean {
  if (ctx.globalRole === 'HQ_ADMIN') return true;
  return (
    ctx.globalRole === 'FRANCHISE_OWNER' &&
    ctx.ownedFranchiseIds.includes(franchiseId)
  );
}

function buildDefaultManagerProfile(): AdminStaffProfile {
  const email = getAllowedAdminEmails()[0] || 'kheadspawellness@gmail.com';
  return {
    id: 'hq-primary-manager',
    email,
    displayName: 'Authorized Manager',
    globalRole: 'HQ_ADMIN',
    locationRole: 'BRANCH_MANAGER',
    franchiseId: DEFAULT_ORG_FRANCHISE_ID,
    ownedFranchiseIds: [DEFAULT_ORG_FRANCHISE_ID],
    canReadClientPii: false,
    maxDiscountPct: 100,
    isActive: true,
  };
}

function buildAllAdminLocations(): AdminLocationSummary[] {
  const ids: BranchId[] = ['manhattan', 'fort-lee', 'norwood'];
  return ids.map((id) => {
    const branch = BRANCHES[id];
    return {
      id,
      nameEn: branch.nameEn,
      nameKo: branch.nameKo,
      franchiseId: DEFAULT_ORG_FRANCHISE_ID,
      state: id === 'manhattan' ? 'NY' : 'NJ',
      address: branch.address,
      roomCount: branch.roomCount,
    };
  });
}

function buildAuthContextFromProfile(
  profile: AdminStaffProfile,
  authSource: AdminAuthContext['authSource'],
  uidOverride?: string
): AdminAuthContext {
  const safe = sanitizeStaffProfile(profile);
  const canReadClientPii = computeCanReadClientPii(
    profile.globalRole,
    profile.locationRole,
    profile.canReadClientPii
  );
  const allowedTabs = computeAllowedTabsForRole(
    profile.globalRole,
    profile.locationRole
  );
  return {
    authSource,
    uid: uidOverride || profile.uid || profile.id,
    email: profile.email,
    displayName: profile.displayName,
    globalRole: profile.globalRole,
    locationRole: profile.locationRole,
    franchiseId: profile.franchiseId || DEFAULT_ORG_FRANCHISE_ID,
    ownedFranchiseIds: Array.isArray(profile.ownedFranchiseIds)
      ? profile.ownedFranchiseIds
      : [],
    assignedLocationId: profile.assignedLocationId,
    canReadClientPii,
    allowedTabs,
    staffProfile: {
      ...safe,
      canReadClientPii,
    },
  };
}

async function listActiveStaffProfiles(): Promise<AdminStaffProfile[]> {
  if (isFirebaseConfigured() && db) {
    // PITFALL-003: Single-field equality filter only; zero composite index dependency.
    const snap = await db
      .collection('staff_memberships')
      .where('isActive', '==', true)
      .get();
    const list = snap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<AdminStaffProfile, 'id'>),
    }));
    if (list.length > 0) {
      return list;
    }
    return [buildDefaultManagerProfile()];
  }

  if (localStaffProfilesOverride) {
    return localStaffProfilesOverride.filter((p) => p.isActive);
  }
  return [buildDefaultManagerProfile()];
}

export function setLocalStaffProfilesForTests(profiles: AdminStaffProfile[]): void {
  localStaffProfilesOverride = profiles.map((p) => ({ ...p }));
}

export function resetLocalStaffProfilesForTests(): void {
  localStaffProfilesOverride = null;
}

export function resetAdminPinRateLimitForTests(ip?: string): void {
  if (ip) {
    adminFailedPinAttemptsByIp.delete(ip);
    adminPinSwitchFailuresByIp.delete(ip);
  } else {
    adminFailedPinAttemptsByIp.clear();
    adminPinSwitchFailuresByIp.clear();
  }
}

function checkRateLimit(
  bucket: Map<string, RateLimitState>,
  clientIp: string
): {
  blocked: boolean;
  retryAfterSec?: number;
} {
  const now = Date.now();
  const entry = bucket.get(clientIp);
  if (entry && now < entry.resetAt && entry.count >= MAX_PIN_FAILURES) {
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  if (entry && now >= entry.resetAt) {
    bucket.delete(clientIp);
  }
  return { blocked: false };
}

function recordPinFailure(
  bucket: Map<string, RateLimitState>,
  clientIp: string
): void {
  const now = Date.now();
  const cur = bucket.get(clientIp);
  if (!cur || now >= cur.resetAt) {
    bucket.set(clientIp, {
      count: 1,
      resetAt: now + PIN_WINDOW_MS,
    });
  } else {
    cur.count += 1;
  }
}

function clearPinFailures(
  bucket: Map<string, RateLimitState>,
  clientIp: string
): void {
  bucket.delete(clientIp);
}

function looksLikeJwt(token: string): boolean {
  const parts = token.split('.');
  return parts.length === 3 && parts.every((part) => part.length >= 8);
}

function timingSafeEqualsText(a: string, b: string): boolean {
  const aBuf = Buffer.from(a.trim(), 'utf-8');
  const bBuf = Buffer.from(b.trim(), 'utf-8');
  return aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
}

export type ResolveAdminAuthResult =
  | { ok: true; context: AdminAuthContext }
  | { ok: false; status: 401 | 403 | 429; error: string; retryAfterSec?: number };

/**
 * Resolve caller RBAC context from Firebase ID token or Staff PIN headers.
 */
export async function resolveAdminAuthContext(params: {
  getHeader: (name: string) => string | undefined;
}): Promise<ResolveAdminAuthResult> {
  const clientIp = extractClientIp(params.getHeader);
  const limit = checkRateLimit(adminFailedPinAttemptsByIp, clientIp);
  if (limit.blocked) {
    return {
      ok: false,
      status: 429,
      retryAfterSec: limit.retryAfterSec,
      error: `PIN 입력 시도가 너무 많습니다. ${limit.retryAfterSec}초 후 다시 시도해 주세요.`,
    };
  }

  const authHeader = (params.getHeader('authorization') || '').trim();
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const xStaffPin = (params.getHeader('x-staff-pin') || '').trim();
  const rawHeaderEmail = (params.getHeader('x-admin-email') || '')
    .trim()
    .toLowerCase();

  const profiles = await listActiveStaffProfiles();

  // 1. Firebase ID Token path (Google Sign-In in /admin)
  if (!xStaffPin && bearerToken && looksLikeJwt(bearerToken)) {
    if (!isFirebaseConfigured() || getApps().length === 0) {
      return {
        ok: false,
        status: 401,
        error: '현재 환경에서는 Firebase ID 토큰 검증을 사용할 수 없습니다.',
      };
    }

    try {
      const decoded = await getAuth(getApp()).verifyIdToken(bearerToken);
      const tokenEmail = (decoded.email || '').trim().toLowerCase();
      const matched = profiles.find(
        (p) =>
          (p.uid && p.uid === decoded.uid) ||
          (tokenEmail && p.email.trim().toLowerCase() === tokenEmail)
      );
      if (matched) {
        clearPinFailures(adminFailedPinAttemptsByIp, clientIp);
        return {
          ok: true,
          context: buildAuthContextFromProfile(
            matched,
            'firebase_id_token',
            decoded.uid
          ),
        };
      }
      if (tokenEmail && isAllowedAdminEmail(tokenEmail)) {
        clearPinFailures(adminFailedPinAttemptsByIp, clientIp);
        const manager: AdminStaffProfile = {
          ...buildDefaultManagerProfile(),
          uid: decoded.uid,
          email: tokenEmail,
          displayName:
            typeof decoded.name === 'string' && decoded.name.trim()
              ? decoded.name.trim()
              : 'Authorized Manager',
        };
        return {
          ok: true,
          context: buildAuthContextFromProfile(
            manager,
            'firebase_id_token',
            decoded.uid
          ),
        };
      }
      return {
        ok: false,
        status: 403,
        error: `관리자 또는 등록된 직원 권한이 없는 계정(${tokenEmail || decoded.uid})입니다.`,
      };
    } catch {
      return {
        ok: false,
        status: 401,
        error: '유효하지 않거나 만료된 Google 로그인 토큰입니다.',
      };
    }
  }

  // 2. Staff PIN path (individual member PIN first, then legacy STAFF_PORTAL_PIN)
  const providedPin = xStaffPin || bearerToken;
  if (!providedPin) {
    return {
      ok: false,
      status: 401,
      error: '직원 인증 PIN 또는 관리자 로그인이 필요합니다.',
    };
  }

  const candidateByEmail = rawHeaderEmail
    ? profiles.find((p) => p.email.trim().toLowerCase() === rawHeaderEmail)
    : undefined;

  if (candidateByEmail && candidateByEmail.pinHash) {
    if (verifyStaffPinHash(providedPin, candidateByEmail.pinHash)) {
      clearPinFailures(adminFailedPinAttemptsByIp, clientIp);
      return {
        ok: true,
        context: buildAuthContextFromProfile(
          candidateByEmail,
          'staff_member_pin'
        ),
      };
    }
  }

  if (!rawHeaderEmail) {
    const matchedByPin = profiles.find(
      (p) => p.pinHash && verifyStaffPinHash(providedPin, p.pinHash)
    );
    if (matchedByPin) {
      clearPinFailures(adminFailedPinAttemptsByIp, clientIp);
      return {
        ok: true,
        context: buildAuthContextFromProfile(matchedByPin, 'staff_member_pin'),
      };
    }
  }

  // Fallback to legacy STAFF_PORTAL_PIN (only if email is absent, allowed admin, or matches an active staff profile)
  const portalPin = (process.env.STAFF_PORTAL_PIN || '').trim();
  if (portalPin.length >= 4 && timingSafeEqualsText(portalPin, providedPin)) {
    if (candidateByEmail) {
      clearPinFailures(adminFailedPinAttemptsByIp, clientIp);
      return {
        ok: true,
        context: buildAuthContextFromProfile(
          candidateByEmail,
          'legacy_staff_pin'
        ),
      };
    }
    if (!rawHeaderEmail || isAllowedAdminEmail(rawHeaderEmail)) {
      clearPinFailures(adminFailedPinAttemptsByIp, clientIp);
      const manager = buildDefaultManagerProfile();
      if (rawHeaderEmail) manager.email = rawHeaderEmail;
      return {
        ok: true,
        context: buildAuthContextFromProfile(manager, 'legacy_staff_pin'),
      };
    }
  }

  // Delegate to shared verifyStaffPinHeaders rate limit state if STAFF_PORTAL_PIN was invalid,
  // and record failure in our admin rate limiter as well.
  if (rawHeaderEmail && !candidateByEmail && !isAllowedAdminEmail(rawHeaderEmail)) {
    return {
      ok: false,
      status: 401,
      error: '등록된 직원 이메일 또는 허용된 관리자 계정이 아닙니다.',
    };
  }

  // Keep legacy pin limiter synchronized when STAFF_PORTAL_PIN exists
  if (portalPin.length >= 4) {
    verifyStaffPinHeaders({ getHeader: params.getHeader });
  }
  recordPinFailure(adminFailedPinAttemptsByIp, clientIp);

  return {
    ok: false,
    status: 401,
    error: '직원 인증 PIN 번호가 올바르지 않습니다.',
  };
}

export interface AdminHandlerResult {
  status: number;
  body: Record<string, unknown>;
  retryAfterSec?: number;
}

/**
 * Handle GET /api/admin/bootstrap: return role-scoped locations, staff directory, and capabilities.
 */
export async function handleAdminBootstrap(params: {
  getHeader: (name: string) => string | undefined;
  requestedTab?: string | null;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await resolveAdminAuthContext({ getHeader: params.getHeader });
    if (!auth.ok) {
      return {
        status: auth.status,
        retryAfterSec: auth.retryAfterSec,
        body: { error: auth.error },
      };
    }

    const ctx = auth.context;
    const requestedTab = (params.requestedTab || '').trim();
    if (requestedTab) {
      if (!ALL_ADMIN_TABS.has(requestedTab)) {
        return {
          status: 400,
          body: { error: `지원하지 않는 관리자 탭(${requestedTab})입니다.` },
        };
      }
      if (!assertAdminTabAccess(ctx, requestedTab as AdminTabId)) {
        return {
          status: 403,
          body: {
            error: `현재 권한(${ctx.globalRole}/${ctx.locationRole})으로는 '${requestedTab}' 메뉴에 접근할 수 없습니다.`,
            code: 'FORBIDDEN_TAB',
          },
        };
      }
    }

    const allLocations = buildAllAdminLocations();
    const scopedLocations = allLocations.filter((loc) =>
      assertLocationScope(ctx, loc.id, loc.franchiseId)
    );

    const allProfiles = await listActiveStaffProfiles();
    const scopedStaffDirectory = allProfiles
      .filter((staff) => {
        if (ctx.globalRole === 'HQ_ADMIN') return true;
        if (ctx.globalRole === 'FRANCHISE_OWNER') {
          return ctx.ownedFranchiseIds.includes(staff.franchiseId);
        }
        if (ctx.locationRole === 'TECHNICIAN') {
          return staff.id === ctx.staffProfile?.id;
        }
        return (
          !staff.assignedLocationId ||
          staff.assignedLocationId === ctx.assignedLocationId
        );
      })
      .map(sanitizeStaffProfile);

    const payload: AdminBootstrapPayload = {
      me: ctx,
      appEnv: getAppEnv(),
      internalBookingEnabled: isInternalBookingEnabled(),
      locations: scopedLocations,
      staffDirectory: scopedStaffDirectory,
      capabilities: {
        canSwitchPin:
          ctx.globalRole === 'HQ_ADMIN' ||
          ctx.globalRole === 'FRANCHISE_OWNER' ||
          ctx.locationRole === 'BRANCH_MANAGER' ||
          ctx.locationRole === 'FRONT_DESK',
        canAccessHq: assertAdminTabAccess(ctx, 'hq'),
        canAccessFranchise: assertAdminTabAccess(ctx, 'franchise'),
        canAccessCalendar: assertAdminTabAccess(ctx, 'calendar'),
        canAccessGiftCards: assertAdminTabAccess(ctx, 'gift-cards'),
        canAccessSales: assertAdminTabAccess(ctx, 'sales'),
        canAccessClients: assertAdminTabAccess(ctx, 'clients'),
        canReadClientPii: ctx.canReadClientPii,
      },
    };

    return {
      status: 200,
      body: payload as unknown as Record<string, unknown>,
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, '관리자 부트스트랩 조회 중 오류가 발생했습니다.') },
    };
  }
}

/**
 * Handle POST /api/admin/pin/verify: verify counter operator PIN for Fast POS switching.
 */
export async function handleAdminPinVerify(params: {
  getHeader: (name: string) => string | undefined;
  body: Record<string, unknown>;
}): Promise<AdminHandlerResult> {
  try {
    const auth = await resolveAdminAuthContext({ getHeader: params.getHeader });
    if (!auth.ok) {
      return {
        status: auth.status,
        retryAfterSec: auth.retryAfterSec,
        body: { error: auth.error },
      };
    }

    const clientIp = extractClientIp(params.getHeader);
    const limit = checkRateLimit(adminPinSwitchFailuresByIp, clientIp);
    if (limit.blocked) {
      return {
        status: 429,
        retryAfterSec: limit.retryAfterSec,
        body: {
          error: `PIN 입력 시도가 너무 많습니다. ${limit.retryAfterSec}초 후 다시 시도해 주세요.`,
        },
      };
    }

    const pin = typeof params.body.pin === 'string' ? params.body.pin.trim() : '';
    const locationIdRaw =
      typeof params.body.locationId === 'string'
        ? params.body.locationId.trim()
        : '';

    if (pin.length < 4) {
      return {
        status: 400,
        body: { error: '4자리 이상의 직원 PIN 번호를 입력해 주세요.' },
      };
    }

    if (locationIdRaw && !VALID_BRANCH_IDS.has(locationIdRaw)) {
      return {
        status: 400,
        body: { error: `유효하지 않은 지점 ID(${locationIdRaw})입니다.` },
      };
    }
    const locationId = locationIdRaw ? (locationIdRaw as BranchId) : undefined;

    const profiles = await listActiveStaffProfiles();
    let matched = profiles.find(
      (p) => p.pinHash && verifyStaffPinHash(pin, p.pinHash)
    );

    if (!matched) {
      const portalPin = (process.env.STAFF_PORTAL_PIN || '').trim();
      if (portalPin.length >= 4 && timingSafeEqualsText(portalPin, pin)) {
        matched = buildDefaultManagerProfile();
      }
    }

    if (!matched) {
      recordPinFailure(adminPinSwitchFailuresByIp, clientIp);
      return {
        status: 401,
        body: { error: '일치하는 직원 PIN 번호를 찾을 수 없습니다.' },
      };
    }

    if (
      locationId &&
      matched.globalRole === 'STAFF' &&
      matched.assignedLocationId &&
      matched.assignedLocationId !== locationId
    ) {
      return {
        status: 403,
        body: {
          error: `해당 직원(${matched.displayName})은 '${matched.assignedLocationId}' 지점 소속으로 '${locationId}' 지점 POS에서 전환할 수 없습니다.`,
          code: 'FORBIDDEN_LOCATION',
        },
      };
    }

    clearPinFailures(adminPinSwitchFailuresByIp, clientIp);
    return {
      status: 200,
      body: {
        verified: true,
        actedByStaff: sanitizeStaffProfile(matched),
        verifiedAtIso: new Date().toISOString(),
      },
    };
  } catch (err: unknown) {
    return {
      status: 500,
      body: { error: getErrorMessage(err, '직원 PIN 전환 검증 중 오류가 발생했습니다.') },
    };
  }
}

export interface UnifiedStaffAuthResult {
  authorized: boolean;
  status?: 401 | 403 | 429;
  code?: string;
  retryAfterSec?: number;
  error?: string;
  context?: AdminAuthContext;
}

/**
 * Unified RBAC authenticator for staff/admin API endpoints supporting
 * individual staff PINs, Firebase ID tokens, and legacy STAFF_PORTAL_PIN.
 */
export async function verifyStaffPinHeadersWithRbac(params: {
  getHeader: (name: string) => string | undefined;
  requiredTab?: AdminTabId;
  requiredLocationId?: BranchId | null;
  requireWriteAccess?: boolean;
}): Promise<UnifiedStaffAuthResult> {
  const auth = await resolveAdminAuthContext({ getHeader: params.getHeader });
  if (!auth.ok) {
    return {
      authorized: false,
      status: auth.status,
      retryAfterSec: auth.retryAfterSec,
      error: auth.error,
    };
  }

  const ctx = auth.context;
  if (params.requiredTab && !assertAdminTabAccess(ctx, params.requiredTab)) {
    return {
      authorized: false,
      status: 403,
      code: 'FORBIDDEN_TAB',
      error: `현재 권한(${ctx.globalRole}/${ctx.locationRole})으로는 '${params.requiredTab}' 기능에 접근할 수 없습니다.`,
    };
  }

  if (
    params.requireWriteAccess &&
    ctx.globalRole === 'STAFF' &&
    ctx.locationRole === 'TECHNICIAN'
  ) {
    return {
      authorized: false,
      status: 403,
      code: 'FORBIDDEN_ROLE',
      error: `시술자(${ctx.locationRole}) 권한으로는 예약 변경 또는 차단 작업을 수행할 수 없습니다.`,
    };
  }

  if (
    params.requiredLocationId &&
    !assertLocationScope(ctx, params.requiredLocationId)
  ) {
    return {
      authorized: false,
      status: 403,
      code: 'FORBIDDEN_LOCATION',
      error: `현재 지점 권한(${ctx.assignedLocationId || 'none'})으로는 '${params.requiredLocationId}' 지점에 접근할 수 없습니다.`,
    };
  }

  return {
    authorized: true,
    context: ctx,
  };
}

/**
 * Request wrapper for Next.js Route Handlers using unified RBAC authentication.
 */
export async function verifyStaffAuthWithRbac(
  req: { headers: { get(name: string): string | null } },
  requiredTab?: AdminTabId,
  options?: {
    requiredLocationId?: BranchId | null;
    requireWriteAccess?: boolean;
  }
): Promise<UnifiedStaffAuthResult> {
  return verifyStaffPinHeadersWithRbac({
    getHeader: (name) => req.headers.get(name) ?? undefined,
    requiredTab,
    requiredLocationId: options?.requiredLocationId,
    requireWriteAccess: options?.requireWriteAccess,
  });
}
