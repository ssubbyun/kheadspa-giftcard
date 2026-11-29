import { NextRequest, NextResponse } from 'next/server';
import {
  handleAdminCreatePosOrder,
  handleAdminListPosOrders,
} from '@/lib/pos-handlers';

function jsonWithNoStore(result: {
  status: number;
  retryAfterSec?: number;
  body: Record<string, unknown>;
}) {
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

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const result = await handleAdminListPosOrders({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    locationId: searchParams.get('locationId'),
    status: searchParams.get('status'),
  });
  return jsonWithNoStore(result);
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await handleAdminCreatePosOrder({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    body,
  });
  return jsonWithNoStore(result);
}
