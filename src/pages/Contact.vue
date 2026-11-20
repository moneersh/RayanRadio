<template>
  <div
    class="contact-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      class="contact-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div class="contact-container container mx-auto">
        <span
          class="hero-eyebrow"
          dir="ltr"
        >RAYAN FM · 90.2</span>
        <h1>{{ t('contact.title') }}</h1>
        <p>{{ t('contact.subtitle') }}</p>
        <a
          href="#contact-form"
          class="hero-contact-link"
        >
          {{ t('contact.form.title') }}
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            aria-hidden="true"
          ><path d="M12 4v16m-6-6 6 6 6-6" /></svg>
        </a>
      </div>
    </section>

    <section class="contact-section">
      <div class="contact-container container mx-auto contact-layout">
        <aside
          class="contact-info"
          aria-labelledby="contact-info-title"
        >
          <span
            class="section-mark"
            aria-hidden="true"
          />
          <h2 id="contact-info-title">
            {{ t('contact.reachUs') }}
          </h2>
          <p>{{ t('contact.connectMessage') }}</p>
          <a
            class="contact-channel"
            href="mailto:inquiries@rayanfm.net"
          >
            <span
              class="channel-icon"
              aria-hidden="true"
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              ><rect
                x="3"
                y="5"
                width="18"
                height="14"
                rx="3"
              /><path d="m3 7 9 6 9-6" /></svg>
            </span>
            <span class="channel-copy"><span class="channel-label">{{ t('contact.email') }}</span><span
              class="channel-value"
              dir="ltr"
            >inquiries@rayanfm.net</span></span>
          </a>
          <a
            class="contact-channel"
            :href="`tel:${siteStore.settings.contact.phone.replace(/\s/g, '')}`"
          >
            <span
              class="channel-icon"
              aria-hidden="true"
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              ><path d="M6 3h3l2 5-2 2a15 15 0 0 0 5 5l2-2 5 2v3a3 3 0 0 1-3 3A18 18 0 0 1 3 6a3 3 0 0 1 3-3Z" /></svg>
            </span>
            <span class="channel-copy"><span class="channel-label">{{ t('contact.phone') }}</span><span
              class="channel-value"
              dir="ltr"
            >{{ siteStore.settings.contact.phone }}</span></span>
          </a>
        </aside>

        <div
          id="contact-form"
          class="form-panel"
        >
          <div class="form-heading">
            <h2>{{ t('contact.form.title') }}</h2>
            <p>{{ t('contact.form.description') }}</p>
          </div>
          <form
            class="contact-form"
            :aria-busy="isSubmitting"
            aria-describedby="contact-privacy"
            novalidate
            @submit.prevent="submitForm"
          >
            <div class="form-field">
              <label for="contact-category">{{ t('contact.form.category.label') }} <span aria-hidden="true">*</span></label>
              <select
                id="contact-category"
                v-model="form.category"
                name="category"
                required
                :disabled="isSubmitting"
                :aria-invalid="!!errors.category"
                :aria-describedby="errors.category ? 'category-error' : undefined"
              >
                <option
                  value=""
                  disabled
                >
                  {{ t('contact.form.category.placeholder') }}
                </option>
                <option
                  v-for="category in ['general', 'career', 'support']"
                  :key="category"
                  :value="category"
                >
                  {{ t(`contact.form.category.${category}`) }}
                </option>
              </select>
              <span
                v-if="errors.category"
                id="category-error"
                class="field-error"
              >{{ errors.category }}</span>
            </div>
            <div class="form-row">
              <div class="form-field">
                <label for="contact-name">{{ t('contact.form.name.label') }} <span aria-hidden="true">*</span></label>
                <input
                  id="contact-name"
                  v-model="form.name"
                  name="name"
                  type="text"
                  autocomplete="name"
                  minlength="2"
                  maxlength="120"
                  :disabled="isSubmitting"
                  :placeholder="t('contact.form.name.placeholder')"
                  required
                  :aria-invalid="!!errors.name"
                  :aria-describedby="errors.name ? 'name-error' : undefined"
                >
                <span
                  v-if="errors.name"
                  id="name-error"
                  class="field-error"
                >{{ errors.name }}</span>
              </div>
              <div class="form-field">
                <label for="contact-email">{{ t('contact.form.email.label') }} <span aria-hidden="true">*</span></label>
                <input
                  id="contact-email"
                  v-model="form.email"
                  name="email"
                  type="email"
                  autocomplete="email"
                  maxlength="254"
                  :disabled="isSubmitting"
                  dir="ltr"
                  :placeholder="t('contact.form.email.placeholder')"
                  required
                  :aria-invalid="!!errors.email"
                  :aria-describedby="errors.email ? 'email-error' : undefined"
                >
                <span
                  v-if="errors.email"
                  id="email-error"
                  class="field-error"
                >{{ errors.email }}</span>
              </div>
            </div>
            <div class="form-field">
              <label for="contact-phone">{{ t('contact.form.phone.label') }}</label>
              <input
                id="contact-phone"
                v-model="form.phone"
                name="phone"
                type="tel"
                autocomplete="tel"
                dir="ltr"
                maxlength="40"
                :disabled="isSubmitting"
                :placeholder="t('contact.form.phone.placeholder')"
                :aria-invalid="!!errors.phone"
                :aria-describedby="errors.phone ? 'phone-error' : undefined"
              >
              <span
                v-if="errors.phone"
                id="phone-error"
                class="field-error"
              >{{ errors.phone }}</span>
            </div>
            <fieldset
              class="birthday-field"
              aria-describedby="birthday-help"
            >
              <legend>{{ t('contact.form.birthday.label') }}</legend>
              <p
                id="birthday-help"
                class="field-help"
              >
                {{ t('contact.form.birthday.help') }}
              </p>
              <div class="birthday-row">
                <div class="form-field">
                  <label for="contact-birthday-day">{{ t('contact.form.birthday.day') }}</label>
                  <input
                    id="contact-birthday-day"
                    v-model="form.birthdayDay"
                    name="birthdayDay"
                    type="text"
                    inputmode="numeric"
                    autocomplete="bday-day"
                    maxlength="2"
                    dir="ltr"
                    :disabled="isSubmitting"
                    :aria-invalid="!!errors.birthday"
                    :aria-describedby="errors.birthday ? 'birthday-help birthday-error' : 'birthday-help'"
                  >
                </div>
                <div class="form-field">
                  <label for="contact-birthday-month">{{ t('contact.form.birthday.month') }}</label>
                  <select
                    id="contact-birthday-month"
                    v-model="form.birthdayMonth"
                    name="birthdayMonth"
                    autocomplete="bday-month"
                    :disabled="isSubmitting"
                    :aria-invalid="!!errors.birthday"
                    :aria-describedby="errors.birthday ? 'birthday-help birthday-error' : 'birthday-help'"
                  >
                    <option value="">
                      {{ t('contact.form.birthday.monthPlaceholder') }}
                    </option>
                    <option
                      v-for="month in birthdayMonths"
                      :key="month.value"
                      :value="month.value"
                    >
                      {{ month.label }}
                    </option>
                  </select>
                </div>
                <div class="form-field">
                  <label for="contact-birthday-year">{{ t('contact.form.birthday.year') }}</label>
                  <input
                    id="contact-birthday-year"
                    v-model="form.birthdayYear"
                    name="birthdayYear"
                    type="text"
                    inputmode="numeric"
                    autocomplete="bday-year"
                    maxlength="4"
                    dir="ltr"
                    :disabled="isSubmitting"
                    :aria-invalid="!!errors.birthday"
                    :aria-describedby="errors.birthday ? 'birthday-help birthday-error' : 'birthday-help'"
                  >
                </div>
              </div>
              <span
                v-if="errors.birthday"
                id="birthday-error"
                class="field-error"
              >{{ errors.birthday }}</span>
            </fieldset>
            <div class="form-field">
              <label for="contact-message">{{ t('contact.form.message.label') }} <span aria-hidden="true">*</span></label>
              <textarea
                id="contact-message"
                v-model="form.message"
                name="message"
                rows="6"
                minlength="10"
                maxlength="5000"
                :disabled="isSubmitting"
                :placeholder="t('contact.form.message.placeholder')"
                required
                :aria-invalid="!!errors.message"
                :aria-describedby="errors.message ? 'message-error' : undefined"
              />
              <span
                v-if="errors.message"
                id="message-error"
                class="field-error"
              >{{ errors.message }}</span>
            </div>
            <div
              class="contact-trap"
              aria-hidden="true"
            >
              <label for="contact-website">Website</label>
              <input
                id="contact-website"
                v-model="form.website"
                name="website"
                tabindex="-1"
                autocomplete="off"
              >
            </div>
            <p
              id="contact-privacy"
              class="form-notice"
            >
              {{ t('contact.form.privacyNotice') }}
              <router-link :to="localizedPath('/privacy-policy', locale)">
                {{ t('contact.form.privacyLink') }}
              </router-link>
            </p>
            <p
              v-if="challengeError"
              class="field-error"
              role="alert"
            >
              {{ t('contact.form.unavailable') }}
              <button
                type="button"
                class="retry-button"
                @click="loadChallenge"
              >
                {{ t('contact.form.retryPreparation') }}
              </button>
            </p>
            <div class="form-actions">
              <button
                type="submit"
                class="contact-button email-button"
                :disabled="isSubmitting || !challengeReady"
              >
                <span
                  v-if="isSubmitting"
                  class="loading loading-spinner loading-xs"
                  aria-hidden="true"
                />
                <svg
                  v-else
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                ><rect
                  x="3"
                  y="5"
                  width="18"
                  height="14"
                  rx="3"
                /><path d="m3 7 9 6 9-6" /></svg>
                {{ t(isSubmitting ? 'contact.form.sending' : !challengeReady ? 'contact.form.preparing' : 'contact.form.submit') }}
              </button>
            </div>
          </form>
          <div
            v-if="feedbackKey"
            class="form-feedback"
            :class="reference ? 'feedback-success' : 'feedback-error'"
            :role="reference ? 'status' : 'alert'"
            aria-live="polite"
          >
            <p>{{ t(feedbackKey) }}</p>
            <p
              v-if="reference"
              class="submission-reference"
            >
              {{ t('contact.form.reference') }} <bdi dir="ltr">{{ reference }}</bdi>
            </p>
          </div>
        </div>
      </div>
    </section>

    <section class="chairman-section">
      <div class="contact-container container mx-auto">
        <details class="chairman-message">
          <summary>
            {{ t('contact.presidentTitle') }}<span
              class="summary-icon"
              aria-hidden="true"
            >+</span>
          </summary>
          <div class="chairman-copy">
            <p>{{ t('contact.presidentMessage') }}</p>
            <p>{{ t('contact.presidentMessage2') }}</p>
            <p>{{ t('contact.presidentMessage3') }}</p>
            <p class="chairman-closing">
              {{ t('contact.presidentClosing') }}
            </p>
          </div>
        </details>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted, onBeforeUnmount } from "vue";
