import type { AppEnv } from '@/lib/barcode';
import type { BranchId } from '@/types/booking';

export type NativeTerminalPlatform = 'ios' | 'android' | 'web';
export type NativeTerminalMode = 'custom' | 'capacitor' | 'none';

export interface TapToPayCollectParams {
  clientSecret: string;
  connectionTokenSecret: string;
  stripeTerminalLocationId?: string;
  locationId?: BranchId;
  amountCents: number;
  simulated?: boolean;
  appEnv?: AppEnv;
}

export interface TapToPayCollectResult {
  paymentIntentId: string;
  cardBrand?: string;
  cardLast4?: string;
}

export interface NativeTerminalBridge {
  supportsTapToPay?: boolean;
  prepareTapToPay?: (params: {
    stripeTerminalLocationId?: string;
    locationId?: BranchId;
    simulated?: boolean;
    appEnv?: AppEnv;
  }) => Promise<void>;
  collectTapToPay?: (params: TapToPayCollectParams) => Promise<TapToPayCollectResult>;
  cancelCollect?: () => Promise<void>;
}

export interface NativeTerminalSnapshot {
  available: boolean;
  platform: NativeTerminalPlatform;
  mode: NativeTerminalMode;
  label: string;
}

export interface CapacitorStripeTerminalLike {
  addListener: (
    eventName: string,
    listenerFunc: () => void | Promise<void>
  ) => Promise<{ remove: () => Promise<void> }>;
  initialize: (options: { tokenProviderEndpoint?: string; isTest: boolean }) => Promise<void>;
  setConnectionToken: (options: { token: string }) => Promise<void>;
  discoverReaders: (options: {
    type: string;
    locationId?: string;
  }) => Promise<{ readers: Array<{ serialNumber: string; simulated?: boolean; [key: string]: unknown }> }>;
  getConnectedReader: () => Promise<{
    reader: { serialNumber: string; simulated?: boolean; [key: string]: unknown } | null;
  }>;
  connectReader: (options: {
    reader: Record<string, unknown>;
    autoReconnectOnUnexpectedDisconnect?: boolean;
    merchantDisplayName?: string;
  }) => Promise<void>;
  collectPaymentMethod: (options: { paymentIntent: string }) => Promise<void>;
  confirmPaymentIntent: () => Promise<void>;
  cancelCollectPaymentMethod?: () => Promise<void>;
  setTapToPayUxConfiguration?: (options: {
    colors?: { primary?: string; success?: string; error?: string };
  }) => Promise<void>;
}

interface CapacitorGlobalLike {
  getPlatform?: () => string;
  isNativePlatform?: () => boolean;
  Plugins?: {
    StripeTerminal?: CapacitorStripeTerminalLike;
  };
}

const SERVER_SNAPSHOT: NativeTerminalSnapshot = Object.freeze({
  available: false,
  platform: 'web',
  mode: 'none',
  label: '',
});

let cachedSnapshot: NativeTerminalSnapshot = SERVER_SNAPSHOT;
let cachedCapPluginRef: CapacitorStripeTerminalLike | null = null;
let cachedCapBridge: NativeTerminalBridge | null = null;

function extractPiIdFromClientSecret(clientSecret: string): string {
  const clean = (clientSecret || '').trim();
  const idx = clean.indexOf('_secret_');
  const candidate = idx > 0 ? clean.slice(0, idx) : clean;
  if (!candidate.startsWith('pi_')) {
    throw new Error('유효하지 않은 Stripe PaymentIntent clientSecret입니다.');
  }
  return candidate;
}

function normalizePlatform(raw?: string): NativeTerminalPlatform {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'ios') return 'ios';
  if (lower === 'android') return 'android';
  return 'web';
}

/**
 * Wraps the raw Capacitor `@capacitor-community/stripe-terminal` plugin inside
 * `NativeTerminalBridge` for direct in-WebView NFC Tap to Pay collection.
 */
