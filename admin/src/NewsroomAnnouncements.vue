<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { detectArticleLanguage } from '../../shared/article-language.mjs';
import { liveStreamAnnouncementText, renderBreakingNewsText } from '../../shared/newsroom-announcement.mjs';
import type { AdminSession } from './types';
import { CMS_TIME_ZONE } from './time';
import { announcementAccess, announcementPublish, newsroomApi, newsroomFailure, newsroomOwner, newsroomPermission, translate,
  type NewsroomAnnouncement, type NewsroomAnnouncementDraft, type NewsroomAnnouncementList, type NewsroomLocale } from './newsroom';

const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const allowed = computed(() => announcementAccess(props.session));
const owner = computed(() => newsroomOwner(props.session));
const serverCanPublish = ref(false);
const generalCreator = computed(() => newsroomPermission(props.session, 'newsroom.announcements.create'));
const liveCreator = computed(() => newsroomPermission(props.session, 'newsroom.announcements.live'));
const managesOthers = computed(() => newsroomPermission(props.session, 'newsroom.announcements.manage'));
const canPublish = computed(() => announcementPublish(props.session) && serverCanPublish.value
  && (newsroomPermission(props.session, 'newsroom.announcements.publish') || form.kind === 'livestream' && liveCreator.value));
const itemAction = (action: string) => selected.value?.availableActions?.includes(action) === true;
const announcements = ref<NewsroomAnnouncement[]>([]);
const live = ref<NewsroomAnnouncementList['live']>({ announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, revision: 0 });
const selected = ref<NewsroomAnnouncement | null>(null);
const now = ref(Date.now());
const hasExpired = (value?: string | null) => typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now.value;
const effectiveState = (value: NewsroomAnnouncement): NewsroomAnnouncement['state'] => value.state === 'published' && hasExpired(value.expiresAt) ? 'expired' : value.state;
const liveExpired = computed(() => hasExpired(live.value.expiresAt));
const selectedState = computed(() => selected.value ? effectiveState(selected.value) : null);
const form = reactive({ name: '', kind: (generalCreator.value ? 'general' : 'livestream') as 'general' | 'livestream', streamUrl: '', text: '', announcementEnabled: true, liveNow: false, expiryMode: 'duration' as 'duration' | 'none', durationAmount: '2', durationUnit: 'hours' as 'minutes' | 'hours' });
const streamPreview = computed(() => liveStreamAnnouncementText(form.streamUrl));
const kindAllowed = computed(() => form.kind === 'livestream' ? generalCreator.value || liveCreator.value : generalCreator.value);
const durationMinutes = computed(() => form.expiryMode === 'none' ? null : Number(form.durationAmount) * (form.durationUnit === 'hours' ? 60 : 1));
const durationValid = computed(() => durationMinutes.value === null || Number.isInteger(durationMinutes.value) && durationMinutes.value >= 1 && durationMinutes.value <= 525600);
const durationError = computed(() => t('Choose a duration from 1 minute to 365 days, in whole minutes.', 'اختر مدة بين دقيقة واحدة و365 يوماً، بالدقائق الكاملة.'));
const baseline = ref(JSON.stringify(form));
const dirty = computed(() => JSON.stringify(form) !== baseline.value);
const own = computed(() => !selected.value || selected.value.authorEmail.toLowerCase() === props.session?.email?.toLowerCase());
const editable = computed(() => allowed.value && (!selected.value ? kindAllowed.value : itemAction('update')));
const confirmation = ref<'delete' | 'unpublish' | null>(null);
const detectedLanguage = computed(() => form.kind === 'general' ? detectArticleLanguage(form.text) : null);
const sourceFor = (value: NewsroomAnnouncement) => typeof value.sourceText === 'string' ? value.sourceText
  : value.sourceLanguage === 'ar' ? value.announcementAr : value.sourceLanguage === 'en' ? value.announcementEn
    : props.locale === 'ar' ? value.announcementAr || value.announcementEn : value.announcementEn || value.announcementAr;
