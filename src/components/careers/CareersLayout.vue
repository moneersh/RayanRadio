<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { locale } = useI18n();
</script>

<template>
  <div
    class="hr-careers"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <slot />
  </div>
</template>

<style>
.hr-careers { background: #f5f7fc; color: #25397c; min-height: 65vh; line-height: 1.85; padding: 0 0 64px}
.hr-careers * { box-sizing:border-box}
.hr-careers .careers-container { width:min(1200px,100%); margin-inline:auto; padding-inline: 24px}
.hr-careers .careers-hero { padding-block: 64px 56px; color: #fff; background-color: #25397c; background-image:linear-gradient(110deg,rgb(15 29 71 / 95%),rgb(37 57 124 / 87%),rgb(26 77 159 / 72%)),url('/images/background/backgroundMic.webp'); background-size:cover; background-position:center}
.hr-careers .careers-eyebrow { display:flex; align-items:center; gap: 10px; color: #ffb47b; font-size: 12px; font-weight: 600; letter-spacing:.1em; margin-bottom: 20px}
.hr-careers h1 { font-size:clamp(34px,4.5vw,56px); font-weight: 800; line-height: 1.4; margin: 0 0 20px; max-width: 900px; overflow-wrap:anywhere}
.hr-careers h2 { font-size:clamp(24px,2.5vw,30px); font-weight: 800; line-height: 1.5; margin: 0 0 20px}
.hr-careers h3 { font-size: 21px; font-weight: 700; line-height: 1.5; margin: 12px 0}
.hr-careers .careers-intro { font-size: 17px; line-height: 1.95; color: #e0e8f7; max-width: 800px; margin: 12px 0 0; white-space:pre-line}
.hr-careers .careers-body { padding-top: 56px}
.hr-careers .careers-toolbar { display:grid; grid-template-columns: 2fr repeat(3,1fr); gap: 16px; padding: 28px; border: 1px solid #dee5f3; border-radius: 20px; background: #fff; margin-bottom: 28px; box-shadow: 0 8px 28px rgb(37 57 124 / 4%)}
.hr-careers label,.hr-careers .careers-label { display:block; font-size: 13px; font-weight: 600; margin-bottom: 8px}
.hr-careers input:not([type=checkbox]),.hr-careers select,.hr-careers textarea { display:block; width: 100%; border: 1px solid #c5cfe1; border-radius: 10px; background: #fbfcff; color: #25397c; padding: 12px 14px; font:inherit; font-size: 15px; line-height: 1.6; min-height: 48px; transition:border-color 180ms ease,box-shadow 180ms ease}
.hr-careers textarea { resize:vertical; min-height: 160px}
.hr-careers input:focus,.hr-careers textarea:focus,.hr-careers select:focus { outline:none; border-color: #1a4d9f; box-shadow: 0 0 0 3px rgb(26 77 159 / 12%)}
.hr-careers input[aria-invalid=true],.hr-careers textarea[aria-invalid=true] { border-color: #b42318}
.hr-careers .careers-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap: 24px; margin: 24px 0}
.hr-careers .careers-card,.hr-careers .careers-panel { border: 1px solid #dee5f3; border-radius: 20px; background: #fff; padding: 32px; box-shadow: 0 8px 28px rgb(37 57 124 / 4%); min-width: 0}
.hr-careers .careers-card { display:flex; flex-direction:column; gap: 12px}
.hr-careers .careers-card h2 { font-size: 24px; margin: 8px 0}
.hr-careers .careers-card p { color: #4a5d82; margin: 0}
.hr-careers .careers-card-link { color:inherit; text-decoration:none}
.hr-careers .careers-card-link:hover { text-decoration:underline; text-underline-offset: 5px}
.hr-careers .careers-pills { display:flex; gap: 8px; flex-wrap:wrap}
.hr-careers .careers-pill { background: #edf1fa; border-radius: 8px; padding: 4px 10px; font-size: 13px}
.hr-careers .careers-pill-accent { background: #fff0e4; color: #a8480d}
.hr-careers .careers-link,.hr-careers .careers-button { display:inline-flex; align-items:center; justify-content:center; gap: 8px; min-height: 48px; padding: 12px 20px; border-radius: 12px; border: 1px solid #c5cfe1; color: #25397c; background: #fff; font:inherit; font-weight: 700; font-size: 14px; cursor:pointer; text-decoration:none; transition:background 180ms ease,border-color 180ms ease}
.hr-careers .careers-link:hover,.hr-careers .careers-button:hover { background: #edf1fa; border-color: #25397c}
.hr-careers .careers-primary { color: #172656; background: #f57e20; border-color:transparent}
.hr-careers .careers-primary:hover { background: #ffa356; border-color:transparent}
.hr-careers .careers-button:disabled { opacity:.6; cursor:wait}
.hr-careers a:focus-visible,.hr-careers button:focus-visible { outline: 3px solid #f57e20; outline-offset: 4px}
.hr-careers .careers-card-footer { margin-top:auto; padding-top: 20px; border-top: 1px solid #edf1fa; display:flex; align-items:center; justify-content:space-between; gap: 16px; flex-wrap:wrap}
.hr-careers .careers-card-footer time { color: #4a5d82; font-size: 13px}
.hr-careers .careers-state { padding: 48px 32px; text-align:center; border: 1px solid #dee5f3; border-radius: 20px; background: #fff; margin: 0; box-shadow: 0 8px 28px rgb(37 57 124 / 4%)}
.hr-careers .careers-state p { color: #4a5d82; margin: 12px auto 24px; max-width: 680px}
.hr-careers .careers-error { color: #b42318; font-size: 14px; margin: 8px 0}
.hr-careers .careers-notice { background: #fff5e9; border: 1px solid #f3d2af; border-radius: 12px; padding: 20px; color: #784315; margin: 24px 0}
.hr-careers .careers-back { display:flex; width:fit-content; min-height: 44px; align-items:center; margin-bottom: 20px; color: #e0e8f7; font-size: 14px; font-weight: 600; text-underline-offset: 5px}
.hr-careers .careers-detail-grid { display:grid; grid-template-columns:minmax(0,2fr) minmax(260px,1fr); gap: 32px; align-items:start}
.hr-careers .careers-facts { margin: 0}
.hr-careers .careers-facts>div { padding: 12px 0; border-bottom: 1px solid #edf1fa}
.hr-careers .careers-facts dt { font-size: 13px; color: #4a5d82}
.hr-careers .careers-facts dd { margin: 4px 0; font-weight: 700; white-space:pre-line}
.hr-careers .careers-editorial { overflow-wrap:anywhere; white-space:normal; color: #4a5d82}
.hr-careers .careers-editorial p { margin: 0 0 16px}
.hr-careers .careers-editorial ul,.hr-careers .careers-editorial ol { padding-inline-start: 24px; margin: 16px 0; list-style:revert}
.hr-careers .careers-editorial h2,.hr-careers .careers-editorial h3 { color: #25397c}
.hr-careers .careers-editorial a { color: #25397c; text-decoration:underline}
.hr-careers .careers-section { margin-bottom: 28px}
.hr-careers .careers-form { max-width: 850px; margin: 0 auto; padding: 36px}
.hr-careers .careers-form-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap: 24px}
.hr-careers .careers-form-wide { grid-column: 1/-1}
.hr-careers .careers-help { font-size: 13px; color: #4a5d82; margin: 8px 0}
.hr-careers .careers-check { display:flex; align-items:start; gap: 12px; cursor:pointer; font-weight: 400}
.hr-careers .careers-check input { width: 22px; height: 22px; flex-shrink: 0; margin-top: 4px; accent-color: #25397c}
.hr-careers .careers-privacy { white-space:pre-line; font-size: 14px; color: #4a5d82; max-height: 320px; overflow-y:auto; padding: 20px; background: #f5f7fc; border-radius: 12px; border: 1px solid #dee5f3}
.hr-careers .careers-privacy h2 { font-size: 19px}
.hr-careers .careers-reference { font-size:clamp(20px,4vw,32px); font-weight: 800; letter-spacing:.05em; color: #25397c; overflow-wrap:anywhere}
.hr-careers .careers-success-icon { display:grid; place-items:center; width: 72px; height: 72px; border-radius: 50%; background: #e9f5ef; color: #137947; font-size: 36px; margin: 0 auto 24px}
.hr-careers[dir="rtl"] .careers-hero { background-image:linear-gradient(250deg,rgb(15 29 71 / 95%),rgb(37 57 124 / 87%),rgb(26 77 159 / 72%)),url('/images/background/backgroundMic.webp')}
.hr-careers .careers-eyebrow::before { content:''; width: 24px; height: 3px; flex-shrink: 0; background: #f57e20; border-radius: 2px}
.hr-careers[dir="rtl"] .careers-eyebrow { letter-spacing: 0}
.hr-careers select { padding-inline-end: 28px}
.hr-careers input::placeholder,.hr-careers textarea::placeholder { color: #697893; opacity: 1}
.hr-careers input[type="checkbox"]:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px}
.hr-careers .careers-hero .careers-pill { background:rgb(255 255 255 / 10%); color: #eef2fc; border: 1px solid rgb(255 255 255 / 22%)}
.hr-careers .careers-hero .careers-pill-accent { background: #fff0e4; color: #a8480d; border-color:transparent}
.hr-careers .careers-state::before,.hr-careers .careers-section>h2::before { content:''; display:block; width: 32px; height: 4px; border-radius: 3px; background: #f57e20; margin: 0 auto 20px}
.hr-careers .careers-section>h2::before { margin: 0 0 16px}
.hr-careers .careers-back:hover { color: #ffb47b}
.hr-careers .careers-facts>div:first-child { padding-top: 0}
.hr-careers .careers-facts dd { overflow-wrap:anywhere}
.hr-careers .careers-form>.careers-help { margin: 0 0 28px}
@media(max-width: 1000px) { .hr-careers .careers-toolbar { grid-template-columns:repeat(2,minmax(0,1fr))}
.hr-careers .careers-detail-grid { grid-template-columns:minmax(0,1.5fr) minmax(240px,1fr); gap: 24px}
}
@media(max-width: 767px) { .hr-careers .careers-hero { padding-block: 44px 40px}
.hr-careers .careers-container { padding-inline: 20px}
.hr-careers .careers-grid,.hr-careers .careers-toolbar,.hr-careers .careers-detail-grid,.hr-careers .careers-form-fields { grid-template-columns:minmax(0,1fr)}
.hr-careers .careers-card,.hr-careers .careers-panel,.hr-careers .careers-toolbar { padding: 24px; border-radius: 16px}
.hr-careers .careers-intro { font-size: 16px}
}
@media(max-width: 767px) { .hr-careers { padding-bottom: 40px}
.hr-careers .careers-body { padding-top: 40px}
.hr-careers .careers-state { padding: 32px 24px; border-radius: 16px}
}
@media(prefers-reduced-motion:reduce) { .hr-careers * { transition:none!important}
}
</style>
