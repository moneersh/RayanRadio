<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { detectArticleLanguage } from '../../shared/article-language.mjs';
import type { AdminSession } from './types';
import { announcementAccess, announcementPublish, newsroomApi, newsroomFailure, newsroomOwner, translate,
  type NewsroomAnnouncement, type NewsroomAnnouncementDraft, type NewsroomAnnouncementList, type NewsroomLocale } from './newsroom';

const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const allowed = computed(() => announcementAccess(props.session));
const owner = computed(() => newsroomOwner(props.session));
const serverCanPublish = ref(false);
const canPublish = computed(() => announcementPublish(props.session) && serverCanPublish.value);
const announcements = ref<NewsroomAnnouncement[]>([]);
const live = ref<NewsroomAnnouncementList['live']>({ announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, revision: 0 });
const selected = ref<NewsroomAnnouncement | null>(null);
const form = reactive<NewsroomAnnouncementDraft>({ name: '', text: '', announcementEnabled: true, liveNow: false });
const baseline = ref(JSON.stringify(form));
const dirty = computed(() => JSON.stringify(form) !== baseline.value);
const own = computed(() => !selected.value || selected.value.authorEmail.toLowerCase() === props.session?.email?.toLowerCase());
const editable = computed(() => allowed.value && own.value && (!selected.value || ['draft', 'changes_requested', 'unpublished'].includes(selected.value.state)));
const confirmation = ref<'delete' | 'unpublish' | null>(null);
const detectedLanguage = computed(() => detectArticleLanguage(form.text));
const sourceFor = (value: NewsroomAnnouncement) => typeof value.sourceText === 'string' ? value.sourceText
  : value.sourceLanguage === 'ar' ? value.announcementAr : value.sourceLanguage === 'en' ? value.announcementEn
    : props.locale === 'ar' ? value.announcementAr || value.announcementEn : value.announcementEn || value.announcementAr;
const nameFor = (value: NewsroomAnnouncement) => value.name?.trim() || (value.sourceText || value.announcementEn || value.announcementAr).slice(0, 80) || t('Announcement ', 'إعلان ') + value.id.slice(0, 8);
const translationFor = (value: NewsroomAnnouncement) => value.translationStatus || (value.announcementAr.trim() && value.announcementEn.trim() ? 'current' : sourceFor(value).trim() ? 'unknown' : 'empty');
const sourceMatches = computed(() => !!selected.value && form.text === sourceFor(selected.value));
const translationReady = computed(() => !form.announcementEnabled || !!selected.value && sourceMatches.value && translationFor(selected.value) === 'current'
  && Boolean(selected.value.announcementAr.trim() && selected.value.announcementEn.trim()));
const canSubmit = computed(() => Boolean(!owner.value && selected.value && editable.value && !dirty.value && translationReady.value));
const publishEligible = computed(() => Boolean(selected.value && canPublish.value && selected.value.state !== 'published'
  && (own.value || owner.value && selected.value.state === 'in_review')));
const canPublishSelected = computed(() => publishEligible.value && !dirty.value && translationReady.value);
const canReturn = computed(() => owner.value && selected.value?.state === 'in_review');
const mayManageSelected = computed(() => Boolean(selected.value && (owner.value || own.value)));
const canUnpublish = computed(() => mayManageSelected.value && canPublish.value && selected.value?.state === 'published' && selected.value.isLive === true);
const deleteBlockedByLive = computed(() => selected.value?.state === 'published' && selected.value.isLive !== false);
const loading = ref(false);
const operation = ref('');
const problem = ref('');
const notice = ref('');
const feedback = ref('');
const pending = computed(() => announcements.value.filter(value => value.state === 'in_review'));
const busy = computed(() => loading.value || Boolean(operation.value));
const languageLabel = (language: 'ar' | 'en' | null) => language === 'ar' ? t('Arabic', 'العربية') : language === 'en' ? t('English', 'الإنجليزية') : t('Not detected yet', 'لم تُكتشف بعد');
const preview = computed(() => ({ ar: detectedLanguage.value === 'ar' ? form.text : sourceMatches.value ? selected.value?.announcementAr || '' : '',
  en: detectedLanguage.value === 'en' ? form.text : sourceMatches.value ? selected.value?.announcementEn || '' : '' }));
