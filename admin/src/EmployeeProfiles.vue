<script setup lang="ts">
import { computed, onBeforeUnmount, onDeactivated, onMounted, reactive, ref } from 'vue';
import { ApiError, errorMessage } from './api';
import { mutationIsUnconfirmed, requestWithDeadline, type DeadlineRequestOptions } from './requestDeadline';
import { optimizePhoto } from './photo';
import MarkdownEditor from './components/MarkdownEditor.vue';
import MarkdownContent from '../../src/components/common/MarkdownContent.vue';
import type { AdminSession, StaffDraft, StaffMember } from './types';
import { STAFF_SOCIAL_PLATFORMS, emptyStaffSocialLinks, normalizeStaffSocialLink } from '../../shared/staff-social-links.mjs';
import { staffProfilePath } from '../../shared/staff-profile.mjs';
import stationLogo from '../../src/assets/logos/logo.png';

const socialLabels = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', github: 'GitHub', youtube: 'YouTube episodes' };
const socialPlaceholders = {
  facebook: 'https://www.facebook.com/username',
  instagram: 'https://www.instagram.com/username/',
  linkedin: 'https://www.linkedin.com/in/username/',
  github: 'https://github.com/username',
  youtube: 'https://www.youtube.com/playlist?list=…',
};

const APPROVED_EMAIL = 'rayanfm90.2@gmail.com';
const phase = ref<'loading' | 'ready' | 'signed-out' | 'forbidden' | 'error'>('loading');
const session = ref<AdminSession | null>(null);
const members = ref<StaffMember[]>([]);
const selectedId = ref<string | null>(null);
const search = ref('');
const saving = ref(false);
const deleting = ref(false);
const uploading = ref(false);
const reloading = ref(false);
const expired = ref(false);
const conflict = ref(false);
const unconfirmed = ref(false);
let activeRequest: AbortController | null = null;
let disposed = false;
const message = ref('');
const error = ref('');
const photoError = ref('');
const brokenImages = ref(new Set<string>());
const fields = ref<Record<string, string>>({});
const draft = reactive<StaffDraft>({ nameEn: '', nameAr: '', positionAr: '', bioAr: '', image: '', sortOrder: 0, socialLinks: emptyStaffSocialLinks() });
const baseline = ref('');
const dirty = computed(() => baseline.value !== '' && JSON.stringify(draft) !== baseline.value);
const busy = computed(() => saving.value || deleting.value || uploading.value || reloading.value);
const editingDisabled = computed(() => busy.value || expired.value || unconfirmed.value);
const selected = computed(() => members.value.find(member => member.id === selectedId.value));
const publicProfileLinks = computed(() => selected.value && selected.value.active !== false
  ? (['ar', 'en'] as const).map(locale => ({ locale, label: locale === 'ar' ? 'Arabic profile' : 'English profile',
    url: `https://rayanfm.net${staffProfilePath(selected.value!, locale)}` })) : []);
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase();
  return members.value.filter(member => `${member.nameEn} ${member.nameAr} ${member.positionAr} ${member.positionEn}`.toLocaleLowerCase().includes(query));
});
const translationChanged = computed(() => draft.positionAr !== (selected.value?.positionAr || '') || draft.bioAr !== (selected.value?.bio.ar || ''));
const imageUrl = (value: string) => {
  if (/^\/media\/[a-zA-Z0-9._-]+$/.test(value)) return value;
  if (/^images\/staff\/[a-zA-Z0-9._-]+$/.test(value)) return `https://rayanfm.net/${value}`;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'rayanfm.net' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
};
const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase() || 'RF';

async function call<T>(path: string, options: DeadlineRequestOptions = {}, timeoutMs = 30000): Promise<T> {
  const controller = new AbortController();
  activeRequest = controller;
  try { return await requestWithDeadline<T>(path, { ...options, signal: controller.signal }, timeoutMs); }
  finally { if (activeRequest === controller) activeRequest = null; }
}

