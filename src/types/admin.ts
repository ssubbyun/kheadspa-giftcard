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