const translationMessage = computed(() => operation.value === 'save' && detectedLanguage.value ? t('Saving your original and preparing the translation…', 'جارٍ حفظ النص الأصلي وإعداد الترجمة…')
  : dirty.value ? t('Save to prepare the other language. Your original text is kept.', 'احفظ لإعداد اللغة الأخرى. سيُحتفَظ بنصك الأصلي.')
    : selected.value && translationFor(selected.value) === 'current' ? t('Both language versions are ready. Review them before publication.', 'النسختان جاهزتان. راجعهما قبل النشر.')
      : selected.value && translationFor(selected.value) === 'failed' ? t('Your original is saved. Translation could not be completed; save the draft again to retry.', 'تم حفظ النص الأصلي. تعذّر إكمال الترجمة؛ احفظ المسودة مجدداً لإعادة المحاولة.')
        : form.text.trim() && !detectedLanguage.value ? t('Write Arabic or English text so its language can be detected.', 'اكتب نصاً بالعربية أو الإنجليزية لاكتشاف لغته.')
          : t('Arabic or English is detected automatically. Translation runs when you save.', 'تُكتشَف العربية أو الإنجليزية تلقائياً، وتُجهَّز الترجمة عند الحفظ.'));
let alive = true;
let controller: AbortController | undefined;
const stateLabel = (state: NewsroomAnnouncement['state']) => ({ draft: t('Draft', 'مسودة'), in_review: t('Waiting for owner', 'بانتظار المالك'),
  published: t('Published', 'منشور'), changes_requested: t('Changes requested', 'تعديلات مطلوبة'), unpublished: t('Unpublished', 'غير منشور') })[state];
