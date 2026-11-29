import { NextRequest, NextResponse } from 'next/server';
import {
  handleAdminDeleteTerminalReader,
  handleAdminListTerminalReaders,
  handleAdminRegisterTerminalReader,
} from '@/lib/pos-handlers';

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

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await handleAdminRegisterTerminalReader({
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
  const { searchParams } = new URL(request.url);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const readerId =
    searchParams.get('readerId') ||
    (typeof body.readerId === 'string' ? body.readerId : undefined);
  const locationId =
    searchParams.get('locationId') ||
    (typeof body.locationId === 'string' ? body.locationId : undefined);

  const result = await handleAdminDeleteTerminalReader({
    getHeader: (name) => request.headers.get(name) ?? undefined,
    readerId,
    locationId,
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