function setDraft(member?: StaffMember) {
  selectedId.value = member?.id || null;
  Object.assign(draft, {
    nameEn: member?.nameEn || '', nameAr: member?.nameAr || '', positionAr: member?.positionAr || '',
    bioAr: member?.bio.ar || '', image: member?.image || '', sortOrder: member?.sortOrder ?? members.value.length,
    socialLinks: { ...emptyStaffSocialLinks(), ...member?.socialLinks },
  });
  baseline.value = JSON.stringify(draft);
  fields.value = {};
  error.value = '';
  photoError.value = '';
  message.value = '';
  conflict.value = false;
  unconfirmed.value = false;
}

function selectMember(member?: StaffMember) {
  if (editingDisabled.value || member?.id === selectedId.value && member) return;
  if (dirty.value && !window.confirm('Discard your unsaved profile changes?')) return;
  setDraft(member);
}

async function fetchMembers() {
  const result = await call<{ members: StaffMember[] }>('/api/admin/staff');
  if (disposed) return;
  if (!Array.isArray(result.members)) throw new ApiError(503, 'unexpected_response');
  members.value = [...result.members].sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn));
}

async function initialize() {
  phase.value = 'loading';
  error.value = '';
  try {
    const value = await call<AdminSession>('/api/admin/session');
    if (disposed) return;
    if (value.email?.toLowerCase() !== APPROVED_EMAIL || !value.csrfToken) {
      phase.value = 'forbidden';
      return;
    }
    session.value = value;
    await fetchMembers();
    if (disposed) return;
    phase.value = 'ready';
    expired.value = false;
    setDraft(members.value[0]);
  } catch (failure) {
    if (disposed) return;
    phase.value = failure instanceof ApiError && failure.status === 401 ? 'signed-out' : failure instanceof ApiError && failure.status === 403 ? 'forbidden' : 'error';
    error.value = errorMessage(failure, 'load');
  }
}

function handleFailure(failure: unknown, action = 'save') {
  error.value = errorMessage(failure, action);
  if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) expired.value = true;
  if (failure instanceof ApiError && failure.status === 409) conflict.value = true;
  if (action !== 'load' && mutationIsUnconfirmed(failure)) {
    unconfirmed.value = true;
    error.value = 'This operation could not be confirmed. It may have completed on the server. Your draft is still here; load the latest saved directory before another save, upload or deletion.';
  }
}

function validate() {
  const next: Record<string, string> = {};
  if (!draft.nameEn.trim() || draft.nameEn.trim().length > 120) next.nameEn = 'Enter the English name, up to 120 characters.';
  if (!draft.nameAr.trim() || draft.nameAr.trim().length > 120) next.nameAr = 'Enter the Arabic name, up to 120 characters.';
  if (!draft.positionAr.trim() || draft.positionAr.trim().length > 640) next.positionAr = 'Enter the Arabic title, up to 640 characters.';
  if (draft.bioAr.trim().length > 2400) next.bioAr = 'Keep the optional Arabic description within 2400 characters.';
  if (draft.image && !imageUrl(draft.image)) next.image = 'Choose a valid photo, or remove it to save without a photo.';
  if (!Number.isInteger(draft.sortOrder) || draft.sortOrder < 0 || draft.sortOrder > 1000) next.sortOrder = 'Choose a display order from 0 to 1000.';
  for (const platform of STAFF_SOCIAL_PLATFORMS) {
    if (normalizeStaffSocialLink(platform, draft.socialLinks[platform]) === null) {
      next[`socialLinks.${platform}`] = `Enter a full HTTPS ${socialLabels[platform]} link, or leave this blank.`;
    }
  }
  fields.value = next;
  if (Object.keys(next).length) message.value = '';
  return !Object.keys(next).length;
}

