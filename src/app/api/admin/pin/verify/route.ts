import { NextRequest, NextResponse } from 'next/server';
import { handleAdminPinVerify } from '@/lib/rbac';

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const result = await handleAdminPinVerify({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    body,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      ...(result.retryAfterSec
        ? { 'Retry-After': String(result.retryAfterSec) }
        : {}),
    },
  });
}
