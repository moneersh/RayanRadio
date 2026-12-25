<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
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
const form = reactive<NewsroomAnnouncementDraft>({ announcementAr: '', announcementEn: '', announcementEnabled: true, liveNow: false });
const baseline = ref(JSON.stringify(form));
const dirty = computed(() => JSON.stringify(form) !== baseline.value);
const own = computed(() => !selected.value || selected.value.authorEmail.toLowerCase() === props.session?.email?.toLowerCase());
const editable = computed(() => allowed.value && own.value && (!selected.value || ['draft', 'changes_requested'].includes(selected.value.state)));
const canSubmit = computed(() => Boolean(selected.value && editable.value && !dirty.value));
const publishEligible = computed(() => Boolean(selected.value && canPublish.value && selected.value.state !== 'published'
  && (own.value || owner.value && selected.value.state === 'in_review')));
const canPublishSelected = computed(() => publishEligible.value && !dirty.value);
const canReturn = computed(() => owner.value && selected.value?.state === 'in_review');
const loading = ref(false);
const operation = ref('');
const problem = ref('');
const notice = ref('');
const feedback = ref('');
const pending = computed(() => announcements.value.filter(value => value.state === 'in_review'));
const busy = computed(() => loading.value || Boolean(operation.value));
let alive = true;
let controller: AbortController | undefined;
const stateLabel = (state: NewsroomAnnouncement['state']) => ({ draft: t('Draft', 'مسودة'), in_review: t('Waiting for owner', 'بانتظار المالك'),
  published: t('Published', 'منشور'), changes_requested: t('Changes requested', 'تعديلات مطلوبة') })[state];
