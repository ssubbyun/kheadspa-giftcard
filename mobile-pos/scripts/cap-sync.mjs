import { execSync } from 'child_process';
import { applyNativePermissions } from './configure-native-permissions.mjs';

function parseTarget(argv) {
  let target = 'staging';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--target' && argv[i + 1]) {
      target = argv[++i].trim().toLowerCase();
    } else if (argv[i].startsWith('--target=')) {
      target = argv[i].slice('--target='.length).trim().toLowerCase();
    }
  }
  if (target !== 'staging' && target !== 'production') {
    throw new Error(`Invalid target "${target}". Expected "staging" or "production".`);
  }
  return target;
}

const target = parseTarget(process.argv.slice(2));
const serverUrl =
  target === 'production'
    ? 'https://gift.kheadspawellness.com/admin'
    : 'https://kheadspa-giftcard-staging.web.app/admin';

const env = {
  ...process.env,
  KHEADSPA_POS_ENV: target,
  KHEADSPA_POS_SERVER_URL: serverUrl,
};

console.log(`[mobile-pos] Building bridge & syncing Capacitor for target="${target}" (${serverUrl})...`);
execSync('pnpm run build', { stdio: 'inherit', env });
execSync('npx cap sync', { stdio: 'inherit', env });
const permResult = applyNativePermissions();
console.log('[mobile-pos] Native permission sync result:', permResult);
