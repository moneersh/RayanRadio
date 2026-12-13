<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue';
import { articleLinkMarkup, articleLinkUrl } from '../../shared/article-links.mjs';
import { renderArticleMarkdown, validateArticleMarkdown } from '../../shared/article-markdown.mjs';
import { detectArticleLanguage } from '../../shared/article-language.mjs';
import { ApiError } from './api';
import { preparePublishingImage } from './publishing-media';
import {
  emptyPublishingDraft, publishingApi, publishingDraft, publishingFailure, publishingImage,
  publishingPublicLink, publishingSession, publishingCaption, publishingStateLabel, publishingHasExpired,
  publishingCanView, publishingCanReopen, publishingCanUnpublish, publishingRemovalConfirmed, publishingDateInput, publishingLocalIso, PUBLISHING_CHANNELS,
  type PublishingChannel, type PublishingCommand, type PublishingPost, type PublishingStatus, type PublishingDelivery, type PublishingLanguage,
} from './publishing';

const channelNames: Record<PublishingChannel, string> = { website: 'Website', facebook: 'Facebook', instagram: 'Instagram' };
const markdownTools = [['heading', 'Heading'], ['subheading', 'Subheading'], ['bold', 'Bold'], ['italic', 'Italic'], ['bullets', 'Bullet list'], ['numbered', 'Numbered list'], ['quote', 'Quote']] as const;
const stateNames = { draft: 'Draft', review: 'In review', approved: 'Approved', scheduled: 'Scheduled', cancelled: 'Cancelled' };
const status = ref<PublishingStatus | null>(null);
const posts = ref<PublishingPost[]>([]);
const nextOffset = ref<number | null>(null);
const totalPosts = ref<number | null>(null);
const loadingOlder = ref(false);
const selected = ref<PublishingPost | null>(null);
const draft = reactive(emptyPublishingDraft());
const baseline = ref(JSON.stringify(draft));
const filter = ref('all');
const search = ref('');
const deletedView = ref(false);
const confirmDelete = ref(false);
const confirmUnpublish = ref(false);
const resultsCheckedAt = ref<string | null>(null);
const loading = ref(true);
const operation = ref('');
const problem = ref('');
const notice = ref('');
const conflict = ref(false);
const signedOut = ref(false);
const reviewed = ref(false);
const localTime = ref('');
const policyRemoveAt = ref<string | null>(null);
const policyBaseline = ref<string | null>(null);
const currentTime = ref(Date.now());
const previewChannel = ref<PublishingChannel>('website');
const previewLanguage = ref<PublishingLanguage | null>(null);
const fieldErrors = ref<Record<string, string>>({});
const bodyEditor = ref<InstanceType<typeof window.HTMLTextAreaElement> | null>(null);
const linkLabelInput = ref<HTMLInputElement | null>(null);
const linkUrlInput = ref<HTMLInputElement | null>(null);
const linkEditorOpen = ref(false);
const linkLabel = ref('');
const linkUrl = ref('');
const linkError = ref('');
const markdownChecked = ref(false);
let linkSelection = { start: 0, end: 0, body: '' };
let active = true;
let destroyed = false;
let readVersion = 0;
let readController: AbortController | undefined;
let clock: number | undefined;
const timezone = new Intl.DateTimeFormat('en').resolvedOptions().timeZone || 'your device timezone';
const policyDirty = computed(() => policyRemoveAt.value !== policyBaseline.value);
const linkDirty = computed(() => linkEditorOpen.value && Boolean(linkLabel.value || linkUrl.value));
const dirty = computed(() => JSON.stringify(draft) !== baseline.value || policyDirty.value || linkDirty.value);
const removalEnabled = computed({ get: () => draft.removeAt != null, set: (value: boolean) => { draft.removeAt = value ? '' : null; } });
const removalLocalTime = computed({ get: () => publishingDateInput(draft.removeAt), set: (value: string) => { draft.removeAt = publishingLocalIso(value) || value; } });
const policyEnabled = computed({ get: () => policyRemoveAt.value !== null, set: (value: boolean) => { policyRemoveAt.value = value ? '' : null; } });
const policyLocalTime = computed({ get: () => publishingDateInput(policyRemoveAt.value), set: (value: string) => { policyRemoveAt.value = publishingLocalIso(value) || value; } });
const busy = computed(() => loading.value || loadingOlder.value || Boolean(operation.value));
const editable = computed(() => !selected.value || !selected.value.deletedAt && selected.value.state === 'draft');
const editorDisabled = computed(() => !editable.value || busy.value || signedOut.value);
const channelsReady = computed(() => Boolean(status.value && draft.channels.every(channel => status.value!.channels[channel]?.configured)));
const removalReady = computed(() => Boolean(status.value?.expiry?.enabled && draft.channels.every(channel => status.value?.expiry?.channels[channel]?.configured)));
const removalSetupMessage = 'Automatic removal is not ready for every selected channel. Complete removal setup or turn off automatic removal before approval and publication.';
const canTransition = computed(() => Boolean(selected.value && !busy.value && !dirty.value && !conflict.value && !signedOut.value && status.value?.storage?.ready !== false));
const translationBlocksWorkflow = computed(() => Boolean(selected.value && selected.value.translation !== undefined
  && (!selected.value.sourceLanguage || selected.value.translation?.status !== 'current')));
const canSchedule = computed(() => canTransition.value && !translationBlocksWorkflow.value && selected.value?.state === 'approved' && reviewed.value && status.value?.enabled && channelsReady.value && (draft.removeAt == null || removalReady.value));
const failedCount = computed(() => selected.value?.deliveries.filter(delivery => delivery.status === 'failed').length || 0);
const uncertainCount = computed(() => selected.value?.deliveries.filter(delivery => delivery.status === 'uncertain').length || 0);
const removalFailedCount = computed(() => selected.value?.deliveries.filter(delivery => delivery.removalStatus === 'failed').length || 0);
const removalRetryReady = computed(() => Boolean(status.value?.expiry?.enabled && selected.value?.deliveries.filter(delivery => delivery.removalStatus === 'failed').every(delivery => status.value?.expiry?.channels[delivery.channel]?.configured)));
const policyLocked = computed(() => Boolean(selected.value && (publishingHasExpired(selected.value, currentTime.value)
  || selected.value.deliveries.some(delivery => delivery.status === 'processing' || ['processing', 'removed', 'uncertain'].includes(delivery.removalStatus || '')
    || delivery.removalStatus !== 'cancelled' && delivery.expiresAt && Date.parse(delivery.expiresAt) <= currentTime.value))));
const canSavePolicy = computed(() => Boolean(selected.value?.state === 'scheduled' && policyDirty.value && !busy.value && !conflict.value && !signedOut.value
  && !policyLocked.value && status.value?.storage?.ready !== false && (policyRemoveAt.value === null || removalReady.value)));
const canCancel = computed(() => selected.value?.state === 'scheduled' && selected.value.deliveries.some(delivery => ['queued', 'waiting', 'failed'].includes(delivery.status))
  && !selected.value.deliveries.some(delivery => ['processing', 'uncertain', 'published'].includes(delivery.status)));
const canReopen = computed(() => Boolean(selected.value && publishingCanReopen(selected.value)));
const canDelete = canReopen;
const hasPublishedEvidence = computed(() => Boolean(selected.value?.deliveries.some(delivery => delivery.status === 'published' || delivery.publishedAt || delivery.externalId)));
const canUnpublish = computed(() => Boolean(selected.value && publishingCanUnpublish(selected.value)));
const withdrawalTargets = computed(() => selected.value?.deliveries.filter(delivery => delivery.status === 'published' && !publishingRemovalConfirmed(delivery)) || []);
const withdrawalReady = computed(() => Boolean(status.value?.expiry?.enabled && withdrawalTargets.value.every(delivery => status.value?.expiry?.channels[delivery.channel]?.configured)));
const deleteLabel = computed(() => hasPublishedEvidence.value ? 'Delete post' : 'Delete cancelled post');
const hasPendingResults = computed(() => Boolean(selected.value && !selected.value.deletedAt && selected.value.deliveries.some(delivery => ['queued', 'processing', 'waiting'].includes(delivery.status)
  || ['pending', 'processing'].includes(delivery.removalStatus || ''))));
const filteredPosts = computed(() => posts.value.filter(post => (filter.value === 'all' || post.state === filter.value)
  && `${post.title} ${post.slug}`.toLowerCase().includes(search.value.trim().toLowerCase())));
const upcoming = computed(() => posts.value.filter(post => post.state === 'scheduled' && post.scheduledAt
  && !publishingHasExpired(post, currentTime.value)
  && post.deliveries.some(delivery => ['queued', 'waiting', 'processing'].includes(delivery.status)))
  .sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!)));
const detectedLanguage = computed(() => detectArticleLanguage(draft));
const languageNames = { ar: 'Arabic', en: 'English' };
const websiteLanguage = computed(() => previewLanguage.value || detectedLanguage.value || 'ar');
const sourceTextMatches = computed(() => Boolean(selected.value && (['title', 'summary', 'body', 'author'] as const).every(key => draft[key] === selected.value![key])));
const translatedPreview = computed(() => Boolean(detectedLanguage.value && websiteLanguage.value !== detectedLanguage.value));
const translationCurrent = computed(() => Boolean(sourceTextMatches.value && selected.value?.translation?.status === 'current'
  && selected.value.translation.language === websiteLanguage.value));
const websitePreview = computed(() => !translatedPreview.value ? draft : translationCurrent.value ? selected.value!.translation! : null);
const previewText = computed(() => previewChannel.value === 'website' ? websitePreview.value?.body || '' : publishingCaption(draft, previewChannel.value));
const websiteMarkdown = computed(() => renderArticleMarkdown(websitePreview.value?.body || ''));
const markdownIssues = computed(() => validateArticleMarkdown(draft.body));
const translationReady = computed(() => status.value?.translation?.configured === true);
const canTranslate = computed(() => Boolean(canTransition.value && selected.value && !selected.value.deletedAt && detectedLanguage.value
  && translationReady.value));
const translationWorking = computed(() => operation.value === 'save' || operation.value === 'translate');
const socialLengths = computed(() => ({ facebook: publishingCaption(draft, 'facebook').length, instagram: publishingCaption(draft, 'instagram').length }));
const imageValid = computed(() => publishingImage(draft.imageUrl));
const selectedChannelNames = computed(() => draft.channels.map(channel => channelNames[channel]).join(', '));
const date = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Not scheduled';
const day = (value: string) => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(value));

