import { NextRequest, NextResponse } from 'next/server';
import { handleCancelBookingCustomer } from '@/lib/booking-handlers';

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const res = await handleCancelBookingCustomer(body);
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
