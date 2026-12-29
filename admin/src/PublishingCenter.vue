<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue';
import { articleLinkMarkup, articleLinkUrl } from '../../shared/article-links.mjs';
import { articleImageMarkup, articleImageUrl, articleVideoMarkup, articleVideoUrl } from '../../shared/article-media.mjs';
import { renderArticleMarkdown, validateArticleMarkdown } from '../../shared/article-markdown.mjs';
import { detectArticleLanguage } from '../../shared/article-language.mjs';
import { ApiError } from './api';
import { CMS_TIME_ZONE, cmsTimeZoneLabel, cmsDateTimeInput } from './time';
import { newsroomText, newsroomEventLabel, newsroomChangeLabel } from './newsroom-copy';
import type { AdminSession } from './types';
import { PRIMARY_OWNER, newsroomApi, newsroomPermission, newsroomRoleName, translate, type NewsroomCategory, type NewsroomReviewer, type NewsroomLocale } from './newsroom';
import { preparePublishingImage } from './publishing-media';
import ArticleVisualEditor from './components/ArticleVisualEditor.vue';
import ArticleTranslationEditor from './components/ArticleTranslationEditor.vue';
import { articleSelectionFormats, formatArticleSelection } from './articleFormatting';
import {
  emptyPublishingDraft, publishingApi, publishingDraft, publishingFailure, publishingImage,
  publishingPublicLink, publishingSession, publishingCaption, publishingStateLabel, publishingHasExpired,
  publishingCanView, publishingCanReopen, publishingCanUnpublish, publishingRemovalConfirmed, publishingDateInput, publishingLocalIso, PUBLISHING_CHANNELS,
  type PublishingChannel, type PublishingCommand, type PublishingPost, type PublishingStatus, type PublishingDelivery, type PublishingLanguage, type PublishingTranslationDraft, type PublishingUpdate,
} from './publishing';

const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const ui = (value: unknown) => newsroomText(value, props.locale);
const verifiedSession = ref<AdminSession | null>(props.session);
const categories = ref<NewsroomCategory[]>([]);
const reviewers = ref<NewsroomReviewer[]>([]);
const editorialFeedback = ref('');
const newsroomEnabled = computed(() => Boolean(verifiedSession.value?.newsroomRole));
const capability = (key: string) => newsroomPermission(verifiedSession.value, key);
const permittedCategories = computed(() => categories.value.filter(value => verifiedSession.value?.newsroomCategories == null || verifiedSession.value.newsroomCategories.includes(value.id)));
const draftCategories = computed(() => permittedCategories.value.filter(value => value.active || value.id === draft.categoryId));
const categoryPolicy = computed(() => categories.value.find(value => value.id === draft.categoryId));
const canPublishBreakingNewsDirectly = computed(() => capability('newsroom.posts.breaking-direct') && (verifiedSession.value?.email.toLowerCase() === PRIMARY_OWNER
  || verifiedSession.value?.newsroomCanPublish === true && verifiedSession.value?.newsroomCanPublishBreakingNews === true));
const categoryRequiresOwnerApproval = computed(() => Boolean(categoryPolicy.value?.ownerApproval
  && !(categoryPolicy.value.id === 'breaking-news' && canPublishBreakingNewsDirectly.value)));
const ownerApprovalChoice = computed({ get: () => Boolean(draft.requireOwnerApproval || categoryRequiresOwnerApproval.value), set: (value: boolean) => { draft.requireOwnerApproval = value; } });
const canAct = (action: string) => selected.value?.newsroom ? Array.isArray(selected.value.newsroom.availableActions) && selected.value.newsroom.availableActions.includes(action) : !newsroomEnabled.value;
let reviewerController: AbortController | undefined;
let reviewerVersion = 0;
async function loadReviewers() {
  if (!newsroomEnabled.value || !capability('newsroom.reviewers.read') || !draft.categoryId) { reviewers.value = []; return; }
  const version = ++reviewerVersion; reviewerController?.abort(); reviewerController = new AbortController();
  try { const result = await newsroomApi.reviewers(draft.categoryId, reviewerController.signal); if (!destroyed && version === reviewerVersion) reviewers.value = result.reviewers; }
  catch { if (!destroyed && version === reviewerVersion) reviewers.value = []; }
}
const channelNames: Record<PublishingChannel, string> = { website: 'Website', facebook: 'Facebook', instagram: 'Instagram' };
const markdownTools = [['bold', 'Bold'], ['italic', 'Italic'], ['heading', 'Heading'], ['subheading', 'Subheading'], ['bullets', 'Bullet list'], ['numbered', 'Numbered list']] as const;
const markdownIcons = {
  bold: ['M7 4h6a4 4 0 0 1 0 8H7z', 'M7 12h7a4 4 0 0 1 0 8H7z'],
  italic: ['M11 4h7M6 20h7M14 4 10 20'],
  heading: ['M4 5v14M14 5v14M4 12h10', 'M18 13c0-3 5-3 5 0 0 2-5 3-5 6h5'],
  subheading: ['M3 5v14M13 5v14M3 12h10', 'M18 11h2a2 2 0 0 1 0 4h-1m1 0a2 2 0 0 1 0 4h-2'],
  bullets: ['M9 6h12M9 12h12M9 18h12', 'M3 6h.01M3 12h.01M3 18h.01'],
  numbered: ['M10 6h11M10 12h11M10 18h11', 'M3 3h1v6M3 9h2M2 15c0-3 4-3 4 0 0 2-4 2-4 5h4'],
};
const stateNames = { draft: 'Draft', review: 'In review', approved: 'Approved', scheduled: 'Scheduled', cancelled: 'Cancelled' };
const status = ref<PublishingStatus | null>(null);
const posts = ref<PublishingPost[]>([]);
const nextOffset = ref<number | null>(null);
const totalPosts = ref<number | null>(null);
const loadingOlder = ref(false);
const selected = ref<PublishingPost | null>(null);
const draft = reactive(emptyPublishingDraft());
const reviewerSelection = computed({
  get: () => draft.reviewerEmail == null || draft.reviewerEmail === PRIMARY_OWNER ? null : draft.reviewerEmail,
  set: (value: string | null) => { draft.reviewerEmail = value; },
});
const staffReviewers = computed(() => {
  const seen = new Set([PRIMARY_OWNER]);
  return reviewers.value.filter(reviewer => {
    const email = reviewer.email.toLowerCase();
    if (seen.has(email)) return false;
    seen.add(email); return true;
  });
});
const reviewerLabel = (reviewer: NewsroomReviewer) => `${newsroomRoleName(reviewer, props.locale)} — ${reviewer.displayName?.trim() || reviewer.email}`;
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
const translationDraft = ref<PublishingTranslationDraft | null>(null);
const translationBaseline = ref('null');
const translationEditorOpen = ref(false);
const translationDirty = computed(() => JSON.stringify(translationDraft.value) !== translationBaseline.value);
const showTranslationEditor = computed(() => translationEditorOpen.value && translationDraft.value !== null);
const fieldErrors = ref<Record<string, string>>({});
const libraryDrawer = ref<InstanceType<typeof window.HTMLDetailsElement> | null>(null);
const editorPanel = ref<HTMLElement | null>(null);
const editorHeading = ref<InstanceType<typeof window.HTMLHeadingElement> | null>(null);
const bodyEditor = ref<InstanceType<typeof window.HTMLTextAreaElement> | null>(null);
const articleVisualEditor = ref<InstanceType<typeof ArticleVisualEditor> | null>(null);
const articleMode = ref<'visual' | 'source'>('visual');
const sourceSelection = ref({ start: 0, end: 0 });
const visualState = ref<{ active: Partial<Record<MarkdownFormat, boolean>>; canUndo: boolean; canRedo: boolean }>({ active: {}, canUndo: false, canRedo: false });
const activeFormats = computed(() => articleMode.value === 'visual' ? visualState.value.active : articleSelectionFormats(draft.body, sourceSelection.value.start, sourceSelection.value.end));
const linkLabelInput = ref<HTMLInputElement | null>(null);
const linkUrlInput = ref<HTMLInputElement | null>(null);
const linkEditorOpen = ref(false);
type ArticleInsertion = 'link' | 'image' | 'video';
const insertionKind = ref<ArticleInsertion>('link');
const linkLabel = ref('');
const linkUrl = ref('');
const linkError = ref('');
const insertionPreview = computed(() => {
  const markup = insertionKind.value === 'video' ? articleVideoMarkup(linkLabel.value, linkUrl.value.trim())
    : insertionKind.value === 'image' ? articleImageMarkup(linkLabel.value, linkUrl.value.trim()) : null;
  return markup ? renderArticleMarkdown(markup) : '';
});
const markdownChecked = ref(false);
let linkSelection = { start: 0, end: 0, body: '' };
let visualInsertion: { from: number; to: number } | null = null;
let active = true;
let destroyed = false;
let readVersion = 0;
let readController: AbortController | undefined;
let clock: number | undefined;
const timezone = computed(() => cmsTimeZoneLabel(props.locale));
const policyDirty = computed(() => policyRemoveAt.value !== policyBaseline.value);
const linkDirty = computed(() => linkEditorOpen.value && Boolean(linkLabel.value || linkUrl.value));
const dirty = computed(() => JSON.stringify(draft) !== baseline.value || translationDirty.value || policyDirty.value || linkDirty.value);
const removalEnabled = computed({ get: () => draft.removeAt != null, set: (value: boolean) => { draft.removeAt = value ? '' : null; } });
const removalLocalTime = computed({ get: () => publishingDateInput(draft.removeAt), set: (value: string) => { draft.removeAt = publishingLocalIso(value) || value; } });
const policyEnabled = computed({ get: () => policyRemoveAt.value !== null, set: (value: boolean) => { policyRemoveAt.value = value ? '' : null; } });
const policyLocalTime = computed({ get: () => publishingDateInput(policyRemoveAt.value), set: (value: string) => { policyRemoveAt.value = publishingLocalIso(value) || value; } });
const busy = computed(() => loading.value || loadingOlder.value || Boolean(operation.value));
const editable = computed(() => !selected.value ? capability('newsroom.posts.create') : !selected.value.deletedAt && canAct('update') && (selected.value.newsroom != null || selected.value.state === 'draft'));
const editorDisabled = computed(() => !editable.value || busy.value || signedOut.value);
const draftSaveDisabled = computed(() => editorDisabled.value || conflict.value || status.value?.storage?.ready === false);
const channelsReady = computed(() => Boolean(status.value && draft.channels.every(channel => status.value!.channels[channel]?.configured)));
const removalReady = computed(() => Boolean(status.value?.expiry?.enabled && draft.channels.every(channel => status.value?.expiry?.channels[channel]?.configured)));
const removalSetupMessage = 'Automatic removal is not ready for every selected channel. Complete removal setup or turn off automatic removal before approval and publication.';
const canTransition = computed(() => Boolean(selected.value && !busy.value && !dirty.value && !conflict.value && !signedOut.value && status.value?.storage?.ready !== false));
const translationBlocksWorkflow = computed(() => Boolean(selected.value && selected.value.translation !== undefined
  && (!selected.value.sourceLanguage || selected.value.translation?.status !== 'current')));
const canSchedule = computed(() => canTransition.value && !translationBlocksWorkflow.value && selected.value?.state === 'approved' && canAct('schedule') && reviewed.value && status.value?.enabled && channelsReady.value && (draft.removeAt == null || removalReady.value));
const failedCount = computed(() => selected.value?.deliveries.filter(delivery => delivery.status === 'failed').length || 0);
const uncertainCount = computed(() => selected.value?.deliveries.filter(delivery => delivery.status === 'uncertain').length || 0);
const removalFailedCount = computed(() => selected.value?.deliveries.filter(delivery => delivery.removalStatus === 'failed').length || 0);
const removalRetryReady = computed(() => Boolean(status.value?.expiry?.enabled && selected.value?.deliveries.filter(delivery => delivery.removalStatus === 'failed').every(delivery => status.value?.expiry?.channels[delivery.channel]?.configured)));
const policyLocked = computed(() => Boolean(selected.value && (publishingHasExpired(selected.value, currentTime.value)
  || selected.value.deliveries.some(delivery => delivery.status === 'processing' || ['processing', 'removed', 'uncertain'].includes(delivery.removalStatus || '')
    || delivery.removalStatus !== 'cancelled' && delivery.expiresAt && Date.parse(delivery.expiresAt) <= currentTime.value))));
const canSavePolicy = computed(() => Boolean(canAct('expiry') && selected.value?.state === 'scheduled' && policyDirty.value && !busy.value && !conflict.value && !signedOut.value
  && !policyLocked.value && status.value?.storage?.ready !== false && (policyRemoveAt.value === null || removalReady.value)));
const canCancel = computed(() => canAct('cancel') && selected.value?.state === 'scheduled' && selected.value.deliveries.some(delivery => ['queued', 'waiting', 'failed'].includes(delivery.status))
  && !selected.value.deliveries.some(delivery => ['processing', 'uncertain', 'published'].includes(delivery.status)));
const canReopen = computed(() => Boolean(selected.value && publishingCanReopen(selected.value)));
const canDelete = computed(() => canReopen.value && canAct('delete'));
const hasPublishedEvidence = computed(() => Boolean(selected.value?.deliveries.some(delivery => delivery.status === 'published' || delivery.publishedAt || delivery.externalId)));
const canUnpublish = computed(() => Boolean(selected.value && canAct('unpublish') && publishingCanUnpublish(selected.value)));
const withdrawalTargets = computed(() => selected.value?.deliveries.filter(delivery => delivery.status === 'published' && !publishingRemovalConfirmed(delivery)) || []);
const withdrawalReady = computed(() => Boolean(status.value?.expiry?.enabled && withdrawalTargets.value.every(delivery => status.value?.expiry?.channels[delivery.channel]?.configured)));
const deleteLabel = computed(() => hasPublishedEvidence.value ? 'Delete post' : 'Delete cancelled post');
const hasPendingResults = computed(() => Boolean(selected.value && !selected.value.deletedAt && selected.value.deliveries.some(delivery => ['queued', 'processing', 'waiting'].includes(delivery.status)
  || ['pending', 'processing'].includes(delivery.removalStatus || ''))));