const nameFor = (value: NewsroomAnnouncement) => value.name?.trim() || (value.sourceText || value.announcementEn || value.announcementAr).slice(0, 80) || t('Announcement ', 'إعلان ') + value.id.slice(0, 8);
const translationFor = (value: NewsroomAnnouncement) => value.translationStatus || (value.announcementAr.trim() && value.announcementEn.trim() ? 'current' : sourceFor(value).trim() ? 'unknown' : 'empty');
const sourceMatches = computed(() => !!selected.value && (form.kind === 'livestream' ? selected.value.kind === 'livestream' && streamPreview.value?.streamUrl === selected.value.streamUrl : form.text === sourceFor(selected.value)));
const translationReady = computed(() => form.kind === 'livestream' ? Boolean(streamPreview.value && selected.value && sourceMatches.value) : !form.announcementEnabled || !!selected.value && sourceMatches.value && translationFor(selected.value) === 'current'
  && Boolean(selected.value.announcementAr.trim() && selected.value.announcementEn.trim()));
const canSubmit = computed(() => Boolean(selected.value && itemAction('submit') && !dirty.value && translationReady.value));
const publishEligible = computed(() => Boolean(selected.value && canPublish.value && itemAction('publish')));
const canPublishSelected = computed(() => publishEligible.value && !dirty.value && translationReady.value);
const canReturn = computed(() => itemAction('return'));
const mayManageSelected = computed(() => Boolean(selected.value && (own.value || managesOthers.value)));
const canUnpublish = computed(() => canPublish.value && itemAction('unpublish'));
const deleteBlockedByLive = computed(() => selectedState.value === 'published' && selected.value?.isLive !== false);
const loading = ref(false);
const operation = ref('');
const problem = ref('');
const notice = ref('');
const feedback = ref('');
const pending = computed(() => announcements.value.filter(value => value.state === 'in_review'));
const busy = computed(() => loading.value || Boolean(operation.value));
const languageLabel = (language: 'ar' | 'en' | null) => language === 'ar' ? t('Arabic', 'العربية') : language === 'en' ? t('English', 'الإنجليزية') : t('Not detected yet', 'لم تُكتشف بعد');
const preview = computed(() => form.kind === 'livestream' ? { ar: streamPreview.value?.announcementAr || '', en: streamPreview.value?.announcementEn || '' } : ({ ar: detectedLanguage.value === 'ar' ? form.text : sourceMatches.value ? selected.value?.announcementAr || '' : '',
  en: detectedLanguage.value === 'en' ? form.text : sourceMatches.value ? selected.value?.announcementEn || '' : '' }));
const translationMessage = computed(() => form.kind === 'livestream' ? t('The fixed Arabic and English livestream text is generated from the stream link. Review both versions before publication.', 'يُنشأ نص البث المباشر الثابت بالعربية والإنجليزية من رابط البث. راجع النسختين قبل النشر.') : operation.value === 'save' && detectedLanguage.value ? t('Saving your original and preparing the translation…', 'جارٍ حفظ النص الأصلي وإعداد الترجمة…')
  : dirty.value ? t('Save to prepare the other language. Your original text is kept.', 'احفظ لإعداد اللغة الأخرى. سيُحتفَظ بنصك الأصلي.')
    : selected.value && translationFor(selected.value) === 'current' ? t('Both language versions are ready. Review them before publication.', 'النسختان جاهزتان. راجعهما قبل النشر.')
      : selected.value && translationFor(selected.value) === 'failed' ? t('Your original is saved. Translation could not be completed; save the draft again to retry.', 'تم حفظ النص الأصلي. تعذّر إكمال الترجمة؛ احفظ المسودة مجدداً لإعادة المحاولة.')
        : form.text.trim() && !detectedLanguage.value ? t('Write Arabic or English text so its language can be detected.', 'اكتب نصاً بالعربية أو الإنجليزية لاكتشاف لغته.')
          : t('Arabic or English is detected automatically. Translation runs when you save.', 'تُكتشَف العربية أو الإنجليزية تلقائياً، وتُجهَّز الترجمة عند الحفظ.'));
