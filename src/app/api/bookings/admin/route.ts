import { NextRequest, NextResponse } from 'next/server';
import {
  verifyStaffPinHeadersWithRbac,
  type UnifiedStaffAuthResult,
} from '@/lib/rbac';
import { handleAdminBookings } from '@/lib/booking-handlers';
import type { BranchId } from '@/types/booking';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

function toBranchIdOrNull(val: unknown): BranchId | null {
  if (val === 'manhattan' || val === 'fort-lee' || val === 'norwood') {
    return val;
  }
  return null;
}

async function authOrFail(
  request: NextRequest,
  options: { requiredLocationId?: BranchId | null; requireWriteAccess: boolean }
): Promise<{ denied: NextResponse } | { auth: UnifiedStaffAuthResult }> {
  const auth = await verifyStaffPinHeadersWithRbac({
    getHeader: (name) => request.headers.get(name) || undefined,
    requiredTab: 'calendar',
    requiredLocationId: options.requiredLocationId,
    requireWriteAccess: options.requireWriteAccess,
  });
  if (!auth.authorized) {
    return {
      denied: NextResponse.json(
        {
          error: auth.error || '직원용 보안 PIN 인증에 실패했습니다.',
          ...(auth.code ? { code: auth.code } : {}),
        },
        {
          status: auth.status || 401,
          headers: {
            ...NO_STORE_HEADERS,
            ...(auth.retryAfterSec ? { 'Retry-After': String(auth.retryAfterSec) } : {}),
          },
        }
      ),
    };
  }
  return { auth };
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const requestedBranch = toBranchIdOrNull(searchParams.get('branchId'));
  const gate = await authOrFail(request, {
    requiredLocationId: requestedBranch,
    requireWriteAccess: false,
  });
  if ('denied' in gate) return gate.denied;

  const ctx = gate.auth.context;
  const scopedBranchId =
    requestedBranch ||
    (ctx?.globalRole === 'STAFF' && ctx.assignedLocationId
      ? ctx.assignedLocationId
      : searchParams.get('branchId'));

  const res = await handleAdminBookings({
    method: 'GET',
    dateKey: searchParams.get('date'),
    startDateKey: searchParams.get('startDate'),
    endDateKey: searchParams.get('endDate'),
    branchId: scopedBranchId,
  });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: NO_STORE_HEADERS,
  });
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const gate = await authOrFail(request, {
    requiredLocationId: toBranchIdOrNull(body.branchId),
    requireWriteAccess: true,
  });
  if ('denied' in gate) return gate.denied;

  const res = await handleAdminBookings({
    method: 'POST',
    body,
    updatedBy:
      gate.auth.context?.email ||
      request.headers.get('x-admin-email') ||
      undefined,
  });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: NO_STORE_HEADERS,
  });
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const gate = await authOrFail(request, {
    requiredLocationId: toBranchIdOrNull(body.branchId),
    requireWriteAccess: true,
  });
  if ('denied' in gate) return gate.denied;

  const res = await handleAdminBookings({ method: 'PATCH', body });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: NO_STORE_HEADERS,
  });
}

export async function DELETE(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const gate = await authOrFail(request, {
    requiredLocationId: toBranchIdOrNull(body.branchId),
    requireWriteAccess: true,
  });
  if ('denied' in gate) return gate.denied;

  const res = await handleAdminBookings({ method: 'DELETE', body });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: NO_STORE_HEADERS,
  });
}
