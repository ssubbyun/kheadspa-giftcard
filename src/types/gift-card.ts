export type GiftCardDesignId =
  | 'thanksgiving'
  | 'christmas'
  | 'new-year'
  | 'valentines-day'
  | 'mothers-day'
  | 'fathers-day'
  | 'with-love'
  | 'thinking-of-you'
  | 'with-appreciation'
  | 'happy-birthday-blush'
  | 'happy-birthday-gold'
  | 'congratulations'
  | 'get-well-soon'
  | 'signature-gold'
  // Legacy aliases preserved for already-issued cards
  | 'holiday-emerald'
  | 'happy-birthday'
  | 'thank-you'
  | 'parents-day'
  | 'wellness-retreat'
  | 'for-you-rose';

export type DeliveryStatus =
  | 'SENT'
  | 'PENDING_SCHEDULED'
  | 'SENDING'
  | 'DISPATCHING'
  | 'PARTIAL'
  | 'SKIPPED_NO_CREDENTIALS'
  | 'FAILED';

export type GiftCardIssuedVia = 'client' | 'webhook';

export type PendingGiftOrderStatus = 'DRAFT' | 'ISSUED' | 'EXPIRED';

export interface PendingGiftOrder {
  paymentIntentId: string;
  status: PendingGiftOrderStatus;
  appEnv: 'production' | 'staging' | 'development';
  faceValue: number;
  expectedChargeAmount: number;
  expectedChargeCents: number;
  discountRate: number;
  discountAmount: number;
  promotionId?: string;
  designId?: GiftCardDesignId;
  buyerName: string;
  buyerEmail: string;
  buyerPhone?: string;
  recipientType: 'self' | 'gift';
  recipientName: string;
  recipientEmail: string;
  recipientPhone?: string;
  message?: string;
  scheduledDeliveryDate?: string;
  giftCardCode?: string;
  issuedVia?: GiftCardIssuedVia;
  createdAt: string;
  updatedAt: string;
  expireAt?: Date | string;
}

export interface Promotion {
  id: string;
  titleKo: string;
  titleEn: string;
  descriptionKo: string;
  descriptionEn: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: number; // e.g. 20 for 20%
  startAt: string; // ISO date
  endAt: string; // ISO date (2026-11-30T23:59:59-05:00)
  isActive: boolean;
}

export interface GiftCard {
  id: string;
  code: string; // Format: KSPA-XXXX-XXXX-XXXX
  initialBalance: number; // Face value, e.g. $200
  currentBalance: number; // Remaining balance, e.g. $50
  paidAmount: number; // Actual Stripe charged amount, e.g. $160
  currency: 'USD';
  status: 'ACTIVE' | 'EXHAUSTED' | 'EXPIRED' | 'CANCELLED';
  designId?: GiftCardDesignId;
  buyerName: string;
  buyerEmail: string;
  buyerPhone?: string;
  recipientType: 'self' | 'gift';
  recipientName?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  message?: string;
  scheduledDeliveryDate?: string; // YYYY-MM-DD (EST)
  deliveryStatus?: DeliveryStatus;
  issuedVia?: GiftCardIssuedVia;
  emailSentAt?: string;
  smsSentAt?: string;
  lastEmailId?: string;
  lastEmailError?: string | null;
  lastEmailAttemptAt?: string;
  buyerReceiptEmailId?: string;
  lastSmsSid?: string;
  lastSmsError?: string | null;
  emailRetryCount?: number;
  notificationLockUntil?: string | null;
  scheduledLockUntil?: string | null;
  scheduledRetryCount?: number;
  qrCodeDataUrl?: string;
  barcodeDataUrl?: string;
  stripePaymentIntentId?: string;
  promotionId?: string;
  cancelledBalance?: number; // Unspent face value cancelled on refund
  refundedAmount?: number; // Actual USD refunded to buyer / Stripe
  refundedAt?: string;
  refundReason?: string;
  refundedBy?: string;
  stripeRefundId?: string;
  createdAt: string;
  expiresAt: string | null; // null = Unlimited validity (Never expires)
}

export interface GiftCardTransaction {
  id: string;
  giftCardId: string;
  transactionType: 'INITIAL_PURCHASE' | 'REDEEM' | 'REFUND';
  amount: number; // Negative for REDEEM (e.g. -150), positive for INITIAL (e.g. +200)
  balanceBefore: number;
  balanceAfter: number;
  location?: 'Manhattan' | 'Norwood' | 'Fort Lee';
  staffNote?: string;
  staffName?: string;
  createdAt: string;
}