watch(dirty, value => { if (value) confirmation.value = null; });
function use(value: NewsroomAnnouncement | null) {
  selected.value = value; feedback.value = ''; confirmation.value = null;
  Object.assign(form, value ? { name: nameFor(value), text: sourceFor(value), announcementEnabled: value.announcementEnabled, liveNow: value.liveNow }
    : { name: '', text: '', announcementEnabled: true, liveNow: false });
  baseline.value = JSON.stringify(form);
}
function open(value: NewsroomAnnouncement | null) {
  if (busy.value) return;
  if (dirty.value) { problem.value = t('Save or discard your draft before opening another announcement.', 'احفظ المسودة أو تجاهل تعديلاتها قبل فتح إعلان آخر.'); return; }
  problem.value = ''; notice.value = ''; use(value);
}
function copySelected() {
  if (!selected.value || busy.value || dirty.value) return;
  const current = selected.value;
  use(null); Object.assign(form, { name: (nameFor(current) + t(' (copy)', ' (نسخة)')).slice(0, 120), text: sourceFor(current), announcementEnabled: current.announcementEnabled, liveNow: current.liveNow });
  problem.value = ''; notice.value = t('A new copy is ready to save. The original stays unchanged.', 'نسخة جديدة جاهزة للحفظ. يبقى الأصل كما هو.');
}
async function load() {
  if (!allowed.value || loading.value) return;
  loading.value = true; problem.value = ''; controller?.abort(); controller = new AbortController();
  try {
    const result = await newsroomApi.announcements(controller.signal);
    if (!alive) return;
    announcements.value = result.announcements; live.value = result.live; serverCanPublish.value = result.canPublish === true;
    if (dirty.value) notice.value = t('Saved announcements refreshed. Your unsaved draft is kept.', 'تم تحديث الإعلانات المحفوظة والاحتفاظ بمسودتك غير المحفوظة.');
    else if (selected.value) { const current = result.announcements.find(value => value.id === selected.value?.id); if (current) use(current); else use(null); }
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) loading.value = false; }
}
function updateSaved(value: NewsroomAnnouncement) {
  const index = announcements.value.findIndex(item => item.id === value.id);
  if (index < 0) announcements.value.unshift(value); else announcements.value.splice(index, 1, value);
  use(value);
}
async function save() {
  if (!editable.value || busy.value || live.value.revision < 1) return;
  if (!form.name.trim()) { problem.value = t('Add an announcement name before saving.', 'أضف اسماً للإعلان قبل الحفظ.'); return; }
  operation.value = 'save'; problem.value = ''; notice.value = '';
  const draft = { ...form, name: form.name.trim(), liveRevision: live.value.revision };
  try {
    const result = selected.value ? await newsroomApi.saveAnnouncement(selected.value.id, { ...draft, revision: selected.value.revision }) : await newsroomApi.createAnnouncement(draft);
    if (!alive) return;
    updateSaved(result.announcement); notice.value = t('Draft saved. The public banner has not changed.', 'تم حفظ المسودة. لم يتغيّر شريط الموقع.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
async function act(action: 'submit' | 'publish' | 'return') {
  if (!selected.value || busy.value || dirty.value || action === 'submit' && !canSubmit.value || action === 'publish' && !canPublishSelected.value || action === 'return' && !canReturn.value) return;
  if (action === 'return' && !feedback.value.trim()) { problem.value = t('Add feedback before requesting changes.', 'أضف ملاحظات قبل طلب التعديلات.'); return; }
  operation.value = action; problem.value = ''; notice.value = '';
  const current = selected.value;
  try {
    if (action === 'publish') {
      const result = await newsroomApi.publishAnnouncement(current.id, current.revision, live.value.revision);
      if (!alive) return;
      live.value = result.live; announcements.value = announcements.value.map(value => ({ ...value, isLive: false })); updateSaved(result.announcement); notice.value = t('Announcement published to the website.', 'تم نشر الإعلان على الموقع.');
    } else {
      const result = action === 'submit' ? await newsroomApi.submitAnnouncement(current.id, current.revision)
        : await newsroomApi.returnAnnouncement(current.id, current.revision, feedback.value.trim());
      if (!alive) return;
      updateSaved(result.announcement); notice.value = action === 'submit' ? t('Sent to the owner for review.', 'تم إرسال الإعلان إلى المالك للمراجعة.') : t('Changes requested. The author will be notified.', 'تم طلب التعديلات وسيُبلَّغ صاحب الإعلان.');
    }
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
function prepareLifecycle(action: 'delete' | 'unpublish') {
  if (busy.value || dirty.value || !mayManageSelected.value || action === 'unpublish' && !canUnpublish.value || action === 'delete' && deleteBlockedByLive.value) return;
  confirmation.value = action; problem.value = ''; notice.value = '';
}
async function lifecycle(action: 'delete' | 'unpublish') {
  if (!selected.value || confirmation.value !== action || busy.value || dirty.value || !mayManageSelected.value || action === 'unpublish' && !canUnpublish.value || action === 'delete' && deleteBlockedByLive.value) return;
  operation.value = action; problem.value = ''; notice.value = '';
  const current = selected.value;
  try {
    if (action === 'unpublish') {
      const result = await newsroomApi.unpublishAnnouncement(current.id, current.revision, live.value.revision);
      if (!alive) return;
      live.value = result.live; updateSaved(result.announcement); notice.value = t('Announcement unpublished. It remains in the saved history.', 'تم إلغاء نشر الإعلان. ما زال محفوظاً في السجل.');
    } else {
      const result = await newsroomApi.deleteAnnouncement(current.id, current.revision);
      if (!alive) return;
      if (result.deleted !== true || result.id !== current.id) throw new Error('deletion_unconfirmed');
      announcements.value = announcements.value.filter(value => value.id !== current.id); use(null); notice.value = t('Announcement deleted from the library.', 'تم حذف الإعلان من المكتبة.');
    }
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) { operation.value = ''; confirmation.value = null; } }
}
function beforeUnload(event: BeforeUnloadEvent) { if (dirty.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(() => { window.addEventListener('beforeunload', beforeUnload); void load(); });
onBeforeUnmount(() => { alive = false; controller?.abort(); window.removeEventListener('beforeunload', beforeUnload); });
</script>

<template>
  <section
    class="newsroom-panel"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="newsroom-announcements-title"
  >
    <header class="newsroom-page-heading">
      <div>
        <p class="newsroom-eyebrow">
          {{ t('Rayan FM · Newsroom', 'الريّان · غرفة الأخبار') }}
        </p>
        <h1 id="newsroom-announcements-title">
          {{ t('Announcements', 'الإعلانات') }}
        </h1>
        <p>{{ owner ? t('Prepare, review and manage the website’s announcements and live status.', 'جهّز إعلانات الموقع وحالة البث وراجعها وأدرها.') : t('Prepare a website announcement, send it to the owner, or publish with your assigned permission.', 'جهّز إعلان الموقع وأرسله إلى المالك أو انشره وفق صلاحيتك.') }}</p>
      </div>
      <button
        class="button button-secondary"
        type="button"
        :disabled="busy || !allowed"
        @click="load"
      >
        {{ t('Reload', 'إعادة التحميل') }}
      </button>
    </header>
    <p
      v-if="!allowed"
      class="newsroom-error"
      role="alert"
    >
      {{ t('Announcements are available to the platform owner and admins.', 'الإعلانات متاحة لمالك المنصة والمسؤولين.') }}
    </p>
    <template v-else>
      <p
        v-if="problem"
        class="newsroom-error"
        role="alert"
      >
        {{ problem }}
      </p>
      <p
        v-if="notice"
        class="newsroom-notice"
        role="status"
      >
        {{ notice }}
      </p>
      <p
        v-if="loading"
        role="status"
      >
        {{ t('Loading announcements…', 'جارٍ تحميل الإعلانات…') }}
      </p>
      <aside
        class="newsroom-card announcement-live"
        aria-labelledby="announcement-live-title"
      >
        <h2 id="announcement-live-title">
          {{ t('Currently on the website', 'المعروض حالياً على الموقع') }}
        </h2>
        <p>{{ live.announcementEnabled ? t('Announcement banner visible', 'شريط الإعلان ظاهر') : t('Announcement banner hidden', 'شريط الإعلان مخفي') }} · {{ live.liveNow ? t('LIVE NOW shown', 'مباشر الآن ظاهر') : t('LIVE NOW hidden', 'مباشر الآن مخفي') }}</p>
        <p
          v-if="live.announcementAr"
          dir="rtl"
          lang="ar"
        >
          {{ live.announcementAr }}
        </p>
        <p
          v-if="live.announcementEn"
          dir="ltr"
          lang="en"
        >
          {{ live.announcementEn }}
        </p>
        <p class="newsroom-help">
          {{ t('Publishing replaces this banner and live status. Saving a draft keeps the website unchanged.', 'يستبدل النشر هذا الشريط وحالة البث. حفظ المسودة يُبقي الموقع كما هو.') }}
        </p>
      </aside>
      <div class="newsroom-management-grid announcement-grid">
        <aside
          class="newsroom-card"
          aria-labelledby="announcement-library-title"
        >
          <h2 id="announcement-library-title">
            {{ owner ? t('Announcement requests and drafts', 'طلبات الإعلانات والمسودات') : t('My announcements', 'إعلاناتي') }}
          </h2>
          <p
            v-if="owner"
            class="newsroom-help"
          >
            {{ t('Awaiting your review:', 'بانتظار مراجعتك:') }} {{ pending.length }}
          </p>
          <button
            class="button button-secondary"
            type="button"
            :disabled="busy"
            @click="open(null)"
          >
            {{ t('New announcement', 'إعلان جديد') }}
          </button>
          <ul class="newsroom-member-list announcement-list">
            <li
              v-for="item in announcements"
              :key="item.id"
            >
              <button
                class="announcement-list-item"
                type="button"
                :disabled="busy"
                :aria-pressed="selected?.id === item.id"
                @click="open(item)"
              >
                <strong>{{ nameFor(item) }}</strong>
                <span>{{ stateLabel(item.state) }}</span>
                <span v-if="item.isLive">{{ t('Currently live', 'ظاهر حالياً') }}</span>
                <small
                  v-if="owner"
                  dir="ltr"
                >{{ item.authorEmail }}</small>
              </button>
            </li>
          </ul>
          <p
            v-if="!loading && !announcements.length"
            class="newsroom-help"
          >
            {{ t('No saved announcements yet.', 'لا توجد إعلانات محفوظة بعد.') }}
          </p>
        </aside>
        <form
          class="newsroom-card"
          @submit.prevent="save"
        >
          <h2>{{ selected ? stateLabel(selected.state) : t('New announcement', 'إعلان جديد') }}{{ dirty ? t(' · Unsaved', ' · غير محفوظ') : '' }}</h2>
          <p
            v-if="selected?.feedback"
            class="announcement-feedback"
          >
            {{ selected.feedback }}
          </p>
          <fieldset :disabled="!editable || busy">
            <label for="announcement-name">{{ t('Announcement name', 'اسم الإعلان') }}</label>
            <input
              id="announcement-name"
              v-model="form.name"
              maxlength="120"
              required
            >
            <p class="newsroom-help">
              {{ t('Use a clear name for the saved library. This name is not shown in the public banner.', 'اختر اسماً واضحاً للمكتبة المحفوظة. لا يظهر هذا الاسم في شريط الموقع.') }}
            </p>
            <label class="newsroom-check"><input
              id="announcement-enabled"
              v-model="form.announcementEnabled"
              type="checkbox"
            >{{ t('Show announcement banner', 'إظهار شريط الإعلان') }}</label>
            <label for="announcement-text">{{ t('Announcement text', 'نص الإعلان') }}</label>
            <textarea
              id="announcement-text"
              v-model="form.text"
              :dir="detectedLanguage === 'ar' ? 'rtl' : detectedLanguage === 'en' ? 'ltr' : 'auto'"
              :lang="detectedLanguage || undefined"
              maxlength="500"
              rows="4"
            />
            <p class="newsroom-help">
              {{ t('Detected writing language:', 'لغة الكتابة المكتشفة:') }} <strong>{{ languageLabel(detectedLanguage) }}</strong>
            </p>
            <label class="newsroom-check"><input
              id="announcement-live-now"
              v-model="form.liveNow"
              type="checkbox"
            >{{ t('Show “LIVE NOW” status', 'إظهار حالة «مباشر الآن»') }}</label>
            <p class="newsroom-help">
              {{ t('Write in Arabic or English. Save prepares the other language automatically while keeping your original.', 'اكتب بالعربية أو الإنجليزية. يُجهِّز الحفظ اللغة الأخرى تلقائياً مع الاحتفاظ بنصك الأصلي.') }}
            </p>
          </fieldset>
          <section
            class="announcement-translation"
            aria-labelledby="announcement-translation-title"
            aria-live="polite"
          >
            <h3 id="announcement-translation-title">
              {{ t('Language previews', 'معاينة اللغتين') }}
            </h3>
            <p
              class="newsroom-help"
              :role="operation === 'save' ? 'status' : undefined"
            >
              {{ translationMessage }}
            </p>
            <div class="announcement-language-previews">
              <article
                lang="ar"
                dir="rtl"
              >
                <h4>{{ t('Arabic', 'العربية') }}{{ detectedLanguage === 'ar' ? t(' · Original', ' · النص الأصلي') : '' }}</h4><p>{{ preview.ar || t('Save to prepare the Arabic version.', 'احفظ لإعداد النسخة العربية.') }}</p>
              </article>
              <article
                lang="en"
                dir="ltr"
              >
                <h4>{{ t('English', 'الإنجليزية') }}{{ detectedLanguage === 'en' ? t(' · Original', ' · النص الأصلي') : '' }}</h4><p>{{ preview.en || t('Save to prepare the English version.', 'احفظ لإعداد النسخة الإنجليزية.') }}</p>
              </article>
            </div>
          </section>
          <div class="newsroom-actions">
            <button
              v-if="editable"
              class="button button-primary"
              type="submit"
              :disabled="busy || live.revision < 1"
            >
              {{ operation === 'save' ? detectedLanguage ? t('Saving and translating…', 'جارٍ الحفظ والترجمة…') : t('Saving…', 'جارٍ الحفظ…') : t('Save draft', 'حفظ المسودة') }}
            </button>
            <button
              v-if="editable && dirty"
              class="button button-secondary"
              type="button"
              :disabled="busy"
              @click="use(selected)"
            >
              {{ t('Discard unsaved changes', 'تجاهل التعديلات غير المحفوظة') }}
            </button>
            <button
              v-if="selected && editable && !owner"
              class="button button-secondary"
              type="button"
              :disabled="busy || !canSubmit"
              @click="act('submit')"
            >
              {{ t('Send to owner', 'إرسال إلى المالك') }}
            </button>
            <button
              v-if="publishEligible"
              class="button button-primary"
              type="button"
              :disabled="busy || !canPublishSelected"
              @click="act('publish')"
            >
              {{ owner && selected?.state === 'in_review' ? t('Approve and publish', 'الموافقة والنشر') : t('Publish now', 'نشر الآن') }}
            </button>
          </div>
          <p
            v-if="dirty"
            class="newsroom-help"
          >
            {{ t('Save your draft before sending it for review or publishing.', 'احفظ المسودة قبل إرسالها للمراجعة أو نشرها.') }}
          </p>
          <p
            v-else-if="!owner && !canPublish"
            class="newsroom-help"
          >
            {{ t('Owner approval is required for your announcements. Send a saved draft to the owner.', 'تحتاج إعلاناتك إلى موافقة المالك. أرسل مسودة محفوظة إلى المالك.') }}
          </p>
          <p
            v-if="selected?.state === 'published'"
            class="newsroom-help"
          >
            {{ t('Published history is read-only. Create a copy to reuse this announcement.', 'سجل النشر للقراءة فقط. أنشئ نسخة لإعادة استخدام هذا الإعلان.') }}
          </p>
          <div
            v-if="mayManageSelected"
            class="newsroom-actions announcement-lifecycle"
          >
            <button
              v-if="selected && ['published', 'unpublished'].includes(selected.state)"
              class="button button-secondary"
              type="button"
              :disabled="busy || dirty"
              @click="copySelected"
            >
              {{ t('Create a copy', 'إنشاء نسخة') }}
            </button>
            <button
              v-if="canUnpublish"
              class="button button-secondary"
              type="button"
              :disabled="busy || dirty"
              @click="prepareLifecycle('unpublish')"
            >
              {{ t('Unpublish', 'إلغاء النشر') }}
            </button>
            <button
              class="button button-secondary"
              type="button"
              :disabled="busy || dirty || deleteBlockedByLive"
              @click="prepareLifecycle('delete')"
            >
              {{ t('Delete announcement', 'حذف الإعلان') }}
            </button>
          </div>
          <p
            v-if="mayManageSelected && deleteBlockedByLive"
            class="newsroom-help"
          >
            {{ selected?.isLive ? t('Unpublish this live announcement before deleting it.', 'ألغِ نشر الإعلان الظاهر قبل حذفه.') : t('Reload to confirm whether this published version is still live before deleting it.', 'أعد التحميل للتحقق مما إذا كانت هذه النسخة ما زالت ظاهرة قبل حذفها.') }}
          </p>
          <section
            v-if="confirmation && selected"
            class="announcement-confirmation"
            aria-live="polite"
          >
            <p>{{ confirmation === 'unpublish' ? t('Unpublish this announcement from the website? It will stay in the saved history.', 'هل تريد إلغاء نشر الإعلان من الموقع؟ سيبقى محفوظاً في السجل.') : t('Delete this saved announcement from the library?', 'هل تريد حذف هذا الإعلان المحفوظ من المكتبة؟') }} <strong>{{ nameFor(selected) }}</strong></p>
            <div class="newsroom-actions">
              <button
                class="button button-primary"
                type="button"
                :disabled="busy || dirty"
                @click="lifecycle(confirmation)"
              >
                {{ confirmation === 'unpublish' ? t('Confirm unpublish', 'تأكيد إلغاء النشر') : t('Confirm delete', 'تأكيد الحذف') }}
              </button>
              <button
                class="button button-secondary"
                type="button"
                :disabled="busy"
                @click="confirmation = null"
              >
                {{ t('Cancel', 'إلغاء') }}
              </button>
            </div>
          </section>
          <p
            v-if="selected?.state === 'in_review' && !owner"
            class="newsroom-help"
          >
            {{ t('Waiting for the owner. Your saved announcement is protected while it is reviewed.', 'بانتظار المالك. لا يمكن تعديل الإعلان أثناء مراجعته.') }}
          </p>
          <section
            v-if="canReturn"
            class="announcement-return"
          >
            <label for="announcement-feedback">{{ t('Feedback for the author', 'ملاحظات لصاحب الإعلان') }}</label>
            <textarea
              id="announcement-feedback"
              v-model="feedback"
              maxlength="2000"
              rows="3"
              :disabled="busy"
            />
            <button
              class="button button-secondary"
              type="button"
              :disabled="busy || dirty"
              @click="act('return')"
            >
              {{ t('Request changes', 'طلب تعديلات') }}
            </button>
          </section>
        </form>
      </div>
    </template>
  </section>
</template>

<style scoped>
.announcement-live{margin-bottom:24px;border-inline-start:4px solid #f57e20}.announcement-live>p{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8}.announcement-grid{grid-template-columns:minmax(240px,.8fr) minmax(0,1.4fr)}.announcement-list{margin-top:16px}.announcement-list li{padding:0}.announcement-list-item{padding:16px 0;width:100%;border:0;background:none;text-align:start;color:inherit;cursor:pointer}.announcement-list-item[aria-pressed=true]{border-inline-start:3px solid #f57e20;padding-inline-start:12px}.announcement-feedback{padding:14px 16px;border-inline-start:3px solid #f57e20;background:#fff8ed;white-space:pre-wrap;line-height:1.8}.announcement-return{margin-top:24px;padding-top:16px;border-top:1px solid #dce3ef}.announcement-return button{margin-top:12px}
.announcement-translation{margin-top:20px;padding-top:14px;border-top:1px solid #dce3ef}.announcement-language-previews{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.announcement-language-previews article{min-width:0;padding:14px;border:1px solid #e1e7f0;border-radius:8px;background:#f8faff}.announcement-language-previews h4{margin:0 0 12px;color:#25397c;font-size:.8125rem}.announcement-language-previews p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8}.announcement-lifecycle{padding-top:16px;border-top:1px solid #dce3ef}.announcement-confirmation{margin-top:16px;padding:16px;border:1px solid #ecc184;border-radius:8px;background:#fff8ed;line-height:1.8}
@media(max-width:1050px){.announcement-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:560px){.announcement-language-previews{grid-template-columns:minmax(0,1fr)}}
</style>
