import { NextRequest, NextResponse } from 'next/server';
import { handleGetAvailability } from '@/lib/booking-handlers';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const res = await handleGetAvailability({
    branchId: searchParams.get('branchId'),
    date: searchParams.get('date'),
    durationMin: searchParams.get('durationMin'),
    requiredRooms: searchParams.get('requiredRooms'),
    serviceIds: searchParams.get('serviceIds'),
  });
  return NextResponse.json(res.body, {
    status: res.status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
  });
}
