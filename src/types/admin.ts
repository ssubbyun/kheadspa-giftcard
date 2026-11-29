import type { AppEnv } from '@/lib/barcode';
import type { BranchId } from '@/types/booking';

export type GlobalRole = 'HQ_ADMIN' | 'FRANCHISE_OWNER' | 'STAFF';

export type LocationRole = 'BRANCH_MANAGER' | 'FRONT_DESK' | 'TECHNICIAN';

export type AdminTabId =
  | 'calendar'
  | 'gift-cards'
  | 'sales'
  | 'clients'
  | 'franchise'
  | 'hq';

export interface AdminStaffProfile {
  id: string;
  uid?: string;
  email: string;
  displayName: string;
  globalRole: GlobalRole;
  locationRole: LocationRole;
  franchiseId: string;
  ownedFranchiseIds: string[];
  assignedLocationId?: BranchId;
  canReadClientPii: boolean;
  maxDiscountPct: number;
  pinHash?: string;
  pinHint?: string;
  isActive: boolean;
}

export type AdminStaffSafe = Omit<AdminStaffProfile, 'pinHash'>;

export type AdminAuthSource =
  | 'firebase_id_token'
  | 'legacy_staff_pin'
  | 'staff_member_pin';

export interface AdminAuthContext {
  authSource: AdminAuthSource;
  uid: string;
  email: string;
  displayName: string;
  globalRole: GlobalRole;
  locationRole: LocationRole;
  franchiseId: string;
  ownedFranchiseIds: string[];
  assignedLocationId?: BranchId;
  canReadClientPii: boolean;
  allowedTabs: AdminTabId[];
  staffProfile?: AdminStaffSafe;
}

export interface AdminLocationSummary {
  id: BranchId;
  nameEn: string;
  nameKo: string;
  franchiseId: string;
  state: 'NY' | 'NJ';
  address: string;
  roomCount: number;
}

export interface AdminCapabilities {
  canSwitchPin: boolean;
  canAccessHq: boolean;
  canAccessFranchise: boolean;
  canAccessCalendar: boolean;
  canAccessGiftCards: boolean;
  canAccessSales: boolean;
  canAccessClients: boolean;
  canReadClientPii: boolean;
}

export interface AdminBootstrapPayload {
  me: AdminAuthContext;
  appEnv: AppEnv;
  internalBookingEnabled: boolean;
  locations: AdminLocationSummary[];
  staffDirectory: AdminStaffSafe[];
  capabilities: AdminCapabilities;
}

export interface AdminPinVerifyResponse {
  verified: boolean;
  actedByStaff: AdminStaffSafe;
  verifiedAtIso: string;
}

export interface AdminClientContactPii {
  fullName: string;
  email: string;
  phone: string;
  updatedAt: string;
}

export interface AdminClientProfile {
  id: string;
  env: AppEnv;
  franchiseId: string;
  homeLocationId: BranchId;
  visitedLocationIds: BranchId[];
  maskedLabel: string;
  maskedEmail: string;
  maskedPhone: string;
  allergies: string[];
  scalpSummary: string;
  notes?: string;
  noShowCount: number;
  onlineBookingBlocked: boolean;
  packageCredits: number;
  totalVisits: number;
  lastVisitAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminClientView extends AdminClientProfile {
  piiMasked: boolean;
  contact?: {
    fullName: string;
    email: string;
    phone: string;
  };
}

export type ScalpType = 'oily' | 'dry' | 'sensitive' | 'combination' | 'normal';

export interface ScalpChartRecord {
  id: string;
  env: AppEnv;
  clientId: string;
  locationId: BranchId;
  bookingId?: string;
  technicianStaffId: string;
  technicianName: string;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  scalpType?: ScalpType;
  rednessLevel?: 0 | 1 | 2 | 3;
  productRecommendations?: string[];
  createdAt: string;
}

export interface RetailProductItem {
  id: string;
  sku: string;
  nameEn: string;
  nameKo: string;
  category: string;
  priceCents: number;
  taxable: boolean;
  isActive: boolean;
}

export interface PosTaxPolicy {
  branchId: BranchId;
  state: 'NY' | 'NJ';
  taxRateServiceBps: number;
  taxRateRetailBps: number;
}

export interface PosOrderLineItem {
  id: string;
  kind: 'service' | 'addon' | 'retail';
  refId: string;
  nameEn: string;
  nameKo: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  taxable: boolean;
}

export type PosTenderMethod =
  | 'card_terminal'
  | 'card_tap_to_pay'
  | 'card_on_file'
  | 'external_pos'
  | 'cash'
  | 'giftcard';

export interface PosTenderInput {
  method: PosTenderMethod;
  amountCents: number;
  giftCardCode?: string;
  stripePaymentIntentId?: string;
  terminalReaderId?: string;
  cardBrand?: string;
  cardLast4?: string;
  referenceNote?: string;
}

export interface PosPaymentRecord {
  id: string;
  orderId: string;
  env: AppEnv;
  locationId: BranchId;
  method: PosTenderMethod;
  amountCents: number;
  giftCardCode?: string;
  stripePaymentIntentId?: string;
  terminalReaderId?: string;
  cardBrand?: string;
  cardLast4?: string;
  referenceNote?: string;
  actedByStaffId: string;
  actedByStaffName: string;
  createdAt: string;
}

export type PosOrderStatus = 'OPEN' | 'PAID' | 'VOID';

export interface PosOrderRecord {
  id: string;
  orderNumber: string;
  env: AppEnv;
  franchiseId: string;
  locationId: BranchId;
  bookingId?: string;
  clientId?: string;
  customerDisplayLabel: string;
  technicianStaffId?: string;
  technicianName?: string;
  actedByStaffId: string;
  actedByStaffName: string;
  items: PosOrderLineItem[];
  serviceSubtotalCents: number;
  retailSubtotalCents: number;
  subtotalCents: number;
  discountPct: number;
  discountCents: number;
  discountReason?: string;
  taxRateServiceBps: number;
  taxRateRetailBps: number;
  serviceTaxCents: number;
  retailTaxCents: number;
  taxCents: number;
  tipCents: number;
  tipRecipientStaffId?: string;
  tipRecipientName?: string;
  totalCents: number;
  status: PosOrderStatus;
  tenders: PosPaymentRecord[];
  stripeTerminalPaymentIntentId?: string;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
}

export interface PosTerminalReaderSummary {
  id: string;
  label: string;
  deviceType: string;
  status: 'online' | 'offline';
  locationId?: BranchId;
  simulated?: boolean;
}
