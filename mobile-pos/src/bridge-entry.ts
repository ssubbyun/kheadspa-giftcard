import { Capacitor } from '@capacitor/core';
import { StripeTerminal } from '@capacitor-community/stripe-terminal';
import { KHeadSpaTapToPayController } from './tap-to-pay-controller';

const rawPlatform = Capacitor.getPlatform();
const normalizedPlatform: 'ios' | 'android' | 'web' =
  rawPlatform === 'ios' ? 'ios' : rawPlatform === 'android' ? 'android' : 'web';

export function installKHeadSpaNativeTerminal(): KHeadSpaTapToPayController {
  const controller = new KHeadSpaTapToPayController({
    plugin: StripeTerminal,
    platform: normalizedPlatform,
    appEnv: 'staging',
  });

  if (typeof window !== 'undefined') {
    (window as unknown as { __kheadspaMobileController?: KHeadSpaTapToPayController }).__kheadspaMobileController =
      controller;
  }
  return controller;
}

installKHeadSpaNativeTerminal();
