import { onMounted, onUnmounted, readonly, ref } from 'vue';
import { seasonalConfig, type SeasonalConfig } from './seasonal.config';

// Browsers clamp larger delays to a few milliseconds instead of waiting.
const MAX_TIMEOUT_MS = 2_147_483_647;

export function useSeasonalTheme(config: Readonly<SeasonalConfig> = seasonalConfig) {
  // Stay inactive during SSR and the first client render.
  const isActive = ref(false);
  const remainingSeconds = ref(0);
  const isDocumentVisible = ref(false);
  const start = Date.parse(config.start);
  const end = Date.parse(config.end);
  const validWindow = config.enabled && Number.isFinite(start) && Number.isFinite(end) && start < end;
  let boundaryTimer: number | undefined;
  let countdownTimer: number | undefined;
  let listening = false;

  function clearTimers() {
    if (boundaryTimer !== undefined) window.clearTimeout(boundaryTimer);
    if (countdownTimer !== undefined) window.clearTimeout(countdownTimer);
    boundaryTimer = undefined;
    countdownTimer = undefined;
  }

  function synchronize() {
    clearTimers();
    const now = Date.now();
    isDocumentVisible.value = document.visibilityState !== 'hidden';
    isActive.value = validWindow && now >= start && now < end;
    remainingSeconds.value = isActive.value ? Math.ceil((end - now) / 1000) : 0;
    if (!validWindow || now >= end) return;

    // Preserve activation/expiry even when countdown ticks pause in a hidden tab.
    const boundary = now < start ? start : end;
    boundaryTimer = window.setTimeout(synchronize, Math.min(boundary - now, MAX_TIMEOUT_MS));
    if (isActive.value && isDocumentVisible.value && config.countdown) {
      const nextTick = 1000 - (now % 1000);
      if (nextTick < end - now) countdownTimer = window.setTimeout(synchronize, nextTick);
    }
  }

  onMounted(() => {
    synchronize();
    if (!validWindow) return;
    // Refresh wall-clock time after sleep, background throttling, or bfcache restore.
    document.addEventListener('visibilitychange', synchronize);
    window.addEventListener('focus', synchronize);
    window.addEventListener('pageshow', synchronize);
    listening = true;
  });

  onUnmounted(() => {
    clearTimers();
    if (!listening) return;
    document.removeEventListener('visibilitychange', synchronize);
    window.removeEventListener('focus', synchronize);
    window.removeEventListener('pageshow', synchronize);
  });

  return {
    isActive: readonly(isActive),
    remainingSeconds: readonly(remainingSeconds),
    isDocumentVisible: readonly(isDocumentVisible),
  };
}
