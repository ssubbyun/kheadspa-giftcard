import { NextRequest, NextResponse } from 'next/server';
import { handleAdminCheckoutPosOrder } from '@/lib/pos-handlers';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await handleAdminCheckoutPosOrder({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    orderId: id,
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
