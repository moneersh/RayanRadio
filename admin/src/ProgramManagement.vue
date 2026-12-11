<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { ApiError, request } from './api';
import { optimizePhoto } from './photo';
import type { AdminSession } from './types';
import { emptyProgram, playlistId, programImage, type ManagedProgram, type ProgramDraft, type ProgramPlaylist, type ProgramsPage, type ProgramsPageDraft } from './programs';

const endpoint = '/api/admin/programs';
const phase = ref<'loading' | 'ready' | 'signed-out' | 'forbidden' | 'error'>('loading');
const session = ref<AdminSession | null>(null);
const programs = ref<ManagedProgram[]>([]);
const page = ref<ProgramsPage | null>(null);
const selectedId = ref<string | null>(null);
const search = ref('');
const draft = reactive<ProgramDraft>(emptyProgram());
const pageDraft = reactive<ProgramsPageDraft>({ title: '', titleEn: '', description: '', descriptionEn: '', note: '', noteEn: '' });
const baseline = ref('');
const pageBaseline = ref('');
const operation = ref('');
const locked = ref(false);
const conflict = ref(false);
const pageConflict = ref(false);
const error = ref('');
const notice = ref('');
const fields = ref<string[]>([]);
const playlists = ref<ProgramPlaylist[]>([]);
const playlistsLoading = ref(false);
const playlistsError = ref(false);
const playlistChoice = computed({ get: () => playlistId(draft.playlistId) || '', set: value => { draft.playlistId = value; } });
const unlistedPlaylist = computed(() => playlistChoice.value && !playlists.value.some(item => item.id === playlistChoice.value));
const brokenImage = ref('');
const busy = computed(() => Boolean(operation.value));
const disabled = computed(() => busy.value || locked.value || conflict.value);
const selected = computed(() => programs.value.find(program => program.id === selectedId.value));
const dirty = computed(() => baseline.value !== '' && JSON.stringify(draft) !== baseline.value);
const pageDirty = computed(() => pageBaseline.value !== '' && JSON.stringify(pageDraft) !== pageBaseline.value);
const ordered = (items: ManagedProgram[]) => [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, 'ar'));
const filtered = computed(() => programs.value.filter(program => `${program.title} ${program.titleEn}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase())));
const imageUrl = computed(() => programImage(draft.image));
const tagsText = computed({ get: () => draft.tags.join('، '), set: value => { draft.tags = splitTags(value); } });
const tagsEnText = computed({ get: () => draft.tagsEn.join(', '), set: value => { draft.tagsEn = splitTags(value); } });
function splitTags(value: string) { return [...new Set(value.split(/[,،\n]/).map(tag => tag.trim().replace(/^#+/, '')).filter(Boolean))]; }

function setDraft(program?: ManagedProgram) {
  selectedId.value = program?.id || null;
  const next = emptyProgram();
  if (program) for (const key of Object.keys(next) as (keyof ProgramDraft)[]) Object.assign(next, { [key]: program[key] ?? next[key] });
  else next.sortOrder = Math.min(1000, programs.value.length);
  Object.assign(draft, next, { tags: [...next.tags], tagsEn: [...next.tagsEn] });
  baseline.value = JSON.stringify(draft);
  conflict.value = false;
  fields.value = [];
  error.value = '';
  notice.value = '';
  brokenImage.value = '';
}
function setPage(value: ProgramsPage) {
  page.value = value;
  Object.assign(pageDraft, { title: value.title, titleEn: value.titleEn || '', description: value.description, descriptionEn: value.descriptionEn || '', note: value.note, noteEn: value.noteEn || '' });
  pageBaseline.value = JSON.stringify(pageDraft);
  pageConflict.value = false;
}
function selectProgram(program?: ManagedProgram) {
  if (busy.value || locked.value || program && program.id === selectedId.value) return;
  if (dirty.value && !window.confirm('هل تريد تجاهل تعديلات البرنامج غير المحفوظة؟')) return;
  setDraft(program);
}
function handleFailure(failure: unknown) {
  error.value = failure instanceof ApiError && failure.code === 'program_slug_exists' ? 'رابط البرنامج مستخدم بالفعل. اختر رابطاً آخر.'
    : failure instanceof ApiError && failure.code === 'program_capacity' ? 'وصلت قائمة البرامج إلى الحد الأقصى. احذف برنامجاً قديماً لإضافة برنامج جديد.'
    : failure instanceof ApiError && failure.status === 409 ? 'عُدّل هذا المحتوى في جلسة أخرى. حمّل النسخة المحفوظة قبل المتابعة.'
    : failure instanceof ApiError && [401, 403].includes(failure.status) ? 'انتهت جلسة الدخول أو لا تملك صلاحية التعديل. سجّل الدخول مجدداً.'
    : failure instanceof ApiError && [400, 422].includes(failure.status) ? 'تحقق من الحقول ورابط قائمة YouTube ثم أعد المحاولة.'
    : failure instanceof ApiError && failure.status === 413 ? 'حجم الملف أو المحتوى كبير جداً. اختر صورة أصغر أو اختصر النص.'
    : 'تعذّر إتمام العملية. تعديلاتك محفوظة في النموذج؛ حاول مجدداً.';
  if (failure instanceof ApiError && [401, 403].includes(failure.status)) locked.value = true;
}
function verifyResult(result: { programs: ManagedProgram[]; page: ProgramsPage }) {
  if (!Array.isArray(result.programs) || !result.page || !Number.isSafeInteger(result.page.revision)) throw new ApiError(503, 'unexpected_response');
}
async function initialize() {
  phase.value = 'loading';
  error.value = '';
  try {
    const identity = await request<AdminSession>('/api/admin/session');
    if (identity.email?.toLowerCase() !== 'rayanfm90.2@gmail.com' || !identity.csrfToken) { phase.value = 'forbidden'; return; }
    session.value = identity;
    const result = await request<{ programs: ManagedProgram[]; page: ProgramsPage }>(endpoint);
    verifyResult(result);
    programs.value = ordered(result.programs);
    setPage(result.page);
    setDraft(programs.value[0]);
    locked.value = false;
    phase.value = 'ready';
    void loadPlaylists();
  } catch (failure) {
    phase.value = failure instanceof ApiError && failure.status === 401 ? 'signed-out' : failure instanceof ApiError && failure.status === 403 ? 'forbidden' : 'error';
    handleFailure(failure);
  }
}
async function loadPlaylists() {
  if (playlistsLoading.value || locked.value) return;
  playlistsLoading.value = true;
  playlistsError.value = false;
  try {
    const result = await request<{ playlists: ProgramPlaylist[] }>('/api/admin/program-playlists');
    if (!Array.isArray(result.playlists)) throw new ApiError(503, 'unexpected_response');
    playlists.value = result.playlists.filter(item => typeof item.id === 'string' && playlistId(item.id) === item.id && typeof item.title === 'string');
  } catch (failure) {
    playlistsError.value = true;
    if (failure instanceof ApiError && [401, 403].includes(failure.status)) handleFailure(failure);
  } finally { playlistsLoading.value = false; }
}
const headers = () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': session.value!.csrfToken });
function validate() {
  const next: string[] = [];
  if (!draft.title.trim() || draft.title.trim().length > 160 || !/\p{Script=Arabic}/u.test(draft.title)) next.push('أدخل اسم البرنامج بالعربية ضمن ١٦٠ حرفاً.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug) || draft.slug.length > 100) next.push('اكتب رابط البرنامج بحروف إنجليزية صغيرة وأرقام وشرطات، مثل nabahm.');
  if (!Number.isSafeInteger(draft.sortOrder) || draft.sortOrder < 0 || draft.sortOrder > 1000) next.push('اختر ترتيب العرض بين ٠ و١٠٠٠.');
  if (draft.image && !imageUrl.value) next.push('ارفع صورة البرنامج أو أدخل مسار صورة برنامج موجودة.');
  if ([draft.description, draft.descriptionEn].some(value => value.length > 12000)) next.push('يجب ألا يتجاوز وصف البرنامج ١٢٠٠٠ حرف لكل لغة.');
  if ([draft.tags, draft.tagsEn].some(tags => tags.length > 20 || tags.some(tag => tag.length > 80))) next.push('أدخل حتى ٢٠ وسماً لكل لغة، ضمن ٨٠ حرفاً لكل وسم.');
  if (playlistId(draft.playlistId) === null) next.push('أدخل رابط قائمة تشغيل YouTube صحيحاً أو معرّف القائمة.');
  fields.value = next;
  return next.length === 0;
}
async function save() {
  if (disabled.value || !session.value || !validate()) return;
  operation.value = 'save'; error.value = ''; notice.value = '';
  try {
    const current = selected.value;
    const result = await request<{ program: ManagedProgram }>(current ? `${endpoint}/${encodeURIComponent(current.id)}` : endpoint, {
      method: current ? 'PUT' : 'POST', headers: headers(), body: JSON.stringify({ ...draft, playlistId: playlistId(draft.playlistId), ...(current ? { revision: current.revision } : {}) }),
    });
    if (!result.program?.id || !Number.isSafeInteger(result.program.revision)) throw new ApiError(503, 'unexpected_response');
    programs.value = ordered([...programs.value.filter(item => item.id !== result.program.id), result.program]);
    setDraft(result.program);
    notice.value = result.program.isActive ? 'حُفظ البرنامج ونُشر على الموقع.' : 'حُفظ البرنامج وهو مخفي عن الموقع.';
  } catch (failure) { handleFailure(failure); if (failure instanceof ApiError && failure.code === 'revision_conflict') conflict.value = true; }
  finally { operation.value = ''; }
}
async function savePage() {
  if (busy.value || locked.value || pageConflict.value || !session.value || !page.value) return;
  operation.value = 'page'; error.value = ''; notice.value = '';
  try {
    const result = await request<{ page: ProgramsPage }>('/api/admin/programs-page', { method: 'PUT', headers: headers(), body: JSON.stringify({ ...pageDraft, revision: page.value.revision }) });
    if (!result.page || !Number.isSafeInteger(result.page.revision)) throw new ApiError(503, 'unexpected_response');
    setPage(result.page);
    notice.value = 'حُفظت مقدمة صفحة البرامج ونُشرت على الموقع.';
  } catch (failure) { handleFailure(failure); if (failure instanceof ApiError && failure.status === 409) pageConflict.value = true; }
  finally { operation.value = ''; }
}
async function reload(kind: 'program' | 'page') {
  if (busy.value || locked.value || (kind === 'program' ? dirty.value : pageDirty.value) && !window.confirm('هل تريد استبدال التعديلات غير المحفوظة بالنسخة المحفوظة؟')) return;
  operation.value = 'reload'; error.value = '';
  try {
    const result = await request<{ programs: ManagedProgram[]; page: ProgramsPage }>(endpoint);
    verifyResult(result);
    programs.value = ordered(result.programs);
    if (kind === 'page') setPage(result.page);
    else setDraft(programs.value.find(item => item.id === selectedId.value));
    notice.value = 'حُمّلت النسخة المحفوظة.';
  } catch (failure) { handleFailure(failure); }
  finally { operation.value = ''; }
}
async function deleteProgram() {
  const current = selected.value;
  if (!current || disabled.value || !session.value || !window.confirm(`هل تريد حذف «${current.title}» من الموقع؟`)) return;
  operation.value = 'delete'; error.value = ''; notice.value = '';
  try {
    const result = await request<{ ok: boolean }>(`${endpoint}/${encodeURIComponent(current.id)}`, { method: 'DELETE', headers: headers(), body: JSON.stringify({ revision: current.revision }) });
    if (result.ok !== true) throw new ApiError(503, 'unexpected_response');
    programs.value = programs.value.filter(item => item.id !== current.id);
    setDraft(programs.value[0]);
    notice.value = 'حُذف البرنامج من الموقع.';
  } catch (failure) { handleFailure(failure); if (failure instanceof ApiError && (failure.status === 409 || failure.status === 0 || failure.status >= 500)) conflict.value = true; }
  finally { operation.value = ''; }
}
async function uploadPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0]; input.value = '';
  if (!file || disabled.value || !session.value) return;
  operation.value = 'upload'; error.value = ''; notice.value = '';
  try {
    const body = new FormData(); body.append('file', await optimizePhoto(file));
    const result = await request<{ image: string }>('/api/admin/media', { method: 'POST', headers: { 'X-CSRF-Token': session.value.csrfToken }, body });
    if (!/^\/media\/[A-Za-z0-9._-]+$/.test(result.image)) throw new ApiError(503, 'unexpected_response');
    draft.image = result.image;
    notice.value = 'رُفعت الصورة. احفظ البرنامج لنشرها.';
  } catch (failure) { handleFailure(failure); }
  finally { operation.value = ''; }
}
function beforeUnload(event: BeforeUnloadEvent) { if (dirty.value || pageDirty.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(() => { window.addEventListener('beforeunload', beforeUnload); void initialize(); });
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload));
</script>

<template>
  <section
    class="program-manager"
    dir="rtl"
    lang="ar"
    aria-labelledby="program-manager-title"
  >
    <header class="manager-heading">
      <div>
        <p class="eyebrow">
          إذاعة الريّان 90.2
        </p><h1 id="program-manager-title">
          إدارة البرامج
        </h1><p>عدّل معلومات البرامج ومواعيد بثها، واربط كل برنامج بقائمة حلقاته على YouTube.</p>
      </div>
      <a
        href="https://rayanfm.net/programs/"
        target="_blank"
        rel="noopener noreferrer"
      >عرض صفحة البرامج ↗</a>
    </header>
    <p
      v-if="phase === 'loading'"
      role="status"
    >
      جارٍ تحميل البرامج…
    </p>
    <div
      v-else-if="phase !== 'ready'"
      class="message-card"
    >
      <p role="alert">
        {{ error || 'سجّل الدخول بحساب الإدارة للمتابعة.' }}
      </p>
      <a
        v-if="phase === 'signed-out' || phase === 'forbidden'"
        class="button button-primary"
        href="/api/admin/login"
      >تسجيل الدخول باستخدام Google</a>
      <button
        v-else
        type="button"
        class="button button-secondary"
        @click="initialize"
      >
        إعادة المحاولة
      </button>
    </div>
    <template v-else>
      <p
        v-if="error"
        class="manager-error"
        role="alert"
      >
        {{ error }}
      </p>
      <p
        v-if="notice"
        class="manager-notice"
        role="status"
      >
        {{ notice }}
      </p>
      <a
        v-if="locked"
        class="button button-primary"
        href="/api/admin/login"
      >تسجيل الدخول مجدداً</a>
      <details class="page-settings">
        <summary>مقدمة صفحة البرامج <span v-if="pageDirty">· تعديلات غير محفوظة</span></summary>
        <form
          aria-label="مقدمة صفحة البرامج"
          @submit.prevent="savePage"
        >
          <fieldset :disabled="busy || locked || pageConflict">
            <label for="programs-page-title">عنوان القسم</label><input
              id="programs-page-title"
              v-model="pageDraft.title"
              maxlength="200"
            >
            <label for="programs-page-description">النص التعريفي</label><textarea
              id="programs-page-description"
              v-model="pageDraft.description"
              rows="3"
              maxlength="3000"
            />
            <label for="programs-page-note">ملاحظة أسفل قائمة البرامج</label><textarea
              id="programs-page-note"
              v-model="pageDraft.note"
              rows="2"
              maxlength="3000"
            />
            <details class="english-fields">
              <summary>النصوص الإنجليزية (اختياري)</summary><div
                lang="en"
                dir="ltr"
              >
                <label for="programs-page-title-en">Section title</label><input
                  id="programs-page-title-en"
                  v-model="pageDraft.titleEn"
                  maxlength="200"
                ><label for="programs-page-description-en">Introduction</label><textarea
                  id="programs-page-description-en"
                  v-model="pageDraft.descriptionEn"
                  rows="3"
                  maxlength="3000"
                /><label for="programs-page-note-en">Note</label><textarea
                  id="programs-page-note-en"
                  v-model="pageDraft.noteEn"
                  rows="2"
                  maxlength="3000"
                />
              </div>
            </details>
            <button
              type="submit"
              class="button button-primary"
            >
              {{ operation === 'page' ? 'جارٍ الحفظ…' : 'حفظ مقدمة الصفحة' }}
            </button>
          </fieldset>
          <button
            v-if="pageConflict"
            type="button"
            class="button button-secondary"
            :disabled="busy || locked"
            @click="reload('page')"
          >
            تحميل مقدمة الصفحة المحفوظة
          </button>
        </form>
      </details>
      <div class="manager-layout">
        <aside
          class="program-directory"
          aria-label="قائمة البرامج"
        >
          <div class="directory-top">
            <h2>البرامج <span>({{ programs.length }})</span></h2><button
              type="button"
              class="button button-secondary"
              :disabled="busy || locked"
              @click="selectProgram()"
            >
              إضافة برنامج
            </button>
          </div>
          <label for="program-search">بحث عن برنامج</label><input
            id="program-search"
            v-model="search"
            type="search"
            placeholder="اسم البرنامج…"
          >
          <div
            class="program-list"
            role="list"
          >
            <div
              v-for="program in filtered"
              :key="program.id"
              role="listitem"
            >
              <button
                type="button"
                class="program-item"
                :class="{ selected: selectedId === program.id }"
                :aria-pressed="selectedId === program.id"
                :disabled="busy || locked"
                @click="selectProgram(program)"
              >
                <strong>{{ program.title }}</strong><span>{{ program.isActive ? 'منشور' : 'مخفي' }}</span>
              </button>
            </div>
            <p v-if="!filtered.length">
              لا توجد برامج مطابقة.
            </p>
          </div>
        </aside>
        <form
          class="program-editor"
          aria-label="بيانات البرنامج"
          @submit.prevent="save"
        >
          <div class="editor-title">
            <h2>{{ selected ? 'تعديل البرنامج' : 'برنامج جديد' }}</h2><span>{{ dirty ? 'تعديلات غير محفوظة' : 'النسخة المحفوظة' }}</span>
          </div>
          <ul
            v-if="fields.length"
            class="manager-error"
            role="alert"
          >
            <li
              v-for="field in fields"
              :key="field"
            >
              {{ field }}
            </li>
          </ul>
          <fieldset :disabled="disabled">
            <label for="program-title">اسم البرنامج بالعربية <span>*</span></label><input
              id="program-title"
              v-model="draft.title"
              required
              maxlength="160"
            >
            <label for="program-slug">رابط البرنامج <span>*</span></label><input
              id="program-slug"
              v-model="draft.slug"
              dir="ltr"
              required
              maxlength="100"
              placeholder="nabahm"
            ><p class="field-help">
              يظهر بعد /programs/ في عنوان صفحة البرنامج. تغيير الرابط يغيّر عنوان الصفحة.
            </p>
            <div class="field-grid">
              <div>
                <label for="program-host">مقدّم البرنامج</label><input
                  id="program-host"
                  v-model="draft.host"
                  maxlength="300"
                >
              </div><div>
                <label for="program-category-label">الفئة</label><input
                  id="program-category-label"
                  v-model="draft.categoryLabel"
                  maxlength="120"
                  placeholder="تراث"
                >
              </div>
            </div>
            <label for="program-schedule">مواعيد البث</label><textarea
              id="program-schedule"
              v-model="draft.schedule"
              rows="2"
              maxlength="1000"
              placeholder="كل يوم أربعاء من الساعة 6:00 إلى 7:00 مساءً"
            />
            <div class="field-grid">
              <div>
                <label for="program-duration">المدة</label><input
                  id="program-duration"
                  v-model="draft.duration"
                  maxlength="120"
                  placeholder="ساعة واحدة"
                >
              </div><div>
                <label for="program-frequency">التكرار</label><input
                  id="program-frequency"
                  v-model="draft.frequency"
                  maxlength="120"
                  placeholder="أسبوعياً"
                >
              </div>
            </div>
            <label for="program-description">عن البرنامج</label><textarea
              id="program-description"
              v-model="draft.description"
              rows="6"
              maxlength="12000"
            />
            <label for="program-tags">وسوم البرنامج</label><input
              id="program-tags"
              v-model="tagsText"
              placeholder="شعر نبطي، تراث، ثقافة"
            ><p class="field-help">
              افصل الوسوم بفاصلة؛ تُضاف علامة # تلقائياً.
            </p>
            <label for="program-seo-description">وصف نتائج البحث</label><textarea
              id="program-seo-description"
              v-model="draft.seoDescription"
              rows="2"
              maxlength="500"
            />
            <section
              class="artwork-editor"
              aria-labelledby="program-artwork-title"
            >
              <div>
                <h3 id="program-artwork-title">
                  صورة البرنامج
                </h3><img
                  v-if="imageUrl && brokenImage !== imageUrl"
                  :src="imageUrl"
                  :alt="draft.title || 'صورة البرنامج'"
                  @error="brokenImage = imageUrl"
                ><p
                  v-else
                  class="image-placeholder"
                >
                  بلا صورة
                </p>
              </div>
              <div class="artwork-controls">
                <label for="program-photo">رفع صورة JPG أو PNG أو WebP</label><input
                  id="program-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  @change="uploadPhoto"
                ><label for="program-image">مسار الصورة</label><input
                  id="program-image"
                  v-model="draft.image"
                  dir="ltr"
                  maxlength="500"
                ><button
                  v-if="draft.image"
                  type="button"
                  class="text-link"
                  @click="draft.image = ''"
                >
                  إزالة الصورة
                </button>
              </div>
            </section>
            <section
              class="playlist-editor"
              aria-labelledby="program-playlist-title"
            >
              <h3 id="program-playlist-title">
                حلقات البرنامج على YouTube
              </h3><p>اختر قائمة تشغيل البرنامج لتظهر حلقاتها داخل صفحة البرنامج.</p>
              <label for="program-playlist-select">قوائم تشغيل الإذاعة</label><select
                id="program-playlist-select"
                v-model="playlistChoice"
                :disabled="playlistsLoading"
              >
                <option value="">
                  {{ playlistsLoading ? 'جارٍ تحميل القوائم…' : 'اختر قائمة تشغيل' }}
                </option>
                <option
                  v-if="unlistedPlaylist"
                  :value="playlistChoice"
                >
                  قائمة التشغيل المرتبطة حالياً
                </option><option
                  v-for="playlist in playlists"
                  :key="playlist.id"
                  :value="playlist.id"
                >
                  {{ playlist.title }} ({{ playlist.videoCount }} حلقة)
                </option>
              </select>
              <p
                v-if="playlistsError"
                class="field-help"
              >
                تعذّر تحميل قوائم الإذاعة. يمكنك لصق رابط القائمة أدناه.
              </p><p
                v-else-if="!playlistsLoading && !playlists.length"
                class="field-help"
              >
                لا توجد قوائم متاحة حالياً. يمكنك لصق رابط القائمة أدناه.
              </p>
              <button
                type="button"
                class="text-link"
                :disabled="playlistsLoading"
                @click="loadPlaylists"
              >
                تحديث قوائم YouTube
              </button>
              <label for="program-playlist">رابط قائمة التشغيل أو معرّفها</label><input
                id="program-playlist"
                v-model="draft.playlistId"
                dir="ltr"
                maxlength="500"
                placeholder="https://www.youtube.com/playlist?list=…"
              ><button
                v-if="draft.playlistId"
                type="button"
                class="text-link"
                @click="draft.playlistId = ''"
              >
                إزالة قائمة التشغيل
              </button>
            </section>
            <details class="english-fields">
              <summary>النصوص الإنجليزية (اختياري)</summary><div
                dir="ltr"
                lang="en"
              >
                <label for="program-title-en">Program name</label><input
                  id="program-title-en"
                  v-model="draft.titleEn"
                  maxlength="160"
                ><label for="program-host-en">Presenter</label><input
                  id="program-host-en"
                  v-model="draft.hostEn"
                  maxlength="300"
                ><label for="program-category-label-en">Category</label><input
                  id="program-category-label-en"
                  v-model="draft.categoryLabelEn"
                  maxlength="120"
                ><label for="program-schedule-en">Broadcast schedule</label><textarea
                  id="program-schedule-en"
                  v-model="draft.scheduleEn"
                  rows="2"
                  maxlength="1000"
                /><div class="field-grid">
                  <div>
                    <label for="program-duration-en">Duration</label><input
                      id="program-duration-en"
                      v-model="draft.durationEn"
                      maxlength="120"
                    >
                  </div><div>
                    <label for="program-frequency-en">Frequency</label><input
                      id="program-frequency-en"
                      v-model="draft.frequencyEn"
                      maxlength="120"
                    >
                  </div>
                </div><label for="program-description-en">About the program</label><textarea
                  id="program-description-en"
                  v-model="draft.descriptionEn"
                  rows="5"
                  maxlength="12000"
                /><label for="program-tags-en">Hashtags, separated by commas</label><input
                  id="program-tags-en"
                  v-model="tagsEnText"
                ><label for="program-seo-description-en">Search description</label><textarea
                  id="program-seo-description-en"
                  v-model="draft.seoDescriptionEn"
                  rows="2"
                  maxlength="500"
                />
              </div>
            </details>
            <div class="publication-settings">
              <div>
                <label for="program-sort">ترتيب العرض</label><input
                  id="program-sort"
                  v-model.number="draft.sortOrder"
                  type="number"
                  min="0"
                  max="1000"
                  required
                >
              </div><label
                class="checkbox-label"
                for="program-active"
              ><input
                id="program-active"
                v-model="draft.isActive"
                type="checkbox"
              >نشر البرنامج على الموقع</label>
            </div>
            <div class="save-actions">
              <button
                type="submit"
                class="button button-primary"
              >
                {{ operation === 'save' ? 'جارٍ الحفظ…' : 'حفظ البرنامج' }}
              </button><button
                v-if="selected"
                type="button"
                class="button button-danger"
                @click="deleteProgram"
              >
                حذف البرنامج من الموقع
              </button>
            </div>
          </fieldset>
          <button
            type="button"
            class="text-link reload-button"
            :disabled="busy || locked"
            @click="reload('program')"
          >
            تحميل البرنامج المحفوظ
          </button>
        </form>
      </div>
    </template>
  </section>
</template>

<style scoped>
.program-manager { max-width: 1400px; margin: 0 auto; padding: 36px clamp(18px, 4vw, 48px) 64px; color: #25397c; }
.manager-heading { display: flex; justify-content: space-between; align-items: start; gap: 24px; margin-bottom: 28px; }
.manager-heading h1 { font-size: 2rem; margin: 4px 0 10px; }.manager-heading p { line-height: 1.9; color: #53627b; }.manager-heading .eyebrow { font-size: .8rem; color: #a8480c; }
.manager-heading a { flex-shrink: 0; min-height: 44px; display: flex; align-items: center; text-underline-offset: 4px; }
.manager-error, .manager-notice, .message-card { margin: 20px 0; padding: 18px 22px; border-radius: 12px; border: 1px solid #dfc2bd; background: #fff7f5; line-height: 1.9; color: #8c352e; }.manager-error li { margin-inline-start: 20px; }.manager-notice { border-color: #bad4c7; background: #f0faf4; color: #26543d; }
.manager-layout { display: grid; grid-template-columns: 270px minmax(0, 1fr); gap: 24px; align-items: start; }.program-directory, .program-editor, .page-settings { min-width: 0; padding: 24px; background: #fff; border: 1px solid #dce3ef; border-radius: 16px; }.program-directory { position: sticky; top: calc(var(--cms-navigation-height, 124px) + 20px); }.directory-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; margin-bottom: 20px; }.directory-top h2 { font-size: 1.1rem; }.directory-top h2 span { font-weight: 400; }.directory-top .button { padding: 9px 12px; font-size: .85rem; }
.program-list { max-height: 560px; overflow-y: auto; margin-top: 18px; display: grid; gap: 8px; padding: 3px; }.program-item { width: 100%; display: grid; gap: 4px; padding: 14px; min-height: 64px; border: 1px solid transparent; border-radius: 10px; text-align: start; color: #25397c; background: #f5f7fc; cursor: pointer; overflow-wrap: anywhere; }.program-item.selected { border-color: #25397c; background: #edf2fc; box-shadow: inset -3px 0 #f57e20; }.program-item span { font-size: .8rem; color: #53627b; }
.editor-title { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin-bottom: 24px; }.editor-title h2 { font-size: 1.4rem; }.editor-title span { font-size: .8rem; color: #77674d; }
fieldset { border: 0; min-width: 0; padding: 0; margin: 0; }label { display: block; font-size: .9rem; font-weight: 650; margin: 18px 0 8px; }label span { color: #a8480c; }input:not([type="checkbox"]), textarea, select { display: block; width: 100%; min-height: 46px; padding: 11px 12px; border: 1px solid #cfd8e7; border-radius: 8px; color: #25397c; background: #fff; font: inherit; font-size: 1rem; }textarea { resize: vertical; line-height: 1.9; }input[type="file"] { font-size: .8rem; }input[type="checkbox"] { width: 20px; height: 20px; accent-color: #25397c; flex-shrink: 0; }.field-help { margin: 7px 0 12px; font-size: .8rem; line-height: 1.9; color: #66758d; }.field-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.artwork-editor { display: flex; align-items: start; gap: 24px; margin-top: 28px; padding-top: 24px; border-top: 1px solid #e1e6ef; }.artwork-editor h3, .playlist-editor h3 { margin: 0 0 12px; font-size: 1rem; }.artwork-editor img, .image-placeholder { width: 120px; height: 120px; object-fit: cover; border-radius: 10px; background: #f3f5fa; }.image-placeholder { display: grid; place-items: center; color: #66758d; font-size: .8rem; }.artwork-controls { flex: 1; min-width: 0; }.artwork-controls label:first-child { margin-top: 0; }.playlist-editor { margin-top: 28px; padding: 22px; border: 1px solid #dce3ef; border-radius: 12px; background: #f7f9fd; }.playlist-editor p { font-size: .9rem; line-height: 1.9; }.text-link { display: inline-flex; align-items: center; min-height: 44px; border: 0; background: transparent; color: #25397c; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; font: inherit; font-size: .85rem; }
.page-settings { margin-bottom: 24px; }.page-settings summary, .english-fields summary { min-height: 44px; cursor: pointer; padding-block: 8px; line-height: 1.8; font-weight: 700; }.page-settings summary span { font-size: .8rem; color: #77674d; }.page-settings form { margin-top: 10px; }.page-settings .button { margin-top: 20px; }.english-fields { padding: 14px 0; margin-top: 24px; border-top: 1px solid #e1e6ef; }.publication-settings { display: flex; align-items: end; flex-wrap: wrap; gap: 28px; margin-top: 12px; }.publication-settings > div { max-width: 150px; }.checkbox-label { display: flex; align-items: center; gap: 10px; min-height: 46px; }.save-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }.reload-button { margin-top: 14px; }
button:disabled, fieldset:disabled { opacity: .65; }button:disabled { cursor: default; }.program-manager :is(button, a, input, textarea, summary, select):focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
@media (max-width: 1000px) { .manager-layout { grid-template-columns: 220px minmax(0, 1fr); gap: 16px; }.program-directory, .program-editor { padding: 20px; }.manager-heading { flex-direction: column; gap: 8px; } }
@media (max-width: 760px) { .program-manager { padding-top: 24px; }.manager-layout { grid-template-columns: minmax(0, 1fr); }.program-directory { position: static; }.program-list { max-height: 240px; }.field-grid { grid-template-columns: minmax(0, 1fr); gap: 0; }.artwork-editor { flex-direction: column; }.artwork-controls { width: 100%; }.playlist-editor { padding: 18px; }.save-actions { flex-direction: column; }.save-actions .button { width: 100%; } }
</style>
