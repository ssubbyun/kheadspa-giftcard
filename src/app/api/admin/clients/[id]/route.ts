import { NextRequest, NextResponse } from 'next/server';
import {
  handleAdminGetClientDetail,
  handleAdminUpdateClient,
} from '@/lib/crm-handlers';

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

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const result = await handleAdminGetClientDetail({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    clientId: id,
  });
  return jsonWithNoStore(result);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await handleAdminUpdateClient({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    clientId: id,
    body,
  });
  return jsonWithNoStore(result);
}
