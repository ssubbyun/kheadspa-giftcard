import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ENTITLEMENTS_KEY = 'com.apple.developer.proximity-reader.payment.acceptance';

const IOS_PLIST_KEYS = [
  {
    key: 'NSLocationWhenInUseUsageDescription',
    value:
      'K-HeadSpa POS requires location access to connect Stripe Terminal readers and verify studio jurisdiction.',
  },
  {
    key: 'NSBluetoothAlwaysUsageDescription',
    value: 'K-HeadSpa POS uses Bluetooth to pair optional card readers.',
  },
  {
    key: 'NSLocalNetworkUsageDescription',
    value:
      'K-HeadSpa POS connects to studio Wi-Fi Stripe Terminal readers on the local network.',
  },
];

const ANDROID_MANIFEST_ENTRIES = [
  {
    marker: 'android.permission.NFC',
    line: '    <uses-permission android:name="android.permission.NFC" />',
  },
  {
    marker: 'android.permission.ACCESS_FINE_LOCATION',
    line: '    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
  },
  {
    marker: 'android.permission.BLUETOOTH_CONNECT',
    line: '    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
  },
  {
    marker: 'android.permission.BLUETOOTH_SCAN',
    line: '    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />',
  },
  {
    marker: 'android.hardware.nfc',
    line: '    <uses-feature android:name="android.hardware.nfc" android:required="false" />',
  },
];

/**
 * Idempotently patches iOS (App.entitlements, Info.plist) and Android (AndroidManifest.xml, variables.gradle)
 * for Stripe Terminal Tap to Pay.
 */
export function applyNativePermissions(params) {
  const rootDir = params?.rootDir || process.cwd();
  const iosAppDir = params?.iosAppDir || path.join(rootDir, 'ios', 'App', 'App');
  const androidDir = params?.androidDir || path.join(rootDir, 'android');

  const results = {
    iosPatched: false,
    androidPatched: false,
    details: [],
  };

  // 1. Patch iOS entitlements & Info.plist if ios project exists
  const infoPlistPath = path.join(iosAppDir, 'Info.plist');
  if (fs.existsSync(iosAppDir)) {
    const entitlementsPath = path.join(iosAppDir, 'App.entitlements');
    if (!fs.existsSync(entitlementsPath)) {
      fs.writeFileSync(
        entitlementsPath,
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>${ENTITLEMENTS_KEY}</key>
  <true/>
</dict>
</plist>
`,
        'utf-8'
      );
      results.details.push('Created ios App.entitlements with proximity-reader key.');
    } else {
      const current = fs.readFileSync(entitlementsPath, 'utf-8');
      if (!current.includes(ENTITLEMENTS_KEY)) {
        const updated = current.replace(
          '</dict>',
          `  <key>${ENTITLEMENTS_KEY}</key>\n  <true/>\n</dict>`
        );
        fs.writeFileSync(entitlementsPath, updated, 'utf-8');
        results.details.push('Patched existing ios App.entitlements.');
      }
    }

    if (fs.existsSync(infoPlistPath)) {
      let plist = fs.readFileSync(infoPlistPath, 'utf-8');
      let changed = false;
      for (const entry of IOS_PLIST_KEYS) {
        if (!plist.includes(`<key>${entry.key}</key>`)) {
          plist = plist.replace(
            '</dict>',
            `\t<key>${entry.key}</key>\n\t<string>${entry.value}</string>\n</dict>`
          );
          changed = true;
        }
      }
      if (changed) {
        fs.writeFileSync(infoPlistPath, plist, 'utf-8');
        results.details.push('Patched ios Info.plist usage descriptions.');
      }
    }

    results.iosPatched = true;
  } else {
    results.details.push('iOS project directory not present yet (run cap:add:ios on macOS).');
  }

  // 2. Patch AndroidManifest.xml & variables.gradle if android project exists
  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    let manifest = fs.readFileSync(manifestPath, 'utf-8');
    const missing = ANDROID_MANIFEST_ENTRIES.filter((entry) => !manifest.includes(entry.marker));
    if (missing.length > 0) {
      const block = `${missing.map((m) => m.line).join('\n')}\n`;
      if (manifest.includes('<application')) {
        manifest = manifest.replace('<application', `${block}    <application`);
      } else {
        manifest = manifest.replace('</manifest>', `${block}</manifest>`);
      }
      fs.writeFileSync(manifestPath, manifest, 'utf-8');
      results.details.push(`Patched AndroidManifest.xml (${missing.length} entries added).`);
    }

    const variablesGradlePath = path.join(androidDir, 'variables.gradle');
    if (fs.existsSync(variablesGradlePath)) {
      const gradle = fs.readFileSync(variablesGradlePath, 'utf-8');
      const updatedGradle = gradle.replace(
        /minSdkVersion\s*=\s*(\d+)/,
        (_, numStr) => `minSdkVersion = ${Math.max(26, Number(numStr))}`
      );
      if (updatedGradle !== gradle) {
        fs.writeFileSync(variablesGradlePath, updatedGradle, 'utf-8');
        results.details.push('Raised Android minSdkVersion to >= 26 for Tap to Pay.');
      }
    }

    results.androidPatched = true;
  } else {
    results.details.push('Android project directory not present yet (run cap:add:android).');
  }

  return results;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const res = applyNativePermissions();
  console.log(JSON.stringify(res, null, 2));
}
