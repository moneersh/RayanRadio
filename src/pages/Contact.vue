<template>
  <!-- Hero Section - President's Message -->
  <section
    class="hero py-16 sm:py-20 lg:py-24 bg-cover bg-center bg-no-repeat relative flex flex-col items-center justify-center text-center"
    :style="{ backgroundImage: `url('${currentBackground}')` }"
  >
    <!-- Background overlay -->
    <div class="absolute inset-0" />
    <div
      class="hero-content text-center text-white relative z-10 flex flex-col items-center justify-center"
    >
      <div
        class="max-w-4xl mx-auto px-4 flex flex-col items-center justify-center text-center"
      >
        <h1
          class="mb-6 sm:mb-8 text-4xl sm:text-6xl font-black leading-tight sm:leading-loose bg-gradient-to-r from-rayan-orange via-white to-rayan-purple bg-clip-text text-transparent arabic-title"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("contact.presidentTitle") }}
        </h1>

        <p
          class="mb-4 sm:mb-5 text-xl sm:text-2xl font-semibold text-transparent bg-gradient-to-r from-yellow-300 via-yellow-100 to-rayan-light bg-clip-text arabic-subtitle"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("contact.presidentMessage") }}
        </p>

        <div
          class="prose prose-lg mx-auto text-center leading-relaxed space-y-4 sm:space-y-6"
        >
          <p
            class="mb-4 sm:mb-5 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
            :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
          >
            {{ $t("contact.presidentMessage2") }}
          </p>

          <p
            class="mb-4 sm:mb-5 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
            :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
          >
            {{ $t("contact.presidentMessage3") }}
          </p>

          <div class="text-center mt-6 sm:mt-8">
            <p
              class="text-base sm:text-lg font-semibold italic text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
              :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
            >
              {{ $t("contact.presidentClosing") }}
            </p>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Contact Form Section -->
  <section
    class="py-16 sm:py-20 bg-white flex flex-col items-center justify-center text-center"
  >
    <div
      class="container mx-auto px-4 flex flex-col items-center justify-center text-center"
    >
      <div
        class="max-w-4xl mx-auto flex flex-col items-center justify-center text-center"
      >
        <div
          class="text-center mb-12 flex flex-col items-center justify-center"
        >
          <h2
            class="text-3xl sm:text-4xl font-bold mb-4 text-gray-900"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            {{ $t("contact.form.title") }}
          </h2>
          <p
            class="text-lg text-gray-600"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            {{ $t("contact.form.description") }}
          </p>
        </div>

        <!-- Contact Form -->
        <form class="space-y-6 contact-form p-8" @submit.prevent="submitForm">
          <!-- Category Selection -->
          <div>
            <label
              class="block text-sm font-medium text-gray-700 mb-2"
              :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
            >
              {{ $t("contact.form.category.label") }} *
            </label>
            <select
              v-model="form.category"
              class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent transition-colors"
              :class="{
                'text-right': $i18n.locale === 'ar',
                'border-red-500 error-field': errors.category,
              }"
              required
            >
              <option value="">
                {{ $t("contact.form.category.placeholder") }}
              </option>
              <option value="general">
                {{ $t("contact.form.category.general") }}
              </option>
              <option value="career">
                {{ $t("contact.form.category.career") }}
              </option>
              <option value="support">
                {{ $t("contact.form.category.support") }}
              </option>
            </select>
            <span
              v-if="errors.category"
              class="text-red-500 text-sm mt-1 block"
            >
              {{ errors.category }}
            </span>
          </div>

          <!-- Name and Email Row -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <!-- Name Field -->
            <div>
              <label
                class="block text-sm font-medium text-gray-700 mb-2"
                :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
              >
                {{ $t("contact.form.name.label") }} *
              </label>
              <input
                v-model="form.name"
                type="text"
                class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent transition-colors"
                :class="{
                  'text-right': $i18n.locale === 'ar',
                  'border-red-500 error-field': errors.name,
                }"
                :placeholder="$t('contact.form.name.placeholder')"
                required
              />
              <span v-if="errors.name" class="text-red-500 text-sm mt-1 block">
                {{ errors.name }}
              </span>
            </div>

            <!-- Email Field -->
            <div>
              <label
                class="block text-sm font-medium text-gray-700 mb-2"
                :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
              >
                {{ $t("contact.form.email.label") }} *
              </label>
              <input
                v-model="form.email"
                type="email"
                class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent transition-colors"
                :class="{
                  'text-right': $i18n.locale === 'ar',
                  'border-red-500 error-field': errors.email,
                }"
                :placeholder="$t('contact.form.email.placeholder')"
                required
              />
              <span v-if="errors.email" class="text-red-500 text-sm mt-1 block">
                {{ errors.email }}
              </span>
            </div>
          </div>

          <!-- Phone Field -->
          <div>
            <label
              class="block text-sm font-medium text-gray-700 mb-2"
              :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
            >
              {{ $t("contact.form.phone.label") }}
            </label>
            <input
              v-model="form.phone"
              type="tel"
              class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent transition-colors"
              :class="{ 'text-right': $i18n.locale === 'ar' }"
              :placeholder="$t('contact.form.phone.placeholder')"
            />
          </div>

          <!-- Message Field -->
          <div>
            <label
              class="block text-sm font-medium text-gray-700 mb-2"
              :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
            >
              {{ $t("contact.form.message.label") }} *
            </label>
            <textarea
              v-model="form.message"
              rows="6"
              class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent transition-colors resize-vertical"
              :class="{
                'text-right': $i18n.locale === 'ar',
                'border-red-500 error-field': errors.message,
              }"
              :placeholder="$t('contact.form.message.placeholder')"
              required
            />
            <span v-if="errors.message" class="text-red-500 text-sm mt-1 block">
              {{ errors.message }}
            </span>
          </div>

          <!-- Submit Buttons -->
          <div class="flex flex-col sm:flex-row gap-4 justify-center">
            <!-- WhatsApp Button -->
            <button
              type="button"
              :disabled="isSubmitting"
              class="submit-button inline-flex items-center justify-center px-8 py-4 bg-green-600 text-white font-semibold rounded-lg hover:bg-green-700 focus:ring-2 focus:ring-green-500 focus:ring-offset-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              :class="{ 'arabic-font': $i18n.locale === 'ar' }"
              @click="submitViaWhatsApp"
            >
              <span
                v-if="!isSubmitting || submitMethod !== 'whatsapp'"
                class="flex items-center"
              >
                <svg
                  class="w-5 h-5 mr-2"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.891 3.488"
                  />
                </svg>
                Send via WhatsApp
              </span>
              <span v-else class="flex items-center">
                <svg
                  class="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    class="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    stroke-width="4"
                  />
                  <path
                    class="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                Opening WhatsApp...
              </span>
            </button>

            <!-- Email Button -->
            <button
              type="submit"
              :disabled="isSubmitting"
              class="submit-button inline-flex items-center justify-center px-8 py-4 bg-primary text-white font-semibold rounded-lg hover:bg-primary-focus focus:ring-2 focus:ring-primary focus:ring-offset-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              :class="{ 'arabic-font': $i18n.locale === 'ar' }"
            >
              <span
                v-if="!isSubmitting || submitMethod !== 'email'"
                class="flex items-center"
              >
                <svg
                  class="w-5 h-5 mr-2"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"
                  />
                </svg>
                Send via Email
              </span>
              <span v-else class="flex items-center">
                <svg
                  class="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    class="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    stroke-width="4"
                  />
                  <path
                    class="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                Sending Email...
              </span>
            </button>
          </div>
        </form>

        <!-- Success/Error Messages -->
        <div v-if="submitMessage" class="mt-6 text-center">
          <div
            v-if="submitSuccess"
            class="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg flex items-center justify-center"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            <svg
              v-if="submitMethod === 'whatsapp'"
              class="w-5 h-5 mr-2 text-green-600"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.891 3.488"
              />
            </svg>
            <svg
              v-else
              class="w-5 h-5 mr-2 text-green-600"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
            </svg>
            <span v-if="submitMethod === 'whatsapp'">
              WhatsApp opened successfully! Your message is ready to send.
            </span>
            <span v-else>
              {{ $t("contact.form.success") }}
            </span>
          </div>
          <div
            v-else
            class="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            <span v-if="submitMethod === 'whatsapp'">
              Failed to open WhatsApp. Please try again or contact us directly.
            </span>
            <span v-else>
              {{ $t("contact.form.error") }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, reactive } from "vue";
