<script setup lang="ts">
import { computed, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue';
import { ApiError, errorMessage } from './api';
import { CMS_TIME_ZONE, CMS_TIME_ZONE_LABEL } from './time';
import { mutationIsUnconfirmed, requestWithDeadline, type DeadlineRequestOptions } from './requestDeadline';
import { optimizePhoto } from './photo';
import MarkdownEditor from './components/MarkdownEditor.vue';
import MarkdownContent from '../../src/components/common/MarkdownContent.vue';
import type { AdminSession, ChairmanDraft, ChairmanMessage } from './types';

const APPROVED_EMAIL = 'rayanfm90.2@gmail.com';
const MESSAGE_LIMIT = 50000;
const endpoint = '/api/admin/chairman-message';
const phase = ref<'loading' | 'ready' | 'signed-out' | 'forbidden' | 'error'>('loading');
const session = ref<AdminSession | null>(null);
const saved = ref<ChairmanMessage | null>(null);
const draft = reactive<ChairmanDraft>({ name_ar: '', name_en: '', message_ar: '', message_en: '', photo_url: '' });
const baseline = ref('');
const operation = ref('');
const locked = ref(false);
const conflict = ref(false);
const error = ref('');
const notice = ref('');
const photoError = ref('');
const brokenPhoto = ref('');
const fields = ref<Record<string, string>>({});
const reviewed = ref(false);
const previewVisible = ref(false);
const unconfirmed = ref(false);
const translationPending = ref(false);
let activeRequest: AbortController | null = null;
let disposed = false;
const dirty = computed(() => baseline.value !== '' && JSON.stringify(draft) !== baseline.value);
const busy = computed(() => Boolean(operation.value));
const disabled = computed(() => busy.value || locked.value || conflict.value || unconfirmed.value);
const arabicChanged = computed(() => draft.message_ar !== saved.value?.message_ar);
const englishChanged = computed(() => draft.message_en !== saved.value?.message_en);
const translationReady = computed(() => saved.value?.translation_status === 'current');
const canReview = computed(() => !arabicChanged.value && Boolean(draft.message_en.trim()));
const photoUrl = computed(() => /^\/media\/[a-zA-Z0-9._-]+$/.test(draft.photo_url) ? draft.photo_url : '');
const canPublish = computed(() => !disabled.value && !dirty.value && reviewed.value && translationReady.value && Boolean(photoUrl.value && draft.message_ar.trim() && draft.message_en.trim()) && saved.value?.status !== 'published');
const date = (value?: string | null) => value ? new Intl.DateTimeFormat('en', { dateStyle: 'long', timeStyle: 'short', timeZone: CMS_TIME_ZONE }).format(new Date(value)) + ` ${CMS_TIME_ZONE_LABEL}` : 'Not published';

async function call<T>(path: string, options: DeadlineRequestOptions = {}, timeoutMs = 30000): Promise<T> {
  const controller = new AbortController();
  activeRequest = controller;
  try { return await requestWithDeadline<T>(path, { ...options, signal: controller.signal }, timeoutMs); }
  finally { if (activeRequest === controller) activeRequest = null; }
}

function setDraft(value: ChairmanMessage) {
  if (!value || !Number.isSafeInteger(value.revision) || typeof value.message_ar !== 'string' || typeof value.message_en !== 'string') throw new ApiError(503, 'unexpected_response');
  saved.value = value;
  Object.assign(draft, { name_ar: value.name_ar, name_en: value.name_en, message_ar: value.message_ar, message_en: value.message_en, photo_url: value.photo_url });
  baseline.value = JSON.stringify(draft);
  reviewed.value = false;
  conflict.value = false;
  unconfirmed.value = false;
  fields.value = {};
}

function failureMessage(failure: unknown, action: string) {
  if (failure instanceof ApiError) {
    if (failure.status === 409) return 'This message was updated in another session. Load the latest saved message before making more changes.';
    if (failure.status === 413) return 'This message is too large. Keep each language within 50,000 characters.';
    if (failure.code.includes('translat')) return 'English translation is unavailable. Your text is still here; retry translation or review the English version manually.';
    if (failure.status === 400 || failure.status === 422) return 'Check the names, both messages and uploaded photo. Save and review the English version before publishing.';
    if (failure.status === 401 || failure.status === 403 || failure.status === 0 || failure.status === 429 || failure.status === 415 || failure.code === 'cms_auth_not_configured') return errorMessage(failure, action);
  }
  return action === 'load' ? 'The chairman message could not be loaded. Please try again.' : `The message could not be ${action === 'publish' ? 'published' : action === 'translate' ? 'translated' : 'saved'}. Your changes are still here; please try again.`;
}

function handleFailure(failure: unknown, action: string) {
  error.value = failureMessage(failure, action);
  if (failure instanceof ApiError && [401, 403].includes(failure.status)) locked.value = true;
  if (failure instanceof ApiError && failure.status === 409) conflict.value = true;
}

async function initialize() {
  phase.value = 'loading';
  error.value = '';
  try {
    const value = await call<AdminSession>('/api/admin/session');
    if (disposed) return;
    if (value.email?.toLowerCase() !== APPROVED_EMAIL || !value.csrfToken) { phase.value = 'forbidden'; return; }
    session.value = value;
    const result = await call<{ message: ChairmanMessage }>(endpoint);
    if (disposed) return;
    setDraft(result.message);
    locked.value = false;
    phase.value = 'ready';
  } catch (failure) {
    if (disposed) return;
    phase.value = failure instanceof ApiError && failure.status === 401 ? 'signed-out' : failure instanceof ApiError && failure.status === 403 ? 'forbidden' : 'error';
    error.value = failureMessage(failure, 'load');
  }
}

function validate() {
  const next: Record<string, string> = {};
  for (const key of ['name_ar', 'name_en'] as const) if (!draft[key].trim() || draft[key].trim().length > 120) next[key] = 'Enter a name within 120 characters.';
  if (draft.message_ar.length > MESSAGE_LIMIT) next.message_ar = 'Keep the Arabic message within 50,000 characters.';
  if (draft.message_en.length > MESSAGE_LIMIT) next.message_en = 'Keep the English message within 50,000 characters.';
  if (draft.photo_url && !photoUrl.value) next.photo_url = 'Upload a JPG, PNG or WebP portrait.';
  fields.value = next;
  return !Object.keys(next).length;
}

async function mutate(action: 'save' | 'translate' | 'publish') {
  if (disabled.value || !session.value || !saved.value || !validate() || action === 'publish' && !canPublish.value) return;
  // Translation updates only the text. Save other edits first so they are never replaced.
  if (action === 'translate' && dirty.value) { error.value = 'Save your draft before retrying translation.'; return; }
  operation.value = action;
  error.value = '';
  notice.value = '';
  const source = { ...draft };
  const approvedReview = reviewed.value && canReview.value;
  const hasEnglish = Boolean(source.message_en.trim());
  const reusesEnglish = !arabicChanged.value && hasEnglish && (translationReady.value || englishChanged.value || approvedReview);
  translationPending.value = action === 'translate' || action === 'save' && Boolean(source.message_ar.trim()) && !reusesEnglish;
  try {
    const payload = action === 'publish' ? { revision: saved.value.revision }
      : action === 'translate' ? { revision: saved.value.revision, message_ar: draft.message_ar }
      : { ...source, revision: saved.value.revision, english_reviewed: approvedReview,
        ...(approvedReview ? { english_reviewed_revision: saved.value.revision } : {}) };
    const result = await call<{ message: ChairmanMessage }>(`${endpoint}${action === 'save' ? '' : `/${action}`}`, {
      method: action === 'save' ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.value.csrfToken },
      body: JSON.stringify(payload),
    }, translationPending.value ? 210000 : 30000);
    if (disposed) return;
    if (JSON.stringify(draft) !== JSON.stringify(source)) {
      unconfirmed.value = true;
      reviewed.value = false;
      error.value = 'A saved response arrived after this local draft changed. Your local text is still here. Load the latest saved message before continuing.';
      return;
    }
    setDraft(result.message);
    reviewed.value = action === 'save' && approvedReview && result.message.translation_status === 'current'
      && result.message.message_ar === source.message_ar && result.message.message_en === source.message_en;
    notice.value = action === 'publish' ? 'Message published. The approved Arabic and English versions are now available on About Radio.'
      : result.message.translation_status !== 'current' ? 'Draft saved. Automatic translation is unavailable. Retry translation or update the English text to match the current Arabic before saving your review.'
      : action === 'translate' ? 'English translation generated. Review it against the Arabic message before publishing.' : 'Draft saved. Review both languages before publishing. The public message has not changed.';
  } catch (failure) {
    if (disposed) return;
    if (mutationIsUnconfirmed(failure)) {
      unconfirmed.value = true;
      reviewed.value = false;
      error.value = 'This operation could not be confirmed. It may have completed on the server. Your text is still here; load the latest saved message before saving, translating or publishing again.';
    } else handleFailure(failure, action);
  }
  finally { if (!disposed) { operation.value = ''; translationPending.value = false; } }
}