export function createCapacitorWebViewBridge(
  plugin: CapacitorStripeTerminalLike,
  platform: NativeTerminalPlatform = 'ios'
): NativeTerminalBridge {
  let initialized = false;
  let initializedIsTest = false;
  let pendingTokenSecret: string | null = null;
  let listenerRegistered = false;

  const ensureInitialized = async (simulated: boolean, appEnv?: AppEnv) => {
    if (simulated && appEnv === 'production') {
      throw new Error('프로덕션 환경에서는 시뮬레이션 Tap to Pay를 실행할 수 없습니다.');
    }

    if (!listenerRegistered) {
      await plugin.addListener('terminalRequestedConnectionToken', async () => {
        if (pendingTokenSecret) {
          const secret = pendingTokenSecret;
          pendingTokenSecret = null;
          await plugin.setConnectionToken({ token: secret });
        }
      });
      listenerRegistered = true;
    }

    if (!initialized || initializedIsTest !== simulated) {
      await plugin.initialize({ isTest: simulated });
      if (platform === 'android' && typeof plugin.setTapToPayUxConfiguration === 'function') {
        await plugin.setTapToPayUxConfiguration({
          colors: { primary: '#775a19', success: '#061910' },
        });
      }
      initialized = true;
      initializedIsTest = simulated;
    }
  };

  const ensureConnectedReader = async (params: {
    stripeTerminalLocationId?: string;
    simulated?: boolean;
    appEnv?: AppEnv;
  }) => {
    const simulated = Boolean(params.simulated) && params.appEnv !== 'production';
    await ensureInitialized(simulated, params.appEnv);

    const existing = await plugin.getConnectedReader();
    if (existing?.reader && Boolean(existing.reader.simulated) === simulated) {
      return existing.reader;
    }

    const discovery = await plugin.discoverReaders({
      type: 'tap-to-pay',
      ...(params.stripeTerminalLocationId ? { locationId: params.stripeTerminalLocationId } : {}),
    });
    const reader = discovery.readers?.[0];
    if (!reader) {
      throw new Error('이 기기에서 Tap to Pay NFC 리더를 찾을 수 없습니다.');
    }

    await plugin.connectReader({
      reader,
      autoReconnectOnUnexpectedDisconnect: true,
      merchantDisplayName: 'K-headspa & wellness',
    });
    return reader;
  };

  return {
    supportsTapToPay: platform === 'ios' || platform === 'android',
    async prepareTapToPay(params) {
      await ensureConnectedReader(params);
    },
    async collectTapToPay(params) {
      if (!Number.isInteger(params.amountCents) || params.amountCents < 1) {
        throw new Error('Tap to Pay 결제 금액이 올바르지 않습니다.');
      }
      const simulated = Boolean(params.simulated);
      if (simulated && params.appEnv === 'production') {
        throw new Error('프로덕션 환경에서는 시뮬레이션 Tap to Pay를 실행할 수 없습니다.');
      }

      if (params.connectionTokenSecret) {
        pendingTokenSecret = params.connectionTokenSecret;
        if (initialized) {
          await plugin.setConnectionToken({ token: params.connectionTokenSecret });
        }
      }

      await ensureConnectedReader({
        stripeTerminalLocationId: params.stripeTerminalLocationId,
        simulated,
        appEnv: params.appEnv,
      });

      await plugin.collectPaymentMethod({ paymentIntent: params.clientSecret });
      await plugin.confirmPaymentIntent();

      return {
        paymentIntentId: extractPiIdFromClientSecret(params.clientSecret),
      };
    },
    async cancelCollect() {
      if (typeof plugin.cancelCollectPaymentMethod === 'function') {
        await plugin.cancelCollectPaymentMethod();
      }
    },
  };
}

export function subscribeNativeTerminalBridge(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const onEvent = () => callback();
  window.addEventListener('kheadspa:native-terminal-ready', onEvent);
  window.addEventListener('focus', onEvent);
  return () => {
    window.removeEventListener('kheadspa:native-terminal-ready', onEvent);
    window.removeEventListener('focus', onEvent);
  };
}

export function getNativeTerminalServerSnapshot(): NativeTerminalSnapshot {
  return SERVER_SNAPSHOT;
}

/**
 * Returns a memoized snapshot safe for React 19 `useSyncExternalStore` without allocating
 * a new object reference when nothing has changed.
 */
export function getNativeTerminalSnapshot(): NativeTerminalSnapshot {
  if (typeof window === 'undefined') {
    return SERVER_SNAPSHOT;
  }

  const win = window as unknown as {
    KHeadSpaNativeTerminal?: NativeTerminalBridge;
    Capacitor?: CapacitorGlobalLike;
  };

  let next: NativeTerminalSnapshot = SERVER_SNAPSHOT;

  if (win.KHeadSpaNativeTerminal?.supportsTapToPay) {
    const capPlat = normalizePlatform(win.Capacitor?.getPlatform?.());
    next = {
      available: true,
      platform: capPlat,
      mode: 'custom',
      label: capPlat === 'ios' ? 'iOS NFC (Bridge)' : capPlat === 'android' ? 'Android NFC (Bridge)' : 'Custom Tap to Pay Bridge',
    };
  } else if (
    win.Capacitor?.isNativePlatform?.() &&
    win.Capacitor?.Plugins?.StripeTerminal
  ) {
    const plat = normalizePlatform(win.Capacitor.getPlatform?.());
    if (plat === 'ios' || plat === 'android') {
      next = {
        available: true,
        platform: plat,
        mode: 'capacitor',
        label: plat === 'ios' ? 'iPhone Tap to Pay NFC' : 'Android Tap to Pay NFC',
      };
    }
  }

  if (
    cachedSnapshot.available === next.available &&
    cachedSnapshot.platform === next.platform &&
    cachedSnapshot.mode === next.mode &&
    cachedSnapshot.label === next.label
  ) {
    return cachedSnapshot;
  }

  cachedSnapshot = next;
  return cachedSnapshot;
}

/**
 * Resolves the active native Tap to Pay bridge instance (`window.KHeadSpaNativeTerminal`
 * or `@capacitor-community/stripe-terminal` inside Capacitor).
 */
export function resolveActiveNativeTerminalBridge(): {
  snapshot: NativeTerminalSnapshot;
  bridge: NativeTerminalBridge | null;
} {
  const snapshot = getNativeTerminalSnapshot();
  if (!snapshot.available || typeof window === 'undefined') {
    return { snapshot, bridge: null };
  }

  const win = window as unknown as {
    KHeadSpaNativeTerminal?: NativeTerminalBridge;
    Capacitor?: CapacitorGlobalLike;
  };

  if (snapshot.mode === 'custom' && win.KHeadSpaNativeTerminal) {
    return { snapshot, bridge: win.KHeadSpaNativeTerminal };
  }

  const plugin = win.Capacitor?.Plugins?.StripeTerminal;
  if (snapshot.mode === 'capacitor' && plugin) {
    if (cachedCapPluginRef !== plugin || !cachedCapBridge) {
      cachedCapPluginRef = plugin;
      cachedCapBridge = createCapacitorWebViewBridge(plugin, snapshot.platform);
    }
    return { snapshot, bridge: cachedCapBridge };
  }

  return { snapshot: SERVER_SNAPSHOT, bridge: null };
}
