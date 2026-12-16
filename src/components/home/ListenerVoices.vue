<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { resolveStaffApiOrigin } from '../../features/staff/services/staffApi';

interface Voice { id: string; text: string; postUrl: string; }
const { t } = useI18n({ useScope: 'global' });
const voices = ref<Voice[]>([]);
let controller: AbortController | undefined;
let timer: number | undefined;
let expiryTimer: number | undefined;
let generation = 0;
let active = true;
const visible = () => document.visibilityState !== 'hidden';
function clear() {
  generation++;
  controller?.abort();
  window.clearTimeout(timer);
  window.clearTimeout(expiryTimer);
  voices.value = [];
}
async function refresh() {
  generation++;
  controller?.abort();
  window.clearTimeout(timer);
  if (!active || !visible()) return;
  const current = generation;
  controller = new AbortController();
  const requestController = controller;
  const deadline = window.setTimeout(() => requestController.abort(), 8000);
  try {
    const origin = resolveStaffApiOrigin(import.meta.env.VITE_STAFF_API_BASE_URL, import.meta.env.DEV);
    if (origin === null) throw new Error('invalid_configuration');
    const response = await fetch(`${origin}/api/public/facebook-comments`, { headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', redirect: 'error', signal: requestController.signal });
    if (!response.ok) throw new Error('unavailable');
    const data = await response.json();
    if (!data || data.source !== 'facebook' || !Array.isArray(data.comments) || data.comments.length > 6) throw new Error('invalid_response');
    const ids = new Set<string>();
    const selected: Voice[] = data.comments.map((item: Voice) => {
      if (!item || typeof item.id !== 'string' || !/^[1-9]\d{0,29}(?:_[1-9]\d{0,29})?$/.test(item.id) || ids.has(item.id)
        || typeof item.text !== 'string' || item.text.trim().length < 3 || item.text.length > 1000
        || typeof item.postUrl !== 'string' || !/^https:\/\/www\.facebook\.com\/160133870515753_[1-9]\d{0,29}$/.test(item.postUrl)) throw new Error('invalid_response');
      ids.add(item.id);
      return { id: item.id, text: item.text, postUrl: item.postUrl };
    });
    const validUntil = Date.parse(data.validUntil);
    if (selected.length && (!Number.isFinite(validUntil) || validUntil <= Date.now() || validUntil > Date.now() + 31 * 60000)) throw new Error('invalid_expiry');
    if (!active || current !== generation) return;
    window.clearTimeout(expiryTimer);
    voices.value = selected;
    if (selected.length) expiryTimer = window.setTimeout(() => { voices.value = []; }, validUntil - Date.now());
  } catch { if (current === generation) voices.value = []; }
  finally {
    window.clearTimeout(deadline);
    if (active && current === generation && visible()) timer = window.setTimeout(() => { void refresh(); }, 60000);
  }
}
function visibility() { if (document.visibilityState === 'hidden') clear(); else void refresh(); }
onMounted(() => { document.addEventListener('visibilitychange', visibility); void refresh(); });
onBeforeUnmount(() => { active = false; clear(); document.removeEventListener('visibilitychange', visibility); });
</script>

<template>
  <section
    v-if="voices.length"
    class="listener-voices"
    aria-labelledby="listener-voices-title"
  >
    <div class="voices-container container mx-auto">
      <p class="voices-eyebrow">
        Facebook
      </p>
      <h2 id="listener-voices-title">
        {{ t('listenerVoices.title') }}
      </h2>
      <p class="voices-subtitle">
        {{ t('listenerVoices.subtitle') }}
      </p>
      <div class="voices-grid">
        <figure
          v-for="voice in voices"
          :key="voice.id"
          class="voice-card"
        >
          <blockquote dir="auto">
            {{ voice.text }}
          </blockquote>
          <figcaption>
            <span>{{ t('listenerVoices.attribution') }}</span>
            <a
              :href="voice.postUrl"
              target="_blank"
              rel="noopener noreferrer"
            >{{ t('listenerVoices.source') }}</a>
          </figcaption>
        </figure>
      </div>
    </div>
  </section>
</template>

<style scoped>
.listener-voices{padding:64px 24px;background:#edf1fa;color:#25397c}.voices-container{max-width:1200px}.voices-eyebrow{font-size:14px;font-weight:700;color:#a8480c;margin:0 0 8px}.listener-voices h2{font-size:clamp(28px,3vw,36px);font-weight:800;line-height:1.5;margin:0 0 10px}.voices-subtitle{font-size:16px;line-height:1.8;margin:0 0 28px;color:#4a5d82}.voices-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}.voice-card{margin:0;padding:28px;border:1px solid #d6dfef;border-radius:18px;background:#fff;display:flex;flex-direction:column}.voice-card blockquote{font-size:18px;line-height:1.95;white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 24px;flex:1}.voice-card figcaption{border-top:1px solid #e5eaf3;padding-top:18px;font-size:14px;display:flex;flex-direction:column;gap:4px;color:#4a5d82}.voice-card a{color:#25397c;min-height:44px;display:inline-flex;align-items:center;text-underline-offset:4px}.voice-card a:focus-visible{outline:3px solid #f57e20;outline-offset:4px}@media(max-width:960px){.voices-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:640px){.listener-voices{padding:40px 24px}.voices-grid{grid-template-columns:1fr;gap:16px}.voice-card{padding:24px}}
</style>