const publicationTime = computed(() => selected.value?.scheduledAt ? Date.parse(selected.value.scheduledAt) : NaN);
const publicationTimeInFuture = computed(() => Number.isFinite(publicationTime.value) && publicationTime.value > currentTime.value);
const scheduledUnpublished = computed(() => Boolean(selected.value?.state === 'scheduled' && !selected.value.deletedAt && !hasPublishedEvidence.value
  && !publishingHasExpired(selected.value, currentTime.value) && selected.value.deliveries.some(delivery => ['queued', 'processing', 'waiting'].includes(delivery.status))));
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
  && translationDraft.value?.language === websiteLanguage.value));
const websitePreview = computed(() => !translatedPreview.value ? draft : translationCurrent.value ? translationDraft.value : null);
const previewText = computed(() => previewChannel.value === 'website' ? websitePreview.value?.body || '' : publishingCaption(draft, previewChannel.value));
const websiteMarkdown = computed(() => renderArticleMarkdown(websitePreview.value?.body || ''));
const markdownIssues = computed(() => validateArticleMarkdown(draft.body));
const translationReady = computed(() => status.value?.translation?.configured === true);
const canTranslate = computed(() => Boolean(canAct('translate') && canTransition.value && selected.value && !selected.value.deletedAt && detectedLanguage.value
  && translationReady.value));
const translationWorking = computed(() => operation.value === 'save' || operation.value === 'translate');
const socialLengths = computed(() => ({ facebook: publishingCaption(draft, 'facebook').length, instagram: publishingCaption(draft, 'instagram').length }));
const imageDragging = ref(false);
const imageValid = computed(() => publishingImage(draft.imageUrl));
const selectedChannelNames = computed(() => draft.channels.map(channel => ui(channelNames[channel])).join(', '));
const date = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat(props.locale === 'ar' ? 'ar-SY' : 'en', { dateStyle: 'medium', timeStyle: 'short', timeZone: CMS_TIME_ZONE }).format(new Date(value)) : ui('Not scheduled');
const day = (value: string) => new Intl.DateTimeFormat(props.locale === 'ar' ? 'ar-SY' : 'en', { month: 'short', day: 'numeric', timeZone: CMS_TIME_ZONE }).format(new Date(value));
const publicationWaitingDescription = computed(() => selected.value?.newsroom?.ownerApprovalPending
  ? t('Owner approval is still required before publication can begin.', 'لا تزال موافقة المالك مطلوبة قبل بدء النشر.')
  : publicationTimeInFuture.value ? t('Waiting for the scheduled publication time.', 'بانتظار موعد النشر المحدد.')
    : Number.isFinite(publicationTime.value) ? t('The scheduled time has arrived. Waiting for publication confirmation; refresh results for the latest channel status.', 'حان موعد النشر المحدد. بانتظار تأكيد النشر؛ حدّث النتائج لمعرفة أحدث حالة لكل منصة.')
      : t('Waiting for publication confirmation. Refresh results for the latest channel status.', 'بانتظار تأكيد النشر. حدّث النتائج لمعرفة أحدث حالة لكل منصة.'));
const queuedDeliveryDescription = computed(() => !selected.value?.newsroom?.ownerApprovalPending && publicationTimeInFuture.value
  ? t(`Waiting until ${date(selected.value?.scheduledAt)} · ${timezone.value}.`, `بانتظار موعد النشر: ${date(selected.value?.scheduledAt)} · ${timezone.value}.`)
  : publicationWaitingDescription.value);

function defaultTime() {
  return cmsDateTimeInput(Date.now() + 10 * 60000);
}

function translationFromPost(post: PublishingPost): PublishingTranslationDraft | null {
  const value = post.translation;
  return value?.status === 'current' && value.language ? {
    language: value.language, title: value.title, summary: value.summary, body: value.body, author: value.author,
  } : null;
}

function applyPost(post: PublishingPost) {
  if (!post || typeof post.id !== 'string' || !Number.isSafeInteger(post.revision) || !Array.isArray(post.channels) || !Array.isArray(post.deliveries)) throw new ApiError(503, 'unexpected_response');
  if (selected.value?.id !== post.id) { previewLanguage.value = null; translationEditorOpen.value = false; }
  selected.value = post;
  translationDraft.value = translationFromPost(post);
  translationBaseline.value = JSON.stringify(translationDraft.value);
  editorialFeedback.value = '';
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
  const startTranslation = JSON.stringify(translationDraft.value);
  const wasDirty = dirty.value;
  const previousNotice = notice.value;
  const id = selected.value?.id;
  loading.value = true;
  if (!automatic) problem.value = '';
  try {
    verifiedSession.value = await publishingSession(controller.signal);
    if (newsroomEnabled.value) {
      const groups = await newsroomApi.categories(controller.signal);
      if (!active || destroyed || version !== readVersion) return;
      categories.value = groups.categories;
      if (!selected.value && !draft.categoryId) { const unchanged = !dirty.value; draft.categoryId = permittedCategories.value.find(value => value.active)?.id || ''; if (unchanged) baseline.value = JSON.stringify(draft); }
      void loadReviewers();
    }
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
    const unchanged = JSON.stringify(draft) === startDraft && policyRemoveAt.value === startPolicy && JSON.stringify([linkEditorOpen.value, linkLabel.value, linkUrl.value]) === startLink
      && JSON.stringify(translationDraft.value) === startTranslation;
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

async function revealPostEditor(version = readVersion) {
  if (!active || destroyed) return;
  if (libraryDrawer.value) libraryDrawer.value.open = false;
  await nextTick();
  if (!active || destroyed || version !== readVersion) return;
  editorPanel.value?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
  editorHeading.value?.focus({ preventScroll: true });
}

async function openPost(post: PublishingPost) {
  if (busy.value) return;
  if (selected.value?.id === post.id) { await revealPostEditor(); return; }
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
    if (active && !destroyed && version === readVersion) {
      applyPost(value);
      await revealPostEditor(version);
    }
  } catch (cause) { if (active && version === readVersion) problem.value = publishingFailure(cause); }
  finally { window.clearTimeout(timeout); if (version === readVersion) loading.value = false; }
}

function newDraft() {
  if (busy.value || !capability('newsroom.posts.create')) return;
  if (dirty.value) { problem.value = 'Save or discard your unsaved draft before starting another post.'; return; }
  selected.value = null;
  translationDraft.value = null; translationBaseline.value = 'null'; translationEditorOpen.value = false;
  Object.assign(draft, emptyPublishingDraft());
  if (newsroomEnabled.value) draft.categoryId = permittedCategories.value.find(value => value.active)?.id || '';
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
  translationDraft.value = null; translationBaseline.value = 'null'; translationEditorOpen.value = false;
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

function discardTranslation() {
  if (busy.value || !selected.value) return;
  translationDraft.value = translationFromPost(selected.value);
  translationBaseline.value = JSON.stringify(translationDraft.value);
  fieldErrors.value = Object.fromEntries(Object.entries(fieldErrors.value).filter(([key]) => !key.startsWith('translation')));
  notice.value = t('Unsaved translation edits discarded.', 'تم تجاهل تعديلات الترجمة غير المحفوظة.');
}

function resetLinkEditor() {
  linkEditorOpen.value = false;
  insertionKind.value = 'link';
  linkLabel.value = ''; linkUrl.value = ''; linkError.value = '';
  visualInsertion = null;
}

type MarkdownFormat = 'heading' | 'subheading' | 'bold' | 'italic' | 'bullets' | 'numbered' | 'quote';
function captureArticleSelection() {
  if (bodyEditor.value) sourceSelection.value = { start: bodyEditor.value.selectionStart, end: bodyEditor.value.selectionEnd };
}

function setArticleError(message: string) {
  if (message) fieldErrors.value.body = message;
  else delete fieldErrors.value.body;
}

async function setArticleMode(mode: 'visual' | 'source') {
  if (busy.value || linkEditorOpen.value || articleMode.value === mode) return;
  articleMode.value = mode;
  await nextTick();
  returnToArticle();
}

async function formatMarkdown(format: MarkdownFormat) {
  if (editorDisabled.value || linkEditorOpen.value) return;
  if (articleMode.value === 'visual') {
    articleVisualEditor.value?.format(format);
    markdownChecked.value = true;
    return;
  }
  const start = bodyEditor.value?.selectionStart ?? draft.body.length;
  const end = bodyEditor.value?.selectionEnd ?? start;
  const result = formatArticleSelection(draft.body, start, end, format, detectedLanguage.value || 'en');
  if (!result) {
    fieldErrors.value.body = 'This formatting would exceed the article’s 20,000 character limit.';
    return;
  }
  draft.body = result.body;
  delete fieldErrors.value.body;
  markdownChecked.value = true;
  await nextTick();
  bodyEditor.value?.focus();
  bodyEditor.value?.setSelectionRange(result.start, result.end);
  captureArticleSelection();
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
  previewLanguage.value = showTranslationEditor.value ? translationDraft.value!.language : detectedLanguage.value;
  markdownChecked.value = true;
  await nextTick();
  const heading = document.getElementById('publishing-preview-title');
  heading?.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  heading?.focus({ preventScroll: true });
}

function returnToArticle() {
  if (showTranslationEditor.value) {
    const editor = document.getElementById('publishing-translation-body');
    editor?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    editor?.focus({ preventScroll: true });
    return;
  }
  if (articleMode.value === 'visual') {
    document.getElementById('publishing-visual-body')?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    articleVisualEditor.value?.focus();
    return;
  }
  bodyEditor.value?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
  bodyEditor.value?.focus({ preventScroll: true });
}

async function addLink(kind: ArticleInsertion = 'link') {
  if (editorDisabled.value) return;
  if (linkEditorOpen.value) { linkUrlInput.value?.focus(); return; }
  const start = bodyEditor.value?.selectionStart ?? draft.body.length;
  const end = bodyEditor.value?.selectionEnd ?? start;
  const visualSelection = articleMode.value === 'visual' ? articleVisualEditor.value?.selection() : null;
  const selection = visualSelection?.text ?? draft.body.slice(start, end);
  const trimmed = selection.trim();
  linkSelection = visualSelection ? { start: 0, end: 0, body: draft.body } : trimmed ? { start: start + selection.length - selection.trimStart().length, end: end - selection.length + selection.trimEnd().length, body: draft.body }
    : { start: end, end, body: draft.body };
  linkLabel.value = trimmed;
  linkUrl.value = '';
  linkError.value = '';
  insertionKind.value = kind;
  visualInsertion = visualSelection ? { from: visualSelection.from, to: visualSelection.to } : null;
  linkEditorOpen.value = true;
  await nextTick();
  (kind !== 'link' || trimmed ? linkUrlInput.value : linkLabelInput.value)?.focus();
}

async function cancelLink() {
  if (busy.value) return;
  const selection = linkSelection;
  const visualSelection = visualInsertion;
  resetLinkEditor();
  await nextTick();
  if (articleMode.value === 'visual') {
    if (visualSelection && selection.body === draft.body) articleVisualEditor.value?.restoreSelection(visualSelection);
    articleVisualEditor.value?.focus();
    return;
  }
  bodyEditor.value?.focus();
  if (selection.body === draft.body) bodyEditor.value?.setSelectionRange(selection.start, selection.end);
}

async function insertLink() {
  if (editorDisabled.value || !linkEditorOpen.value) return;
  linkError.value = '';
  const kind = insertionKind.value;
  const url = kind === 'image' ? articleImageUrl(linkUrl.value.trim()) : kind === 'video' ? articleVideoUrl(linkUrl.value.trim())?.url : articleLinkUrl(linkUrl.value.trim());
  if (!url) {
    linkError.value = kind === 'image' ? t('Use a full HTTPS image URL ending in JPG, PNG, GIF, WebP or AVIF.', 'استخدم رابط صورة HTTPS كاملاً بصيغة JPG أو PNG أو GIF أو WebP أو AVIF.')
      : kind === 'video' ? t('Use a YouTube, Vimeo or direct HTTPS MP4, WebM or OGG video URL.', 'استخدم رابط YouTube أو Vimeo أو رابط فيديو HTTPS مباشراً بصيغة MP4 أو WebM أو OGG.')
        : 'Enter a full http:// or https:// URL without login details, spaces or backslashes.';
    return;
  }
  const markup = kind === 'image' ? articleImageMarkup(linkLabel.value, url) : kind === 'video' ? articleVideoMarkup(linkLabel.value, url) : articleLinkMarkup(linkLabel.value, url);
  if (!markup) { linkError.value = 'Use a readable label on one line, without brackets, backslashes or hidden formatting characters.'; return; }
  if (linkSelection.body !== draft.body) { linkError.value = kind === 'link' ? 'The article changed. Cancel this link, select its insertion point and choose Add link again.' : t('The article changed. Cancel, select the insertion point and add the media again.', 'تغيّر نص الخبر. ألغِ العملية وحدّد موضع الإدراج ثم أضف الوسائط مجدداً.'); return; }
  if (articleMode.value === 'visual' && visualInsertion) {
    if (!articleVisualEditor.value?.insert(kind, url, linkLabel.value, visualInsertion)) {
      linkError.value = t('This content could not be inserted. Check the description and the article’s 20,000 character limit.', 'تعذّر إدراج المحتوى. تحقّق من الوصف وحد الخبر البالغ 20,000 حرف.');
      return;
    }
    markdownChecked.value = true;
    resetLinkEditor();
    await nextTick();
    articleVisualEditor.value?.focus();
    return;
  }
  const before = draft.body.slice(0, linkSelection.start);
  const after = draft.body.slice(linkSelection.end);
  const inserting = linkSelection.start === linkSelection.end;
  const insertion = kind === 'link'
    ? `${inserting && before && !/\s$/.test(before) ? ' ' : ''}${markup}${inserting && after && !/^\s/.test(after) ? ' ' : ''}`
    : `${before && !before.endsWith('\n\n') ? before.endsWith('\n') ? '\n' : '\n\n' : ''}${markup}${after && !after.startsWith('\n\n') ? after.startsWith('\n') ? '\n' : '\n\n' : ''}`;
  if (before.length + insertion.length + after.length > 20000) { linkError.value = kind === 'link' ? 'This link would exceed the article’s 20,000 character limit. Shorten the article or link first.' : t('This media would exceed the article’s 20,000 character limit. Shorten the article first.', 'ستتجاوز هذه الوسائط حد الخبر البالغ 20,000 حرف. اختصر الخبر أولاً.'); return; }
  draft.body = before + insertion + after;
  markdownChecked.value = true;
  const cursor = before.length + insertion.length;
  resetLinkEditor();
  await nextTick();
  bodyEditor.value?.focus(); bodyEditor.value?.setSelectionRange(cursor, cursor);
}

async function uploadInlineImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || editorDisabled.value || !linkEditorOpen.value || insertionKind.value !== 'image') return;
  operation.value = 'upload-inline';
  linkError.value = '';
  try {
    const prepared = await preparePublishingImage(file);
    if (destroyed) return;
    const url = await publishingApi.upload(prepared);
    if (destroyed) return;
    linkUrl.value = url;
  } catch (cause) {
    if (!destroyed) {
      if (cause instanceof ApiError) mutationFailure(cause);
      linkError.value = cause instanceof Error && !(cause instanceof ApiError) ? cause.message : t('The image could not be uploaded. Your article is kept; try again.', 'تعذّر رفع الصورة. نص الخبر محفوظ؛ حاول مجدداً.');
    }
  } finally { operation.value = ''; }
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
  if (translationDirty.value && translationDraft.value) {
    if (!sourceTextMatches.value) errors.translationSource = t('Save translation edits before changing the original, or discard the translation edits to save your original changes.', 'احفظ تعديلات الترجمة قبل تغيير النص الأصلي، أو تجاهل تعديلات الترجمة لحفظ تغييرات النص الأصلي.');
    const limits = { title: 720, summary: 1280, body: 80000, author: 480 };
    for (const [field, maximum] of Object.entries(limits)) {
      const value = translationDraft.value[field as keyof typeof limits];
      const key = `translation${field[0].toUpperCase()}${field.slice(1)}`;
      const controls = Array.from(value).some(character => { const code = character.charCodeAt(0); return code < 32 && ![9, 10, 13].includes(code) || code === 127; });
      if (value.length > maximum || controls
        || field !== 'body' && /[\r\n\t]/.test(value) || ['title', 'body'].includes(field) && !value.trim()) {
        errors[key] = t(`Check the translated ${field}; its limit is ${maximum.toLocaleString('en')} characters.`, `تحقّق من حقل الترجمة؛ الحد الأقصى ${maximum.toLocaleString('ar')} حرفاً.`);
      }
    }
    if (Object.keys(errors).some(key => key.startsWith('translation'))) translationEditorOpen.value = true;
  }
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
            : delivery.removalStatus === 'pending' ? (removalDue(delivery) ? `The removal deadline has passed. Awaiting the next background cleanup; refresh results to confirm removal. Deadline: ${date(delivery.expiresAt || selected.value?.removeAt)} · ${timezone.value}.`
              : `Automatic removal is scheduled for ${date(delivery.expiresAt || selected.value?.removeAt)} · ${timezone.value}. The removal time has not arrived yet.`)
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
  await uploadFile(file);
}

