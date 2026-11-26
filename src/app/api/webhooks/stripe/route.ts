import { NextRequest, NextResponse } from 'next/server';
import { handleStripeWebhookEvent } from '@/lib/gift-card-fulfillment';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get('stripe-signature') || '';
  const result = await handleStripeWebhookEvent(rawBody, signature);

  return NextResponse.json(result.body, {
    status: result.status,
    headers: NO_STORE_HEADERS,
  });
}
