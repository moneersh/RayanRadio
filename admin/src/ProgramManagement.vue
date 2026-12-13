<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { ApiError, request } from './api';
import MarkdownEditor from './components/MarkdownEditor.vue';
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
  if (dirty.value && !window.confirm('Discard your unsaved program changes?')) return;
  setDraft(program);
}
function handleFailure(failure: unknown) {
  error.value = failure instanceof ApiError && failure.code === 'program_slug_exists' ? 'This program URL is already in use. Choose another URL.'
    : failure instanceof ApiError && failure.code === 'program_capacity' ? 'The program limit has been reached. Delete an existing program before adding another.'
    : failure instanceof ApiError && failure.status === 409 ? 'This content was updated in another session. Load the saved version before continuing.'
    : failure instanceof ApiError && [401, 403].includes(failure.status) ? 'Your session expired or you do not have editing permission. Sign in again.'
    : failure instanceof ApiError && [400, 422].includes(failure.status) ? 'Check the fields and YouTube playlist URL, then try again.'
    : failure instanceof ApiError && failure.status === 413 ? 'The file or content is too large. Choose a smaller image or shorten the text.'
    : 'The action could not be completed. Your changes are still in the form; please try again.';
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
  if (!draft.title.trim() || draft.title.trim().length > 160 || !/\p{Script=Arabic}/u.test(draft.title)) next.push('Enter the Arabic program name, up to 160 characters.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug) || draft.slug.length > 100) next.push('Use lowercase English letters, numbers and hyphens for the program URL, such as nabahm.');
  if (!Number.isSafeInteger(draft.sortOrder) || draft.sortOrder < 0 || draft.sortOrder > 1000) next.push('Choose a display order between 0 and 1000.');
  if (draft.image && !imageUrl.value) next.push('Upload program artwork or enter the path of an existing program image.');
  if ([draft.description, draft.descriptionEn].some(value => value.length > 12000)) next.push('Keep the program description within 12,000 characters per language.');
  if ([draft.tags, draft.tagsEn].some(tags => tags.length > 20 || tags.some(tag => tag.length > 80))) next.push('Enter up to 20 hashtags per language, with up to 80 characters each.');
  if (playlistId(draft.playlistId) === null) next.push('Enter a valid YouTube playlist URL or playlist ID.');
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
    notice.value = result.program.isActive ? 'Program saved and published on the website.' : 'Program saved. It is hidden from the website.';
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
    notice.value = 'Programs page introduction saved and published on the website.';
  } catch (failure) { handleFailure(failure); if (failure instanceof ApiError && failure.status === 409) pageConflict.value = true; }
  finally { operation.value = ''; }
}
async function reload(kind: 'program' | 'page') {
  if (busy.value || locked.value || (kind === 'program' ? dirty.value : pageDirty.value) && !window.confirm('Replace your unsaved changes with the saved version?')) return;
  operation.value = 'reload'; error.value = '';
  try {
    const result = await request<{ programs: ManagedProgram[]; page: ProgramsPage }>(endpoint);
    verifyResult(result);
    programs.value = ordered(result.programs);
    if (kind === 'page') setPage(result.page);
    else setDraft(programs.value.find(item => item.id === selectedId.value));
    notice.value = 'Saved version loaded.';
  } catch (failure) { handleFailure(failure); }
  finally { operation.value = ''; }
}
async function deleteProgram() {
  const current = selected.value;
  if (!current || disabled.value || !session.value || !window.confirm(`Delete “${current.title}” from the website?`)) return;
  operation.value = 'delete'; error.value = ''; notice.value = '';
  try {
    const result = await request<{ ok: boolean }>(`${endpoint}/${encodeURIComponent(current.id)}`, { method: 'DELETE', headers: headers(), body: JSON.stringify({ revision: current.revision }) });
    if (result.ok !== true) throw new ApiError(503, 'unexpected_response');
    programs.value = programs.value.filter(item => item.id !== current.id);
    setDraft(programs.value[0]);
    notice.value = 'Program deleted from the website.';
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
    notice.value = 'Image uploaded. Save the program to publish it.';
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
    dir="ltr"
    lang="en"
    aria-labelledby="program-manager-title"
  >
    <header class="manager-heading">
      <div>
        <p class="eyebrow">
          Rayan FM 90.2
        </p><h1 id="program-manager-title">
          Program management
        </h1><p>Edit program details and broadcast schedules, and link each program to its YouTube episode playlist.</p>
      </div>
      <a
        href="https://rayanfm.net/programs/"
        target="_blank"
        rel="noopener noreferrer"
      >View programs page ↗</a>
    </header>
    <p
      v-if="phase === 'loading'"
      role="status"
    >
      Loading programs…
    </p>
    <div
      v-else-if="phase !== 'ready'"
      class="message-card"
    >
      <p role="alert">
        {{ error || 'Sign in with your administrator account to continue.' }}
      </p>
      <a
        v-if="phase === 'signed-out' || phase === 'forbidden'"
        class="button button-primary"
        href="/api/admin/login"
      >Continue with Google</a>
      <button
        v-else
        type="button"
        class="button button-secondary"
        @click="initialize"
      >
        Try again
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
      >Sign in again</a>
      <details class="page-settings">
        <summary>Programs page introduction <span v-if="pageDirty">· Unsaved changes</span></summary>
        <form
          aria-label="Programs page introduction"
          @submit.prevent="savePage"
        >
          <fieldset :disabled="busy || locked || pageConflict">
            <label for="programs-page-title">Section title (Arabic)</label><input
              id="programs-page-title"
              v-model="pageDraft.title"
              dir="rtl"
              lang="ar"
              maxlength="200"
            >
            <label for="programs-page-description">Introduction (Arabic)</label><MarkdownEditor
              id="programs-page-description"
              v-model="pageDraft.description"
              label=""
              direction="rtl"
              lang="ar"
              :max-length="3000"
              :rows="3"
              :disabled="busy || locked || pageConflict"
              :heading-level="2"
            />
            <label for="programs-page-note">Note below the program list (Arabic)</label><MarkdownEditor
              id="programs-page-note"
              v-model="pageDraft.note"
              label=""
              direction="rtl"
              lang="ar"
              :max-length="3000"
              :rows="2"
              :disabled="busy || locked || pageConflict"
              :heading-level="2"
            />
            <details class="english-fields">
              <summary>English content (optional)</summary><div
                lang="en"
                dir="ltr"
              >
                <label for="programs-page-title-en">Section title</label><input
                  id="programs-page-title-en"
                  v-model="pageDraft.titleEn"
                  maxlength="200"
                ><label for="programs-page-description-en">Introduction</label><MarkdownEditor
                  id="programs-page-description-en"
                  v-model="pageDraft.descriptionEn"
                  label=""
                  direction="ltr"
                  lang="en"
                  :max-length="3000"
                  :rows="3"
                  :disabled="busy || locked || pageConflict"
                  :heading-level="2"
                /><label for="programs-page-note-en">Note</label><MarkdownEditor
                  id="programs-page-note-en"
                  v-model="pageDraft.noteEn"
                  label=""
                  direction="ltr"
                  lang="en"
                  :max-length="3000"
                  :rows="2"
                  :disabled="busy || locked || pageConflict"
                  :heading-level="2"
                />
              </div>
            </details>
            <button
              type="submit"
              class="button button-primary"
            >
              {{ operation === 'page' ? 'Saving…' : 'Save page introduction' }}
            </button>
          </fieldset>
          <button
            v-if="pageConflict"
            type="button"
            class="button button-secondary"
            :disabled="busy || locked"
            @click="reload('page')"
          >
            Load saved page introduction
          </button>
        </form>
      </details>
      <div class="manager-layout">
        <aside
          class="program-directory"
          aria-label="Program list"
        >
          <div class="directory-top">
            <h2>Programs <span>({{ programs.length }})</span></h2><button
              type="button"
              class="button button-secondary"
              :disabled="busy || locked"
              @click="selectProgram()"
            >
              Add program
            </button>
          </div>
          <label for="program-search">Search programs</label><input
            id="program-search"
            v-model="search"
            dir="auto"
            type="search"
            placeholder="Program name…"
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
                <strong
                  dir="auto"
                  lang="ar"
                >{{ program.title }}</strong><span>{{ program.isActive ? 'Published' : 'Hidden' }}</span>
              </button>
            </div>
            <p v-if="!filtered.length">
              No matching programs.
            </p>
          </div>
        </aside>
        <form
          class="program-editor"
          aria-label="Program details"
          @submit.prevent="save"
        >
          <div class="editor-title">
            <h2>{{ selected ? 'Edit program' : 'New program' }}</h2><span>{{ dirty ? 'Unsaved changes' : 'Saved version' }}</span>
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
            <label for="program-title">Program name (Arabic) <span>*</span></label><input
              id="program-title"
              v-model="draft.title"
              dir="rtl"
              lang="ar"
              required
              maxlength="160"
            >
            <label for="program-slug">Program URL slug <span>*</span></label><input
              id="program-slug"
              v-model="draft.slug"
              dir="ltr"
              required
              maxlength="100"
              placeholder="nabahm"
            ><p class="field-help">
              Appears after /programs/ in the program page URL. Changing the slug changes the page address.
            </p>
            <div class="field-grid">
              <div>
                <label for="program-host">Presenter (Arabic)</label><input
                  id="program-host"
                  v-model="draft.host"
                  dir="rtl"
                  lang="ar"
                  maxlength="300"
                >
              </div><div>
                <label for="program-category-label">Category (Arabic)</label><input
                  id="program-category-label"
                  v-model="draft.categoryLabel"
                  dir="rtl"
                  lang="ar"
                  maxlength="120"
                  placeholder="Enter the category in Arabic"
                >
              </div>
            </div>
            <label for="program-schedule">Broadcast schedule (Arabic)</label><textarea
              id="program-schedule"
              v-model="draft.schedule"
              dir="rtl"
              lang="ar"
              rows="2"
              maxlength="1000"
              placeholder="Enter the broadcast schedule in Arabic"
            />
            <div class="field-grid">
              <div>
                <label for="program-duration">Duration (Arabic)</label><input
                  id="program-duration"
                  v-model="draft.duration"
                  dir="rtl"
                  lang="ar"
                  maxlength="120"
                  placeholder="Enter the duration in Arabic"
                >
              </div><div>
                <label for="program-frequency">Frequency (Arabic)</label><input
                  id="program-frequency"
                  v-model="draft.frequency"
                  dir="rtl"
                  lang="ar"
                  maxlength="120"
                  placeholder="Enter the frequency in Arabic"
                >
              </div>
            </div>
            <label for="program-description">About the program (Arabic)</label><MarkdownEditor
              id="program-description"
              v-model="draft.description"
              label=""
              direction="rtl"
              lang="ar"
              :max-length="12000"
              :rows="6"
              :disabled="disabled"
              :heading-level="3"
            />
            <label for="program-tags">Hashtags (Arabic)</label><input
              id="program-tags"
              v-model="tagsText"
              dir="rtl"
              lang="ar"
              placeholder="Enter Arabic hashtags, separated by commas"
            ><p class="field-help">
              Separate hashtags with commas. The # symbol is added automatically.
            </p>
            <label for="program-seo-description">Search description (Arabic)</label><textarea
              id="program-seo-description"
              v-model="draft.seoDescription"
              dir="rtl"
              lang="ar"
              rows="2"
              maxlength="500"
            />
            <section
              class="artwork-editor"
              aria-labelledby="program-artwork-title"
            >
              <div>
                <h3 id="program-artwork-title">
                  Program artwork
                </h3><img
                  v-if="imageUrl && brokenImage !== imageUrl"
                  :src="imageUrl"
                  :alt="draft.title || 'Program artwork'"
                  @error="brokenImage = imageUrl"
                ><p
                  v-else
                  class="image-placeholder"
                >
                  No image
                </p>
              </div>
              <div class="artwork-controls">
                <label for="program-photo">Upload a JPG, PNG or WebP image</label><input
                  id="program-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  @change="uploadPhoto"
                ><label for="program-image">Image path</label><input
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
                  Remove image
                </button>
              </div>
            </section>
            <section
              class="playlist-editor"
              aria-labelledby="program-playlist-title"
            >
              <h3 id="program-playlist-title">
                Program episodes on YouTube
              </h3><p>Choose a playlist to display its episodes on the program page.</p>
              <label for="program-playlist-select">Station playlists</label><select
                id="program-playlist-select"
                v-model="playlistChoice"
                :disabled="playlistsLoading"
              >
                <option value="">
                  {{ playlistsLoading ? 'Loading playlists…' : 'Choose a playlist' }}
                </option>
                <option
                  v-if="unlistedPlaylist"
                  :value="playlistChoice"
                >
                  Currently linked playlist
                </option><option
                  v-for="playlist in playlists"
                  :key="playlist.id"
                  :value="playlist.id"
                  dir="auto"
                >
                  {{ playlist.title }} ({{ playlist.videoCount }} {{ playlist.videoCount === 1 ? 'episode' : 'episodes' }})
                </option>
              </select>
              <p
                v-if="playlistsError"
                class="field-help"
              >
                Station playlists could not be loaded. You can paste a playlist URL below.
              </p><p
                v-else-if="!playlistsLoading && !playlists.length"
                class="field-help"
              >
                No playlists are currently available. You can paste a playlist URL below.
              </p>
              <button
                type="button"
                class="text-link"
                :disabled="playlistsLoading"
                @click="loadPlaylists"
              >
                Refresh YouTube playlists
              </button>
              <label for="program-playlist">Playlist URL or ID</label><input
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
                Remove playlist
              </button>
            </section>
            <details class="english-fields">
              <summary>English content (optional)</summary><div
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
                </div><label for="program-description-en">About the program</label><MarkdownEditor
                  id="program-description-en"
                  v-model="draft.descriptionEn"
                  label=""
                  direction="ltr"
                  lang="en"
                  :max-length="12000"
                  :rows="5"
                  :disabled="disabled"
                  :heading-level="3"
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
                <label for="program-sort">Display order</label><input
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
              >Publish program on the website</label>
            </div>
            <div class="save-actions">
              <button
                type="submit"
                class="button button-primary"
              >
                {{ operation === 'save' ? 'Saving…' : 'Save program' }}
              </button><button
                v-if="selected"
                type="button"
                class="button button-danger"
                @click="deleteProgram"
              >
                Delete program
              </button>
            </div>
          </fieldset>
          <button
            type="button"
            class="text-link reload-button"
            :disabled="busy || locked"
            @click="reload('program')"
          >
            Load saved program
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
.program-list { max-height: 560px; overflow-y: auto; margin-top: 18px; display: grid; gap: 8px; padding: 3px; }.program-item { width: 100%; display: grid; gap: 4px; padding: 14px; min-height: 64px; border: 1px solid transparent; border-radius: 10px; text-align: start; color: #25397c; background: #f5f7fc; cursor: pointer; overflow-wrap: anywhere; }.program-item.selected { border-color: #25397c; background: #edf2fc; box-shadow: inset 3px 0 #f57e20; }.program-item span { font-size: .8rem; color: #53627b; }
.editor-title { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin-bottom: 24px; }.editor-title h2 { font-size: 1.4rem; }.editor-title span { font-size: .8rem; color: #77674d; }
fieldset { border: 0; min-width: 0; padding: 0; margin: 0; }label { display: block; font-size: .9rem; font-weight: 650; margin: 18px 0 8px; }label span { color: #a8480c; }input:not([type="checkbox"]), textarea, select { display: block; width: 100%; min-height: 46px; padding: 11px 12px; border: 1px solid #cfd8e7; border-radius: 8px; color: #25397c; background: #fff; font: inherit; font-size: 1rem; }textarea { resize: vertical; line-height: 1.9; }input[type="file"] { font-size: .8rem; }input[type="checkbox"] { width: 20px; height: 20px; accent-color: #25397c; flex-shrink: 0; }.field-help { margin: 7px 0 12px; font-size: .8rem; line-height: 1.9; color: #66758d; }.field-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.artwork-editor { display: flex; align-items: start; gap: 24px; margin-top: 28px; padding-top: 24px; border-top: 1px solid #e1e6ef; }.artwork-editor h3, .playlist-editor h3 { margin: 0 0 12px; font-size: 1rem; }.artwork-editor img, .image-placeholder { width: 120px; height: 120px; object-fit: cover; border-radius: 10px; background: #f3f5fa; }.image-placeholder { display: grid; place-items: center; color: #66758d; font-size: .8rem; }.artwork-controls { flex: 1; min-width: 0; }.artwork-controls label:first-child { margin-top: 0; }.playlist-editor { margin-top: 28px; padding: 22px; border: 1px solid #dce3ef; border-radius: 12px; background: #f7f9fd; }.playlist-editor p { font-size: .9rem; line-height: 1.9; }.text-link { display: inline-flex; align-items: center; min-height: 44px; border: 0; background: transparent; color: #25397c; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; font: inherit; font-size: .85rem; }
.page-settings { margin-bottom: 24px; }.page-settings summary, .english-fields summary { min-height: 44px; cursor: pointer; padding-block: 8px; line-height: 1.8; font-weight: 700; }.page-settings summary span { font-size: .8rem; color: #77674d; }.page-settings form { margin-top: 10px; }.page-settings .button { margin-top: 20px; }.english-fields { padding: 14px 0; margin-top: 24px; border-top: 1px solid #e1e6ef; }.publication-settings { display: flex; align-items: end; flex-wrap: wrap; gap: 28px; margin-top: 12px; }.publication-settings > div { max-width: 150px; }.checkbox-label { display: flex; align-items: center; gap: 10px; min-height: 46px; }.save-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }.reload-button { margin-top: 14px; }
button:disabled, fieldset:disabled { opacity: .65; }button:disabled { cursor: default; }.program-manager :is(button, a, input, textarea, summary, select):focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
@media (max-width: 1000px) { .manager-layout { grid-template-columns: 220px minmax(0, 1fr); gap: 16px; }.program-directory, .program-editor { padding: 20px; }.manager-heading { flex-direction: column; gap: 8px; } }
@media (max-width: 760px) { .program-manager { padding-top: 24px; }.manager-layout { grid-template-columns: minmax(0, 1fr); }.program-directory { position: static; }.program-list { max-height: 240px; }.field-grid { grid-template-columns: minmax(0, 1fr); gap: 0; }.artwork-editor { flex-direction: column; }.artwork-controls { width: 100%; }.playlist-editor { padding: 18px; }.save-actions { flex-direction: column; }.save-actions .button { width: 100%; } }
</style>
