import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { usePlayerStore } from '../stores/usePlayerStore';

/** Every radio CTA reflects and controls the same persistent audio player. */
export function useRadioToggle(idleLabel: () => string) {
  const playerStore = usePlayerStore();
  const { t } = useI18n();
  const radioActive = computed(() => Boolean(!playerStore.isAwaitingNativeResume
    && (playerStore.hasPlayIntent || playerStore.isPlaying || playerStore.isLoading)));
  const radioConnecting = computed(() => Boolean(!playerStore.isAwaitingNativeResume && playerStore.isLoading));
  const radioActionLabel = computed(() => playerStore.isPlaying
    ? t('player.pause')
    : radioActive.value ? t('player.cancelPlayback') : idleLabel());
  const radioIcon = computed(() => radioActive.value ? 'M6 4h4v16H6zm8 0h4v16h-4z' : 'M8 5v14l11-7z');
  const toggleRadioPlayback = () => playerStore.togglePlay();
  return { radioActive, radioConnecting, radioActionLabel, radioIcon, toggleRadioPlayback };
}