async function save() {
  if (editingDisabled.value || conflict.value || !session.value || !validate()) return;
  saving.value = true;
  error.value = '';
  photoError.value = '';
  message.value = '';
  try {
    const member = selected.value;
    const socialLinks = emptyStaffSocialLinks();
    for (const platform of STAFF_SOCIAL_PLATFORMS) socialLinks[platform] = normalizeStaffSocialLink(platform, draft.socialLinks[platform]) ?? '';
    const source = JSON.stringify(draft);
    const result = await call<{ member: StaffMember }>(member ? `/api/admin/staff/${encodeURIComponent(member.id)}` : '/api/admin/staff', {
      method: member ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.value.csrfToken },
      body: JSON.stringify({ ...draft, socialLinks, ...(member ? { revision: member.revision } : {}) }),
    }, 60000);
    if (disposed) return;
    if (!result.member?.id || !result.member.positionEn || typeof result.member.bio?.en !== 'string') throw new ApiError(503, 'unexpected_response');
    if (JSON.stringify(draft) !== source) {
      unconfirmed.value = true;
      error.value = 'A saved response arrived after this local draft changed. Your local text is still here; load the latest saved directory before continuing.';
      return;
    }
    members.value = [...members.value.filter(item => item.id !== result.member.id), result.member].sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn));
    setDraft(result.member);
    message.value = 'Profile saved. The Arabic title and any description have English translations for the website.';
  } catch (failure) { if (!disposed) handleFailure(failure); }
  finally { if (!disposed) saving.value = false; }
}

function removePhoto() {
  if (editingDisabled.value) return;
  draft.image = '';
  delete fields.value.image;
  photoError.value = '';
  message.value = 'Photo removed from this draft. Save the profile to update the website.';
}