function defaultTime() {
  const value = new Date(Date.now() + 10 * 60000);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}T${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

function applyPost(post: PublishingPost) {
  if (!post || typeof post.id !== 'string' || !Number.isSafeInteger(post.revision) || !Array.isArray(post.channels) || !Array.isArray(post.deliveries)) throw new ApiError(503, 'unexpected_response');
  if (selected.value?.id !== post.id) previewLanguage.value = null;
  selected.value = post;
  Object.assign(draft, publishingDraft(post));
  baseline.value = JSON.stringify(draft);
  policyRemoveAt.value = post.removeAt ?? null;
  policyBaseline.value = policyRemoveAt.value;
  fieldErrors.value = {};
  markdownChecked.value = true;
  conflict.value = false;
  reviewed.value = false;
  localTime.value = defaultTime();
  confirmDelete.value = false;
  confirmUnpublish.value = false;
  currentTime.value = Date.now();
  resetLinkEditor();
  resultsCheckedAt.value = new Date().toISOString();
  if (!draft.channels.includes(previewChannel.value)) previewChannel.value = draft.channels[0] || 'website';
}

async function refresh(automatic = false) {
  if (!active || operation.value || automatic && (busy.value || dirty.value || signedOut.value || conflict.value || confirmDelete.value || confirmUnpublish.value)) return;
  const version = ++readVersion;
  readController?.abort();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  readController = controller;
  const startDraft = JSON.stringify(draft);
  const startPolicy = policyRemoveAt.value;
  const startLink = JSON.stringify([linkEditorOpen.value, linkLabel.value, linkUrl.value]);
  const wasDirty = dirty.value;
  const previousNotice = notice.value;
  const id = selected.value?.id;
  loading.value = true;
  if (!automatic) problem.value = '';
  try {
    await publishingSession(controller.signal);
    const connection = await publishingApi.status(controller.signal);
    if (!active || destroyed || version !== readVersion) return;
    status.value = connection;
    signedOut.value = false;
    if (connection.storage?.ready === false) throw new ApiError(503, connection.storage.reason === 'migration_required' ? 'publishing_setup_required' : 'publishing_storage_unavailable');
    const [list, post] = await Promise.all([
      publishingApi.list(controller.signal, 0, deletedView.value),
      id && !wasDirty ? publishingApi.get(id, controller.signal) : Promise.resolve(null),
    ]);
    if (!active || destroyed || version !== readVersion) return;
    posts.value = list.posts;
    nextOffset.value = Number.isSafeInteger(list.nextOffset) && list.nextOffset! > 0 ? list.nextOffset! : null;
    totalPosts.value = Number.isSafeInteger(list.total) && list.total! >= 0 ? list.total! : null;
    signedOut.value = false;
    const unchanged = JSON.stringify(draft) === startDraft && policyRemoveAt.value === startPolicy && JSON.stringify([linkEditorOpen.value, linkLabel.value, linkUrl.value]) === startLink;
    if (post && unchanged) applyPost(post);
    if (wasDirty || !unchanged) notice.value = 'Saved list refreshed. Your unsaved draft is still here.';
    else if (!automatic) notice.value = 'Saved posts and channel status refreshed.';
    if (automatic) notice.value = previousNotice;
  } catch (cause) {
    if (!active || destroyed || version !== readVersion) return;
    problem.value = publishingFailure(cause);
    if (cause instanceof ApiError && ['sign_in_required', 'access_denied', 'unauthorized', 'unexpected_response'].includes(cause.code)) signedOut.value = true;
  } finally { window.clearTimeout(timeout); if (version === readVersion) loading.value = false; }
}

async function loadOlderPosts() {
  if (!active || busy.value || nextOffset.value === null) return;
  const offset = nextOffset.value;
  const version = ++readVersion;
  readController?.abort();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  readController = controller;
  loadingOlder.value = true;
  problem.value = '';
  try {
    await publishingSession(controller.signal);
    const page = await publishingApi.list(controller.signal, offset, deletedView.value);
    if (!active || destroyed || version !== readVersion) return;
    const ids = new Set(posts.value.map(post => post.id));
    const additions = page.posts.filter(post => {
      if (ids.has(post.id)) return false;
      ids.add(post.id);
      return true;
    });
    posts.value = [...posts.value, ...additions];
    nextOffset.value = Number.isSafeInteger(page.nextOffset) && page.nextOffset! > offset ? page.nextOffset! : null;
    if (Number.isSafeInteger(page.total) && page.total! >= 0) totalPosts.value = page.total!;
    notice.value = 'Older posts loaded. Your current draft has been kept.';
  } catch (cause) {
    if (active && !destroyed && version === readVersion) problem.value = publishingFailure(cause);
  } finally {
    window.clearTimeout(timeout);
    if (version === readVersion) loadingOlder.value = false;
  }
}

async function openPost(post: PublishingPost) {
  if (busy.value || selected.value?.id === post.id) return;
  if (dirty.value) { problem.value = 'Save or discard your unsaved draft before opening another post.'; return; }
  const version = ++readVersion;
  readController?.abort();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  readController = controller;
  loading.value = true;
  problem.value = '';
  notice.value = '';
  try {
    const value = await publishingApi.get(post.id, controller.signal);
    if (active && !destroyed && version === readVersion) applyPost(value);
  } catch (cause) { if (active && version === readVersion) problem.value = publishingFailure(cause); }
  finally { window.clearTimeout(timeout); if (version === readVersion) loading.value = false; }
}

function newDraft() {
  if (busy.value) return;
  if (dirty.value) { problem.value = 'Save or discard your unsaved draft before starting another post.'; return; }
  selected.value = null;
  Object.assign(draft, emptyPublishingDraft());
  baseline.value = JSON.stringify(draft);
  policyRemoveAt.value = null;
  policyBaseline.value = null;
  fieldErrors.value = {};
  conflict.value = false;
  reviewed.value = false;
  problem.value = '';
  notice.value = '';
  previewChannel.value = 'website';
  previewLanguage.value = null;
  confirmDelete.value = false;
  confirmUnpublish.value = false;
  resetLinkEditor();
  if (deletedView.value) { deletedView.value = false; void refresh(); }
}

async function changeLibrary(deleted: boolean) {
  if (busy.value || deletedView.value === deleted) return;
  if (dirty.value) { problem.value = 'Save or discard your unsaved changes before switching the content library.'; return; }
  selected.value = null;
  previewLanguage.value = null;
  Object.assign(draft, emptyPublishingDraft());
  baseline.value = JSON.stringify(draft);
  policyRemoveAt.value = null; policyBaseline.value = null;
  confirmDelete.value = false; confirmUnpublish.value = false; conflict.value = false; reviewed.value = false; fieldErrors.value = {};
  resetLinkEditor();
  deletedView.value = deleted;
  await refresh();
}

async function restorePost(post: PublishingPost) {
  if (busy.value || dirty.value) return;
  await openPost(post);
  if (selected.value?.id === post.id && selected.value.deletedAt) await command('restore');
}

function discard() {
  if (busy.value) return;
  if (selected.value) applyPost(selected.value);
  else { Object.assign(draft, emptyPublishingDraft()); baseline.value = JSON.stringify(draft); policyRemoveAt.value = null; policyBaseline.value = null; fieldErrors.value = {}; conflict.value = false; }
  problem.value = '';
  resetLinkEditor();
  notice.value = 'Unsaved changes discarded. Reload the list to retrieve a newer saved version.';
}

function resetLinkEditor() {
  linkEditorOpen.value = false;
  linkLabel.value = ''; linkUrl.value = ''; linkError.value = '';
}

type MarkdownFormat = 'heading' | 'subheading' | 'bold' | 'italic' | 'bullets' | 'numbered' | 'quote';
async function formatMarkdown(format: MarkdownFormat) {
  if (editorDisabled.value || linkEditorOpen.value) return;
  const body = draft.body;
  let start = bodyEditor.value?.selectionStart ?? body.length;
  let end = bodyEditor.value?.selectionEnd ?? start;
  const block = !['bold', 'italic'].includes(format);
  if (block) {
    start = start === 0 ? 0 : body.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = body.indexOf('\n', end > start && body[end - 1] === '\n' ? end - 1 : end);
    end = lineEnd === -1 ? body.length : lineEnd;
  }
  const selectedText = body.slice(start, end);
  const arabic = detectedLanguage.value === 'ar';
  let insertion: string;
  let selectionStart: number;
  let selectionEnd: number;
  if (block) {
    const placeholder = arabic ? (format === 'heading' || format === 'subheading' ? 'عنوان فرعي' : 'نص القائمة')
      : format === 'heading' || format === 'subheading' ? 'Section heading' : 'List item';
    insertion = (selectedText || placeholder).split('\n').map((line, index) => {
      if (!line.trim()) return line;
      const clean = line.replace(/^\s*(?:#{1,6}\s+|[-+*]\s+|\d+[.)]\s+|>\s*)/u, '');
      const prefix = format === 'heading' ? '## ' : format === 'subheading' ? '### ' : format === 'bullets' ? '- ' : format === 'numbered' ? `${index + 1}. ` : '> ';
      return prefix + clean;
    }).join('\n');
    selectionStart = start;
    selectionEnd = start + insertion.length;
  } else {
    const marker = format === 'bold' ? '**' : '*';
    const content = selectedText || (arabic ? 'النص' : 'Text');
    insertion = marker + content + marker;
    selectionStart = start + marker.length;
    selectionEnd = selectionStart + content.length;
  }
  if (body.length - (end - start) + insertion.length > 20000) {
    fieldErrors.value.body = 'This formatting would exceed the article’s 20,000 character limit.';
    return;
  }
  draft.body = body.slice(0, start) + insertion + body.slice(end);
  delete fieldErrors.value.body;
  markdownChecked.value = true;
  await nextTick();
  bodyEditor.value?.focus();
  bodyEditor.value?.setSelectionRange(selectionStart, selectionEnd);
}

function markdownShortcut(event: InstanceType<typeof window.KeyboardEvent>) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  const key = event.key.toLowerCase();
  if (!['b', 'i', 'k'].includes(key)) return;
  event.preventDefault();
  if (key === 'k') void addLink();
  else void formatMarkdown(key === 'b' ? 'bold' : 'italic');
}

async function checkPastedMarkdown() {
  await nextTick();
  markdownChecked.value = true;
}

async function previewArticle() {
  previewChannel.value = 'website';
  previewLanguage.value = detectedLanguage.value;
  markdownChecked.value = true;
  await nextTick();
  const heading = document.getElementById('publishing-preview-title');
  heading?.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  heading?.focus({ preventScroll: true });
}

function returnToArticle() {
  bodyEditor.value?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
  bodyEditor.value?.focus({ preventScroll: true });
}

async function addLink() {
  if (editorDisabled.value) return;
  if (linkEditorOpen.value) { linkUrlInput.value?.focus(); return; }
  const start = bodyEditor.value?.selectionStart ?? draft.body.length;
  const end = bodyEditor.value?.selectionEnd ?? start;
  const selection = draft.body.slice(start, end);
  const trimmed = selection.trim();
  linkSelection = trimmed ? { start: start + selection.length - selection.trimStart().length, end: end - selection.length + selection.trimEnd().length, body: draft.body }
    : { start: end, end, body: draft.body };
  linkLabel.value = trimmed;
  linkUrl.value = '';
  linkError.value = '';
  linkEditorOpen.value = true;
  await nextTick();
  (trimmed ? linkUrlInput.value : linkLabelInput.value)?.focus();
}

async function cancelLink() {
  const selection = linkSelection;
  resetLinkEditor();
  await nextTick();
  bodyEditor.value?.focus();
  if (selection.body === draft.body) bodyEditor.value?.setSelectionRange(selection.start, selection.end);
}

async function insertLink() {
  if (editorDisabled.value || !linkEditorOpen.value) return;
  linkError.value = '';
  const url = articleLinkUrl(linkUrl.value.trim());
  if (!url) { linkError.value = 'Enter a full http:// or https:// URL without login details, spaces or backslashes.'; return; }
  const markup = articleLinkMarkup(linkLabel.value, url);
  if (!markup) { linkError.value = 'Use a readable label on one line, without brackets, backslashes or hidden formatting characters.'; return; }
  if (linkSelection.body !== draft.body) { linkError.value = 'The article changed. Cancel this link, select its insertion point and choose Add link again.'; return; }
  const before = draft.body.slice(0, linkSelection.start);
  const after = draft.body.slice(linkSelection.end);
  const inserting = linkSelection.start === linkSelection.end;
  const insertion = `${inserting && before && !/\s$/.test(before) ? ' ' : ''}${markup}${inserting && after && !/^\s/.test(after) ? ' ' : ''}`;
  if (before.length + insertion.length + after.length > 20000) { linkError.value = 'This link would exceed the article’s 20,000 character limit. Shorten the article or link first.'; return; }
  draft.body = before + insertion + after;
  const cursor = before.length + insertion.length;
  resetLinkEditor();
  await nextTick();
  bodyEditor.value?.focus(); bodyEditor.value?.setSelectionRange(cursor, cursor);
}

function validate() {
  const errors: Record<string, string> = {};
  if (!draft.title.trim() || draft.title.length > 180) errors.title = 'Enter a title within 180 characters.';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug) || draft.slug.length > 100) errors.slug = 'Use lowercase English letters, numbers and single hyphens, within 100 characters.';
  if (!draft.body.trim() || draft.body.length > 20000) errors.body = 'Enter the article text within 20,000 characters.';
  if (draft.summary.length > 320) errors.summary = 'Keep the summary within 320 characters.';
  if (draft.author.length > 120) errors.author = 'Keep the author name within 120 characters.';
  if (draft.facebookCaption.length > 5000) errors.facebookCaption = 'Keep the Facebook caption within 5,000 characters.';
  if (draft.instagramCaption.length > 2200) errors.instagramCaption = 'Keep the Instagram caption within 2,200 characters.';
  if (draft.channels.includes('facebook') && publishingCaption(draft, 'facebook').length > 5000) errors.facebookCaption = 'The Facebook caption, including its title and summary fallback, must stay within 5,000 characters. Enter a shorter caption.';
  if (draft.channels.includes('instagram') && publishingCaption(draft, 'instagram').length > 2200) errors.instagramCaption = 'The Instagram caption, including its title and summary fallback, must stay within 2,200 characters. Enter a shorter caption.';
  if (!draft.channels.length) errors.channels = 'Choose at least one publishing channel.';
  if (draft.imageUrl && !publishingImage(draft.imageUrl)) errors.imageUrl = 'Use a public HTTPS /media/ image on rayanfm.net or admin.rayanfm.net, without a query or fragment.';
  if (draft.channels.includes('instagram') && !publishingImage(draft.imageUrl, true)) errors.imageUrl = 'Instagram requires a public JPEG (.jpg or .jpeg) in the station’s /media/ library.';
  const removalError = validateRemoval(draft.removeAt ?? null);
  if (removalError) errors.removeAt = removalError;
  fieldErrors.value = errors;
  return !Object.keys(errors).length;
}

