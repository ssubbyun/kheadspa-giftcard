import { NextRequest, NextResponse } from 'next/server';
import { extractClientIp } from '@/lib/auth';
import { handleConfirmBooking } from '@/lib/booking-handlers';

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const clientIp = extractClientIp((name) => request.headers.get(name) || undefined);
  const res = await handleConfirmBooking(body, clientIp);
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