async function uploadPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || disabled.value || !session.value) return;
  operation.value = 'upload';
  photoError.value = '';
  try {
    const optimized = await optimizePhoto(file);
    if (disposed) return;
    const body = new FormData();
    body.append('file', optimized);
    const result = await call<{ image: string }>('/api/admin/media', { method: 'POST', headers: { 'X-CSRF-Token': session.value.csrfToken }, body }, 45000);
    if (disposed) return;
    if (!/^\/media\/[a-zA-Z0-9._-]+$/.test(result.image)) throw new ApiError(503, 'unexpected_response');
    draft.photo_url = result.image;
    reviewed.value = false;
    notice.value = 'Portrait uploaded. Save the draft to include it in the message.';
  } catch (failure) {
    if (disposed) return;
    photoError.value = failure instanceof ApiError ? errorMessage(failure, 'upload') : failure instanceof Error ? failure.message : 'The photo could not be prepared. Please try again.';
    if (failure instanceof ApiError && [401, 403].includes(failure.status)) locked.value = true;
    if (mutationIsUnconfirmed(failure)) {
      unconfirmed.value = true;
      reviewed.value = false;
      error.value = 'The photo upload could not be confirmed. Load the latest saved message before another upload or save. Your draft text is still here.';
    }
  } finally { if (!disposed) operation.value = ''; }
}