import { useRandomBackground } from "../composables/useRandomBackground";
import { useSeo } from "../composables/useSeo";
import { useI18n } from "vue-i18n";
import { useSiteStore } from "../store/useSiteStore";
import { localizedPath } from "../seo/site";
import { resolveContactApi } from "../utils/contactApi";

const { t, locale } = useI18n();
const birthdayMonths = computed(() => {
  const formatter = new Intl.DateTimeFormat(locale.value, { month: 'long', timeZone: 'UTC' });
  return Array.from({ length: 12 }, (_, month) => ({ value: String(month + 1), label: formatter.format(new Date(Date.UTC(2000, month, 1))) }));
});
const siteStore = useSiteStore();
const { currentBackground } = useRandomBackground();
const contactApi = resolveContactApi(import.meta.env.VITE_CONTACT_API_BASE_URL, import.meta.env.DEV);
const emptyForm = () => ({ category: "", name: "", email: "", phone: "", birthdayDay: "", birthdayMonth: "", birthdayYear: "", message: "", website: "" });
const form = reactive(emptyForm());
const errors = ref<Record<string, string>>({});
const isSubmitting = ref(false);
const feedbackKey = ref("");
const reference = ref("");
const challengeReady = ref(false);
const challengeError = ref(false);
let challengeToken = "";
let challengeReceivedAt = 0;
let challengeTimer: ReturnType<typeof setTimeout> | undefined;
let challengeController: AbortController | undefined;
let submissionController: AbortController | undefined;
let submissionId = "";
let submissionFingerprint = "";
let disposed = false;

