import type { PluginListenerHandle } from '@capacitor/core';
import {
  TerminalConnectTypes,
  TerminalEventsEnum,
  type ReaderInterface,
  type StripeTerminalPlugin,
} from '@capacitor-community/stripe-terminal';

export interface TapToPayControllerConfig {
  plugin: StripeTerminalPlugin;
  platform: 'ios' | 'android' | 'web';
  appEnv?: 'staging' | 'production' | 'local';
  merchantDisplayName?: string;
}

export interface PrepareTapToPayParams {
  stripeTerminalLocationId?: string;
  simulated?: boolean;
  appEnv?: 'staging' | 'production' | 'local';
}

export interface CollectTapToPayParams {
  clientSecret: string;
  connectionTokenSecret?: string;
  stripeTerminalLocationId?: string;
  amountCents: number;
  simulated?: boolean;
  appEnv?: 'staging' | 'production' | 'local';
}

export interface CollectTapToPayResult {
  paymentIntentId: string;
  status: 'succeeded';
  readerSerialNumber?: string;
}

/**
 * Throws when someone attempts to use Stripe Terminal simulator mode on production.
 */
export function assertSimulatedTapToPayAllowed(
  simulated: boolean,
  appEnv: 'staging' | 'production' | 'local' = 'staging'
): void {
  if (simulated && appEnv === 'production') {
    throw new Error(
      'Simulated Tap to Pay mode is strictly prohibited in production builds.'
    );
  }
}

/**
 * Extracts PaymentIntent ID (`pi_...`) from a Stripe client_secret (`pi_xxx_secret_yyy`).
 */
export function extractPaymentIntentIdFromClientSecret(clientSecret: string): string {
  const clean = (clientSecret || '').trim();
  const idx = clean.indexOf('_secret_');
  const candidate = idx > 0 ? clean.slice(0, idx) : clean;
  if (!candidate.startsWith('pi_')) {
    throw new Error('Invalid Stripe PaymentIntent client_secret.');
  }
  return candidate;
}

/**
 * Coordinates the Capacitor Stripe Terminal Tap to Pay lifecycle:
 * initialize -> RequestedConnectionToken -> discoverReaders -> connectReader -> collect -> confirm.
 */
export class KHeadSpaTapToPayController {
  private readonly plugin: StripeTerminalPlugin;
  private readonly platform: 'ios' | 'android' | 'web';
  private readonly defaultEnv: 'staging' | 'production' | 'local';
  private readonly merchantDisplayName: string;

  private initialized = false;
  private initializedIsTest = false;
  private tokenListener: PluginListenerHandle | null = null;
  private pendingTokenSecret: string | null = null;
  private tokenFetcher: (() => Promise<string>) | null = null;
  private connectedReader: ReaderInterface | null = null;

  constructor(config: TapToPayControllerConfig) {
    this.plugin = config.plugin;
    this.platform = config.platform;
    this.defaultEnv = config.appEnv || 'staging';
    this.merchantDisplayName = config.merchantDisplayName || 'K-headspa & wellness';
  }

  async initialize(options?: {
    simulated?: boolean;
    appEnv?: 'staging' | 'production' | 'local';
    fetchConnectionToken?: () => Promise<string>;
  }): Promise<void> {
    const env = options?.appEnv || this.defaultEnv;
    const simulated = Boolean(options?.simulated);
    assertSimulatedTapToPayAllowed(simulated, env);

    if (options?.fetchConnectionToken) {
      this.tokenFetcher = options.fetchConnectionToken;
    }

    if (this.initialized && this.initializedIsTest === simulated) {
      return;
    }

    if (this.tokenListener) {
      await this.tokenListener.remove();
      this.tokenListener = null;
    }

    this.tokenListener = await this.plugin.addListener(
      TerminalEventsEnum.RequestedConnectionToken,
      async () => {
        try {
          if (this.pendingTokenSecret) {
            const oneTime = this.pendingTokenSecret;
            this.pendingTokenSecret = null;
            await this.plugin.setConnectionToken({ token: oneTime });
            return;
          }
          if (this.tokenFetcher) {
            const fetched = await this.tokenFetcher();
            if (fetched) {
              await this.plugin.setConnectionToken({ token: fetched });
            }
          }
        } catch (err) {
          console.error('[KHeadSpaTapToPay] ConnectionToken listener failed:', err);
        }
      }
    );

    await this.plugin.initialize({ isTest: simulated });

    if (this.platform === 'android' && typeof this.plugin.setTapToPayUxConfiguration === 'function') {
      await this.plugin.setTapToPayUxConfiguration({
        colors: {
          primary: '#775a19',
          success: '#061910',
        },
      });
    }

    this.initialized = true;
    this.initializedIsTest = simulated;
  }

  async prepareTapToPay(params: PrepareTapToPayParams): Promise<ReaderInterface> {
    const env = params.appEnv || this.defaultEnv;
    const simulated = Boolean(params.simulated);
    assertSimulatedTapToPayAllowed(simulated, env);

    await this.initialize({ simulated, appEnv: env });

    const current = await this.plugin.getConnectedReader();
    if (current?.reader && current.reader.simulated === simulated) {
      this.connectedReader = current.reader;
      return current.reader;
    }

    const discovery = await this.plugin.discoverReaders({
      type: TerminalConnectTypes.TapToPay,
      ...(params.stripeTerminalLocationId
        ? { locationId: params.stripeTerminalLocationId }
        : {}),
    });

    const reader = discovery.readers?.[0];
    if (!reader) {
      throw new Error('No built-in NFC Tap to Pay reader found on this device.');
    }

    await this.plugin.connectReader({
      reader,
      autoReconnectOnUnexpectedDisconnect: true,
      merchantDisplayName: this.merchantDisplayName,
    });
    this.connectedReader = reader;
    return reader;
  }

  async collectTapToPay(params: CollectTapToPayParams): Promise<CollectTapToPayResult> {
    if (!Number.isInteger(params.amountCents) || params.amountCents < 1) {
      throw new Error('Invalid integer amountCents for Tap to Pay.');
    }

    const env = params.appEnv || this.defaultEnv;
    const simulated = Boolean(params.simulated);
    assertSimulatedTapToPayAllowed(simulated, env);

    if (params.connectionTokenSecret) {
      this.pendingTokenSecret = params.connectionTokenSecret;
      if (this.initialized) {
        await this.plugin.setConnectionToken({ token: params.connectionTokenSecret });
      }
    }

    const reader = await this.prepareTapToPay({
      stripeTerminalLocationId: params.stripeTerminalLocationId,
      simulated,
      appEnv: env,
    });

    await this.plugin.collectPaymentMethod({
      paymentIntent: params.clientSecret,
    });
    await this.plugin.confirmPaymentIntent();

    return {
      paymentIntentId: extractPaymentIntentIdFromClientSecret(params.clientSecret),
      status: 'succeeded',
      readerSerialNumber: reader.serialNumber,
    };
  }

  async cancelCollect(): Promise<void> {
    await this.plugin.cancelCollectPaymentMethod();
  }

  getStatus() {
    return {
      supportsTapToPay: this.platform === 'ios' || this.platform === 'android',
      platform: this.platform,
      initialized: this.initialized,
      simulated: this.initializedIsTest,
      connectedReaderSerialNumber: this.connectedReader?.serialNumber || null,
    };
  }
}
