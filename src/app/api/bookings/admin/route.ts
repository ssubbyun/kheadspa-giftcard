import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffPinHeaders } from '@/lib/auth';
import { handleAdminBookings } from '@/lib/booking-handlers';

function authOrFail(request: NextRequest): NextResponse | null {
  const auth = verifyStaffPinHeaders({
    getHeader: (name) => request.headers.get(name) || undefined,
  });
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || '직원용 보안 PIN 인증에 실패했습니다.' },
      {
        status: auth.status || 401,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          ...(auth.retryAfterSec ? { 'Retry-After': String(auth.retryAfterSec) } : {}),
        },
      }
    );
  }
  return null;
}

export async function GET(request: NextRequest) {
  const denied = authOrFail(request);
  if (denied) return denied;
  const { searchParams } = new URL(request.url);
  const res = await handleAdminBookings({
    method: 'GET',
    dateKey: searchParams.get('date'),
    startDateKey: searchParams.get('startDate'),
    endDateKey: searchParams.get('endDate'),
    branchId: searchParams.get('branchId'),
  });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}

export async function POST(request: NextRequest) {
  const denied = authOrFail(request);
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const res = await handleAdminBookings({ method: 'POST', body });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}

export async function PATCH(request: NextRequest) {
  const denied = authOrFail(request);
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const res = await handleAdminBookings({ method: 'PATCH', body });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}

export async function DELETE(request: NextRequest) {
  const denied = authOrFail(request);
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const res = await handleAdminBookings({ method: 'DELETE', body });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
