<template>
  <div
    class="privacy-page policy-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <header
      class="privacy-hero policy-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div
        class="privacy-container container mx-auto hero-layout policy-container"
      >
        <div class="hero-copy">
          <span class="hero-eyebrow"><span aria-hidden="true" /><bdi dir="ltr">RAYAN FM · 90.2</bdi></span>
          <h1>{{ t("privacy.title") }}</h1>
          <p class="hero-subtitle">
            {{ t("privacy.subtitle") }}
          </p>
          <p class="hero-description">
            {{ t("privacy.description") }}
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
            <span>{{ t("privacy.lastUpdated") }}:
              <time datetime="2026-12-29">{{
                t("privacy.updateDate")
              }}</time></span>
          </p>
        </div>
        <aside
          class="privacy-summary policy-summary"
          aria-labelledby="privacy-summary-title"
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
              <path d="M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6l-8-3Z" />
              <path d="m8 12 3 3 5-6" />
            </svg>
          </span>
          <h2 id="privacy-summary-title">
            {{ t("privacy.summaryTitle") }}
          </h2>
          <p>{{ t("privacy.summaryText") }}</p>
          <p class="summary-note">
            {{ t("privacy.summaryNote") }}
          </p>
        </aside>
      </div>
    </header>

    <div
      class="privacy-container container mx-auto policy-layout policy-container"
    >
      <nav
        class="policy-toc"
        aria-labelledby="privacy-contents-title"
      >
        <h2 id="privacy-contents-title">
          {{ t("privacy.onThisPage") }}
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
            }}</span><span>{{ t(`privacy.${section.key}.title`) }}</span></a>
          </li>
        </ol>
      </nav>

      <div class="policy-content">
        <section
          v-for="section in sections"
          :id="section.id"
          :key="section.id"
          class="policy-card"
          :aria-labelledby="`${section.id}-title`"
        >
          <div class="section-heading">
            <span
              class="section-mark"
              aria-hidden="true"
            />
            <h2 :id="`${section.id}-title`">
              {{ t(`privacy.${section.key}.title`) }}
            </h2>
          </div>

          <template v-if="section.key === 'infoCollection'">
            <p>{{ t("privacy.infoCollection.intro") }}</p>
            <div class="collection-grid">
              <div
                v-for="kind in ['personal', 'interaction', 'technical']"
                :key="kind"
                class="collection-item"
              >
                <h3>{{ t(`privacy.infoCollection.${kind}.title`) }}</h3>
                <p>{{ t(`privacy.infoCollection.${kind}.content`) }}</p>
              </div>
            </div>
            <p class="policy-note">
              {{ t("privacy.infoCollection.note") }}
            </p>
          </template>

          <template v-else-if="section.key === 'googleData'">
            <p id="privacy-google-api-data">
              {{ t("privacy.googleData.intro") }}
            </p>
            <div class="provider-list">
              <div
                v-for="topic in googleDataTopics"
                :id="`privacy-google-${topic}`"
                :key="topic"
              >
                <h3>{{ t(`privacy.googleData.${topic}.title`) }}</h3>
                <p>{{ t(`privacy.googleData.${topic}.content`) }}</p>
              </div>
            </div>
            <ul class="provider-links">
              <li>
                <a
                  href="https://security.google.com/settings/security/permissions"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.googleData.permissionsLink") }}</a>
              </li>
              <li>
                <a href="mailto:inquiries@rayanfm.net?subject=Google%20Data%20Deletion">{{ t("privacy.googleData.requestLink") }}</a>
              </li>
              <li>
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.sharing.googleApiPolicy") }}</a>
              </li>
              <li>
                <a
                  href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.sharing.googleLimitedUsePolicy") }}</a>
              </li>
            </ul>
          </template>

          <template v-else-if="section.key === 'advertising'">
            <p>{{ t("privacy.advertising.content1") }}</p>
            <p>
              {{ t("privacy.advertising.content2") }}
              <a
                href="https://support.google.com/adsense/answer/9007336"
                target="_blank"
                rel="noopener noreferrer"
              >{{ t("privacy.advertising.adsInfo") }}</a>
            </p>
            <p>{{ t("privacy.advertising.content3") }}</p>
            <p>{{ t("privacy.advertising.content4") }}</p>
            <p>
              <a
                href="https://policies.google.com/technologies/partner-sites"
                target="_blank"
                rel="noopener noreferrer"
              >{{ t("privacy.advertising.googleInfo") }}</a>
            </p>
            <p>
              <a
                href="https://support.google.com/adsense/answer/10924669"
                target="_blank"
                rel="noopener noreferrer"
              >{{ t("privacy.advertising.messagesInfo") }}</a>
            </p>
          </template>

          <template v-else-if="section.key === 'analytics'">
            <p
              v-for="paragraph in [
                'content1',
                'content2',
                'content3',
                'content4',
                'content5',
              ]"
              :key="paragraph"
            >
              {{ t(`privacy.analytics.${paragraph}`) }}
            </p>
            <ul class="provider-links">
              <li>
                <a
                  href="https://policies.google.com/technologies/partner-sites"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.analytics.googleInfo")
                }}<span aria-hidden="true">↗</span></a>
              </li>
              <li>
                <a
                  href="https://tools.google.com/dlpage/gaoptout/"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.analytics.optOut")
                }}<span aria-hidden="true">↗</span></a>
              </li>
            </ul>
          </template>

          <template v-else-if="section.key === 'contactForm'">
            <p>{{ t("privacy.contactForm.intro") }}</p>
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
                  <h3>{{ t(`privacy.contactForm.steps.${step}.title`) }}</h3>
                  <p>{{ t(`privacy.contactForm.steps.${step}.content`) }}</p>
                </div>
              </li>
            </ol>
            <dl class="mail-routing">
              <div>
                <dt>{{ t("privacy.contactForm.sender") }}</dt>
                <dd>
                  <a href="mailto:rayanfm90.2@gmail.com"><bdi dir="ltr">rayanfm90.2@gmail.com</bdi></a>
                </dd>
              </div>
              <div>
                <dt>{{ t("privacy.contactForm.destination") }}</dt>
                <dd>
                  <a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a>
                </dd>
              </div>
            </dl>
            <p>{{ t("privacy.contactForm.routing") }}</p>
            <p class="policy-note">
              {{ t("privacy.contactForm.reliability") }}
            </p>
          </template>

          <template v-else-if="section.key === 'usage'">
            <p>{{ t("privacy.usage.intro") }}</p>
            <ul class="policy-list">
              <li
                v-for="point in [
                  'point1',
                  'point2',
                  'point3',
                  'point4',
                  'point5',
                ]"
                :key="point"
              >
                {{ t(`privacy.usage.${point}`) }}
              </li>
            </ul>
            <p class="policy-note">
              {{ t("privacy.usage.note") }}
            </p>
          </template>

          <template v-else-if="section.key === 'sharing'">
            <p class="sharing-guarantee">
              {{ t("privacy.sharing.guarantee") }}
            </p>
            <p>{{ t("privacy.sharing.intro") }}</p>
            <div class="provider-list">
              <div
                v-for="provider in providers"
                :key="provider.key"
              >
                <h3>
                  <bdi>{{ provider.name }}</bdi>
                </h3>
                <p>{{ t(`privacy.sharing.${provider.key}`) }}</p>
                <p
                  v-if="provider.key === 'google'"
                  class="provider-links"
                >
                  <a
                    href="https://developers.google.com/terms/api-services-user-data-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                  >{{ t("privacy.sharing.googleApiPolicy") }}</a>
                  <a
                    href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy#limited-use"
                    target="_blank"
                    rel="noopener noreferrer"
                  >{{ t("privacy.sharing.googleLimitedUsePolicy") }}</a>
                </p>
              </div>
            </div>
            <p>{{ t("privacy.sharing.legal") }}</p>
            <p>{{ t("privacy.sharing.international") }}</p>
            <p>{{ t("privacy.sharing.providerPolicies") }}</p>
            <ul class="provider-links">
              <li>
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.sharing.googlePolicy")
                }}<span aria-hidden="true">↗</span></a>
              </li>
              <li>
                <a
                  href="https://www.cloudflare.com/privacypolicy/"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.sharing.cloudflarePolicy")
                }}<span aria-hidden="true">↗</span></a>
              </li>
              <li>
                <a
                  href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.sharing.githubPolicy")
                }}<span aria-hidden="true">↗</span></a>
              </li>
              <li>
                <a
                  href="https://www.facebook.com/privacy/policy/"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.sharing.metaPolicy")
                }}<span aria-hidden="true">↗</span></a>
              </li>
            </ul>
          </template>

          <template v-else-if="section.key === 'youtube'">
            <p
              v-for="paragraph in [
                'content1',
                'content2',
                'content3',
                'content4',
              ]"
              :key="paragraph"
            >
              {{ t(`privacy.youtube.${paragraph}`) }}
            </p>
            <ul class="provider-links">
              <li>
                <a
                  href="https://www.youtube.com/t/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.youtube.termsLink")
                }}<span aria-hidden="true">↗</span></a>
              </li>
              <li>
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t("privacy.youtube.privacyLink")
                }}<span aria-hidden="true">↗</span></a>
              </li>
            </ul>
          </template>

          <template v-else-if="section.key === 'rights'">
            <p>{{ t("privacy.rights.intro") }}</p>
            <ul class="policy-list">
              <li
                v-for="right in ['access', 'correction', 'withdraw']"
                :key="right"
              >
                {{ t(`privacy.rights.${right}`) }}
              </li>
            </ul>
            <p>{{ t("privacy.rights.note") }}</p>
            <div class="meta-deletion-instructions">
              <h3>{{ t("privacy.rights.meta.title") }}</h3>
              <p>{{ t("privacy.rights.meta.scope") }}</p>
              <p>
                {{ t("privacy.rights.meta.request") }}
                <a :href="metaDeletionEmail"><bdi dir="ltr">rayanfm90.2@gmail.com</bdi></a>.
              </p>
              <p>
                {{ t("privacy.rights.meta.subject") }}
                <bdi dir="ltr">Rayan FM Analytics Data Deletion</bdi>
              </p>
              <ul class="policy-list">
                <li>{{ t("privacy.rights.meta.identify") }}</li>
                <li>{{ t("privacy.rights.meta.secrets") }}</li>
              </ul>
              <p>{{ t("privacy.rights.meta.review") }}</p>
              <p>{{ t("privacy.rights.meta.revoke") }}</p>
              <p>{{ t("privacy.rights.meta.limits") }}</p>
            </div>
            <div
              id="messenger-data-deletion"
              class="meta-deletion-instructions"
              aria-labelledby="messenger-data-deletion-title"
            >
              <h3 id="messenger-data-deletion-title">
                {{ t("privacy.rights.messenger.title") }}
              </h3>
              <p>{{ t("privacy.rights.messenger.scope") }}</p>
              <p>
                {{ t("privacy.rights.messenger.request") }}
                <a :href="messengerDeletionEmail"><bdi dir="ltr">rayanfm90.2@gmail.com</bdi></a>.
              </p>
              <p>
                {{ t("privacy.rights.messenger.subject") }}
                <bdi dir="ltr">Rayan FM Messenger Data Deletion</bdi>
              </p>
              <ul class="policy-list">
                <li>{{ t("privacy.rights.messenger.identify") }}</li>
                <li>{{ t("privacy.rights.messenger.secrets") }}</li>
              </ul>
              <p>{{ t("privacy.rights.messenger.review") }}</p>
              <p>{{ t("privacy.rights.messenger.marker") }}</p>
              <p>{{ t("privacy.rights.messenger.limits") }}</p>
            </div>
          </template>

          <template v-else-if="section.key === 'contact'">
            <p>{{ t("privacy.contact.intro") }}</p>
            <dl class="privacy-contact-details">
              <div>
                <dt>{{ t("privacy.contact.email") }}</dt>
                <dd>
                  <a href="mailto:inquiries@rayanfm.net"><bdi dir="ltr">inquiries@rayanfm.net</bdi></a>
                </dd>
              </div>
              <div>
                <dt>{{ t("privacy.contact.address") }}</dt>
                <dd>{{ t("privacy.contact.location") }}</dd>
              </div>
            </dl>
            <router-link
              :to="localizedPath('/contact', locale)"
              class="privacy-button button-orange policy-button"
            >
              {{ t("privacy.contact.form")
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
                <path d="M4 12h16m-6-6 6 6-6 6" /></svg>
            </router-link>
          </template>

          <template v-else>
            <p
              v-for="paragraph in section.paragraphs"
              :key="paragraph"
            >
              {{ t(`privacy.${section.key}.${paragraph}`) }}
            </p>
          </template>
        </section>
      </div>
    </div>
    <PageNavigation
      destination="home"
      :description="t('privacy.footer.commitment')"
    />
  </div>
</template>

<script setup lang="ts">
import PageNavigation from "../../components/common/PageNavigation.vue";
import "../../assets/styles/policy.css";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { localizedPath } from "../../seo/site";
import { useSeo } from "../../composables/useSeo";
import { useRandomBackground } from "../../composables/useRandomBackground";

const { t, locale } = useI18n();
const { currentBackground } = useRandomBackground();
const metaDeletionEmail = "mailto:rayanfm90.2@gmail.com?subject=" + encodeURIComponent("Rayan FM Analytics Data Deletion");
const messengerDeletionEmail = "mailto:rayanfm90.2@gmail.com?subject=" + encodeURIComponent("Rayan FM Messenger Data Deletion");
useSeo();

const sections = [
  {
    id: "privacy-overview",
    key: "introduction",
    paragraphs: ["content1", "content2"],
  },
  { id: "privacy-google", key: "googleData", paragraphs: [] },
  { id: "privacy-information", key: "infoCollection", paragraphs: [] },
  { id: "privacy-analytics", key: "analytics", paragraphs: [] },
  { id: "privacy-advertising", key: "advertising", paragraphs: [] },
  { id: "privacy-inquiry-form", key: "contactForm", paragraphs: [] },
  { id: "privacy-use", key: "usage", paragraphs: [] },
  { id: "privacy-providers", key: "sharing", paragraphs: [] },
  {
    id: "privacy-media",
    key: "media",
    paragraphs: ["content1", "content2", "content3"],
  },
  { id: "privacy-youtube", key: "youtube", paragraphs: [] },
  { id: "privacy-facebook-comments", key: "facebookComments", paragraphs: ["content1", "content2"] },
  { id: "privacy-messenger", key: "messenger", paragraphs: ["content1", "content2", "content3", "content4"] },
  {
    id: "privacy-retention",
    key: "retention",
    paragraphs: ["content1", "content2", "content3", "content4"],
  },
  {
    id: "privacy-security",
    key: "security",
    paragraphs: ["content1", "content2", "content3"],
  },
  {
    id: "privacy-browser-storage",
    key: "cookies",
    paragraphs: ["content1", "content2", "content3"],
  },
  { id: "privacy-requests", key: "rights", paragraphs: [] },
  {
    id: "privacy-children",
    key: "children",
    paragraphs: ["content1", "content2"],
  },
  { id: "privacy-changes", key: "changes", paragraphs: ["content"] },
  { id: "privacy-contact", key: "contact", paragraphs: [] },
];
const googleDataTopics = [
  "signIn", "contact", "forms", "reports", "drive", "storage", "limited", "retention", "deletion",
];
const providers = [
  { key: "github", name: "GitHub Pages" },
  { key: "cloudflare", name: "Cloudflare" },
  { key: "google", name: "Google" },
  { key: "meta", name: "Meta" },
  { key: "shoutstream", name: "ShoutStream" },
  { key: "mailbox", name: "Titan" },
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
.privacy-contact-details dd {
  color: #4a5d82;
  font-size: 15px;
  line-height: 1.95;
}
.collection-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin: 20px 0;
}
.collection-item {
  padding: 20px;
  border: 1px solid #dee5f3;
  border-radius: 14px;
  background: #f5f7fc;
}
.collection-item:last-child {
  grid-column: 1 / -1;
}
.collection-item p {
  margin: 0;
  font-size: 14px;
}
.privacy-contact-details div {
  min-width: 0;
}
.privacy-contact-details dt {
  margin-bottom: 6px;
  color: #4a5d82;
  font-size: 12px;
  line-height: 1.7;
}
.privacy-contact-details bdi {
  overflow-wrap: anywhere;
}
.meta-deletion-instructions {
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid #e6ebf5;
}
.meta-deletion-instructions bdi {
  overflow-wrap: anywhere;
}
.policy-card .sharing-guarantee {
  padding: 16px 20px;
  margin-bottom: 20px;
  border: 1px solid #dee5f3;
  border-radius: 12px;
  color: #25397c;
  background: #f5f7fc;
  font-weight: 600;
}
.provider-list {
  margin-block: 20px 24px;
}
.provider-list > div {
  padding-block: 16px;
  border-bottom: 1px solid #e6ebf5;
}
.provider-list > div:first-child {
  padding-top: 0;
}
.provider-list > div:last-child {
  padding-bottom: 0;
  border: 0;
}
.provider-list p {
  margin: 0;
}
.provider-links {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
  list-style: none;
  padding: 0;
  margin: 0;
}
.provider-links a {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  font-size: 14px;
}
.privacy-contact-details {
  display: grid;
  gap: 20px;
  margin: 24px 0;
}
.privacy-contact-details dd {
  margin: 0;
}
.privacy-contact-details div:first-child dd {
  font-size: 18px;
  font-weight: 700;
}
#messenger-data-deletion {
  scroll-margin-top: 110px;
}
@media (max-width: 767px) {
  .collection-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .collection-item {
    padding: 18px;
  }
}
</style>