let alive = true;
let controller: AbortController | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleExpiry() {
  clearTimeout(expiryTimer);
  const previousNow = now.value;
  now.value = Date.now();
  if ([live.value.expiresAt, selected.value?.expiresAt].some(value => value && Date.parse(value) > previousNow && Date.parse(value) <= now.value)) void load();
  const deadlines = [live.value.expiresAt, selected.value?.expiresAt, ...announcements.value.map(value => value.expiresAt)]
    .map(value => value ? Date.parse(value) : NaN).filter(value => Number.isFinite(value) && value > now.value);
  if (deadlines.length) expiryTimer = setTimeout(scheduleExpiry, Math.min(Math.min(...deadlines) - now.value + 25, 2147483647));
}
watch(() => [live.value.expiresAt, selected.value?.expiresAt, ...announcements.value.map(value => value.expiresAt)], scheduleExpiry, { immediate: true });
const stateLabel = (state: NewsroomAnnouncement['state']) => ({ draft: t('Draft', 'مسودة'), in_review: t('Waiting for owner', 'بانتظار المالك'),
  published: t('Published', 'منشور'), changes_requested: t('Changes requested', 'تعديلات مطلوبة'), unpublished: t('Unpublished', 'غير منشور'), expired: t('Expired', 'انتهت المدة') })[state];
const expiryFields = (minutes?: number | null): Pick<typeof form, 'expiryMode' | 'durationAmount' | 'durationUnit'> => typeof minutes === 'number'
  ? { expiryMode: 'duration', durationAmount: String(minutes % 60 === 0 ? minutes / 60 : minutes), durationUnit: minutes % 60 === 0 ? 'hours' : 'minutes' }
  : { expiryMode: 'none', durationAmount: '2', durationUnit: 'hours' };
