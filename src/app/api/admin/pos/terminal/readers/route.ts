import { NextRequest, NextResponse } from 'next/server';
import { handleAdminListTerminalReaders } from '@/lib/pos-handlers';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const result = await handleAdminListTerminalReaders({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    locationId: searchParams.get('locationId'),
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
