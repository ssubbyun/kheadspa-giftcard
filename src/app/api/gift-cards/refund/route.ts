import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffAuthWithRbac } from '@/lib/rbac';
import { handleRefundGiftCard } from '@/lib/gift-card-sales';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

/**
 * POST /api/gift-cards/refund
 * Staff-authenticated gift card refund endpoint (cancels remaining balance & triggers Stripe refund when applicable).
 */
export async function POST(req: NextRequest) {
  const auth = await verifyStaffAuthWithRbac(req, 'sales');
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || '직원 인증에 실패했습니다.' },
      {
        status: auth.status || 401,
        headers: {
          ...NO_STORE_HEADERS,
          ...(auth.retryAfterSec ? { 'Retry-After': String(auth.retryAfterSec) } : {}),
        },
      }
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const result = await handleRefundGiftCard({
    code: body.code,
    refundAmount: body.refundAmount,
    staffName: body.staffName,
    reason: body.reason,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: NO_STORE_HEADERS,
  });
}
