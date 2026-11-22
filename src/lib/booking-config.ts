export type StudioBranchKey = 'manhattan' | 'norwood' | 'fort-lee';

export const EXTERNAL_GLOSSGENIUS_ROOT_URL = 'https://kheadspawellness.glossgenius.com';

export const EXTERNAL_GLOSSGENIUS_BRANCH_URLS: Record<StudioBranchKey, string> = {
  manhattan:
    'https://kheadspawellness.glossgenius.com/locations/1003d-92bff44a-e4f4-49dd-b0f0-e0a85e9f6358',
  norwood:
    'https://kheadspawellness.glossgenius.com/locations/1003d-a0600669-0997-46b7-bb20-35ad83d55941',
  'fort-lee':
    'https://kheadspawellness.glossgenius.com/locations/1003d-2539024f-b006-408a-a3dc-88134db81f29',
};

export function isInternalBookingEnabled(): boolean {
  const raw = (process.env.NEXT_PUBLIC_INTERNAL_BOOKING_ENABLED || '').trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  const appEnv = (process.env.NEXT_PUBLIC_APP_ENV || process.env.APP_ENV || 'development')
    .trim()
    .toLowerCase();
  return appEnv !== 'production';
}

export function getExternalBookingUrl(branch?: string | null): string {
  if (branch === 'manhattan' || branch === 'norwood' || branch === 'fort-lee') {
    return EXTERNAL_GLOSSGENIUS_BRANCH_URLS[branch];
  }
  const configured = (process.env.NEXT_PUBLIC_BOOKING_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return EXTERNAL_GLOSSGENIUS_ROOT_URL;
}

export const ALLOWED_ADMIN_EMAILS = ['kheadspawellness@gmail.com'] as const;

export function getAllowedAdminEmails(): string[] {
  const custom = (
    process.env.ADMIN_ALLOWED_EMAILS ||
    process.env.NEXT_PUBLIC_ADMIN_ALLOWED_EMAILS ||
    ''
  ).trim();
  if (custom) {
    const list = custom
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    if (list.length > 0) return Array.from(new Set([...ALLOWED_ADMIN_EMAILS, ...list]));
  }
  return [...ALLOWED_ADMIN_EMAILS];
}

export function isAllowedAdminEmail(email?: string | null): boolean {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  const allowed = getAllowedAdminEmails();
  return allowed.includes(normalized);
}

export function getAdminNotificationEmails(): string[] {
  const custom = (
    process.env.ADMIN_NOTIFICATION_EMAILS ||
    process.env.ADMIN_NOTIFICATION_EMAIL ||
    ''
  ).trim();
  if (custom) {
    const list = custom
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (list.length > 0) return Array.from(new Set(list));
  }
  return getAllowedAdminEmails();
}

export function getBookingHref(branch?: StudioBranchKey): string {
  if (isInternalBookingEnabled()) {
    return branch ? `/book?branch=${branch}` : '/book';
  }
  return getExternalBookingUrl(branch);
}

export function getAbsoluteBookingUrl(appBaseUrl?: string, branch?: StudioBranchKey): string {
  if (isInternalBookingEnabled()) {
    const base = (
      appBaseUrl ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://kheadspa-giftcard-staging.web.app'
    ).replace(/\/+$/, '');
    return branch ? `${base}/book?branch=${branch}` : `${base}/book`;
  }
  return getExternalBookingUrl(branch);
}