async function reload() {
  if (busy.value || locked.value || dirty.value && !window.confirm('Replace your unsaved changes with the latest saved chairman message?')) return;
  operation.value = 'load';
  error.value = '';
  try {
    const result = await call<{ message: ChairmanMessage }>(endpoint);
    if (disposed) return;
    setDraft(result.message);
    notice.value = 'Loaded the latest saved message.';
  } catch (failure) { if (!disposed) handleFailure(failure, 'load'); }
  finally { if (!disposed) operation.value = ''; }
}

function edited() { reviewed.value = false; notice.value = ''; }
// Tie review to the current text, including model changes made without a DOM input event.
watch(() => [draft.message_ar, draft.message_en], edited, { flush: 'sync' });
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value && !busy.value) return;
  event.preventDefault();
  event.returnValue = '';
}
onMounted(() => { window.addEventListener('beforeunload', beforeUnload); void initialize(); });
onDeactivated(() => activeRequest?.abort());
onBeforeUnmount(() => { disposed = true; activeRequest?.abort(); window.removeEventListener('beforeunload', beforeUnload); });
</script>

<template>
  <div
    v-if="phase !== 'ready'"
    class="entry-page"
  >
    <main
      class="entry-card"
      aria-labelledby="chairman-entry-title"
    >
      <p class="eyebrow">
        RAYAN FM MANAGEMENT
      </p>
      <h1 id="chairman-entry-title">
        {{ phase === 'loading' ? 'Opening chairman message' : phase === 'forbidden' ? 'Manager access only' : phase === 'signed-out' ? 'Sign in to continue' : 'Unable to open the message' }}
      </h1>
      <p
        v-if="phase === 'loading'"
        class="entry-description"
        role="status"
      >
        Checking your secure session…
      </p>
      <template v-else>
        <p class="entry-description">
          {{ error || 'Use the approved station Google account to manage the chairman message.' }}
        </p>
        <p class="approved-account">
          {{ APPROVED_EMAIL }}
        </p>
        <button
          v-if="phase === 'error'"
          type="button"
          class="button button-primary full-width"
          @click="initialize"
        >
          Try again
        </button>
        <a
          v-else
          class="button button-primary full-width"
          href="/api/admin/login"
        >Continue with Google</a>
        <a
          v-if="phase === 'forbidden'"
          class="text-link entry-switch"
          href="/cdn-cgi/access/logout?returnTo=https%3A%2F%2Fadmin.rayanfm.net%2F"
        >Sign out of the current account</a>
      </template>
    </main>
  </div>
  <main
    v-else
    class="chairman-workspace"
    aria-labelledby="chairman-title"
  >
    <header class="chairman-header">
      <div>
        <p class="eyebrow">
          ABOUT RADIO
        </p>
        <h1 id="chairman-title">
          Message from the Chairman of the Board
        </h1>
        <p>Prepare the chairman’s statement in Arabic, review its English translation, then publish both together.</p>
      </div>
      <a
        class="text-link"
        href="https://rayanfm.net/about"
        target="_blank"
        rel="noopener noreferrer"
      >View About Radio</a>
    </header>
    <div
      v-if="error"
      class="notice notice-error"
      role="alert"
    >
      <p>{{ error }}</p>
      <a
        v-if="locked"
        class="button button-secondary"
        href="/api/admin/login"
      >Sign in again</a>
      <button
        v-else-if="conflict || unconfirmed"
        class="button button-secondary"
        type="button"
        :disabled="busy"
        @click="reload"
      >
        Load latest message
      </button>
    </div>
    <div
      v-if="notice"
      class="notice notice-success"
      role="status"
    >
      {{ notice }}
    </div>
    <div class="chairman-layout">
      <aside
        class="chairman-summary"
        aria-label="Portrait and publication status"
      >
        <section class="chairman-card portrait-card">
          <div class="chairman-portrait">
            <img
              v-if="photoUrl && brokenPhoto !== photoUrl"
              :src="photoUrl"
              :alt="draft.name_en"
              @error="brokenPhoto = photoUrl"
            >
            <span
              v-else
              class="portrait-placeholder"
            >Chairman’s portrait<br><small>Photo required to publish</small></span>
          </div>
          <h2>{{ draft.name_en || 'Tarek Abu Saleh' }}</h2>
          <p
            lang="ar"
            dir="rtl"
          >
            {{ draft.name_ar || 'طارق أبو صالح' }}
          </p>
          <p class="chairman-position">
            Chairman of the Board<br><span
              lang="ar"
              dir="rtl"
            >رئيس مجلس الإدارة</span>
          </p>
          <label
            class="portrait-label"
            for="chairman-photo"
          >Upload chairman’s photo</label>
          <input
            id="chairman-photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            :disabled="disabled"
            @change="uploadPhoto"
          >
          <p class="chairman-help">
            JPG, PNG or WebP, up to 5 MB. Your image is optimized before upload.
          </p>
          <p
            v-if="photoError || fields.photo_url"
            class="field-error"
            role="alert"
          >
            {{ photoError || fields.photo_url }}
          </p>
        </section>
        <section class="chairman-card publication-card">
          <h2>Publication</h2>
          <dl>
            <div><dt>Status</dt><dd>{{ dirty ? 'Unsaved draft' : saved?.status === 'published' ? 'Published' : 'Draft' }}</dd></div>
            <div><dt>First published</dt><dd>{{ date(saved?.first_published_at || saved?.published_at) }}</dd></div>
            <div><dt>Last saved</dt><dd>{{ date(saved?.updated_at) }}</dd></div>
            <div><dt>Last published update</dt><dd>{{ date(saved?.last_published_at) }}</dd></div>
            <div><dt>Published version</dt><dd>{{ saved?.version || 0 }}</dd></div>
            <div><dt>Published by</dt><dd>{{ saved?.published_by || 'Not yet published' }}</dd></div>
          </dl>
          <p class="chairman-help">
            {{ saved?.published_revision ? 'The website keeps the approved version while you edit this draft. The original publication date is preserved.' : 'This draft is private. It will appear on About Radio after publication.' }}
          </p>
          <button
            class="text-link reload-message"
            type="button"
            :disabled="busy || locked"
            @click="reload"
          >
            Load latest saved message
          </button>
        </section>
      </aside>
      <form
        class="chairman-editor"
        @submit.prevent="mutate('save')"
      >
        <fieldset
          :disabled="disabled"
          @input="edited"
        >
          <section class="chairman-card">
            <h2>Chairman’s name</h2>
            <div class="chairman-names">
              <div class="chairman-field">
                <label for="chairman-name-ar">Arabic name</label><input
                  id="chairman-name-ar"
                  v-model="draft.name_ar"
                  lang="ar"
                  dir="rtl"
                  maxlength="120"
                  :aria-invalid="Boolean(fields.name_ar)"
                ><p
                  v-if="fields.name_ar"
                  class="field-error"
                >
                  {{ fields.name_ar }}
                </p>
              </div>
              <div class="chairman-field">
                <label for="chairman-name-en">English name</label><input
                  id="chairman-name-en"
                  v-model="draft.name_en"
                  lang="en"
                  dir="ltr"
                  maxlength="120"
                  :aria-invalid="Boolean(fields.name_en)"
                ><p
                  v-if="fields.name_en"
                  class="field-error"
                >
                  {{ fields.name_en }}
                </p>
              </div>
            </div>
          </section>
          <section class="chairman-card">
            <h2>Arabic message</h2>
            <p
              id="chairman-ar-help"
              class="chairman-help"
            >
              Saving changes to the Arabic message automatically generates a new English translation for review.
            </p>
            <div class="chairman-field">
              <label
                for="chairman-message-ar"
                class="visually-hidden"
              >Arabic message</label><MarkdownEditor
                id="chairman-message-ar"
                v-model="draft.message_ar"
                label=""
                lang="ar"
                direction="rtl"
                :rows="12"
                :max-length="MESSAGE_LIMIT"
                described-by="chairman-ar-help chairman-ar-count"
                :invalid="Boolean(fields.message_ar)"
                :disabled="disabled"
                :heading-level="3"
              /><p
                v-if="fields.message_ar"
                class="field-error"
              >
                {{ fields.message_ar }}
              </p>
              <p
                id="chairman-ar-count"
                class="chairman-help character-count"
              >
                {{ draft.message_ar.length.toLocaleString('en') }} / {{ MESSAGE_LIMIT.toLocaleString('en') }} characters
              </p>
            </div>
          </section>
          <section class="chairman-card">
            <div class="english-heading">
              <h2>English translation</h2><button
                class="button button-secondary"
                type="button"
                :disabled="dirty || disabled || !draft.message_ar.trim()"
                @click="mutate('translate')"
              >
                {{ operation === 'translate' ? 'Translating…' : 'Retry translation' }}
              </button>
            </div>
            <p
              id="chairman-en-help"
              class="chairman-help"
            >
              Review and edit the English version to preserve the meaning of the Arabic statement.
            </p>
            <p
              v-if="arabicChanged"
              class="translation-notice"
            >
              The English translation will be regenerated when you save the Arabic changes. Review the generated version after saving.
            </p>
            <p
              v-else-if="!translationReady"
              class="translation-notice"
              role="status"
            >
              The English text may belong to an earlier Arabic draft. Retry translation, or review it against the saved Arabic and save your confirmation.
            </p>
            <div class="chairman-field">
              <label
                for="chairman-message-en"
                class="visually-hidden"
              >English message</label><MarkdownEditor
                id="chairman-message-en"
                v-model="draft.message_en"
                label=""
                lang="en"
                direction="ltr"
                :rows="12"
                :max-length="MESSAGE_LIMIT"
                described-by="chairman-en-help chairman-en-count"
                :invalid="Boolean(fields.message_en)"
                :disabled="disabled"
                :heading-level="3"
              /><p
                v-if="fields.message_en"
                class="field-error"
              >
                {{ fields.message_en }}
              </p>
              <p
                id="chairman-en-count"
                class="chairman-help character-count"
              >
                {{ draft.message_en.length.toLocaleString('en') }} / {{ MESSAGE_LIMIT.toLocaleString('en') }} characters
              </p>
            </div>
          </section>
        </fieldset>
        <section class="chairman-card chairman-actions">
          <label class="review-confirmation"><input
            v-model="reviewed"
            type="checkbox"
            :disabled="disabled || !canReview"
          ><span>I reviewed the English version against the Arabic message.<small v-if="!translationReady">If this English text matches the saved Arabic, check this box and save your review before publishing.</small></span></label>
          <p class="chairman-help">
            {{ dirty ? 'Save the draft before publishing. Saving never changes the public message.' : !photoUrl ? 'Upload and save the chairman’s photo before publishing.' : 'Publish makes the saved, reviewed message visible in both languages.' }}
          </p>
          <p
            v-if="translationPending"
            class="chairman-help"
            role="status"
          >
            Generating the English translation. Longer statements may take up to three minutes; keep this page open.
          </p>
          <div class="chairman-buttons">
            <button
              class="button button-secondary"
              type="submit"
              :disabled="disabled"
            >
              {{ operation === 'save' ? translationPending ? 'Saving and translating…' : 'Saving…' : 'Save Draft' }}
            </button>
            <button
              class="button button-secondary"
              type="button"
              :aria-expanded="previewVisible"
              aria-controls="chairman-preview"
              :disabled="busy"
              @click="previewVisible = !previewVisible"
            >
              {{ previewVisible ? 'Close Preview' : 'Preview' }}
            </button>
            <button
              class="button button-primary"
              type="button"
              :disabled="!canPublish"
              @click="mutate('publish')"
            >
              {{ operation === 'publish' ? 'Publishing…' : 'Publish' }}
            </button>
          </div>
        </section>
      </form>
    </div>
    <section
      v-if="previewVisible"
      id="chairman-preview"
      class="chairman-card chairman-preview"
      aria-labelledby="chairman-preview-title"
    >
      <h2 id="chairman-preview-title">
        Message preview
      </h2>
      <p class="chairman-help">
        Preview includes unsaved edits. The website displays only the published version.
      </p>
      <img
        v-if="photoUrl && brokenPhoto !== photoUrl"
        class="preview-portrait"
        :src="photoUrl"
        :alt="draft.name_en"
      >
      <p class="chairman-help">
        Publication date: {{ date(saved?.published_at) }}
      </p>
      <div class="preview-languages">
        <article
          lang="ar"
          dir="rtl"
        >
          <h3>كلمة رئيس مجلس الإدارة</h3><h4>{{ draft.name_ar }}</h4><p>رئيس مجلس الإدارة</p><MarkdownContent
            class="preview-message"
            :content="draft.message_ar"
            :heading-level="4"
            direction="rtl"
          />
        </article>
        <article
          lang="en"
          dir="ltr"
        >
          <h3>Message from the Chairman of the Board</h3><h4>{{ draft.name_en }}</h4><p>Chairman of the Board</p><MarkdownContent
            class="preview-message"
            :content="draft.message_en"
            :heading-level="4"
            direction="ltr"
          />
        </article>
      </div>
    </section>
  </main>
