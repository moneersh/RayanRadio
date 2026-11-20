<template>
  <div
    class="terms-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <header
      class="terms-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div class="terms-container container mx-auto hero-layout">
        <div class="hero-copy">
          <span class="hero-eyebrow"><span aria-hidden="true" /><bdi dir="ltr">RAYAN FM · 90.2</bdi></span>
          <h1>{{ t('terms.title') }}</h1>
          <p class="hero-subtitle">
            {{ t('terms.subtitle') }}
          </p>
          <p class="hero-description">
            {{ t('terms.description') }}
          </p>
          <p class="updated-date">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              aria-hidden="true"
            ><rect
              x="3"
              y="5"
              width="18"
              height="16"
              rx="3"
            /><path d="M7 3v4m10-4v4M3 11h18" /></svg>
            <span>{{ t('terms.lastUpdated') }}: <time datetime="2026-11-20">{{ t('terms.updateDate') }}</time></span>
          </p>
        </div>
        <aside
          class="terms-summary"
          aria-labelledby="terms-summary-title"
        >
          <span
            class="summary-icon"
            aria-hidden="true"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            ><rect
              x="5"
              y="3"
              width="14"
              height="18"
              rx="3"
            /><path d="M9 8h6M9 12h6M9 16h4" /></svg>
          </span>
          <h2 id="terms-summary-title">
            {{ t('terms.summaryTitle') }}
          </h2>
          <p>{{ t('terms.summaryText') }}</p>
          <p class="summary-note">
            {{ t('terms.summaryNote') }}
          </p>
        </aside>
      </div>
    </header>

    <div class="terms-container container mx-auto policy-layout">
      <nav
        class="policy-toc"
        aria-labelledby="terms-contents-title"
      >
        <h2 id="terms-contents-title">
          {{ t('terms.onThisPage') }}
        </h2>
        <ol>
          <li
            v-for="(section, index) in sections"
            :key="section.id"
          >
            <a :href="`#${section.id}`"><span
              class="toc-number"
              aria-hidden="true"
            >{{ sectionNumber(index) }}</span><span>{{ t(`terms.${section.key}.title`) }}</span></a>
          </li>
        </ol>
      </nav>

      <div class="policy-content">
        <section
          v-for="section in sections"
          :id="section.id"
          :key="section.id"
          class="policy-card"
          tabindex="-1"
          :aria-labelledby="`${section.id}-title`"
        >
          <div class="section-heading">
            <span
              class="section-mark"
              aria-hidden="true"
            />
            <h2 :id="`${section.id}-title`">
              {{ t(`terms.${section.key}.title`) }}
            </h2>
          </div>

          <template v-if="section.key === 'acceptableUse'">
            <p>{{ t('terms.acceptableUse.intro') }}</p>
            <ul class="policy-list">
              <li
                v-for="point in ['spam', 'identity', 'lawful', 'security', 'disruption']"
                :key="point"
              >
                {{ t(`terms.acceptableUse.${point}`) }}
              </li>
            </ul>
            <p class="policy-note">
              {{ t('terms.acceptableUse.access') }}
            </p>
          </template>

          <template v-else-if="section.key === 'processing'">
            <p>{{ t('terms.processing.intro') }}</p>
            <ol class="workflow-steps">
              <li
                v-for="(step, index) in ['save', 'email', 'contacts']"
                :key="step"
              >
                <span
                  class="step-number"
                  aria-hidden="true"
                >{{ sectionNumber(index) }}</span>
                <div><h3>{{ t(`terms.processing.steps.${step}.title`) }}</h3><p>{{ t(`terms.processing.steps.${step}.content`) }}</p></div>
              </li>
            </ol>
            <dl class="mail-routing">
              <div><dt>{{ t('terms.processing.sender') }}</dt><dd><a href="mailto:rayanfm90.2@gmail.com"><bdi dir="ltr">rayanfm90.2@gmail.com</bdi></a></dd></div>
              <div><dt>{{ t('terms.processing.destination') }}</dt><dd><a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a></dd></div>
            </dl>
            <p>{{ t('terms.processing.routing') }}</p>
            <p class="policy-note">
              {{ t('terms.processing.reliability') }}
            </p>
          </template>

          <template v-else-if="section.key === 'googleAuthorization'">
            <p class="policy-note oauth-notice">
              {{ t('terms.googleAuthorization.notice') }}
            </p>
            <p>{{ t('terms.googleAuthorization.content') }}</p>
          </template>

          <template v-else-if="section.key === 'privacy'">
            <p>{{ t('terms.privacy.content') }}</p>
            <router-link
              :to="localizedPath('/privacy-policy', locale)"
              class="policy-link"
            >
              {{ t('terms.privacy.link') }}<svg
                class="direction-arrow"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                aria-hidden="true"
              ><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
            </router-link>
          </template>

          <template v-else-if="section.key === 'youtube'">
            <p>{{ t('terms.youtube.content1') }}</p>
            <p>{{ t('terms.youtube.content2') }}</p>
            <ul class="policy-list">
              <li><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">{{ t('terms.youtube.termsLink') }}</a></li>
              <li><a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">{{ t('terms.youtube.privacyLink') }}</a></li>
            </ul>
          </template>

          <template v-else-if="section.key === 'contact'">
            <p>{{ t('terms.contact.content') }}</p>
            <p class="terms-contact-email">
              <a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a>
            </p>
            <router-link
              :to="localizedPath('/contact', locale)"
              class="terms-button button-orange"
            >
              {{ t('terms.contact.form') }}<svg
                class="direction-arrow"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                aria-hidden="true"
              ><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
            </router-link>
          </template>

          <template v-else>
            <p
              v-for="paragraph in section.paragraphs"
              :key="paragraph"
            >
              {{ t(`terms.${section.key}.${paragraph}`) }}
            </p>
          </template>
        </section>

        <footer class="policy-footer">
          <p>{{ t('terms.footer') }}</p>
          <router-link
            :to="localizedPath('/', locale)"
            class="terms-button button-blue"
          >
            {{ t('terms.returnHome') }}
          </router-link>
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

