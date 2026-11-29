import { NextRequest, NextResponse } from 'next/server';
import { verifySucceededPaymentIntent } from '@/lib/stripe';
import { getErrorMessage, isValidDollarCents, isValidEmail } from '@/lib/barcode';
import {
  fulfillVerifiedGiftCardFromClient,
  resolveExpectedChargeForClientIssue,
} from '@/lib/gift-card-fulfillment';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      faceValue,
      designId,
      buyerName,
      buyerEmail,
      buyerPhone,
      recipientType,
      recipientName,
      recipientEmail,
      recipientPhone,
      message,
      scheduledDeliveryDate,
      stripePaymentIntentId,
    } = body;

    const amount = Number(faceValue);
    if (!isValidDollarCents(amount, 20, 2000)) {
      return NextResponse.json(
        { error: '유효한 금액이 아닙니다 ($20 ~ $2,000).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!buyerName || !String(buyerName).trim() || !isValidEmail(buyerEmail)) {
      return NextResponse.json(
        { error: '구매자 정보가 누락되었거나 이메일 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (
      recipientType === 'gift' &&
      (!recipientName || !String(recipientName).trim() || !isValidEmail(recipientEmail))
    ) {
      return NextResponse.json(
        { error: '선물 받을 분의 성함과 유효한 이메일을 입력해 주세요.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!stripePaymentIntentId) {
      return NextResponse.json(
        { error: 'Stripe 결제 식별자(stripePaymentIntentId)가 누락되었습니다. 결제를 먼저 완료해 주세요.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // 1. 서버 사이드 예상 결제 금액 산출 (사전 초안 존재 시 초안 금액 우선 사용)
    const { expectedChargeDollars, promotionId } = await resolveExpectedChargeForClientIssue(
      String(stripePaymentIntentId),
      amount
    );

    // 2. Stripe API 직접 조회하여 실제 결제 승인(succeeded) 여부 및 결제 금액 일치 검증
    await verifySucceededPaymentIntent({
      paymentIntentId: stripePaymentIntentId,
      expectedChargeDollars,
      expectedFaceValue: amount,
    });

    // 3. Webhook과 공유하는 원자적 멱등 발급 + 알림 발송
    const result = await fulfillVerifiedGiftCardFromClient({
      faceValue: amount,
      paidAmount: expectedChargeDollars,
      promotionId,
      designId,
      buyerName: String(buyerName).trim(),
      buyerEmail: String(buyerEmail).trim(),
      buyerPhone: typeof buyerPhone === 'string' ? buyerPhone : undefined,
      recipientType: recipientType === 'gift' ? 'gift' : 'self',
      recipientName: recipientName ? String(recipientName).trim() : undefined,
      recipientEmail: recipientEmail ? String(recipientEmail).trim() : undefined,
      recipientPhone: typeof recipientPhone === 'string' ? recipientPhone : undefined,
      message: typeof message === 'string' ? message : undefined,
      scheduledDeliveryDate:
        typeof scheduledDeliveryDate === 'string' ? scheduledDeliveryDate : undefined,
      stripePaymentIntentId: String(stripePaymentIntentId),
    });

    return NextResponse.json(result.body, {
      status: result.status,
      headers: NO_STORE_HEADERS,
    });
  } catch (error: unknown) {
    console.error('Error issuing gift card:', error);
    return NextResponse.json(
      { error: getErrorMessage(error, '기프트 카드 발급 중 오류가 발생했습니다.') },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
