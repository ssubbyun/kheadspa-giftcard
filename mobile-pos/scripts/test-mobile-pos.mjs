import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import { applyNativePermissions } from './configure-native-permissions.mjs';

// 1. Ensure mobile-pos bundle is built and typechecked
execSync('pnpm run build', { stdio: 'inherit' });

// 2. Load compiled KHeadSpaTapToPayController from bundled TS via tsx/esbuild in tmp or direct bundle check
// Bundle tap-to-pay-controller.ts cleanly to ESM in tmp so Node can import and execute lifecycle tests
import * as esbuild from 'esbuild';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kheadspa-mobile-pos-test-'));

try {
  const controllerOut = path.join(tmpDir, 'controller.mjs');
  await esbuild.build({
    entryPoints: [path.resolve('src/tap-to-pay-controller.ts')],
    outfile: controllerOut,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
  });

  const {
    KHeadSpaTapToPayController,
    assertSimulatedTapToPayAllowed,
    extractPaymentIntentIdFromClientSecret,
  } = await import(`file://${controllerOut.replace(/\\/g, '/')}`);

  // Test A: extractPaymentIntentIdFromClientSecret
  assert.strictEqual(
    extractPaymentIntentIdFromClientSecret('pi_3Qabc123_secret_xyz789'),
    'pi_3Qabc123'
  );
  assert.throws(() => extractPaymentIntentIdFromClientSecret('invalid_secret'));

  // Test B: Production simulator lockout
  assert.throws(
    () => assertSimulatedTapToPayAllowed(true, 'production'),
    /prohibited/i
  );
  assert.doesNotThrow(() => assertSimulatedTapToPayAllowed(true, 'staging'));
  assert.doesNotThrow(() => assertSimulatedTapToPayAllowed(false, 'production'));

  // Test C: Full Capacitor Stripe Terminal Tap to Pay lifecycle (initialize -> discover -> connect -> collect -> confirm -> reuse)
  const calls = [];
  let tokenListenerCb = null;
  let connectedReaderState = null;

  const mockPlugin = {
    async addListener(eventName, cb) {
      calls.push(['addListener', eventName]);
      if (eventName === 'terminalRequestedConnectionToken') {
        tokenListenerCb = cb;
      }
      return { remove: async () => {} };
    },
    async initialize(opts) {
      calls.push(['initialize', opts]);
      if (tokenListenerCb) {
        await tokenListenerCb();
      }
    },
    async setConnectionToken(opts) {
      calls.push(['setConnectionToken', opts.token]);
    },
    async setTapToPayUxConfiguration(opts) {
      calls.push(['setTapToPayUxConfiguration', opts]);
    },
    async getConnectedReader() {
      calls.push(['getConnectedReader', Boolean(connectedReaderState)]);
      return { reader: connectedReaderState };
    },
    async discoverReaders(opts) {
      calls.push(['discoverReaders', opts.type, opts.locationId]);
      return {
        readers: [
          {
            serialNumber: 'TTP-SIM-ANDROID-001',
            label: 'Built-in Tap to Pay',
            simulated: false,
            locationId: opts.locationId || '',
          },
        ],
      };
    },
    async connectReader(opts) {
      calls.push(['connectReader', opts.reader.serialNumber, opts.merchantDisplayName]);
      connectedReaderState = opts.reader;
    },
    async collectPaymentMethod(opts) {
      calls.push(['collectPaymentMethod', opts.paymentIntent]);
    },
    async confirmPaymentIntent() {
      calls.push(['confirmPaymentIntent']);
    },
    async cancelCollectPaymentMethod() {
      calls.push(['cancelCollectPaymentMethod']);
    },
  };

  const controller = new KHeadSpaTapToPayController({
    plugin: mockPlugin,
    platform: 'android',
    appEnv: 'staging',
  });

  const result1 = await controller.collectTapToPay({
    clientSecret: 'pi_test_1111_secret_aaa',
    connectionTokenSecret: 'pst_test_secret_111',
    stripeTerminalLocationId: 'tml_manhattan_qa',
    amountCents: 18000,
    simulated: false,
    appEnv: 'staging',
  });

  assert.strictEqual(result1.paymentIntentId, 'pi_test_1111');
  assert.strictEqual(result1.status, 'succeeded');
  assert.strictEqual(result1.readerSerialNumber, 'TTP-SIM-ANDROID-001');
  assert.ok(calls.some((c) => c[0] === 'setTapToPayUxConfiguration'));
  assert.ok(calls.some((c) => c[0] === 'discoverReaders' && c[1] === 'tap-to-pay' && c[2] === 'tml_manhattan_qa'));
  assert.ok(calls.some((c) => c[0] === 'setConnectionToken' && c[1] === 'pst_test_secret_111'));
  assert.ok(calls.some((c) => c[0] === 'collectPaymentMethod' && c[1] === 'pi_test_1111_secret_aaa'));
  assert.ok(calls.some((c) => c[0] === 'confirmPaymentIntent'));

  // Second collection reuses already-connected reader without re-running discoverReaders
  const prevDiscoverCount = calls.filter((c) => c[0] === 'discoverReaders').length;
  const result2 = await controller.collectTapToPay({
    clientSecret: 'pi_test_2222_secret_bbb',
    stripeTerminalLocationId: 'tml_manhattan_qa',
    amountCents: 4800,
    simulated: false,
    appEnv: 'staging',
  });
  assert.strictEqual(result2.paymentIntentId, 'pi_test_2222');
  const nextDiscoverCount = calls.filter((c) => c[0] === 'discoverReaders').length;
  assert.strictEqual(nextDiscoverCount, prevDiscoverCount);

  await controller.cancelCollect();
  assert.ok(calls.some((c) => c[0] === 'cancelCollectPaymentMethod'));

  // Test D: Production guard on controller.collectTapToPay
  await assert.rejects(
    () =>
      controller.collectTapToPay({
        clientSecret: 'pi_prod_999_secret_abc',
        amountCents: 5000,
        simulated: true,
        appEnv: 'production',
      }),
    /prohibited/i
  );

  // Test E: applyNativePermissions idempotency against isolated fixture directory
  const fixtureIosDir = path.join(tmpDir, 'ios', 'App', 'App');
  const fixtureAndroidDir = path.join(tmpDir, 'android');
  fs.mkdirSync(fixtureIosDir, { recursive: true });
  fs.mkdirSync(path.join(fixtureAndroidDir, 'app', 'src', 'main'), { recursive: true });

  fs.writeFileSync(
    path.join(fixtureIosDir, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleDisplayName</key><string>K-HeadSpa POS</string>
</dict></plist>`,
    'utf-8'
  );
  fs.writeFileSync(
    path.join(fixtureAndroidDir, 'app', 'src', 'main', 'AndroidManifest.xml'),
    `<manifest package="com.kheadspawellness.pos">
    <application android:label="K-HeadSpa POS">
    </application>
</manifest>`,
    'utf-8'
  );
  fs.writeFileSync(
    path.join(fixtureAndroidDir, 'variables.gradle'),
    `ext {\n    minSdkVersion = 23\n    targetSdkVersion = 35\n}\n`,
    'utf-8'
  );

  const firstRun = applyNativePermissions({
    iosAppDir: fixtureIosDir,
    androidDir: fixtureAndroidDir,
  });
  assert.strictEqual(firstRun.iosPatched, true);
  assert.strictEqual(firstRun.androidPatched, true);

  const entitlements = fs.readFileSync(path.join(fixtureIosDir, 'App.entitlements'), 'utf-8');
  assert.ok(entitlements.includes('com.apple.developer.proximity-reader.payment.acceptance'));

  const manifest1 = fs.readFileSync(
    path.join(fixtureAndroidDir, 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf-8'
  );
  assert.ok(manifest1.includes('android.permission.NFC'));
  assert.ok(manifest1.includes('android.permission.ACCESS_FINE_LOCATION'));

  const gradle1 = fs.readFileSync(path.join(fixtureAndroidDir, 'variables.gradle'), 'utf-8');
  assert.ok(gradle1.includes('minSdkVersion = 26'));

  // Run a second time to verify zero duplicate entries
  applyNativePermissions({
    iosAppDir: fixtureIosDir,
    androidDir: fixtureAndroidDir,
  });
  const manifest2 = fs.readFileSync(
    path.join(fixtureAndroidDir, 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf-8'
  );
  assert.strictEqual(
    manifest2.split('android.permission.NFC').length - 1,
    1,
    'NFC permission must not be duplicated on repeated sync'
  );

  console.log('mobile-pos automated tests: ALL PASS (lifecycle, reuse, lockout, native permissions idempotency)');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
