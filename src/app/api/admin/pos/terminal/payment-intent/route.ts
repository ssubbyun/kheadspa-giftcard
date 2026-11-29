import { NextRequest, NextResponse } from 'next/server';
import {
  handleAdminCancelTerminalPaymentIntent,
  handleAdminCreateTerminalPaymentIntent,
  handleAdminGetTerminalPaymentIntentStatus,
} from '@/lib/pos-handlers';

export async function GET(request: NextRequest) {
  const result = await handleAdminGetTerminalPaymentIntentStatus({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    paymentIntentId: request.nextUrl.searchParams.get('paymentIntentId'),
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

export async function DELETE(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const piId =
    request.nextUrl.searchParams.get('paymentIntentId') ||
    (typeof body.paymentIntentId === 'string' ? body.paymentIntentId : undefined);
  const readerId =
    request.nextUrl.searchParams.get('readerId') ||
    (typeof body.readerId === 'string' ? body.readerId : undefined);

  const result = await handleAdminCancelTerminalPaymentIntent({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    paymentIntentId: piId,
    readerId,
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