const { t, locale } = useI18n({ useScope: 'global' });
const { currentBackground } = useRandomBackground();
useSeo();

const sections = [
  { id: 'terms-overview', key: 'scope', paragraphs: ['content1', 'content2'] },
  { id: 'terms-listening', key: 'listening', paragraphs: ['content1', 'content2', 'content3'] },
  { id: 'terms-acceptable-use', key: 'acceptableUse', paragraphs: [] },
  { id: 'terms-content-rights', key: 'contentRights', paragraphs: ['content1', 'content2'] },
  { id: 'terms-inquiries', key: 'inquiries', paragraphs: ['content1', 'content2', 'content3'] },
  { id: 'terms-inquiry-processing', key: 'processing', paragraphs: [] },
  { id: 'terms-google-authorization', key: 'googleAuthorization', paragraphs: [] },
  { id: 'terms-privacy', key: 'privacy', paragraphs: [] },
  { id: 'terms-measurement', key: 'measurement', paragraphs: ['content1', 'content2'] },
  { id: 'terms-external-services', key: 'externalServices', paragraphs: ['content1', 'content2', 'content3'] },
  { id: 'terms-referrals', key: 'referrals', paragraphs: ['content1', 'content2'] },
  { id: 'terms-youtube', key: 'youtube', paragraphs: [] },
  { id: 'terms-changes', key: 'changes', paragraphs: ['content'] },
  { id: 'terms-contact', key: 'contact', paragraphs: [] },
];
const numbers = computed(() => new Intl.NumberFormat(locale.value === 'ar' ? 'ar' : 'en', { minimumIntegerDigits: 2, useGrouping: false }));
const sectionNumber = (index: number) => numbers.value.format(index + 1);
</script>

