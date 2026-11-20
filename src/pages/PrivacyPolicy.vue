<template>
  <div class="privacy-page" :dir="locale === 'ar' ? 'rtl' : 'ltr'">
    <header class="privacy-hero" :style="{ backgroundImage: `url('${currentBackground}')` }">
      <div class="hero-shade" aria-hidden="true" />
      <div class="privacy-container container mx-auto hero-layout">
        <div class="hero-copy">
          <span class="hero-eyebrow"><span aria-hidden="true" /><bdi dir="ltr">RAYAN FM · 90.2</bdi></span>
          <h1>{{ t('privacy.title') }}</h1>
          <p class="hero-subtitle">{{ t('privacy.subtitle') }}</p>
          <p class="hero-description">{{ t('privacy.description') }}</p>
          <p class="updated-date">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 11h18" /></svg>
            <span>{{ t('privacy.lastUpdated') }}: <time datetime="2026-11-20">{{ t('privacy.updateDate') }}</time></span>
          </p>
        </div>
        <aside class="privacy-summary" aria-labelledby="privacy-summary-title">
          <span class="summary-icon" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6l-8-3Z" /><path d="m8 12 3 3 5-6" /></svg>
          </span>
          <h2 id="privacy-summary-title">{{ t('privacy.summaryTitle') }}</h2>
          <p>{{ t('privacy.summaryText') }}</p>
          <p class="summary-note">{{ t('privacy.summaryNote') }}</p>
        </aside>
      </div>
    </header>

    <div class="privacy-container container mx-auto policy-layout">
      <nav class="policy-toc" aria-labelledby="privacy-contents-title">
        <h2 id="privacy-contents-title">{{ t('privacy.onThisPage') }}</h2>
        <ol>
          <li v-for="(section, index) in sections" :key="section.id">
            <a :href="`#${section.id}`"><span class="toc-number" aria-hidden="true">{{ sectionNumber(index) }}</span><span>{{ t(`privacy.${section.key}.title`) }}</span></a>
          </li>
        </ol>
      </nav>

      <div class="policy-content">
        <section v-for="section in sections" :id="section.id" :key="section.id" class="policy-card" :aria-labelledby="`${section.id}-title`">
          <div class="section-heading">
            <span class="section-mark" aria-hidden="true" />
            <h2 :id="`${section.id}-title`">{{ t(`privacy.${section.key}.title`) }}</h2>
          </div>

          <template v-if="section.key === 'infoCollection'">
            <p>{{ t('privacy.infoCollection.intro') }}</p>
            <div class="collection-grid">
              <div v-for="kind in ['personal', 'interaction', 'technical']" :key="kind" class="collection-item">
                <h3>{{ t(`privacy.infoCollection.${kind}.title`) }}</h3>
                <p>{{ t(`privacy.infoCollection.${kind}.content`) }}</p>
              </div>
            </div>
            <p class="policy-note">{{ t('privacy.infoCollection.note') }}</p>
          </template>

          <template v-else-if="section.key === 'analytics'">
            <p v-for="paragraph in ['content1', 'content2', 'content3', 'content4', 'content5']" :key="paragraph">{{ t(`privacy.analytics.${paragraph}`) }}</p>
            <ul class="provider-links">
              <li><a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">{{ t('privacy.analytics.googleInfo') }}<span aria-hidden="true">↗</span></a></li>
              <li><a href="https://tools.google.com/dlpage/gaoptout/" target="_blank" rel="noopener noreferrer">{{ t('privacy.analytics.optOut') }}<span aria-hidden="true">↗</span></a></li>
            </ul>
          </template>

          <template v-else-if="section.key === 'contactForm'">
            <p>{{ t('privacy.contactForm.intro') }}</p>
            <ol class="workflow-steps">
              <li v-for="(step, index) in ['save', 'email', 'contacts']" :key="step">
                <span class="step-number" aria-hidden="true">{{ sectionNumber(index) }}</span>
                <div><h3>{{ t(`privacy.contactForm.steps.${step}.title`) }}</h3><p>{{ t(`privacy.contactForm.steps.${step}.content`) }}</p></div>
              </li>
            </ol>
            <dl class="mail-routing">
              <div><dt>{{ t('privacy.contactForm.sender') }}</dt><dd><a href="mailto:rayanfm90.2@gmail.com"><bdi dir="ltr">rayanfm90.2@gmail.com</bdi></a></dd></div>
              <div><dt>{{ t('privacy.contactForm.destination') }}</dt><dd><a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a></dd></div>
            </dl>
            <p>{{ t('privacy.contactForm.routing') }}</p>
            <p class="policy-note">{{ t('privacy.contactForm.reliability') }}</p>
          </template>

          <template v-else-if="section.key === 'usage'">
            <p>{{ t('privacy.usage.intro') }}</p>
            <ul class="policy-list"><li v-for="point in ['point1', 'point2', 'point3', 'point4', 'point5']" :key="point">{{ t(`privacy.usage.${point}`) }}</li></ul>
            <p class="policy-note">{{ t('privacy.usage.note') }}</p>
          </template>

          <template v-else-if="section.key === 'sharing'">
            <p class="sharing-guarantee">{{ t('privacy.sharing.guarantee') }}</p>
            <p>{{ t('privacy.sharing.intro') }}</p>
            <div class="provider-list">
              <div v-for="provider in providers" :key="provider.key"><h3><bdi>{{ provider.name }}</bdi></h3><p>{{ t(`privacy.sharing.${provider.key}`) }}</p></div>
            </div>
            <p>{{ t('privacy.sharing.legal') }}</p>
            <p>{{ t('privacy.sharing.international') }}</p>
            <p>{{ t('privacy.sharing.providerPolicies') }}</p>
            <ul class="provider-links">
              <li><a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">{{ t('privacy.sharing.googlePolicy') }}<span aria-hidden="true">↗</span></a></li>
              <li><a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">{{ t('privacy.sharing.cloudflarePolicy') }}<span aria-hidden="true">↗</span></a></li>
              <li><a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" target="_blank" rel="noopener noreferrer">{{ t('privacy.sharing.githubPolicy') }}<span aria-hidden="true">↗</span></a></li>
            </ul>
          </template>

          <template v-else-if="section.key === 'youtube'">
            <p v-for="paragraph in ['content1', 'content2', 'content3', 'content4']" :key="paragraph">{{ t(`privacy.youtube.${paragraph}`) }}</p>
            <ul class="provider-links">
              <li><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">{{ t('privacy.youtube.termsLink') }}<span aria-hidden="true">↗</span></a></li>
              <li><a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">{{ t('privacy.youtube.privacyLink') }}<span aria-hidden="true">↗</span></a></li>
            </ul>
          </template>

          <template v-else-if="section.key === 'rights'">
            <p>{{ t('privacy.rights.intro') }}</p>
            <ul class="policy-list"><li v-for="right in ['access', 'correction', 'withdraw']" :key="right">{{ t(`privacy.rights.${right}`) }}</li></ul>
            <p>{{ t('privacy.rights.note') }}</p>
          </template>

          <template v-else-if="section.key === 'contact'">
            <p>{{ t('privacy.contact.intro') }}</p>
            <dl class="privacy-contact-details">
              <div><dt>{{ t('privacy.contact.email') }}</dt><dd><a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a></dd></div>
              <div><dt>{{ t('privacy.contact.address') }}</dt><dd>{{ t('privacy.contact.location') }}</dd></div>
            </dl>
            <router-link :to="localizedPath('/contact', locale)" class="privacy-button button-orange">{{ t('privacy.contact.form') }}<svg class="direction-arrow" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6" /></svg></router-link>
          </template>

          <template v-else>
            <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ t(`privacy.${section.key}.${paragraph}`) }}</p>
          </template>
        </section>

        <footer class="policy-footer">
          <p>{{ t('privacy.footer.commitment') }}</p>
          <router-link :to="localizedPath('/', locale)" class="privacy-button button-blue">{{ t('privacy.returnHome') }}</router-link>
        </footer>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { localizedPath } from '../seo/site';