async function loadChallenge() {
  challengeController?.abort();
  clearTimeout(challengeTimer);
  const controller = new AbortController();
  challengeController = controller;
  challengeReady.value = false;
  challengeError.value = false;
  challengeToken = "";
  if (!contactApi) {
    challengeError.value = true;
    return;
  }
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(contactApi.challenge, { headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal });
    const data = await response.json();
    if (disposed || challengeController !== controller) return;
    if (!response.ok || typeof data.token !== "string" || !data.token) throw new Error("Challenge unavailable");
    challengeToken = data.token;
    challengeReceivedAt = Date.now();
    // Match the server's minimum challenge age without making visitors solve a puzzle.
    challengeTimer = setTimeout(() => { challengeReady.value = true; }, 2100);
  } catch {
    if (!disposed && challengeController === controller) challengeError.value = true;
  } finally {
    clearTimeout(timeout);
  }
}

function isValidEmail(email: string) {
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/i.test(email)
    || email.includes("..") || email.startsWith(".") || email.includes(".@")) return false;
  const [local, domain] = email.split("@");
  return local.length <= 64 && domain.split(".").every(label => label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label));
}

function birthdayValue() {
  if (!form.birthdayDay.trim() && !form.birthdayMonth && !form.birthdayYear.trim()) return undefined;
  return { day: Number(form.birthdayDay), month: Number(form.birthdayMonth), ...(form.birthdayYear.trim() ? { year: Number(form.birthdayYear) } : {}) };
}

