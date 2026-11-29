import { NextRequest, NextResponse } from 'next/server';
import { getGiftCardByCodeAsync } from '@/lib/storage';
import { verifyStaffAuthWithRbac } from '@/lib/rbac';
import {
  generateCode128DataUrl,
  getErrorMessage,
  localizeTxSummary,
  maskName,
  normalizeGiftCardCode,
  validateCodeEnvironmentMatch,
} from '@/lib/barcode';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawCode = searchParams.get('code');
  const lang = searchParams.get('lang') === 'ko' ? 'ko' : 'en';
  const isPosLookup =
    searchParams.get('pos') === '1' || Boolean(req.headers.get('x-staff-pin'));

  if (isPosLookup) {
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
  }

  const code = normalizeGiftCardCode(rawCode || '');

  if (!code) {
    return NextResponse.json(
      { error: '기프트 카드 코드를 입력해 주세요.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const envCheck = validateCodeEnvironmentMatch(code);
  if (!envCheck.allowed) {
    return NextResponse.json(
      { error: envCheck.reason },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { card, transactions } = await getGiftCardByCodeAsync(code);

    if (!card) {
      return NextResponse.json(
        { error: '일치하는 기프트 카드를 찾을 수 없습니다. 16자리 번호를 다시 확인해 주세요.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // 개인정보(이메일, 전화번호, 실명 전체, 메시지 등)를 마스킹/제외하고 바우처 및 잔액 확인 필드만 반환
    const safeCard = {
      code: card.code,
      initialBalance: card.initialBalance,
      currentBalance: card.currentBalance,
      currency: card.currency,
      status: card.status,
      designId: card.designId || 'signature-gold',
      recipientMaskedName: maskName(card.recipientName),
      senderMaskedName: maskName(card.buyerName),
      qrCodeDataUrl: card.qrCodeDataUrl,
      barcodeDataUrl: card.barcodeDataUrl || generateCode128DataUrl(card.code),
      deliveryStatus: card.deliveryStatus,
      scheduledDeliveryDate: card.scheduledDeliveryDate,
      createdAt: card.createdAt,
      expiresAt: null,
    };

    const safeTransactions = transactions.map((tx) => ({
      id: tx.id,
      transactionType: tx.transactionType,
      amount: tx.amount,
      balanceBefore: tx.balanceBefore,
      balanceAfter: tx.balanceAfter,
      location: tx.location,
      summary: localizeTxSummary(tx.staffNote || '', tx.transactionType, lang),
      createdAt: tx.createdAt,
    }));

    return NextResponse.json(
      {
        card: safeCard,
        transactions: safeTransactions,
        ...(isPosLookup
          ? {
              staffMeta: {
                message: card.message || null,
                recipientPhone: card.recipientPhone || null,
              },
            }
          : {}),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, '잔액 조회 중 오류가 발생했습니다.') },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
