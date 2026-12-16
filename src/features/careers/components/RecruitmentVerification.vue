<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { careersCopy } from '../config/copy';

interface TurnstileApi {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}
const props = defineProps<{ siteKey: string }>();
const emit = defineEmits<{ token: [value: string] }>();
const { locale } = useI18n();
const copy = computed(() => careersCopy[locale.value === 'ar' ? 'ar' : 'en']);
const target = ref<HTMLElement | null>(null);
const failed = ref(false);
const loading = ref(true);
let widget: string | undefined;
let disposed = false;
let pending = false;
const browser = () => window as Window & { turnstile?: TurnstileApi };

async function loadApi(): Promise<TurnstileApi> {
  if (browser().turnstile) return browser().turnstile!;
  return new Promise((resolve, reject) => {
    const previous = document.querySelector<HTMLScriptElement>('script[data-recruitment-turnstile]');
    const script = previous || document.createElement('script');
    const timeout = setTimeout(() => { cleanup(); script.remove(); reject(new Error('Verification unavailable')); }, 15000);
    const cleanup = () => { clearTimeout(timeout); script.removeEventListener('load', loaded); script.removeEventListener('error', rejected); };
    const loaded = () => { cleanup(); if (browser().turnstile) resolve(browser().turnstile!); else reject(new Error('Verification unavailable')); };
    const rejected = () => { cleanup(); script.remove(); reject(new Error('Verification unavailable')); };
    script.addEventListener('load', loaded, { once: true });
    script.addEventListener('error', rejected, { once: true });
    if (!previous) {
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.recruitmentTurnstile = 'true';
      document.head.appendChild(script);
    }
  });
}

async function mountWidget() {
  if (pending || !props.siteKey) { loading.value = false; return; }
  pending = true; failed.value = false; loading.value = true; emit('token', '');
  try {
    const api = await loadApi();
    if (disposed || !target.value) return;
    if (widget) api.remove(widget);
    widget = api.render(target.value, {
      sitekey: props.siteKey, action: 'careers_apply', theme: 'light', language: locale.value === 'ar' ? 'ar' : 'en',
      callback: (token: string) => { if (!disposed) emit('token', token); },
      'expired-callback': () => emit('token', ''),
      'error-callback': () => { failed.value = true; emit('token', ''); },
    });
  } catch { if (!disposed) failed.value = true; }
  finally { loading.value = false; pending = false; }
}
onMounted(mountWidget);
watch([() => props.siteKey, locale], mountWidget);
onBeforeUnmount(() => { disposed = true; if (widget) browser().turnstile?.remove(widget); });
</script>

<template>
  <div>
    <div
      ref="target"
      class="careers-verification-widget"
    />
    <p
      v-if="loading"
      class="careers-help"
      role="status"
    >
      {{ copy.verificationLoading }}
    </p>
    <div
      v-if="failed"
      role="alert"
    >
      <p class="careers-error">
        {{ copy.verificationError }}
      </p><button
        class="careers-button"
        type="button"
        @click="mountWidget"
      >
        {{ copy.retry }}
      </button>
    </div>
  </div>
</template>
