import { computed, ref, type ComputedRef } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  buildShareLinks,
  normalizeSharePayload,
} from '../../../../shared/share-targets.mjs';
import { shareCopyText, type NormalizedSharePayload, type ShareCopyKind, type SharePayloadInput } from '../utils/sharePlatforms';
import { useShareAnalytics } from './useShareAnalytics';
import { writeClipboardText } from '../../../utils/clipboard';

export { writeClipboardText } from '../../../utils/clipboard';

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
  const payload = computed<NormalizedSharePayload>(() => normalizeSharePayload(content.value) as NormalizedSharePayload);
  const links = computed(() => buildShareLinks(payload.value));
  const isOpen = ref(false);
  const status = ref<ShareStatus>(null);
  const nativeAvailable = ref(canShareNatively(payload.value));
  const { track, trackRadio, trackChairman } = useShareAnalytics(() => payload.value.type, () => payload.value.id || payload.value.url);

  const refreshNativeSupport = () => {
    nativeAvailable.value = canShareNatively(payload.value);
  };

  const open = () => {
    status.value = null;
    refreshNativeSupport();
    isOpen.value = true;
    trackChairman('share_menu_open');
  };

  const close = () => {
    isOpen.value = false;
  };

  const shareNative = async (): Promise<NativeShareResult> => {
    refreshNativeSupport();
    if (!nativeAvailable.value) return 'unavailable';
    if (!isOpen.value) trackRadio('radio_share');
    try {
      await navigator.share({
        title: payload.value.title,
        text: payload.value.title,
        url: payload.value.url,
      });
      track('native');
      trackChairman('share', 'native');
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
    trackRadio('radio_share');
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
      message: t(kind === 'link' ? 'share.linkCopied' : kind === 'stream' ? 'share.streamCopied'
        : kind === 'headline' ? 'share.headlineCopied'
          : payload.value.type === 'chairman-message' ? 'share.messageCopied' : 'share.contentCopied'),
    };
    track(kind === 'link' ? 'copy_link' : kind === 'stream' ? 'copy_stream' : kind === 'headline' ? 'copy_headline' : 'copy_content');
    trackRadio(kind === 'stream' ? 'radio_copy_stream' : kind === 'link' ? 'radio_copy_link' : '');
    trackChairman(kind === 'link' ? 'copy_link' : kind === 'content' ? 'copy_message' : '');
    return true;
  };

  const selectPlatform = (platform: string) => {
    track(platform);
    trackChairman('share', platform);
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
