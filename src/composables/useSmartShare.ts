import { computed, ref, type ComputedRef } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  buildShareLinks,
  normalizeSharePayload,
  shareCopyText,
  type NormalizedSharePayload,
  type ShareCopyKind,
  type SharePayloadInput,
} from '../../shared/share-targets.mjs';
import { useShareAnalytics } from './useShareAnalytics';
import { writeClipboardText } from '../utils/clipboard';

export { writeClipboardText } from '../utils/clipboard';

export type ShareStatus = { tone: 'success' | 'error'; message: string } | null;
export type NativeShareResult = 'shared' | 'cancelled' | 'failed' | 'unavailable';

export function isMobileShareDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  return coarse && (window.matchMedia('(max-width: 767px)').matches || window.matchMedia('(hover: none)').matches);
}

export function canShareNatively(payload: Pick<NormalizedSharePayload, 'title' | 'url'>): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof window !== 'undefined' && window.isSecureContext === false) return false;
  if (typeof navigator.canShare === 'function') {
    try {
      if (!navigator.canShare({ title: payload.title, url: payload.url })) return false;
    } catch { return false; }
  }
  return true;
}

export function useSmartShare(content: ComputedRef<SharePayloadInput>) {
  const { t } = useI18n();
  const payload = computed(() => normalizeSharePayload(content.value));
  const links = computed(() => buildShareLinks(payload.value));
  const isOpen = ref(false);
  const status = ref<ShareStatus>(null);
  const nativeAvailable = ref(canShareNatively(payload.value));
  const { track } = useShareAnalytics(() => payload.value.type, () => payload.value.id || payload.value.url);

  const refreshNativeSupport = () => {
    nativeAvailable.value = canShareNatively(payload.value);
  };

  const open = () => {
    status.value = null;
    refreshNativeSupport();
    isOpen.value = true;
  };

  const close = () => {
    isOpen.value = false;
  };

  const shareNative = async (): Promise<NativeShareResult> => {
    refreshNativeSupport();
    if (!nativeAvailable.value) return 'unavailable';
    try {
      await navigator.share({
        title: payload.value.title,
        text: payload.value.title,
        url: payload.value.url,
      });
      track('native');
      return 'shared';
    } catch (error) {
      if ((error as DOMException | undefined)?.name === 'AbortError') return 'cancelled';
      status.value = { tone: 'error', message: t('share.shareFailed') };
      return 'failed';
    }
  };

  /** Phones with native sharing get the system sheet first; other devices get the dialog. */
  const handleTrigger = async (preferNative = true) => {
    if (preferNative && isMobileShareDevice() && canShareNatively(payload.value)) {
      const result = await shareNative();
      if (result === 'shared' || result === 'cancelled') return;
      open();
      if (result === 'failed') status.value = { tone: 'error', message: t('share.shareFailed') };
      return;
    }
    open();
  };

  const copy = async (kind: ShareCopyKind): Promise<boolean> => {
    const copied = await writeClipboardText(shareCopyText(kind, payload.value));
    if (!copied) {
      status.value = { tone: 'error', message: t('share.copyFailed') };
      return false;
    }
    status.value = {
      tone: 'success',
      message: t(kind === 'link' ? 'share.linkCopied' : kind === 'headline' ? 'share.headlineCopied' : 'share.contentCopied'),
    };
    track(kind === 'link' ? 'copy_link' : kind === 'headline' ? 'copy_headline' : 'copy_content');
    return true;
  };

  const selectPlatform = (platform: string) => {
    track(platform);
  };

  return {
    payload,
    links,
    isOpen,
    status,
    nativeAvailable,
    open,
    close,
    shareNative,
    handleTrigger,
    copy,
    selectPlatform,
  };
}
