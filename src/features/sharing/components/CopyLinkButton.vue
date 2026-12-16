<script setup lang="ts">
withDefaults(defineProps<{ label: string; icon?: 'link' | 'headline' | 'content' }>(), { icon: 'link' });
defineEmits<{ copy: [] }>();
</script>

<template>
  <button
    type="button"
    class="share-copy-button"
    @click="$emit('copy')"
  >
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <template v-if="icon === 'headline'">
        <path d="M5 7V5h14v2M12 5v14m-3 0h6" />
      </template>
      <template v-else-if="icon === 'content'">
        <rect
          x="8"
          y="8"
          width="12"
          height="12"
          rx="2"
        /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
      </template>
      <template v-else>
        <path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1" /><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1" />
      </template>
    </svg>
    <span>{{ label }}</span>
  </button>
</template>

<style scoped>
.share-copy-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid #d8e0ef;
  border-radius: 10px;
  background: #fff;
  color: #25397c;
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.5;
  text-align: center;
  cursor: pointer;
  transition: border-color 160ms ease, background 160ms ease;
}
.share-copy-button:hover { border-color: #9db2d8; background: #f5f7fc; }
.share-copy-button:focus-visible { outline: 2px solid #f57e20; outline-offset: 2px; }
.share-copy-button svg { flex: none; }
@media (prefers-reduced-motion: reduce) {
  .share-copy-button { transition: none; }
}
</style>
