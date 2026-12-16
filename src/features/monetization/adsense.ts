import { readAdSenseConfig } from './config';

export const adSenseConfig = readAdSenseConfig(import.meta.env);

type AdQueue = { push: (request: Record<string, never>) => unknown };
type AdWindow = Window & { adsbygoogle?: AdQueue };

export function isProductionAdvertisingOrigin(location: Location): boolean {
  return location.protocol === 'https:' && ['rayanfm.net', 'www.rayanfm.net'].includes(location.hostname);
}

/** Called only by a mounted, eligible manual slot. The certified CMP manages ad consent. */
export function requestAd(config = adSenseConfig): void {
  if (!config.enabled || typeof window === 'undefined' || !isProductionAdvertisingOrigin(window.location)) return;
  const adWindow = window as AdWindow;
  const id = 'rayan-adsense-script';
  if (!document.getElementById(id)) {
    const script = document.createElement('script');
    script.id = id;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${config.publisherId}`;
    document.head.append(script);
  }
  const queue = adWindow.adsbygoogle ||= [] as Record<string, never>[];
  queue.push({});
}