<style scoped>
.terms-page { color: #25397c; background: #f5f7fc; }
.terms-container { padding-inline: 24px; }
.terms-hero { position: relative; isolation: isolate; color: #fff; background-color: #25397c; background-size: cover; background-position: center; }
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
.terms-summary { padding: 30px; border: 1px solid rgb(255 255 255 / 22%); border-radius: 24px; background: linear-gradient(145deg, rgb(255 255 255 / 11%), rgb(255 255 255 / 3%)); box-shadow: 0 16px 40px rgb(0 0 0 / 10%); backdrop-filter: blur(12px); }
.summary-icon { display: inline-flex; align-items: center; justify-content: center; width: 50px; height: 50px; border-radius: 13px; margin-bottom: 18px; color: #ffb47b; background: rgb(255 255 255 / 8%); }
.terms-summary h2 { margin: 0 0 12px; font-size: 22px; font-weight: 700; line-height: 1.5; }
.terms-summary p { margin: 0; color: #e0e8f7; font-size: 14px; line-height: 1.9; }
.terms-summary .summary-note { margin-top: 18px; padding-top: 16px; border-top: 1px solid rgb(255 255 255 / 20%); color: #fff; font-size: 13px; }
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
.policy-card p, .policy-card li { color: #4a5d82; font-size: 15px; line-height: 1.95; }
.policy-card p { margin: 0 0 16px; }
.policy-card > p:last-child { margin-bottom: 0; }
.policy-card h3 { margin: 0 0 8px; font-size: 16px; font-weight: 700; line-height: 1.6; }
.policy-card a { color: #25397c; text-decoration: underline; text-underline-offset: 4px; overflow-wrap: anywhere; }
.policy-card a:hover { color: #a8480c; }
.policy-card .policy-note { padding-inline-start: 16px; border-inline-start: 3px solid #f57e20; font-size: 14px; }
.policy-card .oauth-notice { color: #25397c; font-weight: 600; }
.workflow-steps { list-style: none; margin: 24px 0; padding: 0; }
.workflow-steps li { display: flex; align-items: flex-start; gap: 16px; padding-block: 20px; border-bottom: 1px solid #e6ebf5; }
.workflow-steps li:first-child { padding-top: 0; }
.workflow-steps li:last-child { border-bottom: 0; padding-bottom: 0; }
.workflow-steps p { margin-bottom: 0; }
.step-number { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 36px; height: 36px; border-radius: 10px; color: #a8480c; background: #fff0e4; font-size: 12px; font-weight: 700; }
.mail-routing { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; padding: 20px; margin: 24px 0; border: 1px solid #dee5f3; border-radius: 14px; background: #f5f7fc; }
.mail-routing div { min-width: 0; }
.mail-routing dt { margin-bottom: 6px; color: #4a5d82; font-size: 12px; line-height: 1.7; }
.mail-routing dd { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.8; }
.mail-routing bdi, .terms-contact-email bdi { overflow-wrap: anywhere; }
.policy-list { padding-inline-start: 22px; margin-block: 12px 20px; }
.policy-list li { padding-inline-start: 4px; margin-block: 6px; }
.policy-list li::marker { color: #a8480c; }
.policy-card .policy-link { display: inline-flex; align-items: center; gap: 9px; min-height: 44px; font-weight: 600; }
.policy-card .terms-contact-email { margin-block: 20px 24px; font-size: 18px; font-weight: 700; }
.terms-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 22px; border: 1px solid transparent; border-radius: 12px; font-size: 14px; font-weight: 700; text-decoration: none !important; transition: background 180ms ease, border-color 180ms ease; }
.policy-card .button-orange { background: #f57e20; color: #172656; }
.policy-card .button-orange:hover { background: #ffa356; color: #172656; }
.button-blue { color: #fff; background: #25397c; }
.button-blue:hover { background: #1a4d9f; }
.policy-footer { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 12px 4px 0; }
.policy-footer p { margin: 0; color: #4a5d82; font-size: 13px; line-height: 1.8; }
.policy-footer .terms-button { flex-shrink: 0; }
[dir="rtl"] .direction-arrow { transform: rotate(180deg); }
.terms-page a:focus-visible, .policy-card:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 1023px) {
  .hero-layout { gap: 32px; }
  .terms-summary { padding: 24px; }
  .policy-layout { grid-template-columns: 220px minmax(0, 1fr); gap: 24px; }
  .policy-toc { padding: 20px 12px; }
  .policy-card { padding: 26px; }
  .mail-routing { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 767px) {
  .terms-container { padding-inline: 20px; }
  .hero-layout { grid-template-columns: minmax(0, 1fr); padding-block: 44px 48px; gap: 28px; }
  .hero-description { font-size: 15px; }
  .terms-summary { border-radius: 20px; }
  .terms-summary h2 { font-size: 20px; }
  .summary-icon { width: 42px; height: 42px; margin-bottom: 14px; }
  .policy-layout { grid-template-columns: minmax(0, 1fr); gap: 24px; padding-block: 32px 40px; }
  .policy-toc { position: static; max-height: none; overflow-y: visible; padding: 20px 14px; }
  .policy-toc ol { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 8px; }
  .policy-toc a { padding-inline: 6px; font-size: 12px; }
  .policy-card { padding: 24px 20px; border-radius: 18px; }
  .workflow-steps li { gap: 12px; }
  .step-number { width: 30px; height: 30px; }
  .mail-routing { padding: 18px; }
  .policy-footer { align-items: flex-start; flex-direction: column; padding-top: 8px; }
}
@media (max-width: 380px) {
  .policy-toc ol { grid-template-columns: minmax(0, 1fr); }
  .terms-button { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .terms-page * { transition: none !important; }
}
</style>