</template>

<style scoped>
.chairman-workspace { max-width: 1440px; padding: 40px clamp(20px, 4vw, 54px) 64px; margin-inline: auto; }
.chairman-header { display: flex; align-items: start; justify-content: space-between; gap: 24px; margin-bottom: 32px; }
.chairman-header h1 { max-width: 30ch; margin: 6px 0 12px; color: #25397c; font-size: clamp(1.6rem, 2.6vw, 2.15rem); line-height: 1.3; letter-spacing: -.025em; }
.chairman-header p:last-child { max-width: 70ch; color: #68748a; font-size: .9375rem; line-height: 1.8; }
.chairman-header > a { flex-shrink: 0; padding-block: 12px; }
.chairman-layout { display: grid; grid-template-columns: 290px minmax(0, 1fr); align-items: start; gap: 28px; }
.chairman-card { padding: 26px; margin-bottom: 22px; border: 1px solid #dfe5ef; border-radius: 14px; background: #fff; }
.chairman-card h2 { color: #25397c; font-size: 1rem; line-height: 1.6; font-weight: 700; }
.chairman-help { color: #64728a; font-size: .875rem; line-height: 1.8; margin-top: 8px; }
.character-count { text-align: end; font-variant-numeric: tabular-nums; }
.chairman-portrait { display: grid; place-items: center; width: 100%; aspect-ratio: 4 / 5; margin-bottom: 22px; border: 1px solid #dfe5ef; border-radius: 10px; overflow: hidden; background: #edf1f8; }
.chairman-portrait img { width: 100%; height: 100%; object-fit: cover; }
.portrait-placeholder { padding: 20px; color: #536583; font-size: 1rem; line-height: 1.8; text-align: center; }
.portrait-placeholder small { display: block; font-size: .875rem; font-weight: 400; }
.portrait-card > p[lang] { margin-top: 5px; color: #465d80; font-size: 1.15rem; }
.chairman-position { margin-top: 15px; color: #64728a; font-size: .875rem; line-height: 1.9; }
.portrait-label { display: block; margin: 24px 0 10px; font-size: .875rem; font-weight: 600; }
.portrait-card input { width: 100%; font-size: .875rem; color: #536583; }
.portrait-card input::file-selector-button { display: block; min-height: 40px; margin-bottom: 10px; padding: 9px 12px; border: 1px solid #cfd8e7; border-radius: 7px; color: #25397c; background: #f5f7fc; font: inherit; }
.publication-card dl { margin: 12px 0 20px; font-size: .875rem; }
.publication-card dl > div { padding-block: 12px; border-bottom: 1px solid #e7ebf3; }
.publication-card dt { color: #64728a; margin-bottom: 6px; }
.publication-card dd { margin: 0; color: #25397c; line-height: 1.7; overflow-wrap: anywhere; }
.reload-message { display: inline-block; margin-top: 18px; padding: 0; background: none; border: 0; text-align: start; }
.chairman-editor { min-width: 0; }
.chairman-editor fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
.chairman-names { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px; margin-top: 20px; }
.chairman-field { margin-top: 18px; min-width: 0; }
.chairman-names .chairman-field { margin-top: 0; }
.chairman-field label { display: block; margin-bottom: 9px; font-size: .875rem; font-weight: 600; }
.chairman-field input, .chairman-field textarea { display: block; width: 100%; min-height: 46px; padding: 12px 14px; border: 1px solid #cbd5e5; border-radius: 8px; background: #fcfdff; color: #253957; font: inherit; font-size: 1rem; line-height: 1.9; }
.chairman-field textarea { resize: vertical; }
.chairman-field [aria-invalid="true"] { border-color: #bc5c52; }
.english-heading { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.english-heading button { font-size: .875rem; padding-inline: 12px; }
.translation-notice { padding: 13px 16px; margin-top: 16px; border: 1px solid #eed9b7; border-radius: 8px; background: #fffbf2; color: #805a24; font-size: .875rem; line-height: 1.8; }
.review-confirmation { display: flex; align-items: start; gap: 12px; color: #354967; font-size: .9375rem; line-height: 1.8; }
.review-confirmation input { flex-shrink: 0; width: 20px; height: 20px; margin: 4px 0 0; accent-color: #25397c; }
.review-confirmation small { display: block; color: #64728a; font-size: .875rem; }
.chairman-buttons { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 22px; }
.chairman-buttons .button-primary { margin-inline-start: auto; min-width: 120px; }
.preview-languages { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; margin-top: 30px; }
.preview-languages article { min-width: 0; color: #465d80; font-size: 1rem; line-height: 1.9; overflow-wrap: anywhere; }
.preview-languages h3 { margin: 0 0 18px; color: #25397c; font-size: 1.25rem; line-height: 1.6; }
.preview-languages h4 { margin: 0; color: #25397c; font-size: 1.15rem; }
.preview-message { margin-top: 24px; }
.preview-portrait { display: block; width: 120px; aspect-ratio: 4 / 5; margin-top: 22px; border-radius: 10px; object-fit: cover; }
.visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (max-width: 1000px) { .chairman-layout { grid-template-columns: 240px minmax(0, 1fr); gap: 20px; } .chairman-card { padding: 22px; } .chairman-header { flex-direction: column; gap: 6px; } .chairman-names { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 760px) { .chairman-workspace { padding-top: 28px; } .chairman-layout { grid-template-columns: minmax(0, 1fr); } .chairman-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; } .chairman-portrait { max-width: 200px; } .preview-languages { grid-template-columns: minmax(0, 1fr); gap: 30px; } }
@media (max-width: 520px) { .chairman-summary { grid-template-columns: minmax(0, 1fr); gap: 0; } .chairman-header h1 { font-size: 1.65rem; } .chairman-card { padding: 22px 18px; } .chairman-buttons { flex-direction: column; } .chairman-buttons .button-primary { margin-inline-start: 0; } .english-heading { flex-wrap: wrap; } }
</style>
