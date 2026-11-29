import type { CapacitorConfig } from '@capacitor/cli';

const targetEnv = (process.env.KHEADSPA_POS_ENV || 'staging').trim().toLowerCase();
const defaultUrl =
  targetEnv === 'production'
    ? 'https://gift.kheadspawellness.com/admin'
    : 'https://kheadspa-giftcard-staging.web.app/admin';

const serverUrl = (process.env.KHEADSPA_POS_SERVER_URL || defaultUrl).trim();

const config: CapacitorConfig = {
  appId: 'com.kheadspawellness.pos',
  appName: 'K-HeadSpa POS',
  webDir: 'www',
  server: {
    url: serverUrl,
    cleartext: false,
    allowNavigation: [
      'kheadspa-giftcard-staging.web.app',
      'gift.kheadspawellness.com',
      '*.stripe.com',
      '*.firebaseapp.com',
      'accounts.google.com',
    ],
  },
  ios: {
    contentInset: 'automatic',
    limitsNavigationsToAppBoundDomains: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
