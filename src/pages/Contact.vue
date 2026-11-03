<template>
  <div class="contact-page" :dir="locale === 'ar' ? 'rtl' : 'ltr'">
    <section class="contact-hero" :style="{ backgroundImage: `url('${currentBackground}')` }">
      <div class="hero-shade" aria-hidden="true" />
      <div class="contact-container container mx-auto">
        <span class="hero-eyebrow" dir="ltr">RAYAN FM · 90.2</span>
        <h1>{{ t('contact.title') }}</h1>
        <p>{{ t('contact.subtitle') }}</p>
        <a href="#contact-form" class="hero-contact-link">
          {{ t('contact.form.title') }}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 4v16m-6-6 6 6 6-6" /></svg>
        </a>
      </div>
    </section>

    <section class="contact-section">
      <div class="contact-container container mx-auto contact-layout">
        <aside class="contact-info" aria-labelledby="contact-info-title">
          <span class="section-mark" aria-hidden="true" />
          <h2 id="contact-info-title">{{ t('contact.reachUs') }}</h2>
          <p>{{ t('contact.connectMessage') }}</p>
          <a class="contact-channel" :href="`mailto:${siteStore.settings.contact.email}`">
            <span class="channel-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m3 7 9 6 9-6" /></svg>
            </span>
            <span class="channel-copy"><span class="channel-label">{{ t('contact.email') }}</span><span class="channel-value" dir="ltr">{{ siteStore.settings.contact.email }}</span></span>
          </a>
          <a class="contact-channel" :href="`tel:${siteStore.settings.contact.phone.replace(/\s/g, '')}`">
            <span class="channel-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h3l2 5-2 2a15 15 0 0 0 5 5l2-2 5 2v3a3 3 0 0 1-3 3A18 18 0 0 1 3 6a3 3 0 0 1 3-3Z" /></svg>
            </span>
            <span class="channel-copy"><span class="channel-label">{{ t('contact.phone') }}</span><span class="channel-value" dir="ltr">{{ siteStore.settings.contact.phone }}</span></span>
          </a>
        </aside>

        <div id="contact-form" class="form-panel">
          <div class="form-heading">
            <h2>{{ t('contact.form.title') }}</h2>
            <p>{{ t('contact.form.description') }}</p>
          </div>
          <form class="contact-form" :aria-busy="isSubmitting" @submit.prevent="submitForm">
            <div class="form-field">
              <label for="contact-category">{{ t('contact.form.category.label') }} <span aria-hidden="true">*</span></label>
              <select id="contact-category" v-model="form.category" name="category" required :aria-invalid="!!errors.category" :aria-describedby="errors.category ? 'category-error' : undefined">
                <option value="" disabled>{{ t('contact.form.category.placeholder') }}</option>
                <option v-for="category in ['general', 'career', 'support']" :key="category" :value="category">{{ t(`contact.form.category.${category}`) }}</option>
              </select>
              <span v-if="errors.category" id="category-error" class="field-error">{{ errors.category }}</span>
            </div>
            <div class="form-row">
              <div class="form-field">
                <label for="contact-name">{{ t('contact.form.name.label') }} <span aria-hidden="true">*</span></label>
                <input id="contact-name" v-model="form.name" name="name" type="text" autocomplete="name" :placeholder="t('contact.form.name.placeholder')" required :aria-invalid="!!errors.name" :aria-describedby="errors.name ? 'name-error' : undefined" />
                <span v-if="errors.name" id="name-error" class="field-error">{{ errors.name }}</span>
              </div>
              <div class="form-field">
                <label for="contact-email">{{ t('contact.form.email.label') }} <span aria-hidden="true">*</span></label>
                <input id="contact-email" v-model="form.email" name="email" type="email" autocomplete="email" dir="ltr" :placeholder="t('contact.form.email.placeholder')" required :aria-invalid="!!errors.email" :aria-describedby="errors.email ? 'email-error' : undefined" />
                <span v-if="errors.email" id="email-error" class="field-error">{{ errors.email }}</span>
              </div>
            </div>
            <div class="form-field">
              <label for="contact-phone">{{ t('contact.form.phone.label') }}</label>
              <input id="contact-phone" v-model="form.phone" name="phone" type="tel" autocomplete="tel" dir="ltr" :placeholder="t('contact.form.phone.placeholder')" />
            </div>
            <div class="form-field">
              <label for="contact-message">{{ t('contact.form.message.label') }} <span aria-hidden="true">*</span></label>
              <textarea id="contact-message" v-model="form.message" name="message" rows="6" :placeholder="t('contact.form.message.placeholder')" required :aria-invalid="!!errors.message" :aria-describedby="errors.message ? 'message-error' : undefined" />
              <span v-if="errors.message" id="message-error" class="field-error">{{ errors.message }}</span>
            </div>
            <div class="form-actions">
              <button type="submit" class="contact-button email-button" :disabled="isSubmitting">
                <span v-if="isSubmitting && submitMethod === 'email'" class="loading loading-spinner loading-xs" aria-hidden="true" />
                <svg v-else width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m3 7 9 6 9-6" /></svg>
                {{ t(isSubmitting && submitMethod === 'email' ? 'contact.form.sending' : 'contact.form.sendEmail') }}
              </button>
              <button type="button" class="contact-button whatsapp-button" :disabled="isSubmitting" @click="submitViaWhatsApp">
                <span v-if="isSubmitting && submitMethod === 'whatsapp'" class="loading loading-spinner loading-xs" aria-hidden="true" />
                <svg v-else width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l1.9-5.4A8.5 8.5 0 1 1 21 11.5Z" /><path d="M8 8c0 4 4 7 7 7l1-2-3-1-1 1-2-2 1-1-1-3z" /></svg>
                {{ t(isSubmitting && submitMethod === 'whatsapp' ? 'contact.form.openingWhatsApp' : 'contact.form.sendWhatsApp') }}
              </button>
            </div>
          </form>
          <div v-if="submitMessage" class="form-feedback" :class="submitSuccess ? 'feedback-success' : 'feedback-error'" :role="submitSuccess ? 'status' : 'alert'">
            {{ t(submitMethod === 'whatsapp' ? (submitSuccess ? 'contact.form.whatsAppReady' : 'contact.form.whatsAppError') : (submitSuccess ? 'contact.form.success' : 'contact.form.error')) }}
          </div>
        </div>
      </div>
    </section>

    <section class="chairman-section">
      <div class="contact-container container mx-auto">
        <details class="chairman-message">
          <summary>{{ t('contact.presidentTitle') }}<span class="summary-icon" aria-hidden="true">+</span></summary>
          <div class="chairman-copy">
            <p>{{ t('contact.presidentMessage') }}</p>
            <p>{{ t('contact.presidentMessage2') }}</p>
            <p>{{ t('contact.presidentMessage3') }}</p>
            <p class="chairman-closing">{{ t('contact.presidentClosing') }}</p>
          </div>
        </details>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive } from "vue";
