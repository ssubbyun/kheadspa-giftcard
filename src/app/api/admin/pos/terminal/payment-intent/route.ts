import { NextRequest, NextResponse } from 'next/server';
import { handleAdminCreateTerminalPaymentIntent } from '@/lib/pos-handlers';

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await handleAdminCreateTerminalPaymentIntent({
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
