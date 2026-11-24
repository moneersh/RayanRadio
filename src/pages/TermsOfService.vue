<template>
  <div
    class="terms-page policy-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <header
      class="terms-hero policy-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div
        class="terms-container container mx-auto hero-layout policy-container"
      >
        <div class="hero-copy">
          <span class="hero-eyebrow"><span aria-hidden="true" /><bdi dir="ltr">RAYAN FM · 90.2</bdi></span>
          <h1>{{ t("terms.title") }}</h1>
          <p class="hero-subtitle">
            {{ t("terms.subtitle") }}
          </p>
          <p class="hero-description">
            {{ t("terms.description") }}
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
            >
              <rect
                x="3"
                y="5"
                width="18"
                height="16"
                rx="3"
              />
              <path d="M7 3v4m10-4v4M3 11h18" />
            </svg>
            <span>{{ t("terms.lastUpdated") }}:
              <time datetime="2026-11-24">{{
                t("terms.updateDate")
              }}</time></span>
          </p>
        </div>
        <aside
          class="terms-summary policy-summary"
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
            >
              <rect
                x="5"
                y="3"
                width="14"
                height="18"
                rx="3"
              />
              <path d="M9 8h6M9 12h6M9 16h4" />
            </svg>
          </span>
          <h2 id="terms-summary-title">
            {{ t("terms.summaryTitle") }}
          </h2>
          <p>{{ t("terms.summaryText") }}</p>
          <p class="summary-note">
            {{ t("terms.summaryNote") }}
          </p>
        </aside>
      </div>
    </header>

    <div
      class="terms-container container mx-auto policy-layout policy-container"
    >
      <nav
        class="policy-toc"
        aria-labelledby="terms-contents-title"
      >
        <h2 id="terms-contents-title">
          {{ t("terms.onThisPage") }}
        </h2>
        <ol>
          <li
            v-for="(section, index) in sections"
            :key="section.id"
          >
            <a :href="`#${section.id}`"><span
              class="toc-number"
              aria-hidden="true"
            >{{
              sectionNumber(index)
            }}</span><span>{{ t(`terms.${section.key}.title`) }}</span></a>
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
            <p>{{ t("terms.acceptableUse.intro") }}</p>
            <ul class="policy-list">
              <li
                v-for="point in [
                  'spam',
                  'identity',
                  'lawful',
                  'security',
                  'disruption',
                ]"
                :key="point"
              >
                {{ t(`terms.acceptableUse.${point}`) }}
              </li>
            </ul>
            <p class="policy-note">
              {{ t("terms.acceptableUse.access") }}
            </p>
          </template>

          <template v-else-if="section.key === 'processing'">
            <p>{{ t("terms.processing.intro") }}</p>
            <ol class="workflow-steps">
              <li
                v-for="(step, index) in ['save', 'email', 'contacts']"
                :key="step"
              >
                <span
                  class="step-number"
                  aria-hidden="true"
                >{{
                  sectionNumber(index)
                }}</span>
                <div>
                  <h3>{{ t(`terms.processing.steps.${step}.title`) }}</h3>
                  <p>{{ t(`terms.processing.steps.${step}.content`) }}</p>
                </div>
              </li>
            </ol>
            <dl class="mail-routing">
              <div>
                <dt>{{ t("terms.processing.sender") }}</dt>
                <dd>
                  <a href="mailto:rayanfm90.2@gmail.com"><bdi dir="ltr">rayanfm90.2@gmail.com</bdi></a>
                </dd>
              </div>
              <div>
                <dt>{{ t("terms.processing.destination") }}</dt>
                <dd>
                  <a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a>
                </dd>
              </div>
            </dl>
            <p>{{ t("terms.processing.routing") }}</p>
            <p class="policy-note">
              {{ t("terms.processing.reliability") }}
            </p>
          </template>

          <template v-else-if="section.key === 'googleAuthorization'">
            <p class="policy-note oauth-notice">
              {{ t("terms.googleAuthorization.notice") }}
            </p>
            <p>{{ t("terms.googleAuthorization.content") }}</p>
          </template>

          <template v-else-if="section.key === 'privacy'">
            <p>{{ t("terms.privacy.content") }}</p>
            <router-link
              :to="localizedPath('/privacy-policy', locale)"
              class="policy-link"
            >
              {{ t("terms.privacy.link")
              }}<svg
                class="direction-arrow"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                aria-hidden="true"
              >
                <path d="M4 12h16m-6-6 6 6-6 6" />
              </svg>
            </router-link>
          </template>

          <template v-else-if="section.key === 'youtube'">
            <p>{{ t("terms.youtube.content1") }}</p>
            <p>{{ t("terms.youtube.content2") }}</p>
            <ul class="policy-list">
              <li>
                <a
                  href="https://www.youtube.com/t/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("terms.youtube.termsLink") }}</a>
              </li>
              <li>
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("terms.youtube.privacyLink") }}</a>
              </li>
            </ul>
          </template>

          <template v-else-if="section.key === 'contact'">
            <p>{{ t("terms.contact.content") }}</p>
            <p class="terms-contact-email">
              <a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a>
            </p>
            <router-link
              :to="localizedPath('/contact', locale)"
              class="terms-button button-orange policy-button"
            >
              {{ t("terms.contact.form")
              }}<svg
                class="direction-arrow"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                aria-hidden="true"
              >
                <path d="M4 12h16m-6-6 6 6-6 6" />
              </svg>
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
          <p>{{ t("terms.footer") }}</p>
          <router-link
            :to="localizedPath('/', locale)"
            class="terms-button button-blue policy-button"
          >
            {{ t("terms.returnHome") }}
          </router-link>
        </footer>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import "../assets/styles/policy.css";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { localizedPath } from "../seo/site";
