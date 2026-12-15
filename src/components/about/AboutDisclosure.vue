<script setup lang="ts">
import { RouterLink } from 'vue-router';

const props = withDefaults(defineProps<{
  id: string;
  title: string;
  preview: string;
  paths?: readonly string[];
  expanded: boolean;
  emphasized?: boolean;
  openLabel?: string;
  closeLabel?: string;
  href?: string;
}>(), {
  paths: () => [],
  emphasized: false,
  openLabel: 'Read more',
  closeLabel: 'Show less',
  href: '',
});

const emit = defineEmits<{ toggle: []; navigate: [] }>();

const onClick = () => {
  if (props.href) emit('navigate');
  else emit('toggle');
};
</script>

<template>
  <section
    :id="id"
    class="about-disclosure"
    :class="{ 'is-expanded': expanded, 'is-scroll-active': emphasized }"
    :aria-labelledby="`${id}-heading`"
  >
    <h2 class="about-disclosure-heading">
      <div
        class="about-disclosure-top"
        :class="{ 'has-share': $slots.share }"
      >
        <div
          v-if="$slots.share"
          class="about-disclosure-share"
        >
          <slot name="share" />
        </div>
        <component
          :is="props.href ? RouterLink : 'button'"
          :id="`${id}-trigger`"
          :to="props.href || undefined"
          class="about-disclosure-trigger"
          :type="props.href ? undefined : 'button'"
          :aria-expanded="expanded"
          :aria-controls="`${id}-panel`"
          :aria-labelledby="`${id}-heading`"
          :aria-describedby="`${id}-preview`"
          @click="onClick"
        >
          <span
            v-if="paths.length"
            class="about-disclosure-icon"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              focusable="false"
            >
              <path
                v-for="path in paths"
                :key="path"
                :d="path"
              />
            </svg>
          </span>
          <span class="about-disclosure-copy">
            <span
              :id="`${id}-heading`"
              class="about-disclosure-title"
            >{{ title }}</span>
            <span
              :id="`${id}-preview`"
              class="about-disclosure-preview"
            >{{ preview }}</span>
          </span>
          <span
            class="about-disclosure-action"
            aria-hidden="true"
          >
            <span class="about-disclosure-symbol">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                focusable="false"
              >
                <path d="M5 12h14" />
                <path
                  v-if="!expanded"
                  d="M12 5v14"
                />
              </svg>
            </span>
            <span class="about-disclosure-action-label">{{ expanded ? closeLabel : openLabel }}</span>
          </span>
        </component>
      </div>
    </h2>
    <div
      :id="`${id}-panel`"
      class="about-disclosure-panel"
      :hidden="!expanded"
      role="region"
      :aria-labelledby="`${id}-heading`"
    >
      <slot />
    </div>
  </section>
</template>

<style scoped>
.about-disclosure { position: relative; min-width: 0; border: 1px solid #dee5f3; border-radius: 20px; color: #25397c; background: #fff; box-shadow: 0 4px 16px rgb(37 57 124 / 3%); transition: transform 200ms ease, border-color 200ms ease, box-shadow 200ms ease; scroll-margin-top: 120px; }
.about-disclosure-heading { margin: 0; font: inherit; }
.about-disclosure-top { display: flex; align-items: stretch; min-width: 0; }
.about-disclosure-trigger { display: flex; align-items: center; gap: 22px; flex: 1; width: 100%; min-width: 0; min-height: 128px; padding: 28px; border: 0; border-radius: 19px; color: inherit; background: transparent; font: inherit; text-align: start; text-decoration: none; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.about-disclosure-share { display: flex; align-items: center; flex: none; padding-inline-start: 28px; }
.about-disclosure-trigger:focus-visible { outline: 3px solid #f57e20; outline-offset: -5px; }
.about-disclosure-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 60px; height: 60px; border: 1px solid #e0e7f3; border-radius: 18px; color: #25397c; background: linear-gradient(135deg, #edf2fc, #fff0e4); }
.about-disclosure-icon svg { width: 30px; height: 30px; }
.about-disclosure-copy { display: block; flex: 1; min-width: 0; }
.about-disclosure-title { display: block; font-size: clamp(20px, 2.5vw, 26px); font-weight: 800; line-height: 1.5; overflow-wrap: anywhere; }
.about-disclosure-preview { display: block; max-width: 80ch; margin-top: 8px; color: #4a5d82; font-size: 15px; font-weight: 400; line-height: 1.8; overflow-wrap: anywhere; }
.about-disclosure-action { display: flex; flex-shrink: 0; flex-direction: column; align-items: center; justify-content: center; gap: 7px; min-width: 72px; max-width: 100px; color: #a8480d; }
.about-disclosure-symbol { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border: 1px solid #f4d5bc; border-radius: 50%; background: #fff7f0; }
.about-disclosure-symbol svg { width: 20px; height: 20px; }
.about-disclosure-action-label { font-size: 12px; font-weight: 700; line-height: 1.5; text-align: center; }
.about-disclosure-panel { min-width: 0; padding: 28px; border-top: 1px solid #e4eaf5; border-radius: 0 0 19px 19px; background: #fbfcff; }
.about-disclosure-panel[hidden] { display: none; }
.about-disclosure.is-expanded { border-color: #b7c6e3; box-shadow: 0 10px 28px rgb(37 57 124 / 7%); }
.is-expanded .about-disclosure-trigger { border-radius: 19px 19px 0 0; background: linear-gradient(110deg, #fff, #f2f6ff); }
@media (hover: hover) and (pointer: fine) {
  .about-disclosure:not(.is-expanded):hover,
  .about-disclosure:not(.is-expanded):focus-within { z-index: 1; border-color: #b7c6e3; box-shadow: 0 12px 28px rgb(37 57 124 / 10%); transform: translateY(-2px) scale(1.012); }
}
@media (hover: none) and (pointer: coarse) {
  .about-disclosure:not(.is-expanded).is-scroll-active,
  .about-disclosure:not(.is-expanded):active { z-index: 1; border-color: #b7c6e3; box-shadow: 0 12px 28px rgb(37 57 124 / 10%); transform: translateY(-2px) scale(1.012); }
}
@media (max-width: 767px) {
  .about-disclosure-trigger { gap: 14px; min-height: 110px; padding: 20px 18px; }
  .about-disclosure-share { padding-inline-start: 18px; }
  .about-disclosure-icon { width: 44px; height: 44px; border-radius: 14px; }
  .about-disclosure-icon svg { width: 25px; height: 25px; }
  .about-disclosure-preview { font-size: 14px; line-height: 1.75; }
  .about-disclosure-action { min-width: 32px; max-width: 32px; }
  .about-disclosure-action-label { display: none; }
  .about-disclosure-symbol { width: 32px; height: 32px; }
  .about-disclosure-panel { padding: 22px 18px; }
}
@media (max-width: 380px) {
  .about-disclosure-trigger { column-gap: 10px; padding-inline: 14px; }
  .about-disclosure-share { padding-inline-start: 14px; }
  .about-disclosure-icon { width: 36px; height: 36px; border-radius: 12px; }
  .about-disclosure-icon svg { width: 22px; height: 22px; }
}
@media (prefers-reduced-motion: reduce) {
  .about-disclosure { transition: none; }
  .about-disclosure:not(.is-expanded):hover,
  .about-disclosure:not(.is-expanded):focus-within,
  .about-disclosure:not(.is-expanded).is-scroll-active,
  .about-disclosure:not(.is-expanded):active { transform: none; }
}
</style>
