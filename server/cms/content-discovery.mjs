import { createPublishingDiscovery } from './publishing-discovery.mjs';
import { readContentFeedSnapshot, renderContentFeed } from './content-feeds.mjs';
import { ProgramsStore } from './programs.mjs';
import { HrStore } from './hr/store.mjs';
import { CmsStore } from './store.mjs';

/** Share one public editorial snapshot across the two languages in each tick. */
export function createContentDiscovery({ now = Date.now, logger = console, fetcher = fetch,
  snapshotReader = env => readContentFeedSnapshot(new ProgramsStore(env.CMS_DB, { now }), new HrStore(env.CMS_DB, { now }), { now, contentStore: new CmsStore(env.CMS_DB, { now }) }),
} = {}) {
  return { async synchronize(env) {
    let snapshot;
    const discovery = createPublishingDiscovery({ now, logger, fetcher, channel: 'content',
      feedReader: async (url, context, options) => {
        snapshot ||= Promise.resolve().then(() => snapshotReader(context));
        return renderContentFeed(new Request(url, { signal: options.signal }), await snapshot, { now });
      },
    });
    return discovery.synchronize(env);
  } };
}