function validateRemoval(value: string | null, publicationTime?: string | null): string {
  if (value === null) return '';
  const instant = Date.parse(value);
  if (!/^\d{4}-\d\d-\d\dT.*Z$/.test(value) || !Number.isFinite(instant) || instant <= Date.now() || instant > Date.now() + 365 * 86400000) return 'Choose an exact future removal date within 365 days, or turn off automatic removal.';
  if (publicationTime && instant <= Date.parse(publicationTime)) return 'The removal date must be after the publication time.';
  return '';
}

function removalDescription(delivery: PublishingDelivery): string {
  return delivery.removalStatus === 'removed' ? `Removal confirmed${delivery.removedAt ? ` on ${date(delivery.removedAt)}` : ''}.`
    : delivery.removalStatus === 'failed' ? 'Removal failed. Retry only this known failure after checking the channel connection.'
      : delivery.removalStatus === 'uncertain' ? 'The platform may have removed this post. Check it directly; automatic retry is blocked.'
        : delivery.removalStatus === 'manual_required' ? 'Automatic removal is not supported or could not be verified. Remove this post on the platform manually.'
          : delivery.removalStatus === 'processing' ? 'Removal is in progress. Check the channel results again shortly.'
            : delivery.removalStatus === 'pending' ? (removalDue(delivery) ? `The removal deadline has passed. Awaiting the next background cleanup; refresh results to confirm removal. Deadline: ${date(delivery.expiresAt || selected.value?.removeAt)} · ${timezone}.`
              : `Automatic removal is scheduled for ${date(delivery.expiresAt || selected.value?.removeAt)} · ${timezone}. The removal time has not arrived yet.`)
              : delivery.removalStatus === 'cancelled' ? 'Automatic removal was cancelled. This post has no active removal job.' : 'No automatic removal job is recorded for this channel.';
}

function removalDue(delivery: PublishingDelivery): boolean {
  const due = delivery.expiresAt || selected.value?.removeAt;
  return Boolean(due && Number.isFinite(Date.parse(due)) && Date.parse(due) <= currentTime.value);
}

function removalLabel(delivery: PublishingDelivery): string {
  return delivery.removalStatus === 'pending' ? removalDue(delivery) ? 'Awaiting cleanup' : 'Scheduled'
    : delivery.removalStatus === 'manual_required' ? 'Manual action required' : delivery.removalStatus || 'none';
}

async function saveRemovalPolicy() {
  if (!canSavePolicy.value || !selected.value) return;
  const invalid = validateRemoval(policyRemoveAt.value, selected.value.scheduledAt);
  if (invalid) { problem.value = invalid; return; }
  const current = selected.value;
  operation.value = 'expiry'; problem.value = ''; notice.value = '';
  readVersion++; readController?.abort();
  try {
    const result = await publishingApi.command(current.id, 'expiry', current.revision, policyRemoveAt.value);
    if (destroyed) return;
    remember(result);
    notice.value = 'Removal policy saved. Publication content and delivery are unchanged.';
  } catch (cause) { if (!destroyed) mutationFailure(cause); }
  finally { operation.value = ''; }
}

async function uploadImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || editorDisabled.value) return;
  operation.value = 'upload';
  problem.value = '';
  notice.value = '';
  fieldErrors.value = { ...fieldErrors.value, imageUrl: '' };
  let prepared: Awaited<ReturnType<typeof preparePublishingImage>>;
  try { prepared = await preparePublishingImage(file); }
  catch (cause) {
    if (!destroyed) fieldErrors.value = { ...fieldErrors.value, imageUrl: cause instanceof Error ? cause.message : 'This image could not be prepared. Choose another image.' };
    operation.value = '';
    return;
  }
  try {
    if (destroyed) return;
    const url = await publishingApi.upload(prepared);
    if (destroyed) return;
    draft.imageUrl = url;
    notice.value = 'JPEG uploaded. Save the draft to include this image. Nothing has been published.';
  } catch (cause) { if (!destroyed) mutationFailure(cause); }
  finally { operation.value = ''; }
}

function editingSnapshot() { return JSON.stringify([draft, policyRemoveAt.value, linkEditorOpen.value, linkLabel.value, linkUrl.value]); }

function remember(post: PublishingPost, preserveDraft = false) {
  if (preserveDraft) {
    selected.value = post;
    baseline.value = JSON.stringify(publishingDraft(post));
    policyBaseline.value = post.removeAt ?? null;
  } else applyPost(post);
  posts.value = [...(Boolean(post.deletedAt) === deletedView.value ? [post] : []), ...posts.value.filter(value => value.id !== post.id)];
}

function mutationFailure(cause: unknown) {
  problem.value = publishingFailure(cause);
  if (cause instanceof ApiError && cause.status === 409) conflict.value = true;
  if (cause instanceof ApiError && ['sign_in_required', 'access_denied', 'unauthorized', 'unexpected_response'].includes(cause.code)) signedOut.value = true;
}

async function save() {
  if (busy.value || !editable.value || signedOut.value || conflict.value || status.value?.storage?.ready === false) return;
  if (linkDirty.value) { linkError.value = 'Insert or cancel this link before saving the draft.'; return; }
  if (!validate()) return;
  readVersion++;
  readController?.abort();
  operation.value = 'save';
  problem.value = '';
  notice.value = '';
  try {
    const input = publishingDraft(draft);
    const snapshot = editingSnapshot();
    const creating = !selected.value;
    const result = selected.value ? await publishingApi.update(selected.value.id, selected.value.revision, input) : await publishingApi.create(input);
    if (destroyed) return;
    if (creating && totalPosts.value !== null) totalPosts.value++;
    const changed = editingSnapshot() !== snapshot;
    remember(result, changed);
    notice.value = changed ? 'Saved source text. Your newer unsaved changes are still here; save again to translate them.'
      : result.translation?.status === 'failed' ? 'Draft saved. Automatic translation failed; your original text is kept. Retry translation when the service is ready.' : 'Draft saved. Nothing has been published.';
  } catch (cause) { if (!destroyed) mutationFailure(cause); }
  finally { operation.value = ''; }
}

async function command(action: PublishingCommand, now = false) {
  if (!canTransition.value || !selected.value) return;
  const current = selected.value;
  if (current.deletedAt && action !== 'restore' || !current.deletedAt && action === 'restore') return;
  if (action === 'submit' && current.state !== 'draft' || action === 'approve' && current.state !== 'review'
    || action === 'return' && !['review', 'approved'].includes(current.state) && !canReopen.value
    || action === 'cancel' && !canCancel.value
    || action === 'retry' && (!failedCount.value || uncertainCount.value || current.state !== 'scheduled' || publishingHasExpired(current))
    || action === 'retry-removal' && (!removalFailedCount.value || !removalRetryReady.value || current.state !== 'scheduled')
    || action === 'delete' && (!canDelete.value || !confirmDelete.value)
    || action === 'unpublish' && (!canUnpublish.value || !withdrawalReady.value || !confirmUnpublish.value)
    || action === 'translate' && !canTranslate.value
    || action === 'expiry') return;
  if (['submit', 'approve', 'schedule'].includes(action) && translationBlocksWorkflow.value) { problem.value = 'Generate the other language and review both website versions before continuing.'; return; }
  if (action === 'approve' && draft.removeAt != null) {
    const invalid = validateRemoval(draft.removeAt);
    if (invalid || !removalReady.value) { problem.value = invalid || removalSetupMessage; return; }
  }
  let scheduledAt: string | null = null;
  if (action === 'schedule') {
    if (!canSchedule.value) return;
    if (!now) {
      const iso = publishingLocalIso(localTime.value);
      const instant = iso ? Date.parse(iso) : NaN;
      if (!Number.isFinite(instant) || instant <= Date.now() || instant > Date.now() + 180 * 86400000) {
        problem.value = 'Choose a future publication time within 180 days, or use Publish now.';
        return;
      }
      scheduledAt = new Date(instant).toISOString();
    }
    const invalid = validateRemoval(draft.removeAt ?? null, scheduledAt || new Date().toISOString());
    if (invalid) { problem.value = invalid; return; }
  }
  operation.value = action;
  problem.value = '';
  notice.value = '';
  readVersion++;
  readController?.abort();
  const snapshot = editingSnapshot();
  try {
    const result = await publishingApi.command(current.id, action, current.revision, scheduledAt);
    if (destroyed) return;
    if (totalPosts.value !== null && Boolean(current.deletedAt) !== Boolean(result.deletedAt)) totalPosts.value = Math.max(0, totalPosts.value + (Boolean(result.deletedAt) === deletedView.value ? 1 : -1));
    const changed = action === 'translate' && editingSnapshot() !== snapshot;
    remember(result, changed);
    notice.value = changed ? 'Translation completed for the saved source. Your newer unsaved changes are still here; save again to translate them.'
      : action === 'translate' ? result.translation?.status === 'failed' ? 'Automatic translation failed. Your original text is kept; retry when the service is ready.'
        : current.state === 'scheduled' ? 'Website translation updated. Publication deliveries and removal times are kept.'
          : ['review', 'approved'].includes(current.state) ? 'Translation regenerated. This version returned to draft; review both languages before approval.' : 'Translation generated. Review both website language versions before publication.'
        : action === 'schedule' ? 'Publication queued. Check each channel’s delivery result below.'
      : action === 'approve' ? 'Post approved. It will publish only after you confirm a publication time.'
        : action === 'submit' ? 'Draft sent for review. Check the content and channel previews before approval.'
          : action === 'return' ? 'Returned to draft. Previous approval and publication time have been cleared. Review and approve again before publishing.'
            : action === 'unpublish' ? 'Unpublishing requested. The website is hidden immediately. Background cleanup confirms each channel separately; editing and deletion unlock only after removal is confirmed.'
              : action === 'delete' ? 'Moved to Deleted. The saved post can be restored. Nothing is published again.'
              : action === 'restore' ? 'Post restored as cancelled. Return it to draft to edit, review and publish again.'
            : action === 'retry' ? 'Failed deliveries queued for retry. Published channels are not repeated.'
              : action === 'retry-removal' ? 'Known failed removals queued for retry. Uncertain and manual actions are not repeated.' : 'Remaining safe deliveries cancelled. Published posts remain on their platforms.';
  } catch (cause) { if (!destroyed) mutationFailure(cause); }
  finally { operation.value = ''; }
}

