import { TOPICS, NOTICE_VERSION, SUBSCRIBE_KEYWORDS, UNSUBSCRIBE_KEYWORDS, WEBSITE, WINDOW_MS } from './config.mjs';
import { normalizeKeyword } from './webhook.mjs';

const reply = (title, payload) => ({ content_type: 'text', title, payload });
const menuReply = reply('القائمة الرئيسية', 'RAYAN:MENU:v1');
const unsubscribeReply = reply('إلغاء الاشتراك', 'RAYAN:UNSUBSCRIBE:v1');
export function welcomeMessage(text) {
  return { text: text || `أهلاً وسهلاً بكم في ريان FM 90.2 💙\nنغمة على كل وتر\n\nهذه محادثة آلية. اختاروا المحتوى الذي يهمكم، ثم أكدوا حفظ تفضيلاتكم. يخضع إرسال التحديثات لقواعد الماسنجر ولا يمنح هذا الاختيار إذناً للرسائل التسويقية المدفوعة.\n\nيمكنكم إلغاء الاشتراك بكتابة «إلغاء الاشتراك» أو STOP.\n${WEBSITE}`,
    quick_replies: [
      ...Object.entries(TOPICS).map(([id, label]) => reply(label, `RAYAN:TOPIC:${id}:v1`)),
      reply('زيارة الموقع', 'RAYAN:WEBSITE:v1'), reply('تعديل التفضيلات', 'RAYAN:PREFERENCES:v1'), unsubscribeReply,
    ] };
}

export function confirmationMessage(topic) {
  return { text: `هل توافقون على حفظ اهتمامكم بفئة «${TOPICS[topic]}» واستلام التحديثات المسموح بها عبر الماسنجر؟\n\nيمكنكم إلغاء الاشتراك في أي وقت. هذا الاختيار لا يمنح إذناً منفصلاً للرسائل التسويقية المدفوعة من Meta.`,
    quick_replies: [reply('أوافق', `RAYAN:CONFIRM:${topic}:v1`), reply('رجوع', 'RAYAN:MENU:v1')] };
}

export function preferenceMessage() {
  return { text: 'لإيقاف فئة واحدة، اختاروها أدناه. تبقى الفئات الأخرى محفوظة. يمكنكم أيضاً إلغاء الاشتراك في جميع التحديثات.',
    quick_replies: [...Object.entries(TOPICS).map(([id, label]) => reply(label, `RAYAN:REMOVE:${id}:v1`)), menuReply, unsubscribeReply] };
}

export function websiteMessage() {
  return { attachment: { type: 'template', payload: { template_type: 'button', text: 'تابعوا أخبار وبرامج ريان FM والبث المباشر على موقعنا الرسمي.',
    buttons: [{ type: 'web_url', title: 'زيارة الموقع', url: WEBSITE }] } }, quick_replies: [menuReply, unsubscribeReply] };
}

export function createConversation({ store, now = Date.now } = {}) {
  return {
    async process(event) {
      const eventAt = Number(event.eventAt ?? event.event_at);
      if (!Number.isFinite(eventAt) || eventAt > now() + 60_000 || eventAt <= now() - WINDOW_MS) return;
      const pageId = event.pageId ?? event.page_id;
      const psid = event.psid;
      const payload = event.payload || '';
      const keyword = normalizeKeyword(event.text);
      const info = { pageId, psid, eventAt, eventId: event.id, noticeVersion: NOTICE_VERSION, source: 'messenger_interaction' };
      let message, reason = 'reply';
      if (event.unsubscribe || payload === 'RAYAN:UNSUBSCRIBE:v1' || UNSUBSCRIBE_KEYWORDS.includes(keyword)) {
        await store.unsubscribeContact(info);
        message = { text: 'تم إلغاء اشتراككم في تحديثات ريان FM وإزالة جميع فئات المتابعة. 💙\nللعودة، اكتبوا «اشتراك» أو اضغطوا الزر أدناه.', quick_replies: [reply('الاشتراك مجددًا', 'RAYAN:START:v1')] };
        reason = 'optout_ack';
      } else if (payload === 'GET_STARTED' || payload === 'RAYAN:START:v1' || SUBSCRIBE_KEYWORDS.includes(keyword)) {
        if (await store.subscribeContact(info) === false) return;
        const templates = await store.listTemplates();
        message = welcomeMessage((templates.templates || templates).find(item => item.id === 'welcome')?.text);
      } else if (/^RAYAN:CONFIRM:(breaking_news|episodes|live|weekly):v1$/.test(payload)) {
        const topic = payload.split(':')[2];
        const confirmed = await store.confirmTopic({ ...info, topic });
        if (confirmed === false) return;
        message = { text: `تم حفظ اختياركم: ${TOPICS[topic]} 💙\nيمكنكم اختيار فئة أخرى أو إلغاء الاشتراك في أي وقت.`, quick_replies: [menuReply, reply('تعديل التفضيلات', 'RAYAN:PREFERENCES:v1'), unsubscribeReply] };
      } else if (/^RAYAN:REMOVE:(breaking_news|episodes|live|weekly):v1$/.test(payload)) {
        const topic = payload.split(':')[2];
        if (await store.removeTopic({ ...info, topic }) === false) return;
        message = { text: `تم إيقاف متابعة فئة «${TOPICS[topic]}».`, quick_replies: [menuReply, unsubscribeReply] };
      } else {
        const contact = await store.getContact({ pageId, psid });
        // Unrelated input never restarts an opted-out subscription.
        if (!contact || contact.status === 'unsubscribed') return;
        const typedTopic = Object.keys(TOPICS).find(id => normalizeKeyword(TOPICS[id]) === keyword);
        if (/^RAYAN:TOPIC:(breaking_news|episodes|live|weekly):v1$/.test(payload)) message = confirmationMessage(payload.split(':')[2]);
        else if (typedTopic) message = confirmationMessage(typedTopic);
        else if (payload === 'RAYAN:PREFERENCES:v1') message = preferenceMessage();
        else if (payload === 'RAYAN:WEBSITE:v1') message = websiteMessage();
        else if (payload === 'RAYAN:MENU:v1' || ['القائمة', 'تفضيلات', 'menu'].includes(keyword)) message = welcomeMessage();
        else message = { text: 'أهلاً بكم في ريان FM. يمكنكم فتح القائمة لاختيار المحتوى أو كتابة STOP لإلغاء الاشتراك.', quick_replies: [menuReply, unsubscribeReply] };
      }
      return store.enqueueResponse({ dedupeKey: `reply:${event.id}`, pageId, psid, eventAt, reason, message });
    },
  };
}
