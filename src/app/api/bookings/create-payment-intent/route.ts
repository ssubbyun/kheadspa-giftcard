import { NextRequest, NextResponse } from 'next/server';
import { handleCreateBookingPaymentIntent } from '@/lib/booking-handlers';

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const res = await handleCreateBookingPaymentIntent(body);
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
