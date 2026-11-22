import { NextRequest } from 'next/server';
import crypto from 'crypto';
import {
  ALLOWED_ADMIN_EMAILS,
  getAllowedAdminEmails,
  isAllowedAdminEmail,
} from './booking-config';

export { ALLOWED_ADMIN_EMAILS, getAllowedAdminEmails, isAllowedAdminEmail };

const PIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_PIN_FAILURES = 5;

interface PinAttemptState {
  count: number;
  resetAt: number;
}

const failedPinAttemptsByIp = new Map<string, PinAttemptState>();

export function extractClientIp(
  getHeader: (name: string) => string | undefined
): string {
  const fwd = getHeader('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = getHeader('x-real-ip')?.trim();
  return realIp || 'local';
}

export function resetPinRateLimitForTests(ip?: string): void {
  if (ip) {
    failedPinAttemptsByIp.delete(ip);
  } else {
    failedPinAttemptsByIp.clear();
  }
}

export interface StaffAuthResult {
  authorized: boolean;
  status?: 401 | 429;
  retryAfterSec?: number;
  error?: string;
}

/**
 * Shared timing-safe Staff PIN verifier with per-IP brute-force rate limit
 * (blocks after 5 failed attempts within 5 minutes with HTTP 429 + Retry-After).
 */
export function verifyStaffPinHeaders(params: {
  getHeader: (name: string) => string | undefined;
}): StaffAuthResult {
  const configuredPin = process.env.STAFF_PORTAL_PIN;
  if (!configuredPin || configuredPin.trim().length < 4) {
    return {
      authorized: false,
      status: 401,
      error: '서버에 직원용 보안 PIN(STAFF_PORTAL_PIN)이 설정되어 있지 않습니다.',
    };
  }

  const clientIp = extractClientIp(params.getHeader);
  const now = Date.now();
  const entry = failedPinAttemptsByIp.get(clientIp);
  if (entry && now < entry.resetAt && entry.count >= MAX_PIN_FAILURES) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return {
      authorized: false,
      status: 429,
      retryAfterSec,
      error: `PIN 입력 시도가 너무 많습니다. ${retryAfterSec}초 후 다시 시도해 주세요.`,
    };
  }
  if (entry && now >= entry.resetAt) {
    failedPinAttemptsByIp.delete(clientIp);
  }

  const adminEmail = params.getHeader('x-admin-email');
  if (adminEmail && !isAllowedAdminEmail(adminEmail)) {
    return {
      authorized: false,
      status: 401,
      error:
        '관리자 접근 권한이 없는 이메일 계정입니다. 허용된 계정(kheadspawellness@gmail.com)만 접속할 수 있습니다.',
    };
  }

  const xStaffPin = params.getHeader('x-staff-pin') || '';
  const authHeader = params.getHeader('authorization') || '';
  const headerPin = xStaffPin || authHeader.replace(/^Bearer\s+/i, '') || '';

  if (!headerPin) {
    return {
      authorized: false,
      status: 401,
      error: '직원 인증 PIN이 필요합니다. 매장 관리자 인증 후 다시 시도해 주세요.',
    };
  }

  const expectedBuf = Buffer.from(configuredPin.trim(), 'utf-8');
  const providedBuf = Buffer.from(headerPin.trim(), 'utf-8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    const current = failedPinAttemptsByIp.get(clientIp);
    if (!current || now >= current.resetAt) {
      failedPinAttemptsByIp.set(clientIp, {
        count: 1,
        resetAt: now + PIN_WINDOW_MS,
      });
    } else {
      current.count += 1;
    }
    return {
      authorized: false,
      status: 401,
      error: '직원 인증 PIN 번호가 올바르지 않습니다.',
    };
  }

  failedPinAttemptsByIp.delete(clientIp);
  return { authorized: true };
}

/**
 * 매장 직원(Staff) 인증 검증 모듈
 * - 요청 헤더 `x-staff-pin` 또는 `Authorization: Bearer <PIN>`을 `STAFF_PORTAL_PIN`과 타이밍 안전 비교로 검증하고,
 *   IP당 5회 초과 실패 시 429 레이트 리밋을 반환합니다.
 */
export function verifyStaffAuth(req: NextRequest): StaffAuthResult {
  return verifyStaffPinHeaders({
    getHeader: (name) => req.headers.get(name) ?? undefined,
  });
}