function isValidBirthday() {
  const birthday = birthdayValue();
  if (!birthday) return true;
  if (!/^\d{1,2}$/.test(form.birthdayDay.trim()) || !/^\d{1,2}$/.test(form.birthdayMonth)
    || (form.birthdayYear.trim() && !/^\d{1,4}$/.test(form.birthdayYear.trim()))) return false;
  const { day, month, year } = birthday;
  const today = new Date();
  if (month < 1 || month > 12 || day < 1 || (year !== undefined && (year < 1 || year > today.getUTCFullYear()))) return false;
  const dateYear = year ?? 2000;
  const leapYear = dateYear % 4 === 0 && (dateYear % 100 !== 0 || dateYear % 400 === 0);
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > monthDays[month - 1]) return false;
  return year === undefined || year < today.getUTCFullYear() || month < today.getUTCMonth() + 1
    || (month === today.getUTCMonth() + 1 && day <= today.getUTCDate());
}

function validateForm() {
  const nextErrors: Record<string, string> = {};
  if (!["general", "career", "support"].includes(form.category)) nextErrors.category = t("contact.form.required");
  // eslint-disable-next-line no-control-regex -- Reject ASCII control characters in single-line contact fields.
  if (form.name.trim().length < 2 || form.name.trim().length > 120 || /[\r\n\x00-\x1f\x7f]/.test(form.name)) nextErrors.name = t("contact.form.nameInvalid");
  if (!isValidEmail(form.email.trim())) nextErrors.email = t("contact.form.emailInvalid");
  // eslint-disable-next-line no-control-regex -- Reject ASCII control characters in single-line contact fields.
  if ((form.phone.trim() && !/^[+\d\s().-]{5,40}$/.test(form.phone.trim())) || /[\r\n\x00-\x1f\x7f]/.test(form.phone)) nextErrors.phone = t("contact.form.phoneInvalid");
  if (!isValidBirthday()) nextErrors.birthday = t("contact.form.birthdayInvalid");
  if (form.message.trim().length < 10 || form.message.trim().length > 5000) nextErrors.message = t("contact.form.messageInvalid");
  errors.value = nextErrors;
  return Object.keys(nextErrors).length === 0;
}

