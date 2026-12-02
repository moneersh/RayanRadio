export const PAGE_ID = '160133870515753';
export const APP_ID = '1195285190109115';
export const GRAPH_VERSION = 'v27.0';
export const WINDOW_MS = 24 * 60 * 60 * 1000;
export const NOTICE_VERSION = 'rayan-messenger-preferences-2026-12-02';
export const TOPICS = Object.freeze({
  breaking_news: 'الأخبار العاجلة',
  episodes: 'البرامج والحلقات',
  live: 'البث المباشر',
  weekly: 'النشرة الأسبوعية',
});
export const SUBSCRIBE_KEYWORDS = ['start', 'subscribe', 'اشتراك', 'الاشتراك', 'اشترك'];
export const UNSUBSCRIBE_KEYWORDS = ['stop', 'unsubscribe', 'إلغاء الاشتراك', 'الغاء الاشتراك', 'توقف', 'إلغاء', 'الغاء'];
export const WEBSITE = 'https://rayanfm.net/';

export function dailyLimit(env) {
  const limit = Number(env.MESSENGER_DAILY_SEND_LIMIT ?? 200);
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= 2000 ? limit : 0;
}

export function configurationStatus(env) {
  const pageReady = env.MESSENGER_PAGE_ID === PAGE_ID && env.MESSENGER_GRAPH_VERSION === GRAPH_VERSION && env.MESSENGER_APP_ID === APP_ID;
  const secretsReady = ['MESSENGER_APP_SECRET', 'MESSENGER_VERIFY_TOKEN', 'MESSENGER_ADMIN_SECRET', 'MESSENGER_PAGE_ACCESS_TOKEN']
    .every(name => typeof env[name] === 'string' && env[name].length >= (name === 'MESSENGER_ADMIN_SECRET' ? 32 : 16));
  const storageReady = Boolean(env.MESSENGER_DB?.prepare);
  const queueReady = Boolean(env.MESSENGER_QUEUE?.send);
  const dailySendLimit = dailyLimit(env);
  return {
    configured: pageReady && secretsReady && storageReady && queueReady && dailySendLimit > 0,
    pageId: PAGE_ID, appId: APP_ID, graphVersion: GRAPH_VERSION,
    sendEnabled: env.MESSENGER_SEND_ENABLED === 'true', dailySendLimit,
    testMode: typeof env.MESSENGER_TEST_RECIPIENTS === 'string' && Boolean(env.MESSENGER_TEST_RECIPIENTS.trim()),
    readiness: { page: pageReady, secrets: secretsReady, storage: storageReady, queue: queueReady },
  };
}

export function rules() {
  return {
    noticeVersion: NOTICE_VERSION,
    topics: Object.entries(TOPICS).map(([id, label]) => ({ id, label })),
    subscribeKeywords: SUBSCRIBE_KEYWORDS, unsubscribeKeywords: UNSUBSCRIBE_KEYWORDS,
    windowHours: 24,
  };
}
