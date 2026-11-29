import { NextRequest, NextResponse } from 'next/server';
import { handleGetPublicSchedule } from '@/lib/booking-handlers';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const res = await handleGetPublicSchedule({
    branchId: searchParams.get('branchId'),
  });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
