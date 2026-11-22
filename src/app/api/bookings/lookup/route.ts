import { NextRequest, NextResponse } from 'next/server';
import { handleLookupBooking } from '@/lib/booking-handlers';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const res = await handleLookupBooking({
    code: searchParams.get('code'),
    email: searchParams.get('email'),
  });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