async function dropImage(event: InstanceType<typeof window.DragEvent>) {
  imageDragging.value = false;
  await uploadFile(event.dataTransfer?.files[0]);
}

async function uploadFile(file?: File) {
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

function editingSnapshot() { return JSON.stringify([draft, translationDraft.value, policyRemoveAt.value, linkEditorOpen.value, linkLabel.value, linkUrl.value]); }

function remember(post: PublishingPost, preserveDraft = false, preserveTranslation = false) {
  if (preserveDraft) {
    selected.value = post;
    const translated = translationFromPost(post);
    if (!preserveTranslation) translationDraft.value = translated;
    translationBaseline.value = JSON.stringify(translated);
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
  if (linkDirty.value) { linkError.value = insertionKind.value === 'link' ? 'Insert or cancel this link before saving the draft.' : t('Insert or cancel this media before saving the draft.', 'أدرج هذه الوسائط أو ألغها قبل حفظ المسودة.'); return; }
  if (!validate()) return;
  readVersion++;
  readController?.abort();
  operation.value = 'save';
  problem.value = '';
  notice.value = '';
  try {
    const input: PublishingUpdate = publishingDraft(draft);
    if (translationDirty.value && translationDraft.value) input.translation = { ...translationDraft.value };
    const snapshot = editingSnapshot();
    const translatedSnapshot = JSON.stringify(translationDraft.value);
    const creating = !selected.value;
    const result = selected.value ? await publishingApi.update(selected.value.id, selected.value.revision, input) : await publishingApi.create(input);
    if (destroyed) return;
    if (creating && totalPosts.value !== null) totalPosts.value++;
    const changed = editingSnapshot() !== snapshot;
    remember(result, changed, JSON.stringify(translationDraft.value) !== translatedSnapshot);
    notice.value = changed ? t('Draft saved. Your newer unsaved changes are still here.', 'حُفظت المسودة. ما زالت تعديلاتك الأحدث غير المحفوظة هنا.')
      : input.translation ? t('Translation saved. Review both website languages before publication.', 'تم حفظ الترجمة. راجع نسختَي الموقع قبل النشر.')
      : result.translation?.status === 'failed' ? 'Draft saved. Automatic translation failed; your original text is kept. Retry translation when the service is ready.' : 'Draft saved. Nothing has been published.';
  } catch (cause) { if (!destroyed) mutationFailure(cause); }
  finally { operation.value = ''; }
}

async function command(action: PublishingCommand, now = false) {
  if (!canTransition.value || !selected.value || !canAct(action)) return;
  if (selected.value.newsroom && (action === 'request-edit' || action === 'return' && ['review', 'approved'].includes(selected.value.state)) && !editorialFeedback.value.trim()) { problem.value = t('Add feedback before requesting revisions or an edit.', 'أضف ملاحظات قبل طلب التعديلات أو الإذن بالتحرير.'); return; }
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
  const translatedSnapshot = JSON.stringify(translationDraft.value);
  try {
    const result = await publishingApi.command(current.id, action, current.revision, scheduledAt, current.newsroom ? { ...(editorialFeedback.value.trim() ? { feedback: editorialFeedback.value.trim() } : {}) } : undefined);
    if (destroyed) return;
    if (totalPosts.value !== null && Boolean(current.deletedAt) !== Boolean(result.deletedAt)) totalPosts.value = Math.max(0, totalPosts.value + (Boolean(result.deletedAt) === deletedView.value ? 1 : -1));
    const changed = action === 'translate' && editingSnapshot() !== snapshot;
    remember(result, changed, JSON.stringify(translationDraft.value) !== translatedSnapshot);
    notice.value = ['request-edit', 'approve-edit', 'request-owner-approval', 'owner-approve', 'publish'].includes(action)
      ? action === 'request-edit' ? t('Edit permission requested from the author.', 'تم إرسال طلب إذن التحرير إلى صاحب المسودة.')
        : action === 'approve-edit' ? t('Edit permission granted for this saved version.', 'تم منح إذن التحرير لهذه النسخة المحفوظة.')
          : action === 'request-owner-approval' ? t('Owner approval requested.', 'تم طلب موافقة المالك.')
            : t('Publication queued. Check delivery results below.', 'تمت جدولة النشر. تحقّق من نتائج الإرسال أدناه.')
      : changed ? 'Translation completed for the saved source. Your newer unsaved changes are still here; save again to translate them.'
      : action === 'translate' ? result.translation?.status === 'failed' ? 'Automatic translation failed. Your original text is kept; retry when the service is ready.'
        : current.state === 'scheduled' ? 'Website translation updated. Publication deliveries and removal times are kept.'
          : ['review', 'approved'].includes(current.state) ? 'Translation regenerated. This version returned to draft; review both languages before approval.' : 'Translation generated. Review both website language versions before publication.'
        : action === 'schedule' ? scheduledAt
          ? t(`Publication scheduled for ${date(result.scheduledAt || scheduledAt)} · ${timezone.value}. Check each channel’s delivery result below.`, `تمت جدولة النشر في ${date(result.scheduledAt || scheduledAt)} · ${timezone.value}. راجع نتيجة كل منصة أدناه.`)
          : t(`Publication queued. Publication time: ${date(result.scheduledAt)} · ${timezone.value}. Check each channel’s delivery result below.`, `أُضيف النشر إلى قائمة الانتظار. موعد النشر: ${date(result.scheduledAt)} · ${timezone.value}. راجع نتيجة كل منصة أدناه.`)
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
watch(() => JSON.stringify(translationDraft.value), () => { reviewed.value = false; notice.value = ''; }, { flush: 'sync' });
watch(() => draft.categoryId, () => { void loadReviewers(); });
watch(localTime, () => { reviewed.value = false; });
watch(policyRemoveAt, () => { notice.value = ''; });
function startClock() { currentTime.value = Date.now(); if (!clock) clock = window.setInterval(() => { currentTime.value = Date.now(); if (hasPendingResults.value && !document.hidden && !busy.value && !dirty.value) void refresh(true); }, 30000); }
function stopClock() { if (clock) window.clearInterval(clock); clock = undefined; }
function beforeUnload(event: BeforeUnloadEvent) { if (dirty.value) { event.preventDefault(); event.returnValue = ''; } }
onMounted(() => { localTime.value = defaultTime(); startClock(); window.addEventListener('beforeunload', beforeUnload); void refresh(); });
onActivated(() => { if (!active) { active = true; startClock(); void refresh(); } });
onDeactivated(() => { active = false; stopClock(); readVersion++; readController?.abort(); loading.value = false; loadingOlder.value = false; });
onBeforeUnmount(() => { destroyed = true; active = false; reviewerVersion++; reviewerController?.abort(); stopClock(); readVersion++; readController?.abort(); window.removeEventListener('beforeunload', beforeUnload); });
</script>

<template>
  <main
    :lang="locale"
    class="publishing-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <header class="publishing-heading">
      <div>
        <p class="publishing-eyebrow">
          {{ ui("RAYAN FM · EDITORIAL WORKSPACE") }}
        </p><h1>{{ t('Newsroom', 'غرفة الأخبار') }}</h1><p>{{ ui("Write once. Review each channel. Publish with a clear delivery record.") }}</p>
      </div>
      <div class="publishing-heading-actions">
        <button
          class="button button-secondary"
          :disabled="busy"
          @click="refresh()"
        >
          {{ ui("Reload saved list") }}
        </button><button
          v-if="capability('newsroom.posts.create')"
          class="button button-primary"
          :disabled="busy"
          @click="newDraft"
        >
          {{ ui("New draft") }}
        </button>
      </div>
    </header>

    <p
      v-if="problem"
      class="publishing-message publishing-error"
      role="alert"
    >
      {{ ui(problem) }}
    </p>
    <p
      v-if="notice"
      class="publishing-message publishing-notice"
      role="status"
    >
      {{ ui(notice) }}
    </p>
    <p
      v-if="loading"
      class="publishing-loading"
      role="status"
    >
      {{ ui("Loading the publishing workspace…") }}
    </p>
    <a
      v-if="signedOut"
      href="/api/admin/login"
      class="publishing-sign-in"
    >{{ ui("Sign in with Google") }}</a>

    <section
      class="publishing-channels"
      :aria-label="ui('Publishing channel status')"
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
        <div><h2>{{ ui(channelNames[channel]) }}</h2><p>{{ ui(channel === 'website' ? 'Station news and articles' : channel === 'facebook' ? 'Rayan FM Facebook Page' : '@rayanfm.90.2') }}</p></div>
        <span
          class="publishing-connection"
          :class="{ ready: status?.channels[channel]?.configured }"
        >{{ ui(!status ? 'Not checked' : status.channels[channel]?.configured ? 'Ready' : 'Setup required') }}</span>
        <p class="publishing-removal-readiness">
          {{ ui("Automatic removal:") }} {{ ui(!status ? 'Not checked' : status.expiry?.enabled && status.expiry.channels[channel]?.configured ? 'Available' : 'Setup required') }}
        </p>
      </article>
    </section>
    <p
      v-if="status && !status.enabled"
      class="publishing-setup"
      role="status"
    >
      {{ ui("Publishing is currently disabled. You can prepare and review drafts; scheduling stays locked until publishing is enabled.") }}
    </p>
    <p
      v-if="status && (!status.channels.facebook.configured || !status.channels.instagram.configured)"
      class="publishing-setup"
    >
      {{ ui("A social channel marked “Setup required” needs its publishing connection completed by the station owner. Analytics access alone does not enable posting.") }}
    </p>

    <div class="publishing-layout">
      <details
        ref="libraryDrawer"
        class="publishing-library-drawer"
      >
        <summary>
          <span>{{ t('Saved posts and calendar', 'الأخبار المحفوظة وتقويم النشر') }}</span>
          <span class="publishing-library-count">{{ posts.length }} {{ t('loaded posts', 'أخبار محمّلة') }}</span>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          ><path d="m6 9 6 6 6-6" /></svg>
        </summary>
        <aside
          class="publishing-sidebar"
          :aria-label="ui('Saved content')"
        >
          <section class="publishing-library">
            <div class="publishing-section-title">
              <h2>{{ ui("Content library") }}</h2><span>{{ totalPosts === null ? posts.length : `${posts.length} / ${totalPosts}` }}</span>
            </div>
            <div
              class="publishing-library-tabs"
              role="group"
              :aria-label="ui('Content library view')"
            >
              <button
                :aria-pressed="!deletedView"
                :disabled="busy"
                @click="changeLibrary(false)"
              >
                {{ ui("Active posts") }}
              </button>
              <button
                :aria-pressed="deletedView"
                :disabled="busy"
                @click="changeLibrary(true)"
              >
                {{ ui("Deleted") }}
              </button>
            </div>
            <p
              v-if="deletedView"
              class="publishing-help"
            >
              {{ ui("Deleted posts are recoverable. Restore one as cancelled before editing or publishing again.") }}
            </p>
            <label
              for="publishing-search"
              class="publishing-sr-only"
            >{{ ui("Search saved posts") }}</label><input
              id="publishing-search"
              v-model="search"
              type="search"
              :placeholder="ui('Search saved posts')"
            >
            <label
              for="publishing-filter"
              class="publishing-sr-only"
            >{{ ui("Filter by editorial state") }}</label><select
              id="publishing-filter"
              v-model="filter"
            >
              <option value="all">
                {{ ui("All states") }}
              </option><option
                v-for="(label, value) in stateNames"
                :key="value"
                :value="value"
              >
                {{ ui(label) }}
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
                  >{{ ui(publishingStateLabel(post, currentTime)) }}</span><strong dir="auto">{{ post.title }}</strong><small>{{ post.channels.map(channel => ui(channelNames[channel])).join(' · ') }}</small><time>{{ date(post.updatedAt) }}</time>
                </button>
                <button
                  v-if="post.deletedAt"
                  class="publishing-restore"
                  :disabled="busy || dirty || signedOut || conflict"
                  @click="restorePost(post)"
                >
                  {{ ui("Restore cancelled post") }}
                </button>
              </li>
            </ol>
            <p
              v-else
              class="publishing-empty"
            >
              {{ ui(posts.length ? 'No posts match this view.' : deletedView ? 'No deleted posts.' : 'Your saved drafts will appear here.') }}
            </p>
            <p class="publishing-help">
              {{ ui("Search and filters apply to the loaded posts.") }}
            </p>
            <button
              v-if="nextOffset !== null"
              type="button"
              class="button button-secondary publishing-load-older"
              :disabled="busy"
              @click="loadOlderPosts"
            >
              {{ ui(loadingOlder ? 'Loading older posts…' : 'Load older posts') }}
            </button>
          </section>
          <section
            class="publishing-calendar"
            aria-labelledby="publishing-calendar-title"
          >
            <h2 id="publishing-calendar-title">
              {{ ui("Publication calendar") }}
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
              {{ ui("No publications scheduled.") }}
            </p>
          </section>
        </aside>
      </details>

      <section
        ref="editorPanel"
        class="publishing-editor"
        aria-labelledby="publishing-editor-title"
      >
        <div class="publishing-editor-heading">
          <div>
            <p class="publishing-eyebrow">
              {{ selected ? `${t('REVISION', 'النسخة')} ${selected.revision}` : ui('NEW CONTENT') }}
            </p><h2
              id="publishing-editor-title"
              ref="editorHeading"
              tabindex="-1"
            >
              {{ ui(selected ? 'Edit and review post' : 'Create a draft') }}
            </h2>
          </div><div class="publishing-editor-toolbar">
            <span
              class="publishing-state"
              :class="`state-${selected?.state || 'draft'}`"
            >{{ ui(selected ? publishingStateLabel(selected, currentTime) : 'Draft') }}{{ ui(dirty ? ' · Unsaved' : '') }}</span>
            <button
              v-if="editable"
              type="button"
              class="button button-primary"
              :disabled="draftSaveDisabled"
              @click="save"
            >
              {{ ui(operation === 'save' ? 'Saving…' : 'Save draft') }}
            </button>
            <button
              v-if="!selected && editable || selected?.state === 'draft' && canAct('submit')"
              class="button button-secondary"
              :disabled="!canTransition || translationBlocksWorkflow"
              @click="command('submit')"
            >
              {{ ui("Submit for review") }}
            </button><button
              v-if="selected?.state === 'review' && canAct('approve')"
              class="button button-primary"
              :disabled="!canTransition || translationBlocksWorkflow || draft.removeAt != null && !removalReady"
              @click="command('approve')"
            >
              {{ ui("Approve saved version") }}
            </button>
          </div>
        </div>
        <section
          v-if="scheduledUnpublished"
          class="publishing-publication-status"
          :class="{ 'is-pending-approval': selected?.newsroom?.ownerApprovalPending }"
          aria-labelledby="publishing-publication-status-title"
        >
          <div role="status">
            <h3 id="publishing-publication-status-title">
              {{ selected?.newsroom?.ownerApprovalPending ? t('Awaiting owner approval', 'بانتظار موافقة المالك') : t('Approval complete', 'اكتملت الموافقة') }}
            </h3>
            <p v-if="Number.isFinite(publicationTime)">
              {{ ui('Scheduled for') }} <time :datetime="selected!.scheduledAt!">{{ date(selected?.scheduledAt) }}</time> · <bdi>{{ timezone }}</bdi>
            </p>
            <p>{{ publicationWaitingDescription }}</p>
          </div>
          <button
            type="button"
            class="button button-secondary"
            :disabled="busy"
            @click="refresh()"
          >
            {{ ui('Refresh results') }}
          </button>
        </section>
        <div
          v-if="editable && Object.keys(fieldErrors).length"
          class="publishing-validation-summary"
          role="alert"
        >
          <strong>{{ t('Draft not saved. Check these fields:', 'لم تُحفظ المسودة. تحقّق من هذه الحقول:') }}</strong>
          <ul>
            <li
              v-for="(error, field) in fieldErrors"
              :key="field"
            >
              {{ ui(error) }}
            </li>
          </ul>
        </div>
        <p
          v-if="!editable"
          class="publishing-readonly"
        >
          <template v-if="selected?.newsroom && selected.state === 'draft' && !canAct('update')">
            {{ t('The author must approve your edit of this saved draft. Request permission below before making changes.', 'يجب أن يوافق صاحب المسودة على تحرير هذه النسخة المحفوظة. اطلب الإذن أدناه قبل إجراء التعديلات.') }}
          </template>
          <template v-else-if="selected && ['review', 'approved'].includes(selected.state)">
            {{ ui("This saved version is") }} {{ ui(publishingStateLabel(selected).toLowerCase()) }}{{ ui(". Return it to draft before editing. Approval is cleared when editing resumes.") }}
          </template>
          <template v-else-if="selected?.state === 'scheduled' && !selected.deletedAt && !hasPublishedEvidence && !canReopen">
            {{ t('Content is locked while this publication is scheduled. Review its delivery results below.', 'المحتوى مقفل أثناء جدولة هذا النشر. راجع نتائج الإرسال أدناه.') }}
          </template>
          <template v-else>
            {{ ui(selected?.deletedAt ? 'This post is in Deleted. Restore it as cancelled to keep editing; nothing is republished automatically.' : canReopen ? hasPublishedEvidence ? 'Removal is confirmed for every previously published channel. Return this version to draft for editing and a new review, or move it to Deleted. Nothing is republished automatically.' : 'This cancelled version can return to draft for editing and a new review. Nothing is republished automatically.' : 'This version is read only. Review its delivery results below. Published content must be unpublished and its removal confirmed before editing or deletion.') }}
          </template>
        </p>
        <form
          class="publishing-form"
          @submit.prevent="save"
        >
          <p
            v-if="selected?.newsroom && editable && selected.newsroom.authorEmail.toLowerCase() !== verifiedSession?.email.toLowerCase()"
            class="newsroom-help newsroom-direct-edit-notice"
          >
            {{ t('Saving your edits returns this version to draft and notifies the author.', 'يعيد حفظ تعديلاتك هذه النسخة إلى المسودة ويرسل إشعاراً إلى الكاتب.') }}
          </p>
          <fieldset>
            <legend class="publishing-sr-only">
              {{ ui("Post content") }}
            </legend>
            <div class="publishing-compose-grid">
              <div class="publishing-compose-main">
                <section
                  class="publishing-content-card"
                  aria-labelledby="publishing-content-title"
                >
                  <div class="publishing-content-heading">
                    <h3 id="publishing-content-title">
                      {{ t('Content', 'المحتوى') }}
                    </h3>
                    <span>{{ t('Arabic or English', 'العربية أو الإنجليزية') }}</span>
                  </div>
                  <details
                    class="publishing-language"
                    :open="translationBlocksWorkflow || translationWorking"
                  >
                    <summary>
                      <span>
                        <strong id="publishing-language-title">{{ ui("Article languages") }}</strong>
                        <span
                          class="publishing-language-detected"
                          aria-live="polite"
                        >{{ ui("Detected writing language:") }} <b>{{ ui(detectedLanguage ? languageNames[detectedLanguage] : 'Not detected yet') }}</b></span>
                      </span>
                      <span
                        class="publishing-language-badges"
                        aria-hidden="true"
                      ><b :class="{ active: detectedLanguage === 'en' }">EN</b><b :class="{ active: detectedLanguage === 'ar' }">AR</b></span>
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        aria-hidden="true"
                      ><path d="m6 9 6 6 6-6" /></svg>
                    </summary>
                    <p class="publishing-help">
                      {{ ui(!status?.translation ? 'Not checked' : translationReady ? 'Automatic translation ready' : 'Translation setup required') }}
                    </p>
                    <p class="publishing-help">
                      {{ detectedLanguage ? t(`Save keeps your ${languageNames[detectedLanguage]} original and automatically prepares the ${languageNames[detectedLanguage === 'ar' ? 'en' : 'ar']} website version. Review both languages before publication.`, 'يحفظ النظام النص الأصلي ويُعدّ النسخة الأخرى للموقع تلقائياً. راجع اللغتين قبل النشر.') : ui('Write in Arabic or English to detect the source language and prepare its other website version.') }} {{ ui("Social captions stay as written.") }}
                    </p>
                    <p
                      v-if="translationWorking"
                      class="publishing-translation-progress"
                      role="status"
                    >
                      <template v-if="operation === 'save' && translationDirty">
                        {{ t('Saving your translation…', 'جارٍ حفظ الترجمة…') }}
                      </template>
                      <template v-else>
                        {{ ui(operation === 'save' ? 'Saving your original and preparing its translation…' : 'Preparing the other website language…') }} {{ ui("This can take up to three minutes.") }}
                      </template>
                    </p>
                    <p
                      v-else-if="selected?.translation?.status === 'failed'"
                      class="publishing-field-error"
                    >
                      {{ ui("Automatic translation failed. Your original is saved. Retry when the translation service is ready.") }}
                    </p>
                    <p
                      v-else-if="selected?.translation?.status === 'current'"
                      class="publishing-help"
                    >
                      {{ sourceTextMatches ? t('The translated version is ready. Use the language buttons below to review and edit either version.', 'النسخة المترجمة جاهزة. استخدم زري اللغة أدناه لمراجعة أي من النسختين وتعديلها.') : ui('The source text has unsaved changes. Save to generate a translation for this version.') }}
                    </p>
                    <p
                      v-if="status?.translation && !translationReady"
                      class="publishing-help"
                    >
                      {{ ui("Translation setup is required from the station administrator. You can still save your original text.") }}
                    </p>
                    <button
                      v-if="selected && !selected.deletedAt && selected.translation?.status !== 'current'"
                      type="button"
                      class="button button-secondary publishing-translate-button"
                      :disabled="!canTranslate"
                      @click="command('translate')"
                    >
                      {{ ui(selected.translation?.status === 'failed' ? 'Retry translation' : 'Generate translation') }}
                    </button>
                    <p
                      v-if="selected && ['review', 'approved'].includes(selected.state) && selected.translation?.status !== 'current'"
                      class="publishing-help"
                    >
                      {{ ui("Regenerating the translation returns this version to draft and clears its approval.") }}
                    </p>
                    <p
                      v-if="translationBlocksWorkflow"
                      class="publishing-help"
                    >
                      {{ ui("A current Arabic and English version is needed before review, approval and publication.") }}
                    </p>
                  </details>
                  <div
                    v-if="translationDraft"
                    class="publishing-edit-languages"
                    role="group"
                    :aria-label="t('Edit article language', 'لغة تحرير الخبر')"
                  >
                    <button
                      id="publishing-edit-original"
                      type="button"
                      :aria-pressed="!showTranslationEditor"
                      :disabled="busy || linkDirty"
                      @click="translationEditorOpen = false; previewLanguage = detectedLanguage"
                    >
                      {{ ui(languageNames[selected?.sourceLanguage || detectedLanguage || 'ar']) }} · {{ t('Original', 'الأصل') }}
                    </button>
                    <button
                      id="publishing-edit-translation"
                      type="button"
                      :aria-pressed="showTranslationEditor"
                      :disabled="busy || linkDirty"
                      @click="translationEditorOpen = true; previewLanguage = translationDraft.language"
                    >
                      {{ ui(languageNames[translationDraft.language]) }} · {{ t('Translation', 'الترجمة') }}
                    </button>
                    <button
                      v-if="translationDirty"
                      type="button"
                      :disabled="busy"
                      @click="discardTranslation"
                    >
                      {{ t('Discard translation edits', 'تجاهل تعديلات الترجمة') }}
                    </button>
                    <span
                      v-if="!sourceTextMatches"
                      class="publishing-help"
                    >{{ t('Save your original changes to refresh the translation before editing it.', 'احفظ تعديلات النص الأصلي لتحديث الترجمة قبل تعديلها.') }}</span>
                  </div>
                  <ArticleTranslationEditor
                    v-if="showTranslationEditor && translationDraft"
                    v-model="translationDraft"
                    :disabled="editorDisabled || !sourceTextMatches"
                    :locale="locale"
                    :errors="fieldErrors"
                  />
                  <fieldset
                    v-show="!showTranslationEditor"
                    class="publishing-content-fields"
                    :disabled="editorDisabled"
                  >
                    <legend class="publishing-sr-only">
                      {{ ui("Post content") }}
                    </legend>
                    <div class="publishing-field">
                      <label for="publishing-title">{{ ui("Title") }} <span>{{ draft.title.length }} / 180</span></label><input
                        id="publishing-title"
                        v-model="draft.title"
                        :placeholder="t('Enter the article title', 'أدخل عنوان الخبر')"
                        dir="auto"
                        maxlength="180"
                        :aria-invalid="Boolean(fieldErrors.title)"
                        :aria-describedby="fieldErrors.title ? 'publishing-title-error' : undefined"
                      ><p
                        v-if="fieldErrors.title"
                        id="publishing-title-error"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.title) }}
                      </p>
                    </div>
                    <div class="publishing-field">
                      <label for="publishing-summary">{{ ui("Summary") }} <span>{{ draft.summary.length }} / 320</span></label><textarea
                        id="publishing-summary"
                        v-model="draft.summary"
                        :placeholder="t('A brief summary of the article', 'ملخص قصير للخبر')"
                        dir="auto"
                        maxlength="320"
                        rows="2"
                      /><p
                        v-if="fieldErrors.summary"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.summary) }}
                      </p>
                    </div>
                    <div class="publishing-field">
                      <label :for="articleMode === 'visual' ? 'publishing-visual-body' : 'publishing-body'">{{ ui("Article text") }} <span>{{ draft.body.length.toLocaleString('en') }} / 20,000</span></label>
                      <div
                        class="publishing-editor-modes"
                        role="group"
                        :aria-label="t('Article editor mode', 'طريقة تحرير الخبر')"
                      >
                        <button
                          id="publishing-mode-visual"
                          type="button"
                          :aria-pressed="articleMode === 'visual'"
                          :disabled="busy || linkEditorOpen"
                          @click="setArticleMode('visual')"
                        >
                          {{ t('Visual editor', 'المحرّر المرئي') }}
                        </button>
                        <button
                          id="publishing-mode-source"
                          type="button"
                          :aria-pressed="articleMode === 'source'"
                          :disabled="busy || linkEditorOpen"
                          @click="setArticleMode('source')"
                        >
                          {{ t('Markdown source', 'نص Markdown') }}
                        </button>
                      </div>
                      <div
                        class="publishing-markdown-toolbar"
                        role="toolbar"
                        :aria-label="articleMode === 'visual' ? t('Article text formatting', 'تنسيق نص الخبر') : ui('Article Markdown formatting')"
                      >
                        <button
                          v-for="tool in markdownTools"
                          :key="tool[0]"
                          type="button"
                          :title="ui(tool[1])"
                          :aria-label="ui(tool[1])"
                          :aria-pressed="Boolean(activeFormats[tool[0]])"
                          :class="{ 'publishing-tool-group': tool[0] === 'heading' || tool[0] === 'bullets' }"
                          :disabled="editorDisabled || linkEditorOpen"
                          @mousedown.prevent
                          @click="formatMarkdown(tool[0])"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          ><path
                            v-for="path in markdownIcons[tool[0]]"
                            :key="path"
                            :d="path"
                          /></svg>
                          <span class="publishing-sr-only">{{ ui(tool[1]) }}</span>
                        </button>
                        <button
                          type="button"
                          class="publishing-add-link"
                          :title="ui('Add link')"
                          :aria-label="ui('Add link')"
                          :disabled="editorDisabled"
                          :aria-expanded="linkEditorOpen && insertionKind === 'link'"
                          aria-controls="publishing-link-editor"
                          @mousedown.prevent
                          @click="addLink()"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          ><path d="m10 13 4-4M8 15H6a4 4 0 0 1 0-8h4m4 0h4a4 4 0 0 1 0 8h-4" /></svg>
                          <span class="publishing-sr-only">{{ ui('Add link') }}</span>
                        </button>
                        <button
                          type="button"
                          :title="ui('Quote')"
                          :aria-label="ui('Quote')"
                          :aria-pressed="Boolean(activeFormats.quote)"
                          :disabled="editorDisabled || linkEditorOpen"
                          @mousedown.prevent
                          @click="formatMarkdown('quote')"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          ><path d="M10 5H4v7h4c0 4-2 5-4 6M20 5h-6v7h4c0 4-2 5-4 6" /></svg>
                          <span class="publishing-sr-only">{{ ui('Quote') }}</span>
                        </button>
                        <button
                          type="button"
                          class="publishing-tool-group"
                          :title="t('Add image', 'إضافة صورة')"
                          :aria-label="t('Add image', 'إضافة صورة')"
                          :aria-expanded="linkEditorOpen && insertionKind === 'image'"
                          aria-controls="publishing-link-editor"
                          :disabled="editorDisabled || linkEditorOpen"
                          @mousedown.prevent
                          @click="addLink('image')"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          ><rect
                            x="3"
                            y="3"
                            width="18"
                            height="18"
                            rx="2"
                          /><circle
                            cx="8.5"
                            cy="8.5"
                            r="1.5"
                          /><path d="m21 15-5-5L5 21" /></svg>
                          <span class="publishing-sr-only">{{ t('Add image', 'إضافة صورة') }}</span>
                        </button>
                        <button
                          type="button"
                          :title="t('Add video', 'إضافة فيديو')"
                          :aria-label="t('Add video', 'إضافة فيديو')"
                          :aria-expanded="linkEditorOpen && insertionKind === 'video'"
                          aria-controls="publishing-link-editor"
                          :disabled="editorDisabled || linkEditorOpen"
                          @mousedown.prevent
                          @click="addLink('video')"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          ><rect
                            x="3"
                            y="6"
                            width="12"
                            height="12"
                            rx="2"
                          /><path d="m15 10 6-4v12l-6-4z" /></svg>
                          <span class="publishing-sr-only">{{ t('Add video', 'إضافة فيديو') }}</span>
                        </button>
                        <button
                          v-if="articleMode === 'visual'"
                          type="button"
                          class="publishing-tool-group"
                          :title="t('Undo', 'تراجع')"
                          :aria-label="t('Undo', 'تراجع')"
                          :disabled="editorDisabled || linkEditorOpen || !visualState.canUndo"
                          @mousedown.prevent
                          @click="articleVisualEditor?.undo()"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          ><path d="M4 9h9a6 6 0 0 1 6 6M4 9l4-4M4 9l4 4" /></svg>
                          <span class="publishing-sr-only">{{ t('Undo', 'تراجع') }}</span>
                        </button>
                        <button
                          v-if="articleMode === 'visual'"
                          type="button"
                          :title="t('Redo', 'إعادة')"
                          :aria-label="t('Redo', 'إعادة')"
                          :disabled="editorDisabled || linkEditorOpen || !visualState.canRedo"
                          @mousedown.prevent
                          @click="articleVisualEditor?.redo()"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.7"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          ><path d="M20 9h-9a6 6 0 0 0-6 6M20 9l-4-4M20 9l-4 4" /></svg>
                          <span class="publishing-sr-only">{{ t('Redo', 'إعادة') }}</span>
                        </button>
                      </div>
                      <div
                        v-if="linkEditorOpen"
                        id="publishing-link-editor"
                        class="publishing-link-editor"
                        role="group"
                        :aria-label="insertionKind === 'image' ? t('Add an article image', 'إضافة صورة للخبر') : insertionKind === 'video' ? t('Add an article video', 'إضافة فيديو للخبر') : ui('Add an article link')"
                        @keydown.esc.prevent.stop="cancelLink"
                      >
                        <h4 class="publishing-insertion-title">
                          {{ insertionKind === 'video' ? t('Add video', 'إضافة فيديو') : insertionKind === 'image' ? t('Add image', 'إضافة صورة') : ui('Add link') }}
                        </h4>
                        <p class="publishing-help">
                          {{ insertionKind === 'link' ? ui('Select article text before opening Add link, or insert a link at the current cursor. Leave its label blank to show the full URL.') : insertionKind === 'image' ? t('Upload an image or paste its HTTPS URL. It will be inserted at your selected position in the article.', 'ارفع صورة أو الصق رابط HTTPS الخاص بها. ستُدرج في الموضع الذي حدّدته في الخبر.') : t('Paste a YouTube, Vimeo or direct HTTPS video URL to embed it in the article.', 'الصق رابط YouTube أو Vimeo أو رابط فيديو HTTPS مباشراً لتضمينه في الخبر.') }}
                        </p>
                        <div
                          v-if="insertionKind === 'image'"
                          class="publishing-field publishing-inline-upload"
                        >
                          <label for="publishing-inline-upload">{{ t('Upload an image', 'رفع صورة') }}</label>
                          <input
                            id="publishing-inline-upload"
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            :disabled="editorDisabled"
                            @change="uploadInlineImage"
                          >
                          <p
                            v-if="operation === 'upload-inline'"
                            class="publishing-help"
                            role="status"
                          >
                            {{ t('Preparing and uploading image…', 'جارٍ تجهيز الصورة ورفعها…') }}
                          </p>
                        </div>
                        <div class="publishing-field-row">
                          <div class="publishing-field">
                            <label for="publishing-link-label">{{ insertionKind === 'image' ? t('Image description', 'وصف الصورة') : insertionKind === 'video' ? t('Video title', 'عنوان الفيديو') : ui('Link label') }} <span>{{ ui("Optional") }}</span></label><input
                              id="publishing-link-label"
                              ref="linkLabelInput"
                              v-model="linkLabel"
                              dir="auto"
                              :placeholder="insertionKind === 'image' ? t('Describe the image for readers', 'صِف الصورة للقرّاء') : insertionKind === 'video' ? t('A short title for the video', 'عنوان قصير للفيديو') : ui('Read the full announcement')"
                              @keydown.enter.prevent="insertLink"
                            >
                          </div>
                          <div class="publishing-field">
                            <label for="publishing-link-url">{{ insertionKind === 'image' ? t('Image URL', 'رابط الصورة') : insertionKind === 'video' ? t('Video URL', 'رابط الفيديو') : ui('Link URL') }}</label><input
                              id="publishing-link-url"
                              ref="linkUrlInput"
                              v-model="linkUrl"
                              type="url"
                              dir="ltr"
                              :placeholder="insertionKind === 'image' ? 'https://admin.rayanfm.net/media/photo.jpg' : insertionKind === 'video' ? 'https://www.youtube.com/watch?v=…' : 'https://example.com/announcement'"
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
                          {{ ui(linkError) }}
                        </p>
                        <!-- eslint-disable vue/no-v-html -- The shared renderer validates every media source and escapes the label. -->
                        <div
                          v-if="insertionPreview"
                          class="publishing-insertion-preview publishing-markdown"
                          :aria-label="t('Media preview', 'معاينة الوسائط')"
                          v-html="insertionPreview"
                        />
                        <!-- eslint-enable vue/no-v-html -->
                        <p class="publishing-help">
                          {{ t('Insert or cancel to continue formatting the article.', 'أدرج الوسائط أو ألغِ العملية لمتابعة تنسيق الخبر.') }}
                        </p>
                        <div class="publishing-link-actions">
                          <button
                            type="button"
                            class="button button-secondary"
                            :disabled="editorDisabled"
                            @click="insertLink"
                          >
                            {{ insertionKind === 'image' ? t('Insert image', 'إدراج الصورة') : insertionKind === 'video' ? t('Insert video', 'إدراج الفيديو') : ui('Insert link') }}
                          </button>
                          <button
                            type="button"
                            class="button button-secondary"
                            :disabled="busy"
                            @click="cancelLink"
                          >
                            {{ insertionKind === 'link' ? ui('Cancel link') : t('Cancel', 'إلغاء') }}
                          </button>
                        </div>
                      </div>
                      <ArticleVisualEditor
                        v-show="articleMode === 'visual'"
                        id="publishing-visual-body"
                        :key="selected?.id || 'new-draft'"
                        ref="articleVisualEditor"
                        v-model="draft.body"
                        :disabled="editorDisabled || articleMode !== 'visual'"
                        :locale="locale"
                        :placeholder="t('Write your article here…', 'اكتب خبرك هنا…')"
                        :invalid="Boolean(fieldErrors.body)"
                        described-by="publishing-body-help"
                        @state-change="visualState = $event"
                        @request-link="addLink()"
                        @format-error="setArticleError"
                      />
                      <textarea
                        v-show="articleMode === 'source'"
                        id="publishing-body"
                        ref="bodyEditor"
                        v-model="draft.body"
                        :placeholder="t('Write your article here…', 'اكتب خبرك هنا…')"
                        dir="auto"
                        maxlength="20000"
                        rows="10"
                        :aria-invalid="Boolean(fieldErrors.body)"
                        aria-describedby="publishing-body-help"
                        @paste="checkPastedMarkdown"
                        @keydown="markdownShortcut"
                        @select="captureArticleSelection"
                        @keyup="captureArticleSelection"
                        @mouseup="captureArticleSelection"
                        @input="captureArticleSelection"
                        @focus="captureArticleSelection"
                      /><p
                        v-if="fieldErrors.body"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.body) }}
                      </p><p
                        id="publishing-body-help"
                        class="publishing-help"
                      >
                        {{ articleMode === 'visual' ? t('Select text to format it. Use the image and video buttons to add media directly to the article.', 'حدّد النص لتنسيقه. استخدم زري الصور والفيديو لإضافة الوسائط داخل الخبر مباشرةً.') : ui('Paste Markdown or plain text. The website preview updates as you type. Use ## for section headings; the Title field supplies the main page heading. Full http:// and https:// URLs are clickable.') }}
                      </p>
                      <div class="publishing-markdown-actions">
                        <button
                          type="button"
                          class="publishing-text-button"
                          @click="previewArticle"
                        >
                          {{ ui("Preview article") }}
                        </button>
                        <button
                          v-show="articleMode === 'source'"
                          type="button"
                          class="publishing-text-button"
                          @click="markdownChecked = true"
                        >
                          {{ ui("Check formatting") }}
                        </button>
                        <details
                          v-show="articleMode === 'source'"
                          class="publishing-markdown-guide"
                        >
                          <summary>{{ ui("Markdown guide") }}</summary>
                          <ul>
                            <li><code>## Heading</code> {{ ui("and") }} <code>### Subheading</code></li>
                            <li><code>**Bold**</code>, <code>*italic*</code> {{ ui("and") }} <code>~~strikethrough~~</code></li>
                            <li><code>- List item</code> {{ ui("or") }} <code>1. Numbered item</code></li>
                            <li><code>&gt; Quote</code>, <code>`code`</code>{{ ui(", and") }} <code>---</code> {{ ui("for a divider") }}</li>
                            <li><code>[Link label](https://example.com)</code> {{ ui("or use Add link") }}</li>
                          </ul>
                          <p>{{ t('Separate paragraphs with a blank line. Use Add image or Add video to insert media into the article. Formatting checks keep your original text.', 'افصل الفقرات بسطر فارغ. استخدم إضافة صورة أو إضافة فيديو لإدراج الوسائط في الخبر. تحافظ ملاحظات التنسيق على نصك الأصلي.') }}</p>
                        </details>
                      </div>
                      <div
                        v-if="articleMode === 'source' && markdownChecked && draft.body.trim()"
                        id="publishing-markdown-check"
                        class="publishing-markdown-check"
                        :class="{ 'has-issues': markdownIssues.length }"
                        role="status"
                      >
                        <template v-if="markdownIssues.length">
                          <strong>{{ ui("Review these formatting suggestions:") }}</strong>
                          <ul>
                            <li
                              v-for="(issue, index) in markdownIssues"
                              :key="index"
                            >
                              {{ ui("Line") }} {{ issue.line }}: {{ issue.message }}
                            </li>
                          </ul>
                        </template>
                        <span v-else>{{ ui("Markdown check passed. Review the website preview before publishing.") }}</span>
                      </div>
                    </div>
                  </fieldset>
                </section>
                <section
                  v-if="draft.channels.includes('facebook') || draft.channels.includes('instagram')"
                  class="publishing-content-card publishing-social-card"
                  aria-labelledby="publishing-social-title"
                >
                  <h3 id="publishing-social-title">
                    {{ t('Social captions', 'نصوص المنصات الاجتماعية') }}
                  </h3>
                  <fieldset
                    class="publishing-content-fields"
                    :disabled="editorDisabled"
                  >
                    <legend class="publishing-sr-only">
                      {{ t('Social captions', 'نصوص المنصات الاجتماعية') }}
                    </legend>
                    <div
                      v-if="draft.channels.includes('facebook')"
                      class="publishing-field"
                    >
                      <label for="publishing-facebook">{{ ui("Facebook caption") }} <span>{{ socialLengths.facebook }} / 5,000</span></label><textarea
                        id="publishing-facebook"
                        v-model="draft.facebookCaption"
                        dir="auto"
                        maxlength="5000"
                        rows="4"
                      /><p class="publishing-help">
                        {{ ui("Leave blank to use the title followed by the summary, or article text when there is no summary. The count includes the complete preview and any link destinations.") }}
                      </p><p
                        v-if="fieldErrors.facebookCaption"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.facebookCaption) }}
                      </p>
                    </div>
                    <div
                      v-if="draft.channels.includes('instagram')"
                      class="publishing-field"
                    >
                      <label for="publishing-instagram">{{ ui("Instagram caption") }} <span>{{ socialLengths.instagram }} / 2,200</span></label><textarea
                        id="publishing-instagram"
                        v-model="draft.instagramCaption"
                        dir="auto"
                        maxlength="2200"
                        rows="4"
                      /><p class="publishing-help">
                        {{ ui("Leave blank to use the title followed by the summary, or article text when there is no summary. The count includes the complete preview and any link destinations. Caption links are plain text.") }}
                      </p><p
                        v-if="fieldErrors.instagramCaption"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.instagramCaption) }}
                      </p>
                    </div>
                  </fieldset>
                </section>
              </div>
              <fieldset
                class="publishing-compose-settings"
                :disabled="editorDisabled"
                :aria-label="t('Post settings', 'إعدادات الخبر')"
              >
                <legend class="publishing-sr-only">
                  {{ t('Post settings', 'إعدادات الخبر') }}
                </legend>
                <section
                  class="publishing-settings-card"
                  aria-labelledby="publishing-details-title"
                >
                  <h3 id="publishing-details-title">
                    {{ t('Post details', 'تفاصيل الخبر') }}
                  </h3>
                  <div class="publishing-field-row">
                    <div class="publishing-field">
                      <label for="publishing-slug">{{ ui("Website slug") }}</label><input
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
                        {{ ui("Lowercase English letters, numbers and hyphens.") }}
                      </p><p
                        v-if="fieldErrors.slug"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.slug) }}
                      </p>
                      <p
                        class="publishing-slug-preview"
                        dir="ltr"
                      >
                        /news/{{ draft.slug || 'your-post-slug' }}/
                      </p>
                    </div><div class="publishing-field">
                      <label for="publishing-author">{{ showTranslationEditor ? t('Original author', 'كاتب النص الأصلي') : ui("Author") }} <span>{{ ui("Optional") }}</span></label><input
                        id="publishing-author"
                        v-model="draft.author"
                        :disabled="showTranslationEditor"
                        dir="auto"
                        maxlength="120"
                      ><p
                        v-if="fieldErrors.author"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.author) }}
                      </p>
                    </div>
                  </div>
                </section>
                <section class="publishing-settings-card publishing-image-card">
                  <h3>{{ t('Featured image', 'الصورة الرئيسية') }}</h3>
                  <div
                    class="publishing-image-dropzone"
                    :class="{ 'is-dragging': imageDragging, 'is-disabled': editorDisabled }"
                    @dragover.prevent="imageDragging = !editorDisabled"
                    @dragleave.prevent="imageDragging = false"
                    @drop.prevent="dropImage"
                  >
                    <img
                      v-if="imageValid"
                      :src="draft.imageUrl"
                      :alt="draft.title || t('Featured image', 'الصورة الرئيسية')"
                      class="publishing-image-thumbnail"
                    >
                    <svg
                      v-else
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      aria-hidden="true"
                    ><rect
                      x="3"
                      y="3"
                      width="18"
                      height="18"
                      rx="3"
                    /><circle
                      cx="8.5"
                      cy="8.5"
                      r="1.5"
                    /><path d="m21 15-5-5L5 21" /></svg>
                    <label for="publishing-upload">{{ operation === 'upload' ? t('Preparing and uploading…', 'جارٍ تجهيز الصورة ورفعها…') : imageValid ? t('Replace featured image', 'استبدال الصورة الرئيسية') : t('Click or drag an image to upload', 'انقر أو اسحب صورة لرفعها') }}</label>
                    <span>{{ t('JPG, PNG or WebP · at least 320 px wide', 'JPG أو PNG أو WebP · بعرض 320 بكسل على الأقل') }}</span>
                    <input
                      id="publishing-upload"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      :disabled="editorDisabled"
                      @change="uploadImage"
                    >
                  </div>
                  <details
                    class="publishing-image-library"
                    :open="Boolean(fieldErrors.imageUrl)"
                  >
                    <summary>{{ t('Use an existing image URL', 'استخدام رابط صورة موجودة') }}</summary>
                    <div class="publishing-field">
                      <label for="publishing-image">{{ ui("Public image URL") }} <span>{{ ui("Optional except Instagram") }}</span></label><input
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
                        {{ ui("Upload an image above or use an existing public image from the station’s /media/ library. Instagram requires JPEG; PNG and WebP can be used on the website or Facebook.") }}
                      </p><p
                        v-if="fieldErrors.imageUrl"
                        class="publishing-field-error"
                      >
                        {{ ui(fieldErrors.imageUrl) }}
                      </p>
                      <p class="publishing-help">
                        {{ ui("Your image is prepared as a JPEG for all three channels. Choose a portrait, square or landscape image with a width of at least 320 pixels.") }}
                      </p>
                    </div>
                  </details>
                </section>
                <section
                  v-if="newsroomEnabled"
                  class="newsroom-workflow-fields publishing-settings-card"
                  :aria-label="t('Editorial assignment', 'التكليف التحريري')"
                >
                  <h3>{{ t('Editorial assignment', 'التكليف التحريري') }}</h3>
                  <div class="publishing-field-row">
                    <div class="publishing-field">
                      <label for="newsroom-post-category">{{ t('Category', 'القسم') }}</label><select
                        id="newsroom-post-category"
                        v-model="draft.categoryId"
                      >
                        <option
                          v-if="draft.categoryId && !draftCategories.some(value => value.id === draft.categoryId)"
                          :value="draft.categoryId"
                          disabled
                        >
                          {{ draft.categoryId }} · {{ t('Historical category', 'قسم سابق') }}
                        </option>
                        <option
                          v-for="category in draftCategories"
                          :key="category.id"
                          :value="category.id"
                        >
                          {{ locale === 'ar' ? category.nameAr : category.nameEn }}
                        </option>
                      </select>
                    </div>
                    <div class="publishing-field">
                      <label for="newsroom-post-reviewer">{{ t('Assigned reviewer', 'المراجع المسؤول') }}</label><select
                        id="newsroom-post-reviewer"
                        v-model="reviewerSelection"
                      >
                        <option :value="null">
                          {{ t('Platform owner', 'مالك المنصة') }}
                        </option><option
                          v-for="reviewer in staffReviewers"
                          :key="reviewer.email"
                          :value="reviewer.email"
                          :title="reviewer.email"
                        >
                          {{ reviewerLabel(reviewer) }}
                        </option>
                      </select>
                    </div>
                  </div>
                  <label class="newsroom-check"><input
                    v-model="ownerApprovalChoice"
                    type="checkbox"
                    :disabled="categoryRequiresOwnerApproval"
                  >{{ t('Request owner approval before publication', 'طلب موافقة المالك قبل النشر') }}</label><p
                    v-if="categoryRequiresOwnerApproval"
                    class="newsroom-help"
                  >
                    {{ t('This category always requires owner approval.', 'موافقة المالك مطلوبة دائماً لهذا القسم.') }} {{ t('You can save a draft before requesting approval.', 'يمكنك حفظ مسودة قبل طلب الموافقة.') }}
                  </p>
                  <p
                    v-else-if="categoryPolicy?.id === 'breaking-news' && categoryPolicy.ownerApproval && canPublishBreakingNewsDirectly"
                    class="newsroom-help"
                  >
                    {{ t('You can publish Breaking News without owner approval. Select this option to request owner review for this article. Saving a draft does not publish it.', 'يمكنك نشر الأخبار العاجلة دون موافقة المالك. فعّل هذا الخيار لطلب مراجعته لهذا الخبر. حفظ المسودة لا ينشر الخبر.') }}
                  </p>
                </section>
                <section
                  class="publishing-settings-card"
                  aria-labelledby="publishing-settings-title"
                >
                  <h3 id="publishing-settings-title">
                    {{ t('Publishing', 'النشر') }}
                  </h3>
                  <fieldset class="publishing-destinations">
                    <legend>{{ ui("Publish to") }}</legend><label
                      v-for="channel in PUBLISHING_CHANNELS"
                      :key="channel"
                    ><input
                      v-model="draft.channels"
                      type="checkbox"
                      :value="channel"
                    ><span>{{ ui(channelNames[channel]) }}</span><small v-if="status && !status.channels[channel]?.configured">{{ ui("Setup required") }}</small></label><p
                      v-if="fieldErrors.channels"
                      class="publishing-field-error"
                    >
                      {{ ui(fieldErrors.channels) }}
                    </p>
                  </fieldset>
                  <div class="publishing-removal-editor">
                    <label class="publishing-removal-toggle"><input
                      id="publishing-removal-enabled"
                      v-model="removalEnabled"
                      type="checkbox"
                    ><span>{{ ui("Automatic removal") }}</span></label>
                    <div
                      v-if="removalEnabled"
                      class="publishing-field"
                    >
                      <label for="publishing-remove-at">{{ ui("Remove on (") }}{{ timezone }})</label><input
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
                      {{ ui(removalEnabled ? 'Choose a fixed date and time within 365 days, after publication. It is saved as an exact UTC time. Each channel has its own removal result.' : 'Never expires. This post stays published until you choose a removal date.') }}
                    </p>
                    <p
                      v-if="fieldErrors.removeAt"
                      class="publishing-field-error"
                    >
                      {{ ui(fieldErrors.removeAt) }}
                    </p>
                    <p
                      v-if="removalEnabled && !removalReady"
                      class="publishing-field-error"
                    >
                      {{ ui(removalSetupMessage) }} {{ ui("You can still save this draft.") }}
                    </p>
                  </div>
                </section>
              </fieldset>
            </div>
          </fieldset>
          <div class="publishing-editor-actions">
            <button
              v-if="editable"
              type="submit"
              class="button button-primary"
              :disabled="draftSaveDisabled"
            >
              {{ ui(operation === 'save' ? 'Saving…' : 'Save draft') }}
            </button><button
              v-if="dirty"
              type="button"
              class="button button-secondary"
              :disabled="busy"
              @click="discard"
            >
              {{ ui("Discard unsaved changes") }}
            </button><span class="publishing-help">{{ ui(dirty ? 'Save your changes before review.' : 'Only saved versions can move through review.') }}</span>
          </div>
        </form>
        <section
          v-if="selected?.newsroom"
          class="newsroom-editorial-trail"
          :aria-label="t('Review and approvals', 'المراجعة والموافقات')"
        >
          <h3>{{ t('Review and approvals', 'المراجعة والموافقات') }}</h3>
          <p class="newsroom-help">
            <strong>{{ t('Author:', 'صاحب المسودة:') }}</strong> <bdi>{{ selected.newsroom.authorEmail }}</bdi><br><strong>{{ t('Reviewer:', 'المراجع:') }}</strong> <bdi>{{ selected.newsroom.reviewerEmail || t('Platform owner', 'مالك المنصة') }}</bdi>
          </p>
          <p
            v-if="selected.newsroom.ownerApprovalPending"
            class="newsroom-notice"
            role="status"
          >
            {{ t('Awaiting owner approval. Direct publishing is locked.', 'بانتظار موافقة المالك. النشر المباشر مقفل.') }}
          </p>
          <p
            v-else-if="selected.newsroom.effectiveOwnerApproval"
            class="newsroom-help"
          >
            {{ t('Owner approval is required for this category or article.', 'موافقة المالك مطلوبة لهذا القسم أو الخبر.') }}
          </p>
          <p
            v-if="selected.newsroom.lastFeedback"
            class="newsroom-review-feedback"
          >
            <strong>{{ t('Latest feedback', 'آخر الملاحظات') }}</strong><span>{{ selected.newsroom.lastFeedback }}</span>
          </p>
          <p
            v-if="selected.newsroom.editRequestedBy"
            class="newsroom-notice"
          >
            {{ t('Edit permission requested by:', 'طلب إذن التحرير من:') }} <bdi>{{ selected.newsroom.editRequestedBy }}</bdi>. {{ t('Approval allows this person to edit the current saved version once. Authorized direct edits notify the author.', 'تتيح الموافقة لهذا الشخص تحرير النسخة الحالية مرة واحدة. تُرسِل التعديلات المباشرة المخوّلة إشعاراً إلى الكاتب.') }}
          </p>
          <div
            v-if="['return', 'request-edit'].some(action => canAct(action))"
            class="newsroom-workflow-fields"
          >
            <label for="newsroom-review-feedback">{{ t('Feedback for the author', 'ملاحظات لصاحب المسودة') }}</label><textarea
              id="newsroom-review-feedback"
              v-model="editorialFeedback"
              rows="3"
              maxlength="2000"
              aria-describedby="newsroom-feedback-count"
              :disabled="busy"
              :placeholder="t('Explain the requested changes or why you need permission to edit.', 'وضّح التعديلات المطلوبة أو سبب طلب إذن التحرير.')"
            />
            <p
              id="newsroom-feedback-count"
              class="newsroom-help"
            >
              {{ editorialFeedback.length }} / 2,000 {{ t('characters', 'حرف') }}
            </p>
          </div>
          <div class="newsroom-actions">
            <button
              v-if="canAct('request-edit')"
              class="button button-secondary"
              :disabled="!canTransition || !editorialFeedback.trim()"
              @click="command('request-edit')"
            >
              {{ t('Request author’s edit approval', 'طلب موافقة صاحب المسودة للتحرير') }}
            </button>
            <button
              v-if="canAct('approve-edit')"
              class="button button-primary"
              :disabled="!canTransition"
              @click="command('approve-edit')"
            >
              {{ t('Approve this edit', 'الموافقة على هذا التحرير') }}
            </button>
            <button
              v-if="canAct('request-owner-approval')"
              class="button button-secondary"
              :disabled="!canTransition"
              @click="command('request-owner-approval')"
            >
              {{ t('Request owner approval', 'طلب موافقة المالك') }}
            </button>
            <button
              v-if="canAct('owner-approve')"
              class="button button-primary"
              :disabled="!canTransition || translationBlocksWorkflow"
              @click="command('owner-approve')"
            >
              {{ t('Owner approve and publish', 'موافقة المالك والنشر') }}
            </button>
          </div>
          <details
            v-if="selected.newsroom.history.length"
            class="newsroom-history"
          >
            <summary>{{ t('Revision and approval history', 'سجل النسخ والموافقات') }}</summary><ol>
              <li
                v-for="entry in selected.newsroom.history"
                :key="entry.id"
              >
                <strong>{{ newsroomEventLabel(entry.action, locale) }} · {{ t('Revision', 'النسخة') }} {{ entry.revision }}</strong><span><bdi>{{ entry.actor }}</bdi> · {{ date(entry.at) }}</span><p v-if="entry.feedback">
                  {{ entry.feedback }}
                </p><ul v-if="entry.summary.length">
                  <li
                    v-for="(change, index) in entry.summary"
                    :key="index"
                  >
                    {{ newsroomChangeLabel(change, locale) }}
                  </li>
                </ul>
              </li>
            </ol>
          </details>
        </section>
        <div
          v-if="selected"
          class="publishing-workflow"
          :aria-label="ui('Editorial actions')"
        >
          <button
            v-if="!selected.deletedAt && canAct('return') && (['review', 'approved'].includes(selected.state) || canReopen)"
            class="button button-secondary"
            :disabled="!canTransition || Boolean(selected.newsroom && ['review', 'approved'].includes(selected.state) && !editorialFeedback.trim())"
            @click="command('return')"
          >
            {{ ui("Return to draft") }}
          </button>
          <button
            v-if="!selected.deletedAt && canAct('unpublish') && selected.state === 'scheduled' && withdrawalTargets.length"
            class="button button-secondary"
            :disabled="!canTransition || !canUnpublish || !withdrawalReady"
            @click="confirmUnpublish = true"
          >
            {{ ui("Unpublish") }}
          </button>
          <button
            v-if="canDelete && !confirmDelete"
            class="button button-secondary"
            :disabled="!canTransition"
            @click="confirmDelete = true"
          >
            {{ ui(deleteLabel) }}
          </button>
          <button
            v-if="selected.deletedAt"
            class="button button-secondary"
            :disabled="!canTransition"
            @click="command('restore')"
          >
            {{ ui("Restore cancelled post") }}
          </button>
        </div>
        <div
          v-if="confirmUnpublish && canUnpublish"
          class="publishing-unpublish-confirm"
          role="group"
          :aria-label="ui('Confirm unpublishing this post')"
        >
          <p>{{ ui("Withdraw published channels:") }} <strong>{{ withdrawalTargets.map(delivery => channelNames[delivery.channel]).join(', ') }}</strong>{{ ui(". Unfinished deliveries will be cancelled. The website hides immediately after confirmation; background cleanup confirms each platform’s removal separately.") }}</p>
          <p>{{ ui("Return to draft and Delete become available after every published channel confirms removal. Nothing is republished automatically.") }}</p>
          <button
            class="button button-secondary"
            :disabled="!canTransition || !withdrawalReady"
            @click="command('unpublish')"
          >
            {{ ui("Confirm unpublish") }}
          </button>
          <button
            class="button button-secondary"
            :disabled="busy"
            @click="confirmUnpublish = false"
          >
            {{ ui("Keep published") }}
          </button>
        </div>
        <p
          v-if="selected && !selected.deletedAt && selected.state === 'scheduled' && withdrawalTargets.length && !withdrawalReady"
          class="publishing-field-error"
        >
          {{ ui("Unpublish requires verified removal access for every published channel.") }} {{ ui(!status?.expiry?.enabled ? 'The removal service must be enabled.' : `Complete removal setup for ${withdrawalTargets.filter(delivery => !status?.expiry?.channels[delivery.channel]?.configured).map(delivery => channelNames[delivery.channel]).join(', ')}.`) }} {{ ui("Check any platform requiring manual action directly; editing and deletion stay locked until removal is confirmed.") }}
        </p>
        <p
          v-else-if="selected && !selected.deletedAt && selected.state === 'scheduled' && withdrawalTargets.length && !canUnpublish"
          class="publishing-help"
        >
          {{ ui("A publication or removal is in progress, or its outcome is uncertain. Refresh channel results and check any uncertain platform before another action.") }}
        </p>
        <div
          v-if="confirmDelete && canDelete"
          class="publishing-delete-confirm"
          role="group"
          :aria-label="ui('Confirm moving this post to Deleted')"
        >
          <p>{{ ui("Move this") }} {{ ui(hasPublishedEvidence ? 'unpublished' : 'cancelled') }} {{ ui("post to Deleted? Its saved content is kept and can be restored. This does not publish or permanently erase it.") }}</p>
          <button
            class="button button-secondary"
            :disabled="!canTransition"
            @click="command('delete')"
          >
            {{ ui("Move to Deleted") }}
          </button>
          <button
            class="button button-secondary"
            :disabled="busy"
            @click="confirmDelete = false"
          >
            {{ ui(hasPublishedEvidence ? 'Keep post' : 'Keep cancelled post') }}
          </button>
        </div>
        <p
          v-if="editable && draft.removeAt && Date.parse(draft.removeAt) <= currentTime"
          class="publishing-field-error"
        >
          {{ ui("The previous removal date has passed. Choose a new date or turn off automatic removal before saving and publishing again.") }}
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
              {{ ui("Channel preview") }}
            </h3>
            <button
              type="button"
              class="publishing-text-button"
              @click="returnToArticle"
            >
              {{ ui("Back to article text") }}
            </button>
            <span>{{ ui(dirty ? 'Unsaved preview' : 'Saved version') }}</span>
          </div><div
            class="publishing-preview-tabs"
            role="group"
            :aria-label="ui('Preview channel')"
          >
            <button
              v-for="channel in PUBLISHING_CHANNELS"
              :key="channel"
              :aria-pressed="previewChannel === channel"
              @click="previewChannel = channel"
            >
              {{ ui(channelNames[channel]) }}
            </button>
          </div>
          <div
            v-if="previewChannel === 'website'"
            class="publishing-preview-languages"
            role="group"
            :aria-label="ui('Website preview language')"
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
            <span class="publishing-help">{{ ui(languageNames[websiteLanguage]) }} · {{ !translatedPreview ? ui('Original source') : translationCurrent ? t('Translated version', 'النسخة المترجمة') : ui('Translation not generated for this source') }}</span>
          </div>
          <p
            v-if="previewChannel === 'website' && translatedPreview && !translationCurrent"
            class="publishing-translation-placeholder"
          >
            {{ ui(sourceTextMatches && selected?.translation?.status === 'failed' ? 'Translation failed. Your original remains available; retry translation to prepare this language.' : 'This language is not available for the current source text. Save your changes or generate its translation, then review it here.') }}
          </p>
          <article
            class="publishing-preview-card"
            :class="`preview-${previewChannel}`"
            :lang="previewChannel === 'website' ? websiteLanguage : undefined"
            :dir="previewChannel === 'website' ? websiteLanguage === 'ar' ? 'rtl' : 'ltr' : undefined"
          >
            <div class="publishing-preview-brand">
              <span aria-hidden="true">R</span><div><strong>Rayan FM 90.2</strong><small>{{ ui(channelNames[previewChannel]) }} {{ ui("preview · Not published") }}</small></div>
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
              {{ websitePreview?.title || ui(translatedPreview ? 'Translation not ready' : 'Your article title') }}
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
              {{ ui("This channel is not selected for publication.") }}
            </p>
          </article>
        </section>

        <section
          v-if="selected?.state === 'approved'"
          class="publishing-schedule"
          aria-labelledby="publishing-schedule-title"
        >
          <p class="publishing-eyebrow">
            {{ ui("FINAL PUBLICATION CHECK") }}
          </p><h3 id="publishing-schedule-title">
            {{ ui("Choose when this version goes live") }}
          </h3><p>{{ ui("Selected channels:") }} <strong>{{ selectedChannelNames }}</strong>{{ ui(". Approval alone does not publish this post.") }}</p><p class="publishing-removal-summary">
            {{ ui("Automatic removal:") }} <strong>{{ ui(selected.removeAt ? `${date(selected.removeAt)} · ${timezone}` : 'Never expires') }}</strong>.
          </p><label for="publishing-time">{{ ui("Publication time (") }}{{ timezone }})</label><input
            id="publishing-time"
            v-model="localTime"
            type="datetime-local"
            :disabled="busy"
          ><p class="publishing-help">
            {{ ui("The time above uses") }} {{ timezone }} {{ ui("and is saved as an exact UTC time. Schedule within 180 days.") }}
          </p><label class="publishing-review-check"><input
            v-model="reviewed"
            type="checkbox"
            :disabled="busy"
          ><span>{{ ui("I reviewed this saved version in Arabic and English, its image and captions, the selected channels, and its removal date.") }}</span></label><div class="publishing-schedule-actions">
            <button
              class="button button-primary"
              :disabled="!canSchedule"
              @click="command('schedule')"
            >
              {{ ui("Schedule publication") }}
            </button><button
              class="button button-secondary"
              :disabled="!canSchedule"
              @click="command('schedule', true)"
            >
              {{ ui("Publish now") }}
            </button>
          </div><p
            v-if="!channelsReady"
            class="publishing-help"
          >
            {{ ui("Complete setup for every selected channel, or return to draft to change the selection.") }}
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
            {{ ui("Publication removal") }}
          </h3>
          <p class="publishing-help">
            {{ ui("Change only this version’s removal date. This does not edit its content or publish it again.") }}
          </p>
          <fieldset :disabled="busy || signedOut || conflict || policyLocked || status?.storage?.ready === false">
            <legend class="publishing-sr-only">
              {{ ui("Saved publication removal policy") }}
            </legend>
            <label class="publishing-removal-toggle"><input
              id="publishing-policy-enabled"
              v-model="policyEnabled"
              type="checkbox"
            ><span>{{ ui("Automatic removal") }}</span></label>
            <div
              v-if="policyEnabled"
              class="publishing-field"
            >
              <label for="publishing-policy-remove-at">{{ ui("Remove on (") }}{{ timezone }})</label><input
                id="publishing-policy-remove-at"
                v-model="policyLocalTime"
                type="datetime-local"
              >
            </div>
            <p class="publishing-help">
              {{ ui(policyEnabled ? 'A fixed removal time, saved as UTC. It must be after publication and within 365 days.' : 'Never expires. No automatic removal is requested.') }}
            </p>
          </fieldset>
          <p
            v-if="policyLocked"
            class="publishing-field-error"
          >
            {{ ui(selected.deliveries.some(delivery => delivery.status === 'processing') ? 'A publication request is in progress. Wait for its result before changing the removal date.' : 'The removal deadline has passed or removal has started. The policy can no longer be changed. Check each channel’s removal result.') }}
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
            {{ ui(operation === 'expiry' ? 'Saving removal date…' : 'Save removal date') }}
          </button>
        </section>

        <section
          v-if="selected && (selected.deliveries.length || selected.state === 'scheduled' || selected.state === 'cancelled')"
          class="publishing-deliveries"
          aria-labelledby="publishing-deliveries-title"
        >
          <div class="publishing-section-title">
            <h3 id="publishing-deliveries-title">
              {{ ui("Delivery results") }}
            </h3><button
              class="publishing-text-button"
              :disabled="busy"
              @click="refresh()"
            >
              {{ ui("Refresh results") }}
            </button>
          </div><p class="publishing-help">
            {{ ui("Scheduled for") }} {{ date(selected.scheduledAt) }} · {{ timezone }}{{ ui(". Each channel reports its own result.") }}
          </p><p
            v-if="resultsCheckedAt"
            class="publishing-help publishing-results-checked"
          >
            {{ ui("Results last checked") }} {{ date(resultsCheckedAt) }} · {{ timezone }}. {{ ui(hasPendingResults ? 'Results refresh every 30 seconds while this view is active and has no unsaved changes.' : 'Use Refresh results for the latest channel confirmation.') }}
          </p><p
            v-if="uncertainCount"
            class="publishing-message publishing-error"
            role="alert"
          >
            {{ ui("A platform may already have received this post. Check that platform directly. Automatic retry is blocked for uncertain deliveries to prevent duplicates.") }}
          </p><ul>
            <li
              v-for="delivery in selected.deliveries"
              :key="delivery.id"
            >
              <div>
                <strong>{{ ui(channelNames[delivery.channel]) }}</strong><span
                  class="publishing-delivery-status"
                  :class="`delivery-${delivery.status}`"
                >{{ ui(delivery.status) }}</span>
              </div><p>{{ ui(delivery.status === 'uncertain' ? 'Check the platform before taking any further action.' : delivery.status === 'waiting' ? 'The platform is preparing the media. Check again shortly.' : delivery.status === 'failed' ? 'This delivery failed. Published channels are kept intact when failed deliveries are retried.' : delivery.status === 'published' ? 'Publication confirmed by the destination.' : delivery.status === 'cancelled' ? 'This queued delivery was cancelled.' : delivery.status === 'processing' ? 'Publication is in progress.' : queuedDeliveryDescription) }}</p><a
                v-if="publishingCanView(delivery, selected, currentTime) && publishingPublicLink(delivery.publicUrl, delivery.channel)"
                :href="publishingPublicLink(delivery.publicUrl, delivery.channel)!"
                target="_blank"
                rel="noopener noreferrer"
              >{{ ui("View published post ↗") }}</a><small>{{ ui("Attempts:") }} {{ delivery.attempts }}</small>
              <div class="publishing-removal-result">
                <strong>{{ ui("Removal") }}</strong><span
                  class="publishing-delivery-status"
                  :class="`removal-${delivery.removalStatus || 'none'}`"
                >{{ ui(removalLabel(delivery)) }}</span>
              </div>
              <p>{{ ui(removalDescription(delivery)) }}</p><small v-if="delivery.removalAttempts">{{ ui("Removal attempts:") }} {{ delivery.removalAttempts }}</small>
            </li>
          </ul><div class="publishing-delivery-actions">
            <button
              v-if="failedCount"
              class="button button-secondary"
              :disabled="!canTransition || !!uncertainCount || selected.state !== 'scheduled' || publishingHasExpired(selected, currentTime)"
              @click="command('retry')"
            >
              {{ ui("Retry failed deliveries") }}
            </button><button
              v-if="canCancel && canAct('cancel')"
              class="button button-secondary"
              :disabled="!canTransition"
              @click="command('cancel')"
            >
              {{ ui("Cancel remaining deliveries") }}
            </button>
            <button
              v-if="removalFailedCount"
              class="button button-secondary"
              :disabled="!canTransition || !removalRetryReady || selected.state !== 'scheduled'"
              @click="command('retry-removal')"
            >
              {{ ui("Retry failed removals") }}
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
.publishing-editor-toolbar { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 10px; }
.publishing-validation-summary { margin-bottom: 20px; padding: 15px 18px; border: 1px solid #eccfc9; border-radius: 10px; background: #fff7f5; color: #994b41; font-size: .8125rem; line-height: 1.8; }
.publishing-validation-summary ul { margin: 8px 0 0; padding-inline-start: 20px; }
.publishing-publication-status { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 22px; padding: 18px 20px; border: 1px solid #cfdfef; border-radius: 11px; background: #f0f6ff; color: #35517c; }
.publishing-publication-status > div { flex: 1; min-width: min(100%, 240px); }
.publishing-publication-status h3 { margin: 0; color: #25397c; font-size: 1rem; }
.publishing-publication-status p { margin: 8px 0 0; font-size: .8125rem; line-height: 1.8; }
.publishing-publication-status.is-pending-approval { border-color: #ead8b6; background: #fff9ee; color: #815f2e; }
.publishing-publication-status.is-pending-approval h3 { color: #815f2e; }
@media (max-width: 520px) { .publishing-editor-toolbar { width: 100%; justify-content: space-between; } }
</style>

<style scoped>
.publishing-layout { display: block; margin-top: 22px; }
.publishing-heading { margin-bottom: 22px; }
.publishing-channel-card { padding: 14px 16px; }
.publishing-library-drawer { margin-bottom: 24px; border: 1px solid #dfe5ef; border-radius: 12px; background: #fff; }
.publishing-library-drawer > summary { display: flex; align-items: center; gap: 12px; min-height: 58px; padding: 12px 20px; color: #25397c; cursor: pointer; font-size: .8125rem; font-weight: 650; list-style: none; }
.publishing-library-drawer > summary::-webkit-details-marker,
.publishing-language > summary::-webkit-details-marker { display: none; }
.publishing-library-count { margin-inline-start: auto; color: #73819a; font-size: .75rem; font-weight: 400; }
.publishing-library-drawer > summary > svg,
.publishing-language > summary > svg { width: 18px; height: 18px; flex: none; transition: transform .15s; }
.publishing-library-drawer[open] > summary > svg,
.publishing-language[open] > summary > svg { transform: rotate(180deg); }
.publishing-library-drawer > .publishing-sidebar { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); padding: 0 20px 20px; }
.publishing-library, .publishing-calendar { background: #fafbfd; }
.publishing-post-list { max-height: 320px; }
.publishing-editor { padding: 0; border: 0; border-radius: 0; background: transparent; scroll-margin-top: calc(var(--cms-navigation-height, 0px) + 24px); }
.publishing-editor-heading { gap: 20px; margin-bottom: 22px; }
.publishing-editor-heading h2 { font-size: 1.5rem; }
.publishing-edit-languages { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 20px; }
.publishing-edit-languages button { min-height: 44px; padding: 8px 14px; border: 1px solid #dce3ef; border-radius: 7px; background: #fff; color: #53647d; font: inherit; font-size: .8125rem; }
.publishing-edit-languages button[aria-pressed=true] { background: #25397c; border-color: #25397c; color: #fff; }
.publishing-edit-languages .publishing-help { flex-basis: 100%; }
.publishing-editor-toolbar .publishing-state { margin-inline-end: 4px; font-size: .6875rem; }
.publishing-compose-grid { display: grid; grid-template-columns: minmax(0, 1fr) 310px; align-items: start; gap: 22px; }
.publishing-compose-main, .publishing-compose-settings { display: grid; gap: 22px; min-width: 0; }
.publishing-compose-settings, .publishing-content-fields { min-width: 0; margin: 0; padding: 0; border: 0; }
.publishing-content-card, .publishing-settings-card { min-width: 0; padding: 24px; border: 1px solid #dfe5ef; border-radius: 13px; background: #fff; box-shadow: 0 2px 4px #25397c02; }
.publishing-content-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; }
.publishing-content-card h3, .publishing-settings-card h3 { margin: 0 0 20px; color: #25397c; font-size: 1.0625rem; font-weight: 700; letter-spacing: -.015em; }
.publishing-content-heading h3 { margin: 0; }
.publishing-content-heading > span { color: #73819a; font-size: .6875rem; }
.publishing-language { margin-bottom: 24px; padding: 0; border-color: #e2e7f0; background: #f8faff; }
.publishing-language > summary { display: flex; align-items: center; gap: 10px; min-height: 68px; padding: 13px 16px; cursor: pointer; list-style: none; }
.publishing-language > summary > span:first-child { min-width: 0; flex: 1; }
.publishing-language > summary strong { display: block; color: #354b76; font-size: .75rem; }
.publishing-language-detected { display: block; margin: 4px 0 0; font-size: .6875rem; }
.publishing-language > p, .publishing-language > .publishing-translate-button { margin-inline: 16px; }
.publishing-language > :last-child { margin-bottom: 16px; }
.publishing-language > summary:last-child { margin-bottom: 0; }
.publishing-language-badges { display: flex; gap: 4px; }
.publishing-language-badges > b { padding: 5px 7px; border: 1px solid #dfe5ef; border-radius: 6px; color: #8894a8; background: #fff; font-size: .625rem; font-weight: 650; }
.publishing-language-badges > b.active { color: #25397c; border-color: #c9d5eb; background: #eaf0fb; }
.publishing-content-fields > .publishing-field:last-child, .publishing-settings-card .publishing-field:last-child { margin-bottom: 0; }
.publishing-content-card .publishing-field > label { font-size: .875rem; }
.publishing-field > label > span { font-size: .6875rem; }
.publishing-field input, .publishing-field textarea { font-family: inherit; }
.publishing-field input::placeholder, .publishing-field textarea::placeholder { color: #9aa5b6; }
#publishing-title { font-size: 1.0625rem; font-weight: 600; }
#publishing-body { min-height: 360px; border-start-start-radius: 0; border-start-end-radius: 0; line-height: 1.9; }
.publishing-markdown-toolbar { gap: 4px; margin: 0; padding: 8px; border: 1px solid #dbe2ed; border-bottom: 0; border-radius: 8px 8px 0 0; background: #f8faff; }
.publishing-markdown-toolbar button { min-height: 36px; padding: 6px 9px; border-color: transparent; background: transparent; font-size: .6875rem; }
.publishing-markdown-toolbar { gap: 3px; padding: 7px 10px; }
.publishing-markdown-toolbar button { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 32px; width: 32px; min-height: 34px; padding: 6px; color: #354460; }
.publishing-markdown-toolbar button > svg { display: block; width: 17px; height: 17px; flex: none; }
.publishing-markdown-toolbar button:hover:not(:disabled) { background: #eaf0fa; }
.publishing-markdown-toolbar button[aria-expanded=true] { background: #e3ebfa; color: #25397c; }
.publishing-markdown-toolbar button[aria-pressed=true] { background: #dfe8fa; color: #25397c; border-color: #c3d1ed; }
.publishing-editor-modes { display: flex; gap: 4px; margin-bottom: 12px; padding: 3px; width: fit-content; border: 1px solid #e0e6f0; border-radius: 8px; background: #f1f4f9; }
.publishing-editor-modes button { min-height: 36px; padding: 7px 13px; border: 1px solid transparent; border-radius: 6px; color: #73819a; background: transparent; font: inherit; font-size: .75rem; font-weight: 600; }
.publishing-editor-modes button[aria-pressed=true] { border-color: #dce3ef; background: #fff; color: #25397c; box-shadow: 0 1px 3px #25397c08; }
.publishing-markdown-toolbar .publishing-add-link { margin: 0; padding: 6px; }
.publishing-markdown-toolbar .publishing-tool-group { margin-inline-start: 10px; }
.publishing-tool-group::before { content: ''; position: absolute; inset-inline-start: -7px; top: 7px; bottom: 7px; width: 1px; background: #dce3ef; }
.publishing-inline-upload input { font-size: .75rem; }
.publishing-link-editor { margin: 0 0 12px; border-start-start-radius: 0; border-start-end-radius: 0; }
.publishing-insertion-title { margin: 0 0 10px; color: #25397c; font-size: .9375rem; }
.publishing-insertion-preview { max-width: 640px; margin: 14px 0; }
.publishing-insertion-preview :deep(p) { margin: 0; }
.publishing-insertion-preview :deep(.article-video) { margin: 0; }
.publishing-insertion-preview :deep(.article-image) { max-height: 280px; }
.publishing-inline-upload input::file-selector-button { min-height: 36px; margin-inline-end: 12px; padding: 7px 12px; border: 1px solid #d7ddea; border-radius: 7px; background: #fff; color: #354460; font: inherit; font-weight: 600; cursor: pointer; }
.publishing-markdown :deep(.article-image) { display: block; width: auto; max-width: 100%; max-height: 560px; margin: 1em auto; border-radius: 8px; object-fit: contain; }
.publishing-markdown :deep(.article-video) { display: block; position: relative; width: 100%; aspect-ratio: 16 / 9; margin: 1em 0; overflow: hidden; border: 1px solid #dce3ef; border-radius: 8px; background: #14213d; }
.publishing-markdown :deep(.article-video iframe), .publishing-markdown :deep(.article-video video) { display: block; width: 100%; height: 100%; border: 0; object-fit: contain; }
.publishing-compose-settings .publishing-field-row { grid-template-columns: minmax(0, 1fr); gap: 0; }
.publishing-compose-settings .publishing-field input, .publishing-compose-settings select { min-height: 44px; font-size: .8125rem; }
.publishing-compose-settings .publishing-help, .publishing-compose-settings .newsroom-help { color: #73819a; font-size: .6875rem; }
.publishing-compose-settings .newsroom-workflow-fields { margin: 0; padding: 24px; background: #fff; }
.publishing-compose-settings .newsroom-check { margin-bottom: 0; }
.publishing-slug-preview { margin: 2px 0 0; padding: 10px 12px; border-radius: 7px; background: #f5f7fb; color: #73819a; font-size: .6875rem; overflow-wrap: anywhere; }
.publishing-image-dropzone { position: relative; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 10px; min-height: 170px; margin-bottom: 20px; padding: 24px 12px; border: 1.5px dashed #ccd6e7; border-radius: 10px; background: #fafbfd; text-align: center; }
.publishing-image-dropzone:hover:not(.is-disabled), .publishing-image-dropzone.is-dragging { border-color: #8094bf; background: #f0f4fc; }
.publishing-image-dropzone:focus-within { outline: 3px solid #f57e20; outline-offset: 3px; }
.publishing-image-dropzone > svg { width: 36px; height: 36px; margin-bottom: 3px; color: #7385a6; }
.publishing-image-dropzone > label { color: #354b76; font-size: .8125rem; font-weight: 600; line-height: 1.7; }
.publishing-image-dropzone > span { color: #8591a6; font-size: .625rem; line-height: 1.7; }
.publishing-image-dropzone > input { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; opacity: 0; cursor: pointer; }
.publishing-image-dropzone.is-disabled { opacity: .65; }
.publishing-image-dropzone.is-disabled > input { cursor: default; }
.publishing-image-thumbnail { display: block; width: 100%; max-height: 170px; object-fit: contain; border-radius: 6px; }
.publishing-image-library { color: #536787; font-size: .75rem; }
.publishing-image-library > summary { min-height: 32px; cursor: pointer; line-height: 1.8; }
.publishing-image-library > summary:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.publishing-image-library > .publishing-field { margin-top: 14px; }
.publishing-destinations { margin-bottom: 20px; padding: 0 0 16px; border: 0; border-bottom: 1px solid #e7ebf3; border-radius: 0; }
.publishing-destinations legend { padding: 0; margin-bottom: 8px; }
.publishing-destinations label { padding-block: 6px; }
.publishing-removal-editor { padding-bottom: 0; }
.publishing-removal-toggle { color: #354b76; font-weight: 600; }
.publishing-editor-actions { margin-top: 20px; }
.publishing-preview, .publishing-deliveries { padding: 24px; border: 1px solid #dfe5ef; border-radius: 13px; background: #fff; }
.publishing-preview-card { max-width: 760px; margin-inline: auto; }
.publishing-library-drawer > summary:focus-visible, .publishing-language > summary:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; border-radius: 10px; }
@media (max-width: 1199px) {
  .publishing-compose-grid { grid-template-columns: minmax(0, 1fr); }
  .publishing-compose-settings { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
  .publishing-editor-heading { flex-wrap: wrap; }
}
@media (max-width: 700px) {
  .publishing-markdown-toolbar button { flex-basis: 36px; width: 36px; min-height: 40px; }
  .publishing-compose-settings, .publishing-library-drawer > .publishing-sidebar { grid-template-columns: minmax(0, 1fr); }
  .publishing-compose-grid, .publishing-compose-main, .publishing-compose-settings { gap: 18px; }
  .publishing-content-card, .publishing-settings-card, .publishing-compose-settings .newsroom-workflow-fields { padding: 20px; }
  .publishing-preview, .publishing-deliveries { padding: 20px; }
  .publishing-library-count { font-size: .625rem; }
  .publishing-editor-toolbar { justify-content: flex-start; }
  .publishing-field input, .publishing-field textarea, .publishing-compose-settings .publishing-field input, .publishing-compose-settings select { font-size: 1rem; }
}
@media (max-width: 420px) {
  .publishing-content-card, .publishing-settings-card, .publishing-compose-settings .newsroom-workflow-fields { padding: 16px; }
  .publishing-editor-toolbar > .publishing-state { flex-basis: 100%; margin-bottom: 2px; }
  .publishing-library-drawer > summary { padding-inline: 16px; gap: 8px; }
  .publishing-library-count { max-width: 75px; text-align: end; }
  .publishing-language > summary { padding: 12px; flex-wrap: wrap; }
  .publishing-language > summary > span:first-child { flex-basis: calc(100% - 30px); }
  .publishing-language-badges { order: 1; }
}
</style>