function use(value: NewsroomAnnouncement | null) {
  selected.value = value; feedback.value = '';
  Object.assign(form, value ? { announcementAr: value.announcementAr, announcementEn: value.announcementEn, announcementEnabled: value.announcementEnabled, liveNow: value.liveNow }
    : { announcementAr: '', announcementEn: '', announcementEnabled: true, liveNow: false });
  baseline.value = JSON.stringify(form);
}
function open(value: NewsroomAnnouncement | null) {
  if (busy.value) return;
  if (dirty.value) { problem.value = t('Save or discard your draft before opening another announcement.', 'احفظ المسودة أو تجاهل تعديلاتها قبل فتح إعلان آخر.'); return; }
  problem.value = ''; notice.value = ''; use(value);
}
async function load() {
  if (!allowed.value || loading.value) return;
  loading.value = true; problem.value = ''; controller?.abort(); controller = new AbortController();
  try {
    const result = await newsroomApi.announcements(controller.signal);
    if (!alive) return;
    announcements.value = result.announcements; live.value = result.live; serverCanPublish.value = result.canPublish === true;
    if (dirty.value) notice.value = t('Saved announcements refreshed. Your unsaved draft is kept.', 'تم تحديث الإعلانات المحفوظة والاحتفاظ بمسودتك غير المحفوظة.');
    else if (selected.value) {
      const current = result.announcements.find(value => value.id === selected.value?.id);
      if (current) use(current);
    }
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
  operation.value = 'save'; problem.value = ''; notice.value = '';
  const draft = { ...form, liveRevision: live.value.revision };
  try {
    const result = selected.value ? await newsroomApi.saveAnnouncement(selected.value.id, { ...draft, revision: selected.value.revision }) : await newsroomApi.createAnnouncement(draft);
    if (!alive) return;
    updateSaved(result.announcement); notice.value = t('Draft saved. The public banner has not changed.', 'تم حفظ المسودة. لم يتغيّر شريط الموقع.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
async function act(action: 'submit' | 'publish' | 'return') {
  if (!selected.value || busy.value || dirty.value || action === 'submit' && !canSubmit.value || action === 'publish' && !canPublishSelected.value || action === 'return' && !canReturn.value) return;
  if (action !== 'return' && form.announcementEnabled && (!form.announcementAr.trim() || !form.announcementEn.trim())) {
    problem.value = t('Add both the Arabic and English announcement before sending or publishing.', 'أضف الإعلان بالعربية والإنجليزية قبل الإرسال أو النشر.'); return;
  }
  if (action === 'return' && !feedback.value.trim()) { problem.value = t('Add feedback before requesting changes.', 'أضف ملاحظات قبل طلب التعديلات.'); return; }
  operation.value = action; problem.value = ''; notice.value = '';
  const current = selected.value;
  try {
    if (action === 'publish') {
      const result = await newsroomApi.publishAnnouncement(current.id, current.revision, live.value.revision);
      if (!alive) return;
      live.value = result.live; updateSaved(result.announcement); notice.value = t('Announcement published to the website.', 'تم نشر الإعلان على الموقع.');
    } else {
      const result = action === 'submit' ? await newsroomApi.submitAnnouncement(current.id, current.revision)
        : await newsroomApi.returnAnnouncement(current.id, current.revision, feedback.value.trim());
      if (!alive) return;
      updateSaved(result.announcement); notice.value = action === 'submit' ? t('Sent to the owner for review.', 'تم إرسال الإعلان إلى المالك للمراجعة.') : t('Changes requested. The author will be notified.', 'تم طلب التعديلات وسيُبلَّغ صاحب الإعلان.');
    }
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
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
        <p>{{ t('Prepare the website banner, send it to the owner, or publish with an assigned permission.', 'جهّز شريط إعلان الموقع وأرسله إلى المالك أو انشره وفق صلاحيتك.') }}</p>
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
      {{ t('Announcements are available to Newsroom owners and admins.', 'الإعلانات متاحة لمالكي غرفة الأخبار والمسؤولين.') }}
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
            {{ t('Waiting for owner:', 'بانتظار المالك:') }} {{ pending.length }}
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
                <strong>{{ (locale === 'ar' ? item.announcementAr : item.announcementEn) || item.announcementEn || item.announcementAr || t('Untitled announcement', 'إعلان بلا عنوان') }}</strong>
                <span>{{ stateLabel(item.state) }}</span>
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
            <label class="newsroom-check"><input
              id="announcement-enabled"
              v-model="form.announcementEnabled"
              type="checkbox"
            >{{ t('Show announcement banner', 'إظهار شريط الإعلان') }}</label>
            <label for="announcement-ar">{{ t('Arabic announcement', 'الإعلان بالعربية') }}</label>
            <textarea
              id="announcement-ar"
              v-model="form.announcementAr"
              dir="rtl"
              lang="ar"
              maxlength="500"
              rows="4"
            />
            <label for="announcement-en">{{ t('English announcement', 'الإعلان بالإنجليزية') }}</label>
            <textarea
              id="announcement-en"
              v-model="form.announcementEn"
              dir="ltr"
              lang="en"
              maxlength="500"
              rows="4"
            />
            <label class="newsroom-check"><input
              id="announcement-live-now"
              v-model="form.liveNow"
              type="checkbox"
            >{{ t('Show “LIVE NOW” status', 'إظهار حالة «مباشر الآن»') }}</label>
            <p class="newsroom-help">
              {{ t('Drafts can be incomplete. Add both language versions before sending or publishing a visible banner.', 'يمكن حفظ مسودة غير مكتملة. أضف النسختين قبل إرسال شريط ظاهر أو نشره.') }}
            </p>
          </fieldset>
          <div class="newsroom-actions">
            <button
              v-if="editable"
              class="button button-primary"
              type="submit"
              :disabled="busy || live.revision < 1"
            >
              {{ operation === 'save' ? t('Saving…', 'جارٍ الحفظ…') : t('Save draft', 'حفظ المسودة') }}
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
              v-if="selected && editable"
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
            v-else-if="!canPublish"
            class="newsroom-help"
          >
            {{ t('Owner approval is required for your announcements. Send a saved draft to the owner.', 'تحتاج إعلاناتك إلى موافقة المالك. أرسل مسودة محفوظة إلى المالك.') }}
          </p>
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
@media(max-width:1050px){.announcement-grid{grid-template-columns:minmax(0,1fr)}}
</style>