import { useSeo } from '../composables/useSeo';
import { useRandomBackground } from '../composables/useRandomBackground';

const { t, locale } = useI18n();
const { currentBackground } = useRandomBackground();
useSeo();

const sections = [
  { id: 'privacy-overview', key: 'introduction', paragraphs: ['content1', 'content2'] },
  { id: 'privacy-information', key: 'infoCollection', paragraphs: [] },
  { id: 'privacy-analytics', key: 'analytics', paragraphs: [] },
  { id: 'privacy-inquiry-form', key: 'contactForm', paragraphs: [] },
  { id: 'privacy-use', key: 'usage', paragraphs: [] },
  { id: 'privacy-providers', key: 'sharing', paragraphs: [] },
  { id: 'privacy-media', key: 'media', paragraphs: ['content1', 'content2', 'content3'] },
  { id: 'privacy-youtube', key: 'youtube', paragraphs: [] },
  { id: 'privacy-retention', key: 'retention', paragraphs: ['content1', 'content2', 'content3', 'content4'] },
  { id: 'privacy-security', key: 'security', paragraphs: ['content1', 'content2', 'content3'] },
  { id: 'privacy-browser-storage', key: 'cookies', paragraphs: ['content1', 'content2', 'content3'] },
  { id: 'privacy-requests', key: 'rights', paragraphs: [] },
  { id: 'privacy-children', key: 'children', paragraphs: ['content1', 'content2'] },
  { id: 'privacy-changes', key: 'changes', paragraphs: ['content'] },
  { id: 'privacy-contact', key: 'contact', paragraphs: [] },
];
const providers = [
  { key: 'github', name: 'GitHub Pages' },
  { key: 'cloudflare', name: 'Cloudflare' },
  { key: 'google', name: 'Google' },
  { key: 'shoutstream', name: 'ShoutStream' },
  { key: 'mailbox', name: 'Titan' },
];
const numbers = computed(() => new Intl.NumberFormat(locale.value === 'ar' ? 'ar' : 'en', { minimumIntegerDigits: 2, useGrouping: false }));
const sectionNumber = (index: number) => numbers.value.format(index + 1);
</script>