import { useRandomBackground } from "../composables/useRandomBackground";
import { useSeo } from "../composables/useSeo";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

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
/* Hero Section Enhancements */
.hero {
  min-height: 60vh;
  display: flex;
  align-items: center;
  background-attachment: fixed;
  background-size: cover;
  background-position: center;
}

.hero-content {
  padding: 1.5rem 1rem;
  animation: fadeInUp 1s ease-out;
}

@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(30px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Typography Enhancements */
.arabic-title.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", serif;
  font-weight: 900;
  line-height: 1.2;
  letter-spacing: 0.02em;
  text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.3);
}

.arabic-subtitle.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 700;
  line-height: 1.4;
  text-shadow: 1px 1px 2px rgba(0, 0, 0, 0.2);
}

.arabic-description.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 500;
  line-height: 1.8;
  letter-spacing: 0.01em;
}

/* Enhanced responsive design */
@media (max-width: 768px) {
  .hero {
    min-height: 50vh;
    background-attachment: scroll;
  }

  .arabic-title {
    font-size: 2.5rem !important;
    line-height: 1.2 !important;
    margin-bottom: 1rem !important;
  }

  .arabic-subtitle {
    font-size: 1.25rem !important;
    margin-bottom: 0.75rem !important;
  }

  .arabic-description {
    font-size: 1rem !important;
    padding: 0.75rem !important;
    margin-bottom: 1.5rem !important;
  }
}