async function submitForm() {
  if (isSubmitting.value) return;
  if (!contactApi) {
    challengeError.value = true;
    return;
  }
  feedbackKey.value = "";
  reference.value = "";
  if (!validateForm()) return;
  if (!challengeReady.value || Date.now() - challengeReceivedAt > 55 * 60 * 1000) {
    feedbackKey.value = "contact.form.refreshChallenge";
    if (!challengeReady.value && !challengeError.value) return;
    await loadChallenge();
    return;
  }
  const birthday = birthdayValue();
  const details = { category: form.category, name: form.name.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.trim(), ...(birthday ? { birthday } : {}), message: form.message.trim(), website: form.website };
  const fingerprint = JSON.stringify(details);
  // Keep an unchanged inquiry's ID after a timeout or lost response, so retrying can
  // retrieve the saved reference without sending another confirmation email.
  if (!submissionId || fingerprint !== submissionFingerprint) {
    submissionId = crypto.randomUUID();
    submissionFingerprint = fingerprint;
  }
  isSubmitting.value = true;
  const controller = new AbortController();
  submissionController = controller;
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(contactApi.contact, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ...details, submissionId, challengeToken }),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.success === true && typeof data.reference === "string" && data.reference.length > 0) {
      reference.value = data.reference;
      feedbackKey.value = "contact.form.success";
      Object.assign(form, emptyForm());
      errors.value = {};
      submissionId = "";
      submissionFingerprint = "";
      await loadChallenge();
    } else if (response.status === 429) {
      feedbackKey.value = "contact.form.rateLimited";
    } else if (response.status === 400 || response.status === 422) {
      feedbackKey.value = "contact.form.validationError";
      await loadChallenge();
    } else if (response.status === 503) {
      feedbackKey.value = "contact.form.unavailable";
    } else {
      feedbackKey.value = "contact.form.error";
    }
  } catch {
    feedbackKey.value = "contact.form.error";
  } finally {
    clearTimeout(timeout);
    isSubmitting.value = false;
  }
}

onMounted(loadChallenge);
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(challengeTimer);
  challengeController?.abort();
  submissionController?.abort();
});
useSeo();
</script>