<style scoped>
.privacy-page { color: #25397c; background: #f5f7fc; }
.privacy-container { padding-inline: 24px; }
.privacy-hero { position: relative; isolation: isolate; color: #fff; background-color: #25397c; background-size: cover; background-position: center; }
.hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(100deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 80%) 58%, rgb(26 77 159 / 62%)); }
[dir="rtl"] .hero-shade { background: linear-gradient(260deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 80%) 58%, rgb(26 77 159 / 62%)); }
.hero-layout { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: clamp(32px, 6vw, 80px); align-items: center; padding-block: clamp(56px, 6vw, 88px); }
.hero-copy { max-width: 680px; }
.hero-eyebrow { display: inline-flex; align-items: center; gap: 10px; color: #eef2fc; font-size: 12px; font-weight: 600; letter-spacing: 0.1em; margin-bottom: 20px; }
.hero-eyebrow > span { width: 24px; height: 3px; background: #f57e20; border-radius: 2px; }
.hero-copy h1 { margin: 0; font-size: clamp(36px, 4.5vw, 60px); font-weight: 800; line-height: 1.35; letter-spacing: -0.03em; }
[dir="rtl"] .hero-copy h1 { letter-spacing: 0; }
.hero-subtitle { margin: 12px 0 16px; color: #ffb47b; font-size: clamp(19px, 2.2vw, 26px); font-weight: 600; line-height: 1.6; }
.hero-description { max-width: 54ch; margin: 0; color: #e0e8f7; font-size: 16px; line-height: 1.9; }
.updated-date { display: inline-flex; align-items: center; gap: 9px; margin: 24px 0 0; padding: 9px 13px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 10px; color: #e0e8f7; font-size: 12px; line-height: 1.7; }
.updated-date svg { flex-shrink: 0; color: #ffb47b; }
.privacy-summary { padding: 30px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 24px; background: linear-gradient(145deg, rgb(255 255 255 / 11%), rgb(255 255 255 / 3%)); box-shadow: 0 16px 40px rgb(0 0 0 / 10%); backdrop-filter: blur(12px); }
.summary-icon { display: inline-flex; align-items: center; justify-content: center; width: 50px; height: 50px; border-radius: 13px; margin-bottom: 18px; color: #ffb47b; background: rgb(255 255 255 / 8%); }
.privacy-summary h2 { margin: 0 0 12px; font-size: 22px; font-weight: 700; line-height: 1.5; }
.privacy-summary p { margin: 0; color: #e0e8f7; font-size: 14px; line-height: 1.9; }
.privacy-summary .summary-note { margin-top: 18px; padding-top: 16px; border-top: 1px solid rgb(255 255 255 / 20%); color: #fff; font-size: 13px; }
.policy-layout { display: grid; grid-template-columns: 260px minmax(0, 1fr); align-items: start; gap: 32px; padding-block: 56px 64px; }
.policy-toc { position: sticky; top: 104px; max-height: calc(100dvh - var(--radio-player-height, 91px) - 130px); overflow-y: auto; padding: 24px 18px; border: 1px solid #dee5f3; border-radius: 20px; background: #fff; }
.policy-toc h2 { margin: 0 10px 14px; font-size: 16px; font-weight: 700; line-height: 1.6; }
.policy-toc ol { list-style: none; padding: 0; margin: 0; }
.policy-toc a { display: flex; align-items: baseline; gap: 10px; padding: 9px 10px; border-radius: 8px; color: #4a5d82; font-size: 13px; line-height: 1.65; text-decoration: none; }
.policy-toc a:hover { color: #25397c; background: #f0f3fa; }
.toc-number { flex-shrink: 0; color: #a8480c; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
.policy-content { min-width: 0; }
.policy-card { scroll-margin-top: 110px; margin-bottom: 20px; padding: 32px; border: 1px solid #dee5f3; border-radius: 20px; background: #fff; }
.policy-card:target { border-color: #f57e20; }
.section-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
.section-mark { width: 4px; height: 25px; flex-shrink: 0; border-radius: 3px; background: #f57e20; }
.section-heading h2 { margin: 0; font-size: clamp(21px, 2.2vw, 26px); font-weight: 800; line-height: 1.5; }
.policy-card p, .policy-card li, .privacy-contact-details dd { color: #4a5d82; font-size: 15px; line-height: 1.95; }
.policy-card p { margin: 0 0 16px; }
.policy-card > p:last-child { margin-bottom: 0; }
.policy-card h3 { margin: 0 0 8px; font-size: 16px; font-weight: 700; line-height: 1.6; }
.policy-card a { color: #25397c; text-decoration: underline; text-underline-offset: 4px; overflow-wrap: anywhere; }
.policy-card a:hover { color: #a8480c; }
.collection-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin: 20px 0; }
.collection-item { padding: 20px; border: 1px solid #dee5f3; border-radius: 14px; background: #f5f7fc; }
.collection-item:last-child { grid-column: 1 / -1; }
.collection-item p { margin: 0; font-size: 14px; }
.policy-card .policy-note { padding-inline-start: 16px; border-inline-start: 3px solid #f57e20; font-size: 14px; }
.workflow-steps { list-style: none; margin: 24px 0; padding: 0; }
.workflow-steps li { display: flex; align-items: flex-start; gap: 16px; padding-block: 20px; border-bottom: 1px solid #e6ebf5; }
.workflow-steps li:first-child { padding-top: 0; }
.workflow-steps li:last-child { border-bottom: 0; padding-bottom: 0; }
.workflow-steps p { margin-bottom: 0; }
.step-number { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 36px; height: 36px; border-radius: 10px; color: #a8480c; background: #fff0e4; font-size: 12px; font-weight: 700; }
.mail-routing { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; padding: 20px; margin: 24px 0; border: 1px solid #dee5f3; border-radius: 14px; background: #f5f7fc; }
.mail-routing div, .privacy-contact-details div { min-width: 0; }
.mail-routing dt, .privacy-contact-details dt { margin-bottom: 6px; color: #4a5d82; font-size: 12px; line-height: 1.7; }
.mail-routing dd { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.8; }
.mail-routing bdi, .privacy-contact-details bdi { overflow-wrap: anywhere; }
.policy-list { padding-inline-start: 22px; margin-block: 12px 20px; }
.policy-list li { padding-inline-start: 4px; margin-block: 6px; }
.policy-list li::marker { color: #a8480c; }
.policy-card .sharing-guarantee { padding: 16px 20px; margin-bottom: 20px; border: 1px solid #dee5f3; border-radius: 12px; color: #25397c; background: #f5f7fc; font-weight: 600; }
.provider-list { margin-block: 20px 24px; }
.provider-list > div { padding-block: 16px; border-bottom: 1px solid #e6ebf5; }
.provider-list > div:first-child { padding-top: 0; }
.provider-list > div:last-child { padding-bottom: 0; border: 0; }
.provider-list p { margin: 0; }
.provider-links { display: flex; flex-wrap: wrap; gap: 4px 20px; list-style: none; padding: 0; margin: 0; }
.provider-links a { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; font-size: 14px; }
.privacy-contact-details { display: grid; gap: 20px; margin: 24px 0; }
.privacy-contact-details dd { margin: 0; }
.privacy-contact-details div:first-child dd { font-size: 18px; font-weight: 700; }
.privacy-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 22px; border: 1px solid transparent; border-radius: 12px; font-size: 14px; font-weight: 700; text-decoration: none !important; transition: background 180ms ease, border-color 180ms ease; }
.policy-card .button-orange { background: #f57e20; color: #172656; }
.policy-card .button-orange:hover { background: #ffa356; color: #172656; }
.button-blue { color: #fff; background: #25397c; }
.button-blue:hover { background: #1a4d9f; }
.policy-footer { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 12px 4px 0; }
.policy-footer p { margin: 0; color: #4a5d82; font-size: 13px; line-height: 1.8; }
.policy-footer .privacy-button { flex-shrink: 0; }
[dir="rtl"] .direction-arrow { transform: rotate(180deg); }
.privacy-page a:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 1023px) {
  .hero-layout { gap: 32px; }
  .privacy-summary { padding: 24px; }
  .policy-layout { grid-template-columns: 220px minmax(0, 1fr); gap: 24px; }
  .policy-toc { padding: 20px 12px; }
  .policy-card { padding: 26px; }
  .mail-routing { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 767px) {
  .privacy-container { padding-inline: 20px; }
  .hero-layout { grid-template-columns: minmax(0, 1fr); padding-block: 44px 48px; gap: 28px; }
  .hero-description { font-size: 15px; }
  .privacy-summary { border-radius: 20px; }
  .privacy-summary h2 { font-size: 20px; }
  .summary-icon { width: 42px; height: 42px; margin-bottom: 14px; }
  .policy-layout { grid-template-columns: minmax(0, 1fr); gap: 24px; padding-block: 32px 40px; }
  .policy-toc { position: static; max-height: none; overflow-y: visible; padding: 20px 14px; }
  .policy-toc ol { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 8px; }
  .policy-toc a { padding-inline: 6px; font-size: 12px; }
  .policy-card { padding: 24px 20px; border-radius: 18px; }
  .collection-grid { grid-template-columns: minmax(0, 1fr); }
  .collection-item { padding: 18px; }
  .workflow-steps li { gap: 12px; }
  .step-number { width: 30px; height: 30px; }
  .mail-routing { padding: 18px; }
  .policy-footer { align-items: flex-start; flex-direction: column; padding-top: 8px; }
}
@media (max-width: 380px) {
  .policy-toc ol { grid-template-columns: minmax(0, 1fr); }
  .privacy-button { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .privacy-page * { transition: none !important; }
}
</style>