import { useRandomBackground } from "../composables/useRandomBackground";
import { useSeo } from "../composables/useSeo";
import { useI18n } from "vue-i18n";
import { useSiteStore } from "../store/useSiteStore";

const { t, locale } = useI18n();
const siteStore = useSiteStore();

// Random background
const { currentBackground } = useRandomBackground();

// Form state
const form = reactive({
  category: "",
  name: "",
  email: "",
  phone: "",
  message: "",
});

const errors = ref<Record<string, string>>({});
const isSubmitting = ref(false);
const submitMessage = ref(false);
const submitSuccess = ref(false);
const submitMethod = ref<"whatsapp" | "email" | "">("");

// Email validation
const isValidEmail = (email: string) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

// Form validation
const validateForm = () => {
  const newErrors: Record<string, string> = {};

  if (!form.category) {
    newErrors.category = t("contact.form.required");
  }

  if (!form.name.trim()) {
    newErrors.name = t("contact.form.required");
  }

  if (!form.email.trim()) {
    newErrors.email = t("contact.form.required");
  } else if (!isValidEmail(form.email)) {
    newErrors.email = t("contact.form.emailInvalid");
  }

  if (!form.message.trim()) {
    newErrors.message = t("contact.form.required");
  }

  errors.value = newErrors;
  return Object.keys(newErrors).length === 0;
};