<style scoped>
.contact-page { color: #25397C; background: #F5F7FC; }
.contact-container { padding-inline: 24px; }
.contact-hero { position: relative; isolation: isolate; background-size: cover; background-position: center; background-color: #25397C; color: #fff; padding-block: 64px; }
.hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(110deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 87%), rgb(26 77 159 / 72%)); }
.hero-eyebrow { display: inline-flex; color: #ffb47b; font: 600 12px/1.5 "Inter", sans-serif; letter-spacing: 0.16em; margin-bottom: 16px; }
.contact-hero h1 { font-size: clamp(36px, 4.5vw, 56px); font-weight: 800; line-height: 1.4; margin: 0 0 14px; }
.contact-hero p { color: #e0e8f7; font-size: 18px; line-height: 1.9; margin: 0; }
.hero-contact-link { display: inline-flex; align-items: center; justify-content: center; gap: 12px; min-height: 48px; margin-top: 26px; padding: 12px 22px; border-radius: 12px; background: #F57E20; color: #172656; font-size: 14px; font-weight: 700; text-decoration: none; transition: background 180ms ease; }
.hero-contact-link:hover { background: #ffa356; }
.contact-section { padding-block: 64px 40px; }
.contact-layout { display: grid; grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.5fr); align-items: start; gap: 48px; }
.contact-info { padding-top: 8px; }
.section-mark { display: block; width: 32px; height: 4px; border-radius: 3px; background: #F57E20; margin-bottom: 16px; }
.contact-info h2, .form-heading h2 { font-size: clamp(24px, 2.5vw, 30px); font-weight: 800; line-height: 1.5; margin: 0 0 12px; }
.contact-info > p, .form-heading p { font-size: 15px; line-height: 1.9; color: #4a5d82; margin: 0; }
.contact-info > p { margin-bottom: 28px; }
.contact-channel { display: flex; align-items: center; gap: 14px; padding: 18px 0; border-top: 1px solid #DEE5F3; color: #25397C; text-decoration: none; }
.channel-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; border-radius: 12px; background: #e8edf8; }
.channel-copy { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.channel-label { color: #4a5d82; font-size: 12px; }
.channel-value { display: inline-flex; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.contact-channel:hover .channel-value { text-decoration: underline; text-underline-offset: 4px; }
.form-panel { padding: 36px; border: 1px solid #DEE5F3; border-radius: 20px; background: #fff; box-shadow: 0 8px 28px rgb(37 57 124 / 4%); scroll-margin-top: 120px; }
.form-heading { margin-bottom: 28px; }
.contact-form { display: grid; gap: 22px; }
.form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.form-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.form-field label { font-size: 13px; font-weight: 600; }
.form-field label span { color: #a8480d; }
.birthday-field { min-width: 0; padding: 0; margin: 0; border: 0; }
.birthday-field legend { padding: 0; font-size: 13px; font-weight: 600; }
.field-help { margin: 8px 0 12px; color: #4a5d82; font-size: 12px; line-height: 1.6; }
.birthday-row { display: grid; grid-template-columns: minmax(0, 0.65fr) minmax(0, 1.35fr) minmax(0, 1fr); align-items: end; gap: 12px; }
.birthday-field > .field-error { display: block; margin-top: 8px; }
.form-field :is(input, select, textarea) { width: 100%; min-height: 48px; padding: 12px 14px; border: 1px solid #c5cfe1; border-radius: 10px; background: #fbfcff; color: #25397C; font: inherit; font-size: 15px; line-height: 1.6; transition: border-color 180ms ease, box-shadow 180ms ease; }
.form-field select { padding-inline-end: 28px; }
.form-field textarea { resize: vertical; min-height: 160px; }
.form-field :is(input, textarea)::placeholder { color: #697893; opacity: 1; }
.form-field :is(input, select, textarea):focus { outline: none; border-color: #1A4D9F; box-shadow: 0 0 0 3px rgb(26 77 159 / 12%); }
.form-field [aria-invalid="true"] { border-color: #c03636; }
.field-error { color: #b42323; font-size: 12px; line-height: 1.6; }
.form-actions { display: flex; flex-wrap: wrap; gap: 12px; padding-top: 4px; }
.contact-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 20px; border: 1px solid transparent; border-radius: 12px; font-size: 14px; font-weight: 700; cursor: pointer; transition: background 180ms ease; }
.email-button { background: #25397C; color: #fff; }
.email-button:hover { background: #1A4D9F; }
.form-notice { margin: 0; font-size: 13px; line-height: 1.8; color: #4a5d82; }
.form-notice a, .retry-button { color: #25397C; text-decoration: underline; text-underline-offset: 3px; }
.retry-button { font: inherit; cursor: pointer; }
.contact-trap { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.submission-reference { margin-top: 8px; font-weight: 600; }
.contact-button:disabled { opacity: 0.6; cursor: wait; }
.form-feedback { padding: 16px; margin-top: 20px; border: 1px solid; border-radius: 12px; font-size: 14px; line-height: 1.8; }
.feedback-success { background: #edf8f1; color: #176344; border-color: #b4d6c6; }
.feedback-error { background: #fff1f1; color: #a42626; border-color: #ecc3c3; }
.chairman-section { padding-bottom: 64px; }
.chairman-message { border: 1px solid #DEE5F3; border-radius: 16px; background: #fff; }
.chairman-message summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 22px 28px; cursor: pointer; list-style: none; font-size: 17px; font-weight: 700; }
.chairman-message summary::-webkit-details-marker { display: none; }
.summary-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 28px; height: 28px; border-radius: 8px; background: #edf1fa; font-size: 22px; font-weight: 400; }
.chairman-message[open] .summary-icon { transform: rotate(45deg); }
.chairman-copy { border-top: 1px solid #edf1fa; padding: 24px 28px; }
.chairman-copy p { max-width: 90ch; margin: 0 0 16px; font-size: 15px; line-height: 2; color: #4a5d82; }
.chairman-copy .chairman-closing { color: #25397C; font-weight: 600; margin-bottom: 0; }
.contact-page :is(a, button, summary):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 10px; }
@media (max-width: 1023px) { .contact-layout { gap: 28px; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.3fr); } .form-panel { padding: 28px; } .form-row { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 767px) {
  .contact-container { padding-inline: 20px; }
  .contact-hero { padding-block: 44px; }
  .contact-hero p { font-size: 16px; }
  .contact-section { padding-block: 40px 28px; }
  .contact-layout { grid-template-columns: minmax(0, 1fr); gap: 28px; }
  .form-panel { padding: 24px; border-radius: 16px; }
  .form-actions { flex-direction: column; }
  .chairman-section { padding-bottom: 40px; }
  .chairman-message summary { padding: 20px; font-size: 15px; }
  .chairman-copy { padding: 20px; }
}
@media (max-width: 380px) { .birthday-row { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { .contact-page * { transition: none !important; } }
</style>