import { useSeo } from "../composables/useSeo";
import { useRandomBackground } from "../composables/useRandomBackground";

const { t, locale } = useI18n({ useScope: "global" });
const { currentBackground } = useRandomBackground();
useSeo();

const sections = [
  { id: "terms-overview", key: "scope", paragraphs: ["content1", "content2"] },
  {
    id: "terms-listening",
    key: "listening",
    paragraphs: ["content1", "content2", "content3"],
  },
  { id: "terms-acceptable-use", key: "acceptableUse", paragraphs: [] },
  {
    id: "terms-content-rights",
    key: "contentRights",
    paragraphs: ["content1", "content2"],
  },
  {
    id: "terms-inquiries",
    key: "inquiries",
    paragraphs: ["content1", "content2", "content3"],
  },
  { id: "terms-inquiry-processing", key: "processing", paragraphs: [] },
  {
    id: "terms-google-authorization",
    key: "googleAuthorization",
    paragraphs: [],
  },
  { id: "terms-privacy", key: "privacy", paragraphs: [] },
  {
    id: "terms-measurement",
    key: "measurement",
    paragraphs: ["content1", "content2"],
  },
  {
    id: "terms-external-services",
    key: "externalServices",
    paragraphs: ["content1", "content2", "content3"],
  },
  {
    id: "terms-referrals",
    key: "referrals",
    paragraphs: ["content1", "content2"],
  },
  { id: "terms-youtube", key: "youtube", paragraphs: [] },
  { id: "terms-facebook-comments", key: "facebookComments", paragraphs: ["content1"] },
  { id: "terms-changes", key: "changes", paragraphs: ["content"] },
  { id: "terms-contact", key: "contact", paragraphs: [] },
];
const numbers = computed(
  () =>
    new Intl.NumberFormat(locale.value === "ar" ? "ar" : "en", {
      minimumIntegerDigits: 2,
      useGrouping: false,
    }),
);
const sectionNumber = (index: number) => numbers.value.format(index + 1);
</script>

<style scoped>
.policy-card .oauth-notice {
  color: #25397c;
  font-weight: 600;
}
.terms-contact-email bdi {
  overflow-wrap: anywhere;
}
.policy-card .policy-link {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 44px;
  font-weight: 600;
}
.policy-card .terms-contact-email {
  margin-block: 20px 24px;
  font-size: 18px;
  font-weight: 700;
}
.policy-card:focus-visible {
  outline: 2px solid #f57e20;
  outline-offset: 4px;
  border-radius: 8px;
}
</style>
