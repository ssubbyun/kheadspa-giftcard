export type BranchId = 'manhattan' | 'fort-lee' | 'norwood';

export type BookingStatus =
  | 'HOLD'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELED'
  | 'NO_SHOW';

export type BookingPaymentMethod =
  | 'stripe'
  | 'card_on_file'
  | 'giftcard'
  | 'demo'
  | 'onsite';

export type BookingPaymentStatus =
  | 'card_on_file'
  | 'demo_card_on_file'
  | 'paid'
  | 'onsite';

export type BookingAuthProvider = 'google' | 'apple' | 'email_otp';

export type BookingRole = 'primary' | 'companion';

export interface BookingNotificationPrefs {
  appointmentReminder: 'both' | 'email' | 'text' | 'none';
  appointmentReminderEmail?: boolean;
  appointmentReminderText?: boolean;
  promotionalEmail: 'email' | 'none';
  termsAcceptedAtIso?: string;
}

export interface BookingPromoSnapshot {
  id: string;
  labelEn: string;
  labelKo: string;
  percent: number;
  endsAtDateKey: string;
  discountCents: number;
}

export interface BusinessHoursWindow {
  openMin: number; // minutes from 00:00 America/New_York (e.g. 600 = 10:00)
  closeMin: number; // e.g. 1080 = 18:00
}

export interface BranchDateOverride {
  hours: BusinessHoursWindow | null;
  allowedRoomIds?: string[];
  labelEn: string;
  labelKo: string;
}

export interface BranchConfig {
  id: BranchId;
  slug: BranchId;
  nameEn: string;
  nameKo: string;
  address: string;
  timezone: 'America/New_York';
  roomCount: number;
  hoursLabelEn: string;
  hoursLabelKo: string;
  // 0 = Sunday, 1 = Monday ... 6 = Saturday
  weeklyHours: Record<number, BusinessHoursWindow | null>;
  // Optional per-room weekly schedule keyed by roomId -> dow (0..6) -> window or null
  roomWeeklyHours?: Record<string, Record<number, BusinessHoursWindow | null>>;
  // Optional date-specific schedule overrides keyed by YYYY-MM-DD (America/New_York)
  dateOverrides?: Record<string, BranchDateOverride>;
}

export interface RoomConfig {
  id: string;
  branchId: BranchId;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface BookingServiceItem {
  id: string;
  branchIds: BranchId[];
  category: string;
  nameEn: string;
  nameKo: string;
  descriptionEn?: string;
  descriptionKo?: string;
  perfectForEn?: string;
  perfectForKo?: string;
  noteEn?: string;
  noteKo?: string;
  durationMin: number;
  bufferMin: number;
  isAddon: boolean;
  isForTwo?: boolean;
  addonIds?: string[];
  addonPriceCentsOverride?: Record<string, Partial<Record<BranchId, number>>>;
  priceUnconfirmedBranches?: BranchId[];
  // Price per branch in cents (since Manhattan vs NJ pricing differs)
  priceCentsByBranch: Partial<Record<BranchId, number>>;
  processSteps?: string[];
}

export interface BookingItemSnapshot {
  serviceId: string;
  nameEn: string;
  nameKo: string;
  durationMin: number;
  originalPriceCents?: number;
  priceCents: number;
  isAddon: boolean;
}

export interface IntakeAnswerRecord {
  formVersion: string;
  answers: Record<string, string | string[] | boolean>;
  consentElectronic: boolean;
  signatureDataUrl: string;
  signedAtIso: string;
  signedIp?: string;
}

export interface BookingRecord {
  id: string;
  bookingCode: string; // e.g., KHS-BK-XXXXXX
  env: 'production' | 'staging' | 'development';
  branchId: BranchId;
  roomId: string;
  roomName: string;
  dateKey: string; // YYYY-MM-DD in America/New_York
  startMin: number; // minutes from 00:00 America/New_York
  durationMin: number; // total treatment duration
  bufferMin: number; // turnaround buffer (default 15)
  occupiedEndMin: number; // startMin + durationMin + bufferMin
  status: BookingStatus;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  emailVerified: boolean;
  authProvider?: BookingAuthProvider;
  authUid?: string;
  notificationPrefs?: BookingNotificationPrefs;
  items: BookingItemSnapshot[];
  blowoutAddonOption?: 'none' | 'short-medium' | 'long';
  blowoutPriceCents: number;
  originalSubtotalCents?: number;
  discountCents?: number;
  promoApplied?: BookingPromoSnapshot | null;
  subtotalCents: number;
  giftCardCode?: string;
  giftCardAppliedCents: number;
  totalChargedCents: number;
  paymentMethod: BookingPaymentMethod;
  paymentStatus?: BookingPaymentStatus;
  stripePaymentIntentId?: string;
  stripeSetupIntentId?: string;
  stripeCustomerId?: string;
  stripePaymentMethodId?: string;
  policyAcceptedAtIso: string;
  policyVersion: string;
  intake: IntakeAnswerRecord;
  idempotencyKey: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  canceledAt?: string;
  cancelReason?: string;
  refundedCents?: number;
  bookingRole?: BookingRole;
  parentBookingId?: string;
  companionBookingIds?: string[];
  isForTwo?: boolean;
}

export interface RoomBlockRecord {
  id: string;
  env: 'production' | 'staging' | 'development';
  branchId: BranchId;
  roomId: string;
  dateKey: string;
  startMin: number;
  endMin: number;
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface AvailabilitySlot {
  startMin: number;
  label: string; // e.g., "1:45 PM"
  period: 'morning' | 'afternoon' | 'evening';
  available: boolean;
  availableRoomsCount: number;
}

export type ScheduleOverrideMode = 'open' | 'closed' | 'inherit_weekly';

export interface BranchDateOverrideRecord {
  id: string;
  env: 'production' | 'staging' | 'development';
  branchId: BranchId;
  dateKey: string;
  mode: ScheduleOverrideMode;
  hours: BusinessHoursWindow | null;
  allowedRoomIds?: string[];
  labelEn: string;
  labelKo: string;
  updatedBy: string;
  updatedAt: string;
}

export interface BranchWeeklyScheduleRecord {
  id: string;
  env: 'production' | 'staging' | 'development';
  branchId: BranchId;
  weeklyHours: Record<number, BusinessHoursWindow | null>;
  roomWeeklyHours?: Record<string, Record<number, BusinessHoursWindow | null>>;
  hoursLabelEn: string;
  hoursLabelKo: string;
  updatedBy: string;
  updatedAt: string;
}

export interface DynamicBranchSchedule {
  weeklyHours?: Record<number, BusinessHoursWindow | null>;
  roomWeeklyHours?: Record<string, Record<number, BusinessHoursWindow | null>>;
  hoursLabelEn?: string;
  hoursLabelKo?: string;
  dateOverrides?: Record<string, BranchDateOverride | null>;
}

export type DynamicScheduleMap = Partial<Record<BranchId, DynamicBranchSchedule>>;

export interface ScheduleConflictItem {
  bookingId: string;
  bookingCode: string;
  branchId: BranchId;
  dateKey: string;
  roomId: string;
  roomName: string;
  startMin: number;
  durationMin: number;
  customerName: string;
  status: BookingStatus;
  reason: 'branch_closed' | 'outside_hours' | 'room_closed';
}
