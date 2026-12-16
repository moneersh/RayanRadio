import type { Plugin } from 'vite';
import { adsTxt, readAdSenseConfig } from '../src/features/monetization/config';

/** Ownership verification without contacting Google or loading advertising scripts. */
export function adsenseIntegration(env: Record<string, string | undefined>): Plugin {
  const config = readAdSenseConfig(env);
  return {
    name: 'rayan-adsense',
    transformIndexHtml() {
      return config.publisherId ? [{ tag: 'meta', attrs: { name: 'google-adsense-account', content: config.publisherId }, injectTo: 'head' }] : [];
    },
    generateBundle() {
      const record = adsTxt(config);
      if (record) this.emitFile({ type: 'asset', fileName: 'ads.txt', source: record });
    },
  };
}