@media (max-width: 640px) {
  .hero-content {
    padding: 1rem;
  }

  .arabic-title {
    font-size: 2rem !important;
  }

  .arabic-subtitle {
    font-size: 1.125rem !important;
  }
}

/* Gradient Text Enhancements */
.bg-gradient-to-r {
  background-size: 200% 200%;
  animation: gradientShift 4s ease infinite;
}

@keyframes gradientShift {
  0%,
  100% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
}

/* Better Arabic text rendering */
.arabic-font {
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* Enhanced blur effects */
.backdrop-blur-sm {
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

/* Enhanced color palette support */
.bg-white\/90 {
  background-color: rgba(255, 255, 255, 0.9);
}

.text-white\/90 {
  color: rgba(255, 255, 255, 0.9);
}

.border-white\/10 {
  border-color: rgba(255, 255, 255, 0.1);
}

/* Advanced Player Integration Styles */
.shaka-player-container {
  background: linear-gradient(135deg, #7256ff 0%, #6366f1 100%);
}

/* Zeno Player Custom Styling */
.zeno-player-wrapper zeno-player {
  --primary-color: #7256ff;
  --secondary-color: #6366f1;
  --accent-color: #8b5cf6;
  border-radius: 8px;
  width: 100%;
  height: 100%;
  display: block;
}

/* Live indicator animation */
@keyframes shakaLive {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.6;
    transform: scale(1.1);
  }
}

.animate-shaka-live {
  animation: shakaLive 2s ease-in-out infinite;
}

/* Enhanced player container */
.player-wrapper {
  background: linear-gradient(135deg, #f8fafc 0%, #e0e7ff 100%);
  position: relative;
}

.player-wrapper::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: linear-gradient(
    45deg,
    rgba(114, 86, 255, 0.05) 0%,
    rgba(99, 102, 241, 0.05) 100%
  );
  pointer-events: none;
}

/* WhatsApp Generator Styles */
.whatsapp-generator-form {
  background: white;
  border-radius: 16px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
  border: 2px solid #e5e7eb;
}

.whatsapp-generator-form input,
.whatsapp-generator-form textarea {
  transition: all 0.3s ease;
}

.whatsapp-generator-form input:focus,
.whatsapp-generator-form textarea:focus {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(34, 197, 94, 0.15);
}

/* QR Code Container */
#qrCodeContainer canvas,
#qrCodeContainer img {
  max-width: 100%;
  height: auto;
  border-radius: 8px;
}

/* Contact Form Styles */
.contact-form {
  background: white;
  border-radius: 12px;
  box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
}

/* Form field enhancements */
input[type="text"],
input[type="email"],
input[type="tel"],
select,
textarea {
  transition: all 0.3s ease;
}

input[type="text"]:focus,
input[type="email"]:focus,
input[type="tel"]:focus,
select:focus,
textarea:focus {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(114, 86, 255, 0.15);
}

/* Custom select styling */
select {
  background-image: url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e");
  background-position: right 12px center;
  background-repeat: no-repeat;
  background-size: 16px;
  padding-right: 40px;
}

/* Submit button animation */
.submit-button {
  position: relative;
  overflow: hidden;
}

.submit-button:before {
  content: "";
  position: absolute;
  top: 0;
  left: -100%;
  width: 100%;
  height: 100%;
  background: linear-gradient(
    90deg,
    transparent,
    rgba(255, 255, 255, 0.2),
    transparent
  );
  transition: left 0.5s;
}

.submit-button:hover:before {
  left: 100%;
}

/* Form validation styles */
.error-field {
  animation: shake 0.3s ease-in-out;
}

@keyframes shake {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-5px);
  }
  75% {
    transform: translateX(5px);
  }
}

/* Success/Error message animations */
.message-enter-active,
.message-leave-active {
  transition: all 0.3s ease;
}

.message-enter-from,
.message-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

/* Arabic RTL support for form */
.arabic-font input,
.arabic-font textarea,
.arabic-font select {
  text-align: right;
  direction: rtl;
}

.arabic-font label {
  text-align: right;
}

/* Responsive form adjustments */
@media (max-width: 768px) {
  .contact-form {
    margin: 0 1rem;
    padding: 1.5rem;
  }

  input[type="text"],
  input[type="email"],
  input[type="tel"],
  select,
  textarea {
    padding: 0.75rem;
    font-size: 1rem;
  }

  .submit-button {
    width: 100%;
    padding: 1rem;
    text-align: center;
  }

  button {
    text-align: center;
  }
}
</style>
