import { NextRequest, NextResponse } from 'next/server';
import { handleAdminBootstrap } from '@/lib/rbac';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const result = await handleAdminBootstrap({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    requestedTab: searchParams.get('tab'),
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
