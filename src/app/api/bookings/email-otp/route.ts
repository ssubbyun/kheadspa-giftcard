import { NextRequest, NextResponse } from 'next/server';
import { handleEmailOtp } from '@/lib/booking-handlers';

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const res = await handleEmailOtp(body);
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