async function deleteProfile() {
  const member = selected.value;
  if (!member || editingDisabled.value || conflict.value || !session.value) return;
  const warning = `Delete ${member.nameEn}'s profile? This removes it from the website${dirty.value ? ' and discards your unsaved changes' : ''}.`;
  if (!window.confirm(warning)) return;
  deleting.value = true;
  error.value = '';
  photoError.value = '';
  message.value = '';
  try {
    const result = await call<{ success: boolean }>(`/api/admin/staff/${encodeURIComponent(member.id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.value.csrfToken },
      body: JSON.stringify({ revision: member.revision }),
    });
    if (disposed) return;
    if (result.success !== true) throw new ApiError(503, 'unexpected_response');
    const index = members.value.findIndex(item => item.id === member.id);
    members.value = members.value.filter(item => item.id !== member.id);
    search.value = '';
    setDraft(members.value[Math.min(index, members.value.length - 1)]);
    message.value = `${member.nameEn}'s profile was removed from the website's staff directory.`;
  } catch (failure) {
    if (disposed) return;
    handleFailure(failure, 'delete');
    if (failure instanceof ApiError && (failure.code === 'staff_not_found' || failure.status === 0 || failure.status >= 500)) conflict.value = true;
  } finally { if (!disposed) deleting.value = false; }
}

async function uploadPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || editingDisabled.value || !session.value) return;
  uploading.value = true;
  photoError.value = '';
  message.value = '';
  try {
    const optimized = await optimizePhoto(file);
    if (disposed) return;
    const body = new FormData();
    body.append('file', optimized);
    const result = await call<{ image: string }>('/api/admin/media', { method: 'POST', headers: { 'X-CSRF-Token': session.value.csrfToken }, body }, 45000);
    if (disposed) return;
    if (!/^\/media\/[a-zA-Z0-9._-]+$/.test(result.image)) throw new ApiError(503, 'unexpected_response');
    draft.image = result.image;
    delete fields.value.image;
    message.value = 'Photo uploaded. Save the profile to publish this change.';
  } catch (failure) {
    if (disposed) return;
    photoError.value = failure instanceof ApiError ? errorMessage(failure, 'upload') : failure instanceof Error ? failure.message : 'The photo could not be prepared. Please try again.';
    if (failure instanceof ApiError && (failure.status === 401 || failure.status === 403)) expired.value = true;
    if (mutationIsUnconfirmed(failure)) handleFailure(failure, 'upload');
  } finally { if (!disposed) uploading.value = false; }
}

async function reloadSelected() {
  if (busy.value || expired.value || dirty.value && !window.confirm('Replace your unsaved changes with the latest saved profile?')) return;
  reloading.value = true;
  const id = selectedId.value;
  try {
    await fetchMembers();
    if (disposed) return;
    const member = members.value.find(item => item.id === id);
    setDraft(member);
    message.value = member ? 'Loaded the latest saved profile.' : id ? 'The profile is no longer available. The directory has been refreshed.' : 'Directory refreshed. Check the saved profiles before creating another profile.';
  } catch (failure) { if (!disposed) handleFailure(failure, 'load'); }
  finally { if (!disposed) reloading.value = false; }
}

function markBroken(image: string) { brokenImages.value = new Set([...brokenImages.value, image]); }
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
    <a
      class="entry-brand"
      href="https://rayanfm.net/"
      target="_blank"
      rel="noopener noreferrer"
    ><span
      class="brand-logo-frame"
      aria-hidden="true"
    ><img
      :src="stationLogo"
      alt=""
    ></span><span>Rayan FM <b>Staff CMS</b></span></a>
    <main
      class="entry-card"
      aria-labelledby="entry-title"
    >
      <span
        class="entry-icon"
        aria-hidden="true"
      ><svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
      ><rect
        x="5"
        y="10"
        width="14"
        height="11"
        rx="2"
      /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></svg></span>
      <p class="eyebrow">
        RAYAN FM MANAGEMENT
      </p>
      <h1 id="entry-title">
        {{ phase === 'loading' ? 'Opening your workspace' : phase === 'forbidden' ? 'Manager access only' : phase === 'error' ? 'Unable to open the CMS' : 'A home for your team' }}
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
          {{ phase === 'error' ? error : phase === 'forbidden' ? 'Use the approved station Google account to manage staff profiles.' : 'Manage staff names, photos, titles, and descriptions in one place. Sign in with the approved station Google account.' }}
        </p>
        <p class="approved-account">
          {{ APPROVED_EMAIL }}
        </p>
        <button
          v-if="phase === 'error'"
          class="button button-primary full-width"
          type="button"
          @click="initialize"
        >
          Try again
        </button>
        <a
          v-else
          class="button button-primary full-width"
          href="/api/admin/login"
        ><svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          aria-hidden="true"
        ><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v6h-6" /></svg>Continue with Google</a>
        <a
          v-if="phase === 'forbidden'"
          class="text-link entry-switch"
          href="/cdn-cgi/access/logout?returnTo=https%3A%2F%2Fadmin.rayanfm.net%2F"
        >Sign out of the current account</a>
        <p class="entry-note">
          Only approved managers can access editing tools. The public website has a separate, read-only staff feed.
        </p>
      </template>
    </main>
    <p class="entry-footer">
      Rayan FM 90.2 · Staff workspace
    </p>
  </div>

  <div
    v-else
    class="workspace"
  >
    <aside
      class="directory-panel"
      aria-labelledby="directory-title"
    >
      <div class="workspace-brand">
        <span
          class="brand-logo-frame"
          aria-hidden="true"
        ><img
          :src="stationLogo"
          alt=""
        ></span><div><strong>Rayan FM</strong><span>Staff workspace</span></div>
      </div>
      <div class="directory-heading">
        <div>
          <p class="eyebrow">
            DIRECTORY
          </p><h2 id="directory-title">
            Your team <span>{{ members.length }}</span>
          </h2>
        </div><button
          type="button"
          class="icon-button add-member"
          :disabled="busy || expired"
          aria-label="Add staff member"
          title="Add staff member"
          @click="selectMember()"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          ><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </div>
      <label
        class="search-field"
        for="staff-search"
      ><svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        aria-hidden="true"
      ><circle
        cx="10.5"
        cy="10.5"
        r="6.5"
      /><path d="m16 16 4 4" /></svg><input
        id="staff-search"
        v-model="search"
        type="search"
        placeholder="Search staff"
        :disabled="busy"
        aria-label="Search staff by name or title"
      ></label>
      <nav
        class="staff-roster"
        aria-label="Staff profiles"
      >
        <p
          v-if="!members.length"
          class="directory-empty"
        >
          No staff profiles yet. Add a team member to get started.
        </p>
        <p
          v-else-if="!filtered.length"
          class="directory-empty"
        >
          No matches. Try another name or title.
        </p>
        <button
          v-for="member in filtered"
          :key="member.id"
          class="roster-item"
          :class="{ selected: member.id === selectedId }"
          type="button"
          :aria-current="member.id === selectedId ? 'true' : undefined"
          :disabled="busy || expired"
          @click="selectMember(member)"
        >
          <span class="roster-avatar"><img
            v-if="imageUrl(member.image) && !brokenImages.has(member.image)"
            :src="imageUrl(member.image)"
            alt=""
            @error="markBroken(member.image)"
          ><span v-else>{{ initials(member.nameEn) }}</span></span>
          <span class="roster-copy"><strong>{{ member.nameEn }}</strong><span>{{ member.positionEn }}</span></span>
        </button>
      </nav>
      <div class="directory-bottom">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          aria-hidden="true"
        ><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" /><path d="m8 12 3 3 5-6" /></svg><span>Verified manager access<br><b>{{ session?.email }}</b></span>
      </div>
    </aside>

    <div class="main-workspace">
      <header class="workspace-header">
        <div><span class="eyebrow">CONTENT MANAGEMENT</span><h1>Staff profiles</h1></div>
      </header>
      <main class="editor-workspace">
        <div
          v-if="expired"
          class="notice notice-error"
          role="alert"
        >
          <div><strong>Sign in again to continue</strong><p>Your editing session needs verification. Your current changes are still shown here.</p></div><a
            href="/api/admin/login"
            class="button button-secondary"
          >Continue with Google</a>
        </div>
        <div class="editor-heading">
          <div>
            <p class="eyebrow">
              {{ selected ? 'EDIT PROFILE' : 'NEW PROFILE' }}
            </p><h2>{{ selected?.nameEn || 'Add a staff member' }}</h2><p>Enter titles and descriptions in Arabic. AI generates the English version when you save.</p>
          </div><span
            class="draft-status"
            :class="{ 'has-changes': dirty }"
          >{{ dirty ? 'Unsaved changes' : selected ? 'Saved profile' : 'New draft' }}</span>
        </div>
        <section
          v-if="publicProfileLinks.length"
          class="public-profile-links"
          aria-labelledby="public-profile-links-title"
        >
          <h3 id="public-profile-links-title">
            Public profile pages
          </h3>
          <p>Each saved employee has an Arabic and English page. Saving updates the public information and search metadata. Search engines decide when to index changes.</p>
          <div class="public-profile-links-grid">
            <a
              v-for="link in publicProfileLinks"
              :key="link.locale"
              :href="link.url"
              target="_blank"
              rel="noopener noreferrer"
            ><strong>{{ link.label }} ↗</strong><span dir="ltr">{{ link.url }}</span></a>
          </div>
          <p
            v-if="dirty"
            class="public-profile-links-note"
          >
            These pages show the last saved profile. Save your changes to update them.
          </p>
        </section>
        <div
          v-if="message"
          class="notice notice-success"
          role="status"
        >
          {{ message }}
        </div>
        <div
          v-if="error"
          class="notice notice-error"
          role="alert"
        >
          <p>{{ error }}</p><button
            v-if="conflict || unconfirmed"
            type="button"
            class="button button-secondary"
            :disabled="busy || expired"
            @click="reloadSelected"
          >
            Load saved profile
          </button>
        </div>
        <form
          class="editor-layout"
          novalidate
          @submit.prevent="save"
        >
          <div class="profile-editor">
            <section
              class="editor-card photo-card"
              aria-labelledby="photo-title"
            >
              <div class="editor-photo">
                <img
                  v-if="imageUrl(draft.image) && !brokenImages.has(draft.image)"
                  :src="imageUrl(draft.image)"
                  :alt="draft.nameEn ? `${draft.nameEn} profile photo` : 'Selected profile photo'"
                  @error="markBroken(draft.image)"
                ><span
                  v-else
                  aria-hidden="true"
                >{{ initials(draft.nameEn) }}</span>
              </div><div class="photo-controls">
                <h3 id="photo-title">
                  Profile photo <span class="optional-label">(optional)</span>
                </h3><p>Choose a JPG, PNG, or WebP up to 5 MB, or leave the profile without a photo. Photos are resized before upload.</p><label
                  class="file-label"
                  for="profile-photo"
                >{{ uploading ? 'Preparing and uploading photo…' : 'Choose a photo' }}</label><input
                  id="profile-photo"
                  class="photo-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  :disabled="busy || expired"
                  :aria-describedby="photoError || fields.image ? 'photo-error' : undefined"
                  @change="uploadPhoto"
                ><p
                  v-if="photoError || fields.image"
                  id="photo-error"
                  class="field-error"
                  role="alert"
                >
                  {{ photoError || fields.image }}
                </p>
                <button
                  v-if="draft.image"
                  type="button"
                  class="text-link remove-photo"
                  :disabled="busy || expired"
                  @click="removePhoto"
                >
                  Remove photo
                </button>
              </div>
            </section>
            <section
              class="editor-card"
              aria-labelledby="profile-details-title"
            >
              <div class="card-heading">
                <h3 id="profile-details-title">
                  Profile details
                </h3><p>Names are entered separately in both languages and are never automatically translated.</p>
              </div><div class="field-grid">
                <div class="field">
                  <label for="name-ar">Full name in Arabic <span aria-hidden="true">*</span></label><input
                    id="name-ar"
                    v-model="draft.nameAr"
                    type="text"
                    lang="ar"
                    dir="rtl"
                    maxlength="120"
                    autocomplete="off"
                    required
                    :disabled="busy || expired"
                    :aria-invalid="!!fields.nameAr"
                    :aria-describedby="fields.nameAr ? 'name-ar-error' : undefined"
                    placeholder="الاسم بالعربية"
                  ><p
                    v-if="fields.nameAr"
                    id="name-ar-error"
                    class="field-error"
                  >
                    {{ fields.nameAr }}
                  </p>
                </div><div class="field">
                  <label for="name-en">Full name in English <span aria-hidden="true">*</span></label><input
                    id="name-en"
                    v-model="draft.nameEn"
                    type="text"
                    maxlength="120"
                    autocomplete="off"
                    required
                    :disabled="busy || expired"
                    :aria-invalid="!!fields.nameEn"
                    :aria-describedby="fields.nameEn ? 'name-en-error' : undefined"
                    placeholder="English name"
                  ><p
                    v-if="fields.nameEn"
                    id="name-en-error"
                    class="field-error"
                  >
                    {{ fields.nameEn }}
                  </p>
                </div>
              </div><div class="field">
                <label for="position-ar">Job title in Arabic <span aria-hidden="true">*</span></label><input
                  id="position-ar"
                  v-model="draft.positionAr"
                  type="text"
                  lang="ar"
                  dir="rtl"
                  maxlength="640"
                  autocomplete="off"
                  required
                  :disabled="busy || expired"
                  :aria-invalid="!!fields.positionAr"
                  :aria-describedby="fields.positionAr ? 'position-ar-error' : undefined"
                  placeholder="مثال: منتج ومقدّم برامج"
                ><p
                  v-if="fields.positionAr"
                  id="position-ar-error"
                  class="field-error"
                >
                  {{ fields.positionAr }}
                </p>
              </div><div class="field">
                <div class="field-label-row">
                  <label for="bio-ar">Short description in Arabic <span class="optional-label">(optional)</span></label><span id="bio-count">{{ draft.bioAr.length }} / 2400</span>
                </div><MarkdownEditor
                  id="bio-ar"
                  v-model="draft.bioAr"
                  label=""
                  direction="rtl"
                  lang="ar"
                  :rows="5"
                  :max-length="2400"
                  :disabled="busy || expired"
                  :invalid="!!fields.bioAr"
                  :described-by="fields.bioAr ? 'bio-count bio-help bio-ar-error' : 'bio-count bio-help'"
                  :heading-level="4"
                /><p
                  id="bio-help"
                  class="field-help"
                >
                  Add up to 2400 Arabic characters, or leave this blank. AI translates the description into English when saved.
                </p><p
                  v-if="fields.bioAr"
                  id="bio-ar-error"
                  class="field-error"
                >
                  {{ fields.bioAr }}
                </p>
              </div>
              <fieldset
                class="social-links-fields"
                :disabled="busy || expired"
                aria-describedby="social-links-help youtube-episodes-help"
              >
                <legend>Social profiles and YouTube episodes <span class="optional-label">(optional)</span></legend>
                <p
                  id="social-links-help"
                  class="field-help"
                >
                  Only filled links appear as icons below this team member's biography. Leave a field blank to hide its icon.
                </p>
                <div class="field-grid">
                  <div
                    v-for="platform in STAFF_SOCIAL_PLATFORMS"
                    :key="platform"
                    class="field"
                  >
                    <label :for="`social-${platform}`">{{ socialLabels[platform] }}</label>
                    <input
                      :id="`social-${platform}`"
                      v-model="draft.socialLinks[platform]"
                      type="url"
                      dir="ltr"
                      maxlength="2048"
                      autocomplete="off"
                      :placeholder="socialPlaceholders[platform]"
                      :disabled="busy || expired"
                      :aria-invalid="!!fields[`socialLinks.${platform}`]"
                      :aria-describedby="fields[`socialLinks.${platform}`] ? `social-${platform}-error` : platform === 'youtube' ? 'youtube-episodes-help' : 'social-links-help'"
                    >
                    <p
                      v-if="fields[`socialLinks.${platform}`]"
                      :id="`social-${platform}-error`"
                      class="field-error"
                    >
                      {{ fields[`socialLinks.${platform}`] }}
                    </p>
                  </div>
                </div>
                <p
                  id="youtube-episodes-help"
                  class="field-help"
                >
                  YouTube accepts an episode, playlist, or channel URL. Add it now or later as this team member's episodes become available.
                </p>
              </fieldset>
              <div class="field order-field">
                <label for="sort-order">Display order</label><input
                  id="sort-order"
                  v-model.number="draft.sortOrder"
                  type="number"
                  min="0"
                  max="1000"
                  step="1"
                  :disabled="busy || expired"
                  :aria-invalid="!!fields.sortOrder"
                  :aria-describedby="fields.sortOrder ? 'order-help order-error' : 'order-help'"
                ><p
                  id="order-help"
                  class="field-help"
                >
                  Lower numbers appear first on the website.
                </p><p
                  v-if="fields.sortOrder"
                  id="order-error"
                  class="field-error"
                >
                  {{ fields.sortOrder }}
                </p>
              </div>
            </section>
            <div class="save-bar">
              <p>{{ saving ? 'Translating Arabic content into English and saving the profile…' : 'Save publishes both language versions to the staff feed.' }}</p><button
                class="button button-primary save-button"
                type="submit"
                :disabled="editingDisabled || conflict || !dirty && !!selected"
              >
                <span
                  v-if="saving"
                  class="spinner"
                  aria-hidden="true"
                />{{ saving ? 'Translating and saving…' : 'Save profile' }}
              </button>
            </div>
            <section
              v-if="selected"
              class="delete-panel"
              aria-labelledby="delete-profile-title"
            >
              <div>
                <h3 id="delete-profile-title">
                  Delete this profile
                </h3>
                <p>Remove {{ selected.nameEn }} from the website's staff directory.</p>
              </div>
              <button
                type="button"
                class="button button-danger"
                :disabled="editingDisabled || conflict"
                @click="deleteProfile"
              >
                {{ deleting ? 'Deleting profile…' : 'Delete profile' }}
              </button>
            </section>
          </div>
          <aside
            class="translation-preview"
            aria-labelledby="preview-title"
          >
            <div class="preview-heading">
              <span
                class="translation-icon"
                aria-hidden="true"
              >En</span><div>
                <p class="eyebrow">
                  ENGLISH VERSION
                </p><h3 id="preview-title">
                  Translation preview
                </h3>
              </div>
            </div><p class="preview-note">
              {{ translationChanged ? 'Arabic content has changed. Save to translate the title and any description into English.' : selected ? 'This is the last saved English version. Names come from your English name field.' : 'Add an Arabic title, then save to generate English. A description is optional.' }}
            </p><div
              class="english-profile"
              lang="en"
              dir="ltr"
            >
              <h4>{{ draft.nameEn || 'English name' }}</h4><p
                class="english-position"
                :class="{ placeholder: !selected?.positionEn }"
              >
                {{ selected?.positionEn || 'The translated title will appear here.' }}
              </p><div class="preview-rule" /><MarkdownContent
                v-if="selected?.bio.en"
                class="english-bio"
                :content="selected?.bio.en || ''"
                :heading-level="4"
                direction="ltr"
              /><p
                v-else
                class="english-bio placeholder"
              >
                {{ draft.bioAr.trim() ? 'The translated description will appear here after saving.' : 'An additional description is optional.' }}
              </p>
            </div><p class="preview-footnote">
              AI translates Arabic titles and descriptions into English. Both names stay exactly as you enter them.
            </p><button
              v-if="selected"
              type="button"
              class="text-link reload-profile"
              :disabled="busy || expired"
              @click="reloadSelected"
            >
              Reload saved profile
            </button>
          </aside>
        </form>
      </main>
      <footer class="workspace-footer">
        <span>Rayan FM 90.2 · Staff CMS</span><span>Arabic input · English translation</span>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.public-profile-links { margin: 20px 0; padding: 18px; border: 1px solid #dce4f0; border-radius: 12px; background: #f7f9fd; }
.public-profile-links h3 { margin: 0 0 6px; color: #25397c; font-size: 16px; }
.public-profile-links p { margin: 0; color: #52647f; font-size: 13px; line-height: 1.7; }
.public-profile-links-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
.public-profile-links-grid a { display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 44px; padding: 12px; border: 1px solid #dce4f0; border-radius: 8px; color: #25397c; background: #fff; text-decoration: none; }
.public-profile-links-grid a:hover { border-color: #f57e20; }
.public-profile-links-grid a:focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
.public-profile-links-grid strong { font-size: 13px; }
.public-profile-links-grid span { font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.public-profile-links .public-profile-links-note { margin-top: 10px; }
@media (max-width: 640px) { .public-profile-links-grid { grid-template-columns: minmax(0, 1fr); } }
.social-links-fields { min-width: 0; margin: 24px 0; padding: 20px 0 0; border: 0; border-top: 1px solid #e0e6f0; }
.social-links-fields legend { padding-inline-end: 10px; color: #34496d; font-size: 15px; line-height: 1.7; font-weight: 650; }
.social-links-fields > .field-help { margin: 8px 0 18px; }
.social-links-fields > .field-help:last-child { margin-bottom: 0; }
</style>