watch(() => JSON.stringify(draft), () => { reviewed.value = false; notice.value = ''; }, { flush: 'sync' });
watch(localTime, () => { reviewed.value = false; });
watch(policyRemoveAt, () => { notice.value = ''; });
function startClock() { currentTime.value = Date.now(); if (!clock) clock = window.setInterval(() => { currentTime.value = Date.now(); if (hasPendingResults.value && !document.hidden && !busy.value && !dirty.value) void refresh(true); }, 30000); }
function stopClock() { if (clock) window.clearInterval(clock); clock = undefined; }
function beforeUnload(event: BeforeUnloadEvent) { if (dirty.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(() => { localTime.value = defaultTime(); startClock(); window.addEventListener('beforeunload', beforeUnload); void refresh(); });
onActivated(() => { if (!active) { active = true; startClock(); void refresh(); } });
onDeactivated(() => { active = false; stopClock(); readVersion++; readController?.abort(); loading.value = false; loadingOlder.value = false; });
onBeforeUnmount(() => { destroyed = true; active = false; stopClock(); readVersion++; readController?.abort(); window.removeEventListener('beforeunload', beforeUnload); });
</script>

<template>
  <main class="publishing-page">
    <header class="publishing-heading">
      <div>
        <p class="publishing-eyebrow">
          RAYAN FM · EDITORIAL WORKSPACE
        </p><h1>Publishing Center</h1><p>Write once. Review each channel. Publish with a clear delivery record.</p>
      </div>
      <div class="publishing-heading-actions">
        <button
          class="button button-secondary"
          :disabled="busy"
          @click="refresh()"
        >
          Reload saved list
        </button><button
          class="button button-primary"
          :disabled="busy"
          @click="newDraft"
        >
          New draft
        </button>
      </div>
    </header>

    <p
      v-if="problem"
      class="publishing-message publishing-error"
      role="alert"
    >
      {{ problem }}
    </p>
    <p
      v-if="notice"
      class="publishing-message publishing-notice"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-if="loading"
      class="publishing-loading"
      role="status"
    >
      Loading the publishing workspace…
    </p>
    <a
      v-if="signedOut"
      href="/api/admin/login"
      class="publishing-sign-in"
    >Sign in with Google</a>

    <section
      class="publishing-channels"
      aria-label="Publishing channel status"
    >
      <article
        v-for="channel in PUBLISHING_CHANNELS"
        :key="channel"
        class="publishing-channel-card"
      >
        <span
          class="publishing-channel-mark"
          aria-hidden="true"
        >{{ channel === 'website' ? 'W' : channel === 'facebook' ? 'f' : '◎' }}</span>
        <div><h2>{{ channelNames[channel] }}</h2><p>{{ channel === 'website' ? 'Station news and articles' : channel === 'facebook' ? 'Rayan FM Facebook Page' : '@rayanfm.90.2' }}</p></div>
        <span
          class="publishing-connection"
          :class="{ ready: status?.channels[channel]?.configured }"
        >{{ !status ? 'Not checked' : status.channels[channel]?.configured ? 'Ready' : 'Setup required' }}</span>
        <p class="publishing-removal-readiness">
          Automatic removal: {{ !status ? 'Not checked' : status.expiry?.enabled && status.expiry.channels[channel]?.configured ? 'Available' : 'Setup required' }}
        </p>
      </article>
    </section>
    <p
      v-if="status && !status.enabled"
      class="publishing-setup"
      role="status"
    >
      Publishing is currently disabled. You can prepare and review drafts; scheduling stays locked until publishing is enabled.
    </p>
    <p
      v-if="status && (!status.channels.facebook.configured || !status.channels.instagram.configured)"
      class="publishing-setup"
    >
      A social channel marked “Setup required” needs its publishing connection completed by the station owner. Analytics access alone does not enable posting.
    </p>

    <div class="publishing-layout">
      <aside
        class="publishing-sidebar"
        aria-label="Saved content"
      >
        <section class="publishing-library">
          <div class="publishing-section-title">
            <h2>Content library</h2><span>{{ totalPosts === null ? posts.length : `${posts.length} / ${totalPosts}` }}</span>
          </div>
          <div
            class="publishing-library-tabs"
            role="group"
            aria-label="Content library view"
          >
            <button
              :aria-pressed="!deletedView"
              :disabled="busy"
              @click="changeLibrary(false)"
            >
              Active posts
            </button>
            <button
              :aria-pressed="deletedView"
              :disabled="busy"
              @click="changeLibrary(true)"
            >
              Deleted
            </button>
          </div>
          <p
            v-if="deletedView"
            class="publishing-help"
          >
            Deleted posts are recoverable. Restore one as cancelled before editing or publishing again.
          </p>
          <label
            for="publishing-search"
            class="publishing-sr-only"
          >Search saved posts</label><input
            id="publishing-search"
            v-model="search"
            type="search"
            placeholder="Search saved posts"
          >
          <label
            for="publishing-filter"
            class="publishing-sr-only"
          >Filter by editorial state</label><select
            id="publishing-filter"
            v-model="filter"
          >
            <option value="all">
              All states
            </option><option
              v-for="(label, value) in stateNames"
              :key="value"
              :value="value"
            >
              {{ label }}
            </option>
          </select>
          <ol
            v-if="filteredPosts.length"
            class="publishing-post-list"
          >
            <li
              v-for="post in filteredPosts"
              :key="post.id"
            >
              <button
                :aria-current="selected?.id === post.id ? 'true' : undefined"
                :disabled="busy"
                @click="openPost(post)"
              >
                <span
                  class="publishing-state"
                  :class="`state-${post.state}`"
                >{{ publishingStateLabel(post, currentTime) }}</span><strong dir="auto">{{ post.title }}</strong><small>{{ post.channels.map(channel => channelNames[channel]).join(' · ') }}</small><time>{{ date(post.updatedAt) }}</time>
              </button>
              <button
                v-if="post.deletedAt"
                class="publishing-restore"
                :disabled="busy || dirty || signedOut || conflict"
                @click="restorePost(post)"
              >
                Restore cancelled post
              </button>
            </li>
          </ol>
          <p
            v-else
            class="publishing-empty"
          >
            {{ posts.length ? 'No posts match this view.' : deletedView ? 'No deleted posts.' : 'Your saved drafts will appear here.' }}
          </p>
          <p class="publishing-help">
            Search and filters apply to the loaded posts.
          </p>
          <button
            v-if="nextOffset !== null"
            type="button"
            class="button button-secondary publishing-load-older"
            :disabled="busy"
            @click="loadOlderPosts"
          >
            {{ loadingOlder ? 'Loading older posts…' : 'Load older posts' }}
          </button>
        </section>
        <section
          class="publishing-calendar"
          aria-labelledby="publishing-calendar-title"
        >
          <h2 id="publishing-calendar-title">
            Publication calendar
          </h2><p class="publishing-muted">
            {{ timezone }}
          </p><ol v-if="upcoming.length">
            <li
              v-for="post in upcoming"
              :key="post.id"
            >
              <time>{{ day(post.scheduledAt!) }}</time><div><strong dir="auto">{{ post.title }}</strong><span>{{ date(post.scheduledAt) }}</span></div>
            </li>
          </ol><p
            v-else
            class="publishing-empty"
          >
            No publications scheduled.
          </p>
        </section>
      </aside>

      <section
        class="publishing-editor"
        aria-labelledby="publishing-editor-title"
      >
        <div class="publishing-editor-heading">
          <div>
            <p class="publishing-eyebrow">
              {{ selected ? `REVISION ${selected.revision}` : 'NEW CONTENT' }}
            </p><h2 id="publishing-editor-title">
              {{ selected ? 'Edit and review post' : 'Create a draft' }}
            </h2>
          </div><span
            class="publishing-state"
            :class="`state-${selected?.state || 'draft'}`"
          >{{ selected ? publishingStateLabel(selected, currentTime) : 'Draft' }}{{ dirty ? ' · Unsaved' : '' }}</span>
        </div>
        <p
          v-if="!editable"
          class="publishing-readonly"
        >
          <template v-if="selected && ['review', 'approved'].includes(selected.state)">
            This saved version is {{ publishingStateLabel(selected).toLowerCase() }}. Return it to draft before editing. Approval is cleared when editing resumes.
          </template>
          <template v-else>
            {{ selected?.deletedAt ? 'This post is in Deleted. Restore it as cancelled to keep editing; nothing is republished automatically.' : canReopen ? hasPublishedEvidence ? 'Removal is confirmed for every previously published channel. Return this version to draft for editing and a new review, or move it to Deleted. Nothing is republished automatically.' : 'This cancelled version can return to draft for editing and a new review. Nothing is republished automatically.' : 'This version is read only. Review its delivery results below. Published content must be unpublished and its removal confirmed before editing or deletion.' }}
          </template>
        </p>
        <section
          class="publishing-language"
          aria-labelledby="publishing-language-title"
        >
          <div class="publishing-section-title">
            <h3 id="publishing-language-title">
              Article languages
            </h3><span>{{ !status?.translation ? 'Not checked' : translationReady ? 'Automatic translation ready' : 'Translation setup required' }}</span>
          </div>
          <p
            class="publishing-language-detected"
            aria-live="polite"
          >
            Detected writing language: <strong>{{ detectedLanguage ? languageNames[detectedLanguage] : 'Not detected yet' }}</strong>
          </p>
          <p class="publishing-help">
            {{ detectedLanguage ? `Save keeps your ${languageNames[detectedLanguage]} original and automatically prepares the ${languageNames[detectedLanguage === 'ar' ? 'en' : 'ar']} website version. Review both languages before publication.` : 'Write in Arabic or English to detect the source language and prepare its other website version.' }} Social captions stay as written.
          </p>
          <p
            v-if="translationWorking"
            class="publishing-translation-progress"
            role="status"
          >
            {{ operation === 'save' ? 'Saving your original and preparing its translation…' : 'Preparing the other website language…' }} This can take up to three minutes.
          </p>
          <p
            v-else-if="selected?.translation?.status === 'failed'"
            class="publishing-field-error"
          >
            Automatic translation failed. Your original is saved. Retry when the translation service is ready.
          </p>
          <p
            v-else-if="selected?.translation?.status === 'current'"
            class="publishing-help"
          >
            {{ sourceTextMatches ? 'The automatic translation is ready. Use the website language tabs to review both versions.' : 'The source text has unsaved changes. Save to generate a translation for this version.' }}
          </p>
          <p
            v-if="status?.translation && !translationReady"
            class="publishing-help"
          >
            Translation setup is required from the station administrator. You can still save your original text.
          </p>
          <button
            v-if="selected && !selected.deletedAt && selected.translation?.status !== 'current'"
            type="button"
            class="button button-secondary publishing-translate-button"
            :disabled="!canTranslate"
            @click="command('translate')"
          >
            {{ selected.translation?.status === 'failed' ? 'Retry translation' : 'Generate translation' }}
          </button>
          <p
            v-if="selected && ['review', 'approved'].includes(selected.state) && selected.translation?.status !== 'current'"
            class="publishing-help"
          >
            Regenerating the translation returns this version to draft and clears its approval.
          </p>
          <p
            v-if="translationBlocksWorkflow"
            class="publishing-help"
          >
            A current Arabic and English version is needed before review, approval and publication.
          </p>
        </section>
        <form
          class="publishing-form"
          @submit.prevent="save"
        >
          <fieldset :disabled="editorDisabled">
            <legend class="publishing-sr-only">
              Post content
            </legend>
            <div class="publishing-field">
              <label for="publishing-title">Title <span>{{ draft.title.length }} / 180</span></label><input
                id="publishing-title"
                v-model="draft.title"
                dir="auto"
                maxlength="180"
                :aria-invalid="Boolean(fieldErrors.title)"
                :aria-describedby="fieldErrors.title ? 'publishing-title-error' : undefined"
              ><p
                v-if="fieldErrors.title"
                id="publishing-title-error"
                class="publishing-field-error"
              >
                {{ fieldErrors.title }}
              </p>
            </div>
            <div class="publishing-field-row">
              <div class="publishing-field">
                <label for="publishing-slug">Website slug</label><input
                  id="publishing-slug"
                  v-model="draft.slug"
                  dir="ltr"
                  maxlength="100"
                  placeholder="station-news"
                  :aria-invalid="Boolean(fieldErrors.slug)"
                  aria-describedby="publishing-slug-help"
                ><p
                  id="publishing-slug-help"
                  class="publishing-help"
                >
                  Lowercase English letters, numbers and hyphens.
                </p><p
                  v-if="fieldErrors.slug"
                  class="publishing-field-error"
                >
                  {{ fieldErrors.slug }}
                </p>
              </div><div class="publishing-field">
                <label for="publishing-author">Author <span>Optional</span></label><input
                  id="publishing-author"
                  v-model="draft.author"
                  dir="auto"
                  maxlength="120"
                ><p
                  v-if="fieldErrors.author"
                  class="publishing-field-error"
                >
                  {{ fieldErrors.author }}
                </p>
              </div>
            </div>
            <div class="publishing-field">
              <label for="publishing-summary">Summary <span>{{ draft.summary.length }} / 320</span></label><textarea
                id="publishing-summary"
                v-model="draft.summary"
                dir="auto"
                maxlength="320"
                rows="2"
              /><p
                v-if="fieldErrors.summary"
                class="publishing-field-error"
              >
                {{ fieldErrors.summary }}
              </p>
            </div>
            <div class="publishing-field">
              <label for="publishing-body">Article text <span>{{ draft.body.length.toLocaleString('en') }} / 20,000</span></label>
              <div
                class="publishing-markdown-toolbar"
                role="group"
                aria-label="Article Markdown formatting"
              >
                <button
                  v-for="tool in markdownTools"
                  :key="tool[0]"
                  type="button"
                  :disabled="editorDisabled || linkEditorOpen"
                  @mousedown.prevent
                  @click="formatMarkdown(tool[0])"
                >
                  {{ tool[1] }}
                </button>
              </div>
              <textarea
                id="publishing-body"
                ref="bodyEditor"
                v-model="draft.body"
                dir="auto"
                maxlength="20000"
                rows="10"
                :aria-invalid="Boolean(fieldErrors.body)"
                aria-describedby="publishing-body-help"
                @paste="checkPastedMarkdown"
                @keydown="markdownShortcut"
              /><p
                v-if="fieldErrors.body"
                class="publishing-field-error"
              >
                {{ fieldErrors.body }}
              </p><p
                id="publishing-body-help"
                class="publishing-help"
              >
                Paste Markdown or plain text. The website preview updates as you type. Use ## for section headings; the Title field supplies the main page heading. Full http:// and https:// URLs are clickable.
              </p>
              <div class="publishing-markdown-actions">
                <button
                  type="button"
                  class="publishing-text-button"
                  @click="previewArticle"
                >
                  Preview article
                </button>
                <button
                  type="button"
                  class="publishing-text-button"
                  @click="markdownChecked = true"
                >
                  Check formatting
                </button>
                <details class="publishing-markdown-guide">
                  <summary>Markdown guide</summary>
                  <ul>
                    <li><code>## Heading</code> and <code>### Subheading</code></li>
                    <li><code>**Bold**</code>, <code>*italic*</code> and <code>~~strikethrough~~</code></li>
                    <li><code>- List item</code> or <code>1. Numbered item</code></li>
                    <li><code>&gt; Quote</code>, <code>`code`</code>, and <code>---</code> for a divider</li>
                    <li><code>[Link label](https://example.com)</code> or use Add link</li>
                  </ul>
                  <p>Separate paragraphs with a blank line. Use the image upload field for your article image. Formatting checks are suggestions; your original text is kept.</p>
                </details>
              </div>
              <div
                v-if="markdownChecked && draft.body.trim()"
                id="publishing-markdown-check"
                class="publishing-markdown-check"
                :class="{ 'has-issues': markdownIssues.length }"
                role="status"
              >
                <template v-if="markdownIssues.length">
                  <strong>Review these formatting suggestions:</strong>
                  <ul>
                    <li
                      v-for="(issue, index) in markdownIssues"
                      :key="index"
                    >
                      Line {{ issue.line }}: {{ issue.message }}
                    </li>
                  </ul>
                </template>
                <span v-else>Markdown check passed. Review the website preview before publishing.</span>
              </div>
              <button
                type="button"
                class="publishing-text-button publishing-add-link"
                :disabled="editorDisabled"
                :aria-expanded="linkEditorOpen"
                aria-controls="publishing-link-editor"
                @click="addLink"
              >
                Add link
              </button>
              <div
                v-if="linkEditorOpen"
                id="publishing-link-editor"
                class="publishing-link-editor"
                role="group"
                aria-label="Add an article link"
              >
                <p class="publishing-help">
                  Select article text before opening Add link, or insert a link at the current cursor. Leave its label blank to show the full URL.
                </p>
                <div class="publishing-field-row">
                  <div class="publishing-field">
                    <label for="publishing-link-label">Link label <span>Optional</span></label><input
                      id="publishing-link-label"
                      ref="linkLabelInput"
                      v-model="linkLabel"
                      dir="auto"
                      placeholder="Read the full announcement"
                      @keydown.enter.prevent="insertLink"
                    >
                  </div>
                  <div class="publishing-field">
                    <label for="publishing-link-url">Link URL</label><input
                      id="publishing-link-url"
                      ref="linkUrlInput"
                      v-model="linkUrl"
                      type="url"
                      dir="ltr"
                      placeholder="https://example.com/announcement"
                      :aria-invalid="Boolean(linkError)"
                      :aria-describedby="linkError ? 'publishing-link-error' : undefined"
                      @keydown.enter.prevent="insertLink"
                    >
                  </div>
                </div>
                <p
                  v-if="linkError"
                  id="publishing-link-error"
                  class="publishing-field-error"
                  role="alert"
                >
                  {{ linkError }}
                </p>
                <div class="publishing-link-actions">
                  <button
                    type="button"
                    class="button button-secondary"
                    :disabled="editorDisabled"
                    @click="insertLink"
                  >
                    Insert link
                  </button>
                  <button
                    type="button"
                    class="button button-secondary"
                    :disabled="busy"
                    @click="cancelLink"
                  >
                    Cancel link
                  </button>
                </div>
              </div>
            </div>
            <div class="publishing-field">
              <label for="publishing-image">Public image URL <span>Optional except Instagram</span></label><input
                id="publishing-image"
                v-model="draft.imageUrl"
                type="url"
                dir="ltr"
                maxlength="300"
                placeholder="https://admin.rayanfm.net/media/photo.jpg"
                :aria-invalid="Boolean(fieldErrors.imageUrl)"
                aria-describedby="publishing-image-help"
              ><p
                id="publishing-image-help"
                class="publishing-help"
              >
                Upload an image below or use an existing public image from the station’s /media/ library. Instagram requires JPEG; PNG and WebP can be used on the website or Facebook.
              </p><p
                v-if="fieldErrors.imageUrl"
                class="publishing-field-error"
              >
                {{ fieldErrors.imageUrl }}
              </p>
              <label
                class="publishing-upload-label"
                for="publishing-upload"
              >Upload publication image</label>
              <input
                id="publishing-upload"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                @change="uploadImage"
              >
              <p class="publishing-help">
                Your image is prepared as a JPEG for all three channels. Choose a portrait, square or landscape image with a width of at least 320 pixels.
              </p>
            </div>
            <fieldset class="publishing-destinations">
              <legend>Publish to</legend><label
                v-for="channel in PUBLISHING_CHANNELS"
                :key="channel"
              ><input
                v-model="draft.channels"
                type="checkbox"
                :value="channel"
              ><span>{{ channelNames[channel] }}</span><small v-if="status && !status.channels[channel]?.configured">Setup required</small></label><p
                v-if="fieldErrors.channels"
                class="publishing-field-error"
              >
                {{ fieldErrors.channels }}
              </p>
            </fieldset>
            <div class="publishing-removal-editor">
              <label class="publishing-removal-toggle"><input
                id="publishing-removal-enabled"
                v-model="removalEnabled"
                type="checkbox"
              ><span>Automatic removal</span></label>
              <div
                v-if="removalEnabled"
                class="publishing-field"
              >
                <label for="publishing-remove-at">Remove on ({{ timezone }})</label><input
                  id="publishing-remove-at"
                  v-model="removalLocalTime"
                  type="datetime-local"
                  :aria-invalid="Boolean(fieldErrors.removeAt)"
                  aria-describedby="publishing-removal-help"
                >
              </div>
              <p
                id="publishing-removal-help"
                class="publishing-help"
              >
                {{ removalEnabled ? 'Choose a fixed date and time within 365 days, after publication. It is saved as an exact UTC time. Each channel has its own removal result.' : 'Never expires. This post stays published until you choose a removal date.' }}
              </p>
              <p
                v-if="fieldErrors.removeAt"
                class="publishing-field-error"
              >
                {{ fieldErrors.removeAt }}
              </p>
              <p
                v-if="removalEnabled && !removalReady"
                class="publishing-field-error"
              >
                {{ removalSetupMessage }} You can still save this draft.
              </p>
            </div>
            <div
              v-if="draft.channels.includes('facebook')"
              class="publishing-field"
            >
              <label for="publishing-facebook">Facebook caption <span>{{ socialLengths.facebook }} / 5,000</span></label><textarea
                id="publishing-facebook"
                v-model="draft.facebookCaption"
                dir="auto"
                maxlength="5000"
                rows="4"
              /><p class="publishing-help">
                Leave blank to use the title followed by the summary, or article text when there is no summary. The count includes the complete preview and any link destinations.
              </p><p
                v-if="fieldErrors.facebookCaption"
                class="publishing-field-error"
              >
                {{ fieldErrors.facebookCaption }}
              </p>
            </div>
            <div
              v-if="draft.channels.includes('instagram')"
              class="publishing-field"
            >
              <label for="publishing-instagram">Instagram caption <span>{{ socialLengths.instagram }} / 2,200</span></label><textarea
                id="publishing-instagram"
                v-model="draft.instagramCaption"
                dir="auto"
                maxlength="2200"
                rows="4"
              /><p class="publishing-help">
                Leave blank to use the title followed by the summary, or article text when there is no summary. The count includes the complete preview and any link destinations. Caption links are plain text.
              </p><p
                v-if="fieldErrors.instagramCaption"
                class="publishing-field-error"
              >
                {{ fieldErrors.instagramCaption }}
              </p>
            </div>
          </fieldset>
          <div class="publishing-editor-actions">
            <button
              v-if="editable"
              type="submit"
              class="button button-primary"
              :disabled="busy || signedOut || conflict || status?.storage?.ready === false"
            >
              {{ operation === 'save' ? 'Saving…' : 'Save draft' }}
            </button><button
              v-if="dirty"
              type="button"
              class="button button-secondary"
              :disabled="busy"
              @click="discard"
            >
              Discard unsaved changes
            </button><span class="publishing-help">{{ dirty ? 'Save your changes before review.' : 'Only saved versions can move through review.' }}</span>
          </div>
        </form>
        <div
          v-if="selected"
          class="publishing-workflow"
          aria-label="Editorial actions"
        >
          <button
            v-if="selected.state === 'draft'"
            class="button button-secondary"
            :disabled="!canTransition || translationBlocksWorkflow"
            @click="command('submit')"
          >
            Submit for review
          </button><button
            v-if="selected.state === 'review'"
            class="button button-primary"
            :disabled="!canTransition || translationBlocksWorkflow || draft.removeAt != null && !removalReady"
            @click="command('approve')"
          >
            Approve saved version
          </button><button
            v-if="!selected.deletedAt && (['review', 'approved'].includes(selected.state) || canReopen)"
            class="button button-secondary"
            :disabled="!canTransition"
            @click="command('return')"
          >
            Return to draft
          </button>
          <button
            v-if="!selected.deletedAt && selected.state === 'scheduled' && withdrawalTargets.length"
            class="button button-secondary"
            :disabled="!canTransition || !canUnpublish || !withdrawalReady"
            @click="confirmUnpublish = true"
          >
            Unpublish
          </button>
          <button
            v-if="canDelete && !confirmDelete"
            class="button button-secondary"
            :disabled="!canTransition"
            @click="confirmDelete = true"
          >
            {{ deleteLabel }}
          </button>
          <button
            v-if="selected.deletedAt"
            class="button button-secondary"
            :disabled="!canTransition"
            @click="command('restore')"
          >
            Restore cancelled post
          </button>
        </div>
        <div
          v-if="confirmUnpublish && canUnpublish"
          class="publishing-unpublish-confirm"
          role="group"
          aria-label="Confirm unpublishing this post"
        >
          <p>Withdraw published channels: <strong>{{ withdrawalTargets.map(delivery => channelNames[delivery.channel]).join(', ') }}</strong>. Unfinished deliveries will be cancelled. The website hides immediately after confirmation; background cleanup confirms each platform’s removal separately.</p>
          <p>Return to draft and Delete become available after every published channel confirms removal. Nothing is republished automatically.</p>
          <button
            class="button button-secondary"
            :disabled="!canTransition || !withdrawalReady"
            @click="command('unpublish')"
          >
            Confirm unpublish
          </button>
          <button
            class="button button-secondary"
            :disabled="busy"
            @click="confirmUnpublish = false"
          >
            Keep published
          </button>
        </div>
        <p
          v-if="selected && !selected.deletedAt && selected.state === 'scheduled' && withdrawalTargets.length && !withdrawalReady"
          class="publishing-field-error"
        >
          Unpublish requires verified removal access for every published channel. {{ !status?.expiry?.enabled ? 'The removal service must be enabled.' : `Complete removal setup for ${withdrawalTargets.filter(delivery => !status?.expiry?.channels[delivery.channel]?.configured).map(delivery => channelNames[delivery.channel]).join(', ')}.` }} Check any platform requiring manual action directly; editing and deletion stay locked until removal is confirmed.
        </p>
        <p
          v-else-if="selected && !selected.deletedAt && selected.state === 'scheduled' && withdrawalTargets.length && !canUnpublish"
          class="publishing-help"
        >
          A publication or removal is in progress, or its outcome is uncertain. Refresh channel results and check any uncertain platform before another action.
        </p>
        <div
          v-if="confirmDelete && canDelete"
          class="publishing-delete-confirm"
          role="group"
          aria-label="Confirm moving this post to Deleted"
        >
          <p>Move this {{ hasPublishedEvidence ? 'unpublished' : 'cancelled' }} post to Deleted? Its saved content is kept and can be restored. This does not publish or permanently erase it.</p>
          <button
            class="button button-secondary"
            :disabled="!canTransition"
            @click="command('delete')"
          >
            Move to Deleted
          </button>
          <button
            class="button button-secondary"
            :disabled="busy"
            @click="confirmDelete = false"
          >
            {{ hasPublishedEvidence ? 'Keep post' : 'Keep cancelled post' }}
          </button>
        </div>
        <p
          v-if="editable && draft.removeAt && Date.parse(draft.removeAt) <= currentTime"
          class="publishing-field-error"
        >
          The previous removal date has passed. Choose a new date or turn off automatic removal before saving and publishing again.
        </p>

        <section
          class="publishing-preview"
          aria-labelledby="publishing-preview-title"
        >
          <div class="publishing-preview-heading">
            <h3
              id="publishing-preview-title"
              tabindex="-1"
            >
              Channel preview
            </h3>
            <button
              type="button"
              class="publishing-text-button"
              @click="returnToArticle"
            >
              Back to article text
            </button>
            <span>{{ dirty ? 'Unsaved preview' : 'Saved version' }}</span>
          </div><div
            class="publishing-preview-tabs"
            role="group"
            aria-label="Preview channel"
          >
            <button
              v-for="channel in PUBLISHING_CHANNELS"
              :key="channel"
              :aria-pressed="previewChannel === channel"
              @click="previewChannel = channel"
            >
              {{ channelNames[channel] }}
            </button>
          </div>
          <div
            v-if="previewChannel === 'website'"
            class="publishing-preview-languages"
            role="group"
            aria-label="Website preview language"
          >
            <button
              type="button"
              lang="ar"
              :aria-pressed="websiteLanguage === 'ar'"
              @click="previewLanguage = 'ar'"
            >
              العربية
            </button>
            <button
              type="button"
              lang="en"
              :aria-pressed="websiteLanguage === 'en'"
              @click="previewLanguage = 'en'"
            >
              English
            </button>
            <span class="publishing-help">{{ languageNames[websiteLanguage] }} · {{ !translatedPreview ? 'Original source' : translationCurrent ? 'Automatic translation' : 'Translation not generated for this source' }}</span>
          </div>
          <p
            v-if="previewChannel === 'website' && translatedPreview && !translationCurrent"
            class="publishing-translation-placeholder"
          >
            {{ sourceTextMatches && selected?.translation?.status === 'failed' ? 'Translation failed. Your original remains available; retry translation to prepare this language.' : 'This language is not available for the current source text. Save your changes or generate its translation, then review it here.' }}
          </p>
          <article
            class="publishing-preview-card"
            :class="`preview-${previewChannel}`"
            :lang="previewChannel === 'website' ? websiteLanguage : undefined"
            :dir="previewChannel === 'website' ? websiteLanguage === 'ar' ? 'rtl' : 'ltr' : undefined"
          >
            <div class="publishing-preview-brand">
              <span aria-hidden="true">R</span><div><strong>Rayan FM 90.2</strong><small>{{ channelNames[previewChannel] }} preview · Not published</small></div>
            </div><img
              v-if="imageValid"
              :src="draft.imageUrl"
              :alt="draft.title"
              loading="lazy"
            ><p
              v-if="previewChannel === 'website' && websitePreview?.author"
              class="publishing-preview-author"
              dir="auto"
            >
              {{ websitePreview?.author }}
            </p><h4
              v-if="previewChannel === 'website'"
              dir="auto"
            >
              {{ websitePreview?.title || (translatedPreview ? 'Translation not ready' : 'Your article title') }}
            </h4><p
              v-if="previewChannel === 'website' && websitePreview?.summary"
              class="publishing-preview-summary"
              dir="auto"
            >
              {{ websitePreview?.summary }}
            </p>
            <!-- eslint-disable vue/no-v-html -- Markup comes only from the shared safe Markdown renderer. -->
            <div
              v-if="previewChannel === 'website' && websiteMarkdown"
              class="publishing-preview-copy publishing-markdown"
              dir="auto"
              v-html="websiteMarkdown"
            />
            <!-- eslint-enable vue/no-v-html -->
            <p
              v-else
              class="publishing-preview-copy"
              dir="auto"
            >
              <span v-text="previewText || 'Your content preview will appear here.'" />
            </p><p
              v-if="previewChannel !== 'website' && !draft.channels.includes(previewChannel)"
              class="publishing-help"
            >
              This channel is not selected for publication.
            </p>
          </article>
        </section>

        <section
          v-if="selected?.state === 'approved'"
          class="publishing-schedule"
          aria-labelledby="publishing-schedule-title"
        >
          <p class="publishing-eyebrow">
            FINAL PUBLICATION CHECK
          </p><h3 id="publishing-schedule-title">
            Choose when this version goes live
          </h3><p>Selected channels: <strong>{{ selectedChannelNames }}</strong>. Approval alone does not publish this post.</p><p class="publishing-removal-summary">
            Automatic removal: <strong>{{ selected.removeAt ? `${date(selected.removeAt)} · ${timezone}` : 'Never expires' }}</strong>.
          </p><label for="publishing-time">Publication time ({{ timezone }})</label><input
            id="publishing-time"
            v-model="localTime"
            type="datetime-local"
            :disabled="busy"
          ><p class="publishing-help">
            The time above uses {{ timezone }} and is saved as an exact UTC time. Schedule within 180 days.
          </p><label class="publishing-review-check"><input
            v-model="reviewed"
            type="checkbox"
            :disabled="busy"
          ><span>I reviewed this saved version in Arabic and English, its image and captions, the selected channels, and its removal date.</span></label><div class="publishing-schedule-actions">
            <button
              class="button button-primary"
              :disabled="!canSchedule"
              @click="command('schedule')"
            >
              Schedule publication
            </button><button
              class="button button-secondary"
              :disabled="!canSchedule"
              @click="command('schedule', true)"
            >
              Publish now
            </button>
          </div><p
            v-if="!channelsReady"
            class="publishing-help"
          >
            Complete setup for every selected channel, or return to draft to change the selection.
          </p>
          <p
            v-if="selected.removeAt && !removalReady"
            class="publishing-field-error"
          >
            {{ removalSetupMessage }}
          </p>
        </section>

        <section
          v-if="selected?.state === 'scheduled'"
          class="publishing-removal-policy"
          aria-labelledby="publishing-removal-policy-title"
        >
          <h3 id="publishing-removal-policy-title">
            Publication removal
          </h3>
          <p class="publishing-help">
            Change only this version’s removal date. This does not edit its content or publish it again.
          </p>
          <fieldset :disabled="busy || signedOut || conflict || policyLocked || status?.storage?.ready === false">
            <legend class="publishing-sr-only">
              Saved publication removal policy
            </legend>
            <label class="publishing-removal-toggle"><input
              id="publishing-policy-enabled"
              v-model="policyEnabled"
              type="checkbox"
            ><span>Automatic removal</span></label>
            <div
              v-if="policyEnabled"
              class="publishing-field"
            >
              <label for="publishing-policy-remove-at">Remove on ({{ timezone }})</label><input
                id="publishing-policy-remove-at"
                v-model="policyLocalTime"
                type="datetime-local"
              >
            </div>
            <p class="publishing-help">
              {{ policyEnabled ? 'A fixed removal time, saved as UTC. It must be after publication and within 365 days.' : 'Never expires. No automatic removal is requested.' }}
            </p>
          </fieldset>
          <p
            v-if="policyLocked"
            class="publishing-field-error"
          >
            {{ selected.deliveries.some(delivery => delivery.status === 'processing') ? 'A publication request is in progress. Wait for its result before changing the removal date.' : 'The removal deadline has passed or removal has started. The policy can no longer be changed. Check each channel’s removal result.' }}
          </p>
          <p
            v-else-if="policyEnabled && !removalReady"
            class="publishing-field-error"
          >
            {{ removalSetupMessage }}
          </p>
          <button
            class="button button-secondary"
            :disabled="!canSavePolicy"
            @click="saveRemovalPolicy"
          >
            {{ operation === 'expiry' ? 'Saving removal date…' : 'Save removal date' }}
          </button>
        </section>

        <section
          v-if="selected && (selected.deliveries.length || selected.state === 'scheduled' || selected.state === 'cancelled')"
          class="publishing-deliveries"
          aria-labelledby="publishing-deliveries-title"
        >
          <div class="publishing-section-title">
            <h3 id="publishing-deliveries-title">
              Delivery results
            </h3><button
              class="publishing-text-button"
              :disabled="busy"
              @click="refresh()"
            >
              Refresh results
            </button>
          </div><p class="publishing-help">
            Scheduled for {{ date(selected.scheduledAt) }} · {{ timezone }}. Each channel reports its own result.
          </p><p
            v-if="resultsCheckedAt"
            class="publishing-help publishing-results-checked"
          >
            Results last checked {{ date(resultsCheckedAt) }} · {{ timezone }}. {{ hasPendingResults ? 'Results refresh every 30 seconds while this view is active and has no unsaved changes.' : 'Use Refresh results for the latest channel confirmation.' }}
          </p><p
            v-if="uncertainCount"
            class="publishing-message publishing-error"
            role="alert"
          >
            A platform may already have received this post. Check that platform directly. Automatic retry is blocked for uncertain deliveries to prevent duplicates.
          </p><ul>
            <li
              v-for="delivery in selected.deliveries"
              :key="delivery.id"
            >
              <div>
                <strong>{{ channelNames[delivery.channel] }}</strong><span
                  class="publishing-delivery-status"
                  :class="`delivery-${delivery.status}`"
                >{{ delivery.status }}</span>
              </div><p>{{ delivery.status === 'uncertain' ? 'Check the platform before taking any further action.' : delivery.status === 'waiting' ? 'The platform is preparing the media. Check again shortly.' : delivery.status === 'failed' ? 'This delivery failed. Published channels are kept intact when failed deliveries are retried.' : delivery.status === 'published' ? 'Publication confirmed by the destination.' : delivery.status === 'cancelled' ? 'This queued delivery was cancelled.' : delivery.status === 'processing' ? 'Publication is in progress.' : 'Waiting for its publication time.' }}</p><a
                v-if="publishingCanView(delivery, selected, currentTime) && publishingPublicLink(delivery.publicUrl, delivery.channel)"
                :href="publishingPublicLink(delivery.publicUrl, delivery.channel)!"
                target="_blank"
                rel="noopener noreferrer"
              >View published post ↗</a><small>Attempts: {{ delivery.attempts }}</small>
              <div class="publishing-removal-result">
                <strong>Removal</strong><span
                  class="publishing-delivery-status"
                  :class="`removal-${delivery.removalStatus || 'none'}`"
                >{{ removalLabel(delivery) }}</span>
              </div>
              <p>{{ removalDescription(delivery) }}</p><small v-if="delivery.removalAttempts">Removal attempts: {{ delivery.removalAttempts }}</small>
            </li>
          </ul><div class="publishing-delivery-actions">
            <button
              v-if="failedCount"
              class="button button-secondary"
              :disabled="!canTransition || !!uncertainCount || selected.state !== 'scheduled' || publishingHasExpired(selected, currentTime)"
              @click="command('retry')"
            >
              Retry failed deliveries
            </button><button
              v-if="canCancel"
              class="button button-secondary"
              :disabled="!canTransition"
              @click="command('cancel')"
            >
              Cancel remaining deliveries
            </button>
            <button
              v-if="removalFailedCount"
              class="button button-secondary"
              :disabled="!canTransition || !removalRetryReady || selected.state !== 'scheduled'"
              @click="command('retry-removal')"
            >
              Retry failed removals
            </button>
          </div>
        </section>
      </section>
    </div>
  </main>
</template>

<style scoped>
.publishing-page{color:#25334b;min-width:0}.publishing-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:28px}.publishing-eyebrow{margin:0 0 8px;color:#a8480c;font-size:.6875rem;font-weight:750;letter-spacing:.12em}.publishing-heading h1{margin:0;color:#25397c;font-size:clamp(1.75rem,3vw,2.35rem);letter-spacing:-.04em}.publishing-heading>div>p:last-child{margin:12px 0 0;color:#6b7890;line-height:1.7;font-size:.9375rem}.publishing-heading-actions{display:flex;flex-wrap:wrap;gap:10px;padding-top:4px}.publishing-page .button{font-size:.8125rem;min-height:44px;white-space:nowrap}.publishing-message{margin:0 0 20px;padding:15px 18px;border:1px solid;border-radius:10px;font-size:.875rem;line-height:1.7;overflow-wrap:anywhere}.publishing-error{background:#fff7f5;border-color:#eccfc9;color:#994b41}.publishing-notice{background:#f3fbf7;border-color:#cce6d7;color:#327255}.publishing-loading,.publishing-sign-in{display:block;margin-bottom:18px;font-size:.875rem}.publishing-channels{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.publishing-channel-card{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:18px;border:1px solid #dfe5f0;border-radius:12px;background:#fff}.publishing-channel-mark{display:grid;place-items:center;width:36px;height:36px;flex-shrink:0;border-radius:10px;background:#edf1f9;color:#25397c;font-size:1.35rem;font-weight:750}.publishing-channel-card h2{margin:0;font-size:.875rem}.publishing-channel-card p{margin:5px 0 0;color:#7b869b;font-size:.6875rem;line-height:1.5}.publishing-connection{margin-inline-start:auto;border-radius:20px;background:#fff4e9;padding:6px 9px;color:#9a632c;font-size:.625rem;font-weight:700;white-space:nowrap}.publishing-connection.ready{color:#2c7656;background:#eaf6ef}.publishing-setup{margin:12px 0 0;font-size:.8125rem;color:#7a6656;line-height:1.8}.publishing-layout{display:grid;grid-template-columns:280px minmax(0,1fr);gap:24px;align-items:start;margin-top:28px}.publishing-sidebar{display:grid;gap:20px;min-width:0}.publishing-library,.publishing-calendar{border:1px solid #dfe5ef;border-radius:12px;background:#fff;padding:18px}.publishing-section-title{display:flex;align-items:center;justify-content:space-between;gap:12px}.publishing-section-title h2,.publishing-calendar h2{margin:0;font-size:.875rem}.publishing-section-title>span{font-size:.6875rem;background:#edf1f8;border-radius:15px;padding:4px 8px}.publishing-sidebar input,.publishing-sidebar select{width:100%;min-height:40px;border:1px solid #dce3ed;border-radius:7px;background:#fff;padding:9px 11px;color:#536178;font:inherit;font-size:.75rem}.publishing-sidebar input{margin-top:18px}.publishing-sidebar select{margin-top:9px}.publishing-post-list{list-style:none;padding:0;margin:15px -7px -7px;max-height:590px;overflow:auto}.publishing-post-list li{margin:4px 0}.publishing-post-list button{width:100%;display:flex;align-items:start;flex-direction:column;gap:8px;padding:13px 11px;border:1px solid transparent;border-radius:9px;background:#fff;text-align:start;color:#334462}.publishing-post-list button:hover{background:#f5f7fc}.publishing-post-list button[aria-current=true]{border-color:#dbe4f4;background:#f0f4fc}.publishing-post-list strong{font-size:.8125rem;line-height:1.6;overflow-wrap:anywhere}.publishing-post-list small,.publishing-post-list time{color:#8b94a4;font-size:.625rem;line-height:1.5}.publishing-state{display:inline-flex;align-items:center;width:fit-content;border-radius:20px;padding:5px 9px;background:#eff1f5;color:#6b7588;font-size:.625rem;font-weight:700;white-space:nowrap}.state-review{background:#fff3e7;color:#996325}.state-approved{background:#eaf6ef;color:#307654}.state-scheduled{background:#e9f0fc;color:#36589b}.state-cancelled{background:#f3eeee;color:#8a6565}.publishing-empty{margin:20px 0 5px;color:#8b95a7;font-size:.75rem;line-height:1.8}.publishing-muted{color:#8b95a7;font-size:.6875rem;line-height:1.5}.publishing-calendar ol{padding:0;list-style:none;margin:18px 0 0}.publishing-calendar li{display:flex;gap:11px;border-top:1px solid #edf0f6;padding:12px 0}.publishing-calendar time{flex-shrink:0;min-width:45px;color:#a8480c;font-size:.6875rem;font-weight:700}.publishing-calendar strong{display:block;font-size:.6875rem;line-height:1.6;overflow-wrap:anywhere}.publishing-calendar li span{display:block;margin-top:5px;color:#929bad;font-size:.625rem;line-height:1.5}.publishing-editor{padding:clamp(20px,3vw,32px);background:#fff;border:1px solid #dfe5ef;border-radius:14px;min-width:0}.publishing-editor-heading{display:flex;align-items:center;justify-content:space-between;gap:15px;margin-bottom:25px}.publishing-editor-heading h2{margin:0;font-size:1.25rem;letter-spacing:-.025em;color:#25397c}.publishing-readonly{padding:12px 15px;border-radius:8px;background:#f3f6fc;color:#65748d;font-size:.8125rem;line-height:1.75;margin:0 0 22px}.publishing-form>fieldset{padding:0;margin:0;border:0;min-width:0}.publishing-field{min-width:0;margin-bottom:21px}.publishing-field>label{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:.8125rem;font-weight:650;margin-bottom:9px}.publishing-field>label>span{color:#929cad;font-size:.625rem;font-weight:400}.publishing-field input,.publishing-field textarea,.publishing-schedule>input{width:100%;box-sizing:border-box;border:1px solid #dbe2ed;background:#fff;border-radius:8px;padding:12px 13px;color:#293c60;font-size:.9375rem;line-height:1.65;min-width:0}.publishing-field textarea{resize:vertical;min-height:70px}.publishing-field input:disabled,.publishing-field textarea:disabled{background:#f9fafc;opacity:1;color:#66738a}.publishing-field input[aria-invalid=true],.publishing-field textarea[aria-invalid=true]{border-color:#cf8b7c}.publishing-field-row{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:18px}.publishing-help{display:block;margin:8px 0 0;font-size:.6875rem;color:#8591a6;line-height:1.8}.publishing-field-error{margin:8px 0 0;color:#a94f44;font-size:.75rem;line-height:1.7}.publishing-destinations{margin:0 0 22px;padding:16px;border:1px solid #e2e7f0;border-radius:10px}.publishing-destinations legend{padding:0 6px;font-size:.8125rem;font-weight:650}.publishing-destinations label{display:flex;align-items:center;gap:9px;padding:7px 0;font-size:.8125rem;min-height:36px}.publishing-destinations input,.publishing-review-check input{width:17px;height:17px;flex-shrink:0;accent-color:#25397c}.publishing-destinations small{margin-inline-start:auto;color:#9b7551;font-size:.625rem}.publishing-editor-actions,.publishing-workflow,.publishing-schedule-actions,.publishing-delivery-actions{display:flex;align-items:center;flex-wrap:wrap;gap:10px}.publishing-editor-actions>.publishing-help{margin:0;flex:1;min-width:150px}.publishing-workflow{margin-top:18px}.publishing-preview{margin-top:30px;border-top:1px solid #e7ebf3;padding-top:26px}.publishing-preview-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.publishing-preview h3,.publishing-schedule h3,.publishing-deliveries h3{margin:0;color:#2d4065;font-size:.9375rem}.publishing-preview-heading>span{font-size:.625rem;color:#8c96a7}.publishing-preview-tabs{display:flex;gap:7px;margin:16px 0}.publishing-preview-tabs button{min-height:40px;padding:8px 12px;border:1px solid #dce3ef;border-radius:7px;background:#fff;color:#68758e;font-size:.75rem}.publishing-preview-tabs button[aria-pressed=true]{background:#edf2fc;border-color:#d1dcef;color:#25397c}.publishing-preview-card{max-width:600px;padding:22px;border:1px solid #e0e5ef;border-radius:11px;background:#fafbfd;overflow-wrap:anywhere}.publishing-preview-brand{display:flex;align-items:center;gap:10px;margin-bottom:20px}.publishing-preview-brand>span{display:grid;place-items:center;width:35px;height:35px;border-radius:50%;background:#25397c;color:#fff;font-weight:750}.publishing-preview-brand strong{display:block;font-size:.75rem}.publishing-preview-brand small{display:block;color:#919bae;font-size:.625rem;margin-top:4px}.publishing-preview-card img{display:block;max-width:100%;width:100%;max-height:360px;object-fit:contain;border-radius:7px;margin:0 0 20px;background:#eef1f7}.publishing-preview-card h4{font-size:1.25rem;line-height:1.7;margin:0 0 12px;color:#25397c}.publishing-preview-author{font-size:.6875rem;color:#8a95a8;margin:0 0 8px}.publishing-preview-summary{font-size:.875rem;font-weight:650;line-height:1.9;margin:0 0 16px}.publishing-preview-copy{white-space:pre-wrap;font-size:.875rem;line-height:2;margin:0;color:#5e6e88}.publishing-schedule{margin-top:28px;padding:24px;border:1px solid #d4dfef;border-radius:12px;background:#f6f9ff}.publishing-schedule>p:not(.publishing-eyebrow):not(.publishing-help){color:#687a97;font-size:.8125rem;line-height:1.8}.publishing-schedule>label:not(.publishing-review-check){display:block;font-size:.75rem;font-weight:650;margin:20px 0 8px}.publishing-schedule>input{max-width:330px;background:#fff}.publishing-review-check{display:flex;align-items:flex-start;gap:10px;margin:22px 0;font-size:.8125rem;color:#4c5f7e;line-height:1.8}.publishing-review-check input{margin-top:4px}.publishing-deliveries{margin-top:30px;border-top:1px solid #e5eaf3;padding-top:25px}.publishing-text-button{border:0;background:none;color:#25397c;font-size:.75rem;text-decoration:underline;min-height:40px;padding:7px}.publishing-deliveries ul{list-style:none;padding:0;margin:18px 0}.publishing-deliveries li{padding:16px;border:1px solid #e1e6f0;border-radius:9px;margin:10px 0}.publishing-deliveries li>div{display:flex;align-items:center;justify-content:space-between;gap:10px}.publishing-deliveries li strong{font-size:.8125rem}.publishing-deliveries li p{font-size:.75rem;line-height:1.8;color:#738098;margin:10px 0}.publishing-deliveries li a{display:inline-flex;align-items:center;min-height:40px;color:#25397c;font-size:.75rem}.publishing-deliveries li>small{display:block;font-size:.625rem;color:#929cad}.publishing-delivery-status{font-size:.625rem;border-radius:20px;padding:5px 9px;background:#edf1f8;color:#6d7b94;text-transform:capitalize}.delivery-published{background:#eaf6ef;color:#337555}.delivery-failed,.delivery-uncertain{background:#fff0ec;color:#a55543}.publishing-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:1150px){.publishing-layout{grid-template-columns:230px minmax(0,1fr);gap:18px}.publishing-channel-card{padding:15px;gap:9px}.publishing-channel-mark{width:30px;height:30px}.publishing-connection{margin-inline-start:0}.publishing-heading{flex-direction:column;gap:16px}.publishing-heading-actions{padding:0}.publishing-editor{padding:22px}.publishing-field-row{grid-template-columns:minmax(0,1fr);gap:0}}
@media(max-width:800px){.publishing-channels{grid-template-columns:minmax(0,1fr)}.publishing-channel-card{flex-wrap:nowrap}.publishing-connection{margin-inline-start:auto}.publishing-layout{grid-template-columns:minmax(0,1fr)}.publishing-sidebar{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr)}.publishing-post-list{max-height:260px}.publishing-heading-actions{width:100%}.publishing-heading-actions .button{flex:1}.publishing-editor-heading{align-items:start}.publishing-field input,.publishing-field textarea,.publishing-schedule>input{font-size:1rem}}
@media(max-width:520px){.publishing-sidebar{grid-template-columns:minmax(0,1fr)}.publishing-editor{padding:20px 15px}.publishing-channel-card p{font-size:.625rem}.publishing-calendar{padding:16px}.publishing-editor-heading{flex-direction:column;gap:12px}.publishing-editor-actions,.publishing-schedule-actions,.publishing-delivery-actions{align-items:stretch;flex-direction:column}.publishing-editor-actions>.publishing-help{min-width:0}.publishing-schedule{padding:20px 15px}.publishing-preview-card{padding:17px}.publishing-preview-tabs{gap:5px}.publishing-preview-tabs button{flex:1;padding-inline:7px}.publishing-workflow>.button{flex:1}.publishing-field>label{font-size:.8125rem}}
.publishing-load-older{width:100%;margin-top:14px}.publishing-removal-toggle{display:flex;align-items:center;gap:10px;margin:20px 0;font-size:.8125rem;color:#4c5f7e;line-height:1.8}.publishing-removal-toggle input{width:17px;height:17px;accent-color:#25397c}.publishing-removal-editor .publishing-removal-toggle{margin:0 0 12px}
.publishing-library-tabs{display:flex;gap:6px;margin-top:16px}.publishing-library-tabs button{flex:1;min-height:40px;border:1px solid #dce3ef;border-radius:7px;background:#fff;color:#68758e;font-size:.75rem}.publishing-library-tabs button[aria-pressed=true]{background:#edf2fc;border-color:#d1dcef;color:#25397c}.publishing-post-list .publishing-restore{width:auto;margin:0 10px 10px;padding:7px 10px;min-height:36px;border-color:#dce3ef;color:#25397c;font-size:.6875rem}.publishing-delete-confirm{margin-top:18px;padding:16px;border:1px solid #ead8c5;border-radius:10px;background:#fff9f2;font-size:.8125rem;line-height:1.8}.publishing-delete-confirm p{margin:0 0 12px}.publishing-delete-confirm .button{margin:0 8px 8px 0}
.publishing-unpublish-confirm{margin-top:18px;padding:18px;border:1px solid #d3deef;border-radius:10px;background:#f3f7fe;font-size:.8125rem;line-height:1.8}.publishing-unpublish-confirm p{margin:0 0 12px}.publishing-unpublish-confirm .button{margin:0 8px 8px 0}
.publishing-language{margin:0 0 25px;padding:19px 20px;border:1px solid #dfe5ef;border-radius:11px;background:#f7faff}.publishing-language h3{margin:0;font-size:.875rem;color:#25397c}.publishing-language .publishing-section-title>span{font-size:.625rem;background:#eaf0fb;line-height:1.7}.publishing-language-detected{font-size:.8125rem;line-height:1.8;margin:12px 0 0;color:#596c8c}.publishing-translate-button{margin-top:14px}.publishing-translation-progress{margin:14px 0 0;font-size:.8125rem;line-height:1.8;color:#365f9a}.publishing-preview-languages{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:0 0 16px}.publishing-preview-languages button{min-height:40px;border:1px solid #dce3ef;border-radius:7px;background:#fff;color:#68758e;font-size:.75rem;padding:8px 15px}.publishing-preview-languages button[aria-pressed=true]{background:#25397c;color:#fff;border-color:#25397c}.publishing-preview-languages .publishing-help{margin:0;flex:1;min-width:170px}.publishing-translation-placeholder{padding:14px 16px;background:#fff8ef;border:1px solid #f0dfc8;border-radius:9px;color:#886646;font-size:.8125rem;line-height:1.9}
.publishing-add-link{margin-top:7px;padding-inline:0}.publishing-link-editor{margin-top:10px;padding:18px;border:1px solid #dce4f1;border-radius:10px;background:#f6f9fe}.publishing-link-editor>.publishing-help{margin-top:0;margin-bottom:15px}.publishing-link-editor .publishing-field{margin-bottom:12px}.publishing-link-editor .publishing-field-row{grid-template-columns:minmax(0,1fr) minmax(0,1.3fr)}.publishing-link-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:13px}.publishing-preview-copy a{color:#25397c;text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}.publishing-preview-copy a:focus-visible{outline:2px solid #b3561e;outline-offset:3px}@media(max-width:650px){.publishing-link-editor .publishing-field-row{grid-template-columns:minmax(0,1fr)}.publishing-link-editor{padding:14px}}
@media(max-width:800px){.publishing-channel-card{flex-wrap:wrap}}
.publishing-channel-card .publishing-removal-readiness{flex-basis:100%;margin:0;color:#73819a}.publishing-removal-editor{padding:0 0 20px}.publishing-removal-editor .publishing-review-check{margin:0 0 12px}.publishing-removal-editor .publishing-field{margin-bottom:8px}.publishing-removal-policy{margin-top:28px;padding:22px;border:1px solid #dfe5ef;border-radius:12px;background:#fafbfd}.publishing-removal-policy h3{margin:0;color:#2d4065;font-size:.9375rem}.publishing-removal-policy fieldset{border:0;margin:0;padding:0;min-width:0}.publishing-removal-policy .publishing-field{max-width:360px;margin-bottom:0}.publishing-removal-policy>.button{margin-top:16px}.publishing-removal-result{margin-top:14px;padding-top:14px;border-top:1px solid #edf0f6}.removal-removed{background:#eaf6ef;color:#337555}.removal-failed,.removal-uncertain,.removal-manual_required{background:#fff0ec;color:#a55543}
</style>

<style scoped>
.publishing-preview-heading { flex-wrap: wrap; }
#publishing-preview-title { scroll-margin-top: 24px; }
#publishing-preview-title:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.publishing-markdown-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.publishing-markdown-toolbar button { min-height: 38px; padding: 7px 11px; border: 1px solid #d7dfea; border-radius: 7px; background: #fff; color: #354765; font-size: 12px; line-height: 1.5; }
.publishing-markdown-toolbar button:hover:not(:disabled) { background: #edf2fc; border-color: #bac8e2; }
.publishing-markdown-actions { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px 20px; margin-top: 5px; }
.publishing-markdown-guide { flex: 1; min-width: 180px; color: #586b88; font-size: 12px; line-height: 1.8; }
.publishing-markdown-guide summary { display: inline-flex; align-items: center; min-height: 40px; color: #25397c; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.publishing-markdown-guide summary:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.publishing-markdown-guide ul { margin: 8px 0; padding-inline-start: 20px; }
.publishing-markdown-guide code { color: #25397c; overflow-wrap: anywhere; }
.publishing-markdown-check { margin-top: 10px; padding: 12px 14px; border: 1px solid #d1e6dc; border-radius: 9px; background: #f1f9f5; color: #305f49; font-size: 12px; line-height: 1.8; }
.publishing-markdown-check.has-issues { border-color: #ecd6b1; background: #fff9ee; color: #765326; }
.publishing-markdown-check ul { margin: 7px 0 0; padding-inline-start: 20px; }
.publishing-markdown { white-space: normal; }
.publishing-markdown :deep(p) { margin: 0 0 14px; }
.publishing-markdown :deep(:is(h2,h3,h4,h5,h6)) { margin: 24px 0 10px; color: #25397c; font-weight: 750; line-height: 1.6; }
.publishing-markdown :deep(h2) { font-size: 1.2rem; }
.publishing-markdown :deep(h3) { font-size: 1.08rem; }
.publishing-markdown :deep(:is(h4,h5,h6)) { font-size: 1rem; }
.publishing-markdown :deep(:is(ul,ol)) { margin: 12px 0 18px; padding-inline-start: 26px; }
.publishing-markdown :deep(li) { margin: 5px 0; }
.publishing-markdown :deep(blockquote) { margin: 18px 0; padding: 10px 16px; border-inline-start: 3px solid #f57e20; background: #f0f3fa; }
.publishing-markdown :deep(blockquote p:last-child) { margin-bottom: 0; }
.publishing-markdown :deep(pre) { max-width: 100%; overflow: auto; padding: 14px; border: 1px solid #dce4f0; border-radius: 8px; background: #f0f3fa; direction: ltr; text-align: left; white-space: pre; }
.publishing-markdown :deep(code) { padding: 2px 4px; border-radius: 4px; background: #edf1f8; font-size: .86em; }
.publishing-markdown :deep(pre code) { padding: 0; background: transparent; }
.publishing-markdown :deep(hr) { margin: 24px 0; border: 0; border-top: 1px solid #d5deec; }
.publishing-markdown :deep(a) { color: #25397c; text-decoration: underline; text-underline-offset: 3px; overflow-wrap: anywhere; }
.publishing-markdown :deep(a:focus-visible) { outline: 2px solid #b3561e; outline-offset: 3px; }
.publishing-markdown :deep(:last-child) { margin-bottom: 0; }
</style>
