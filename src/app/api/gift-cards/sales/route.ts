import { NextRequest, NextResponse } from 'next/server';
import { verifyStaffAuthWithRbac } from '@/lib/rbac';
import { handleListGiftCardSales } from '@/lib/gift-card-sales';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

function unauthorizedResponse(
  auth: Awaited<ReturnType<typeof verifyStaffAuthWithRbac>>
) {
  return NextResponse.json(
    {
      error: auth.error || '직원 인증에 실패했습니다.',
      ...(auth.code ? { code: auth.code } : {}),
    },
    {
      status: auth.status || 401,
      headers: {
        ...NO_STORE_HEADERS,
        ...(auth.retryAfterSec ? { 'Retry-After': String(auth.retryAfterSec) } : {}),
      },
    }
  );
}

/**
 * GET /api/gift-cards/sales
 * Staff-authenticated gift card sales history (non-PII filter/pagination params only).
 */
export async function GET(req: NextRequest) {
  const auth = await verifyStaffAuthWithRbac(req, 'sales');
  if (!auth.authorized) {
    return unauthorizedResponse(auth);
  }

  const { searchParams } = new URL(req.url);
  const result = await handleListGiftCardSales({
    datePreset: searchParams.get('datePreset') ?? undefined,
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
    status: searchParams.get('status') ?? undefined,
    sortBy: searchParams.get('sortBy') ?? undefined,
    sortDir: searchParams.get('sortDir') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    pageSize: searchParams.get('pageSize') ?? undefined,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: NO_STORE_HEADERS,
  });
}

/**
 * POST /api/gift-cards/sales
 * Staff-authenticated gift card sales history supporting buyer/recipient/code search
 * inside the JSON body so PII never appears in URL query strings.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyStaffAuthWithRbac(req, 'sales');
  if (!auth.authorized) {
    return unauthorizedResponse(auth);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const result = await handleListGiftCardSales({
    datePreset: body.datePreset,
    dateFrom: body.dateFrom,
    dateTo: body.dateTo,
    status: body.status,
    search: body.search,
    sortBy: body.sortBy,
    sortDir: body.sortDir,
    page: body.page,
    pageSize: body.pageSize,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: NO_STORE_HEADERS,
  });
}