function deadline(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(props.locale === 'ar' ? 'ar-SY' : 'en-GB', { dateStyle: 'medium', timeStyle: 'long', timeZone: CMS_TIME_ZONE }).format(date);
}
watch(dirty, value => { if (value) confirmation.value = null; });
function use(value: NewsroomAnnouncement | null) {
  selected.value = value; feedback.value = ''; confirmation.value = null;
  Object.assign(form, value ? { name: nameFor(value), kind: value.kind || 'general', streamUrl: value.streamUrl || '', text: sourceFor(value), announcementEnabled: value.announcementEnabled, liveNow: value.liveNow, ...expiryFields(value.durationMinutes) }
    : { name: '', kind: generalCreator.value ? 'general' : 'livestream', streamUrl: '', text: '', announcementEnabled: true, liveNow: false, ...expiryFields(120) });
  baseline.value = JSON.stringify(form);
}
function open(value: NewsroomAnnouncement | null) {
  if (busy.value) return;
  if (dirty.value) { problem.value = t('Save or discard your draft before opening another announcement.', 'احفظ المسودة أو تجاهل تعديلاتها قبل فتح إعلان آخر.'); return; }
  problem.value = ''; notice.value = ''; use(value);
}
function copySelected() {
  if (!selected.value || busy.value || dirty.value || !kindAllowed.value) return;
  const current = selected.value;
  use(null); Object.assign(form, { name: (nameFor(current) + t(' (copy)', ' (نسخة)')).slice(0, 120), kind: current.kind || 'general', streamUrl: current.streamUrl || '', text: sourceFor(current), announcementEnabled: current.announcementEnabled, liveNow: current.liveNow, ...expiryFields(current.durationMinutes) });
  problem.value = ''; notice.value = t('A new copy is ready to save. The original stays unchanged.', 'نسخة جديدة جاهزة للحفظ. يبقى الأصل كما هو.');
}
async function load() {
  if (!allowed.value || loading.value) return;
  loading.value = true; problem.value = ''; controller?.abort(); controller = new AbortController();
  try {
    const result = await newsroomApi.announcements(controller.signal);
    if (!alive) return;
    announcements.value = result.announcements; live.value = result.live; serverCanPublish.value = result.canPublish === true;
    if (dirty.value) notice.value = t('Saved announcement refreshed. Your unsaved draft is kept.', 'تم تحديث الإعلانات المحفوظة والاحتفاظ بمسودتك غير المحفوظة.');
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
  if (!form.name.trim()) { problem.value = t('Add an announcement name before saving.', 'أضف اسماً للخبر العاجل قبل الحفظ.'); return; }
  if (!durationValid.value) { problem.value = durationError.value; return; }
  operation.value = 'save'; problem.value = ''; notice.value = '';
  if (form.kind === 'livestream' && !streamPreview.value) { problem.value = t('Enter a valid http:// or https:// stream link, up to 400 characters.', 'أدخل رابط بث صالحاً يبدأ بـ http:// أو https:// وبحد أقصى 400 حرف.'); return; }
  const draft: NewsroomAnnouncementDraft & { liveRevision: number } = { name: form.name.trim(), kind: form.kind, ...(form.kind === 'livestream' ? { streamUrl: streamPreview.value!.streamUrl } : { text: form.text, announcementEnabled: form.announcementEnabled, liveNow: form.liveNow }), durationMinutes: durationMinutes.value, liveRevision: live.value.revision };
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
  if (busy.value || dirty.value || !mayManageSelected.value || action === 'unpublish' && !canUnpublish.value || action === 'delete' && (!itemAction('delete') || deleteBlockedByLive.value)) return;
  confirmation.value = action; problem.value = ''; notice.value = '';
}
async function lifecycle(action: 'delete' | 'unpublish') {
  if (!selected.value || confirmation.value !== action || busy.value || dirty.value || !mayManageSelected.value || action === 'unpublish' && !canUnpublish.value || action === 'delete' && (!itemAction('delete') || deleteBlockedByLive.value)) return;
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
onBeforeUnmount(() => { alive = false; controller?.abort(); clearTimeout(expiryTimer); window.removeEventListener('beforeunload', beforeUnload); });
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
        <p>{{ owner ? t('Prepare, review and manage the website’s announcement and live status.', 'جهّز الإعلانات للموقع وحالة البث وراجعها وأدرها.') : t('Prepare an announcement banner, send it to the owner, or publish with your assigned permission.', 'جهّز شريط إعلان للموقع وأرسله إلى المالك أو انشره وفق صلاحيتك.') }}</p>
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
      {{ t('Your account does not have access to Announcements.', 'لا يملك حسابك صلاحية الوصول إلى الإعلانات.') }}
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
        {{ t('Loading announcement…', 'جارٍ تحميل الإعلانات…') }}
      </p>
      <aside
        class="newsroom-card announcement-live"
        aria-labelledby="announcement-live-title"
      >
        <h2 id="announcement-live-title">
          {{ t('Currently on the website', 'المعروض حالياً على الموقع') }}
        </h2>
        <p>{{ live.announcementEnabled && !liveExpired ? t('Announcement banner visible', 'شريط الإعلان ظاهر') : t('Announcement banner hidden', 'شريط الإعلان مخفي') }} · {{ live.liveNow && !liveExpired ? t('LIVE NOW shown', 'مباشر الآن ظاهر') : t('LIVE NOW hidden', 'مباشر الآن مخفي') }}{{ liveExpired ? t(' · Expired', ' · انتهت المدة') : '' }}</p>
        <!-- eslint-disable vue/no-v-html -- The shared renderer escapes all text and permits only validated HTTP(S) links. -->
        <p
          v-if="live.announcementAr"
          dir="rtl"
          lang="ar"
          v-html="renderBreakingNewsText(live.announcementAr)"
        />
        <p
          v-if="live.announcementEn"
          dir="ltr"
          lang="en"
          v-html="renderBreakingNewsText(live.announcementEn)"
        />
        <!-- eslint-enable vue/no-v-html -->
        <p v-if="live.expiresAt">
          {{ liveExpired ? t('Expired at:', 'انتهى في:') : t('Ends at:', 'ينتهي في:') }} <time :datetime="live.expiresAt">{{ deadline(live.expiresAt) }}</time>
        </p>
        <p v-else-if="live.announcementEnabled || live.liveNow">
          {{ t('No automatic expiry', 'دون انتهاء تلقائي') }}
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
            v-if="generalCreator || liveCreator"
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
                <span>{{ stateLabel(effectiveState(item)) }}</span>
                <span v-if="item.isLive && effectiveState(item) === 'published'">{{ t('Currently live', 'ظاهر حالياً') }}</span>
                <small v-if="item.expiresAt">{{ effectiveState(item) === 'expired' ? t('Expired at:', 'انتهى في:') : t('Ends at:', 'ينتهي في:') }} <time :datetime="item.expiresAt">{{ deadline(item.expiresAt) }}</time></small>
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
            {{ t('No saved announcement yet.', 'لا توجد أخبار عاجلة محفوظة بعد.') }}
          </p>
        </aside>
        <form
          class="newsroom-card"
          @submit.prevent="save"
        >
          <h2>{{ selected ? stateLabel(effectiveState(selected)) : t('New announcement', 'إعلان جديد') }}{{ dirty ? t(' · Unsaved', ' · غير محفوظ') : '' }}</h2>
          <p
            v-if="selected?.expiresAt"
            class="announcement-expiry-status"
          >
            {{ selectedState === 'expired' ? t('Expired at:', 'انتهى في:') : t('Ends at:', 'ينتهي في:') }} <time :datetime="selected.expiresAt">{{ deadline(selected.expiresAt) }}</time>
          </p>
          <p
            v-if="selected?.feedback"
            class="announcement-feedback"
          >
            {{ selected.feedback }}
          </p>
          <fieldset :disabled="!editable || busy">
            <label for="announcement-name">{{ t('Breaking news name', 'اسم الخبر العاجل') }}</label>
            <input
              id="announcement-name"
              v-model="form.name"
              maxlength="120"
              required
            >
            <p class="newsroom-help">
              {{ t('Use a clear name for the saved library. This name is not shown in the public banner.', 'اختر اسماً واضحاً للمكتبة المحفوظة. لا يظهر هذا الاسم في شريط الموقع.') }}
            </p>
            <label
              v-if="generalCreator"
              for="announcement-kind"
            >{{ t('Announcement type', 'نوع الإعلان') }}</label>
            <select
              v-if="generalCreator"
              id="announcement-kind"
              v-model="form.kind"
            >
              <option value="general">
                {{ t('General announcement', 'إعلان عام') }}
              </option><option value="livestream">
                {{ t('Livestream announcement', 'إعلان بث مباشر') }}
              </option>
            </select>
            <template v-if="form.kind === 'livestream'">
              <label for="announcement-stream-url">{{ t('Stream URL', 'رابط البث') }}</label><input
                id="announcement-stream-url"
                v-model="form.streamUrl"
                type="url"
                dir="ltr"
                maxlength="400"
                required
                :aria-invalid="Boolean(form.streamUrl && !streamPreview)"
                aria-describedby="announcement-stream-help"
              >
              <p
                id="announcement-stream-help"
                class="newsroom-help"
              >
                {{ t('Use a public http:// or https:// livestream link. The announcement text and LIVE NOW status are prepared automatically.', 'استخدم رابط بث مباشر عاماً يبدأ بـ http:// أو https://. يُجهّز نص الإعلان وحالة مباشر الآن تلقائياً.') }}
              </p>
            </template>
            <template v-else>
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
              <p class="newsroom-help">
                {{ t('Paste a full http:// or https:// link, or use a named link:', 'ألصق رابطاً كاملاً يبدأ بـ http:// أو https://، أو استخدم رابطاً مسمّى:') }} <code dir="ltr">[{{ t('link text', 'نص الرابط') }}](https://example.com)</code>
              </p>
              <label class="newsroom-check"><input
                id="announcement-live-now"
                v-model="form.liveNow"
                type="checkbox"
              >{{ t('Show “LIVE NOW” status', 'إظهار حالة «مباشر الآن»') }}</label>
            </template>
            <label for="announcement-expiry-mode">{{ t('Display duration', 'مدة العرض') }}</label>
            <select
              id="announcement-expiry-mode"
              v-model="form.expiryMode"
              aria-describedby="announcement-duration-help"
            >
              <option value="duration">
                {{ t('Automatic expiry', 'انتهاء تلقائي') }}
              </option>
              <option value="none">
                {{ t('No automatic expiry', 'دون انتهاء تلقائي') }}
              </option>
            </select>
            <div
              v-if="form.expiryMode === 'duration'"
              class="announcement-duration-fields"
            >
              <div>
                <label for="announcement-duration">{{ t('Duration', 'المدة') }}</label>
                <input
                  id="announcement-duration"
                  v-model="form.durationAmount"
                  type="number"
                  :min="form.durationUnit === 'hours' ? 1 / 60 : 1"
                  :max="form.durationUnit === 'hours' ? 8760 : 525600"
                  :step="form.durationUnit === 'hours' ? 'any' : 1"
                  required
                  :aria-invalid="!durationValid"
                  :aria-describedby="durationValid ? 'announcement-duration-help' : 'announcement-duration-help announcement-duration-error'"
                >
              </div>
              <div>
                <label for="announcement-duration-unit">{{ t('Unit', 'الوحدة') }}</label>
                <select
                  id="announcement-duration-unit"
                  v-model="form.durationUnit"
                >
                  <option value="minutes">
                    {{ t('Minutes', 'دقائق') }}
                  </option>
                  <option value="hours">
                    {{ t('Hours', 'ساعات') }}
                  </option>
                </select>
              </div>
            </div>
            <p
              v-if="!durationValid"
              id="announcement-duration-error"
              class="newsroom-error"
            >
              {{ durationError }}
            </p>
            <p
              id="announcement-duration-help"
              class="newsroom-help"
            >
              {{ t('The duration starts when publication succeeds. Saving or sending for review does not start it. Maximum: 365 days.', 'تبدأ المدة عند نجاح النشر. لا تبدأ عند الحفظ أو الإرسال للمراجعة. الحد الأقصى: 365 يوماً.') }}
            </p>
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
            <!-- eslint-disable vue/no-v-html -- The shared renderer escapes all text and permits only validated HTTP(S) links. -->
            <div class="announcement-language-previews">
              <article
                lang="ar"
                dir="rtl"
              >
                <h4>{{ t('Arabic', 'العربية') }}{{ detectedLanguage === 'ar' ? t(' · Original', ' · النص الأصلي') : '' }}</h4><p v-html="renderBreakingNewsText(preview.ar || t('Save to prepare the Arabic version.', 'احفظ لإعداد النسخة العربية.'))" />
              </article>
              <article
                lang="en"
                dir="ltr"
              >
                <h4>{{ t('English', 'الإنجليزية') }}{{ detectedLanguage === 'en' ? t(' · Original', ' · النص الأصلي') : '' }}</h4><p v-html="renderBreakingNewsText(preview.en || t('Save to prepare the English version.', 'احفظ لإعداد النسخة الإنجليزية.'))" />
              </article>
            </div>
            <!-- eslint-enable vue/no-v-html -->
          </section>
          <div class="newsroom-actions">
            <button
              v-if="editable"
              class="button button-primary"
              type="submit"
              :disabled="busy || live.revision < 1 || !durationValid"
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
            {{ t('Owner approval is required for your announcement. Send a saved draft to the owner.', 'تحتاج إعلاناتك إلى موافقة المالك. أرسل مسودة محفوظة إلى المالك.') }}
          </p>
          <p
            v-if="selectedState === 'published'"
            class="newsroom-help"
          >
            {{ t('Published history is read-only. Create a copy, or unpublish to change the duration and publish again.', 'سجل النشر للقراءة فقط. أنشئ نسخة، أو ألغِ النشر لتغيير المدة ثم انشر مجدداً.') }}
          </p>
          <div
            v-if="mayManageSelected"
            class="newsroom-actions announcement-lifecycle"
          >
            <button
              v-if="selected && kindAllowed && ['published', 'unpublished', 'expired'].includes(selectedState || '')"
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
              v-if="itemAction('delete')"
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
.announcement-duration-fields{display:grid;grid-template-columns:minmax(0,1fr) minmax(100px,.6fr);gap:12px;margin-top:12px}.announcement-language-previews :deep(a),.announcement-live :deep(a){color:#25397c;text-decoration:underline;text-underline-offset:3px}.announcement-language-previews :deep(a:focus-visible),.announcement-live :deep(a:focus-visible){outline:3px solid #f57e20;outline-offset:3px}
.announcement-translation{margin-top:20px;padding-top:14px;border-top:1px solid #dce3ef}.announcement-language-previews{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.announcement-language-previews article{min-width:0;padding:14px;border:1px solid #e1e7f0;border-radius:8px;background:#f8faff}.announcement-language-previews h4{margin:0 0 12px;color:#25397c;font-size:.8125rem}.announcement-language-previews p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8}.announcement-lifecycle{padding-top:16px;border-top:1px solid #dce3ef}.announcement-confirmation{margin-top:16px;padding:16px;border:1px solid #ecc184;border-radius:8px;background:#fff8ed;line-height:1.8}
@media(max-width:1050px){.announcement-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:560px){.announcement-language-previews{grid-template-columns:minmax(0,1fr)}}
</style>