// Submit via WhatsApp
const submitViaWhatsApp = async () => {
  if (!validateForm()) {
    return;
  }

  isSubmitting.value = true;
  submitMethod.value = "whatsapp";

  try {
    // Format message for WhatsApp
    const whatsappMessage = `
*New ${form.category.toUpperCase()} Inquiry*

*Name:* ${form.name}
*Email:* ${form.email}
${form.phone ? `*Phone:* ${form.phone}` : ""}

*Message:*
${form.message}
    `.trim();

    // WhatsApp number (remove spaces and special characters)
    const whatsappNumber = "971555986871";

    // Create WhatsApp link
    const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(whatsappMessage)}`;

    // Open WhatsApp in new tab
    window.open(whatsappUrl, "_blank");

    // Show success message
    submitSuccess.value = true;
    submitMessage.value = true;

    // Reset form on success
    form.category = "";
    form.name = "";
    form.email = "";
    form.phone = "";
    form.message = "";
    errors.value = {};

    // Hide message after 5 seconds
    setTimeout(() => {
      submitMessage.value = false;
      submitMethod.value = "";
    }, 5000);
  } catch {
    submitSuccess.value = false;
    submitMessage.value = true;

    // Hide message after 5 seconds
    setTimeout(() => {
      submitMessage.value = false;
      submitMethod.value = "";
    }, 5000);
  } finally {
    isSubmitting.value = false;
  }
};

// Submit via Email (Formspree)
const submitForm = async () => {
  if (!validateForm()) {
    return;
  }

  isSubmitting.value = true;
  submitMethod.value = "email";
  submitMessage.value = false;

  try {
    // Create FormData for Formspree
    const formData = new FormData();
    formData.append("category", form.category);
    formData.append("name", form.name);
    formData.append("email", form.email);
    formData.append("phone", form.phone || "");
    formData.append("message", form.message);
    formData.append("_replyto", form.email);
    formData.append(
      "_subject",
      `New ${form.category} inquiry from ${form.name}`
    );

    // Send to Formspree endpoint
    const response = await fetch("https://formspree.io/f/xwpzarae", {
      method: "POST",
      body: formData,
      headers: {
        Accept: "application/json",
      },
    });

    if (response.ok) {
      submitSuccess.value = true;
      // Reset form on success
      form.category = "";
      form.name = "";
      form.email = "";
      form.phone = "";
      form.message = "";
      errors.value = {};
    } else {
      submitSuccess.value = false;
    }
  } catch {
    submitSuccess.value = false;
  } finally {
    isSubmitting.value = false;
    submitMessage.value = true;

    // Hide message after 5 seconds
    setTimeout(() => {
      submitMessage.value = false;
      submitMethod.value = "";
    }, 5000);
  }
};

// SEO with comprehensive metadata
useSeo({
  title: t("pages.contact.metaTitle"),
  description: t("pages.contact.metaDescription"),
  keywords: t("pages.contact.keywords").split(", "),
  ogTitle: t("pages.contact.ogTitle"),
  ogDescription: t("pages.contact.ogDescription"),
  type: "website",
  breadcrumbs: [
    { name: t("nav.home"), url: "/" },
    { name: t("nav.contact"), url: "/contact" },
  ],
});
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
.whatsapp-button { background: #fff; color: #176344; border-color: #b4d6c6; }
.whatsapp-button:hover { background: #edf8f1; }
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
@media (prefers-reduced-motion: reduce) { .contact-page * { transition: none !important; } }
</style>
