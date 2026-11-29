import { NextRequest, NextResponse } from 'next/server';
import { redeemGiftCardAsync } from '@/lib/storage';
import { verifyStaffAuthWithRbac } from '@/lib/rbac';
import {
  getErrorMessage,
  isAllowedLocation,
  isValidDollarCents,
  maskName,
} from '@/lib/barcode';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyStaffAuthWithRbac(req, 'gift-cards');
    if (!auth.authorized) {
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

    const body = await req.json();
    const { code, redeemAmount, location, staffName, staffNote } = body;

    if (!code) {
      return NextResponse.json(
        { error: '카드 번호를 입력해 주세요.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isAllowedLocation(location)) {
      return NextResponse.json(
        { error: '유효하지 않은 매장 지점입니다. (허용 지점: Manhattan, Norwood, Fort Lee)' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const amount = Number(redeemAmount);
    if (!isValidDollarCents(amount, 0.01, 10000)) {
      return NextResponse.json(
        { error: '올바른 차감 금액을 입력해 주세요 (최소 $0.01, 소수점 둘째 자리까지).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const sanitizedStaffName = (staffName || '').trim() || 'Authorized Staff';

    const result = await redeemGiftCardAsync({
      code,
      redeemAmount: amount,
      location,
      staffName: sanitizedStaffName,
      staffNote,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          error: result.message,
          remainingBalance: result.remainingBalance,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: result.message,
        card: result.card
          ? {
              code: result.card.code,
              initialBalance: result.card.initialBalance,
              currentBalance: result.card.currentBalance,
              status: result.card.status,
              designId: result.card.designId || 'signature-gold',
              recipientMaskedName: maskName(result.card.recipientName),
              expiresAt: null,
            }
          : undefined,
        remainingBalance: result.remainingBalance,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    console.error('Error redeeming gift card:', error);
    return NextResponse.json(
      { error: getErrorMessage(error, '차감 처리 중 오류가 발생했습니다.') },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
