<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useSeo } from '../../composables/useSeo';
import { localizedPath } from '../../seo/site';
import type { OpportunityDocument } from '../../features/careers/types/hr';
import { CareersError, createSubmissionKey, fetchOpportunity, isOpportunityOpen, opportunityText, rememberApplicationReceipt, resumeError, submitApplication } from '../../features/careers/services/careersApi';
import CareersLayout from '../../features/careers/components/CareersLayout.vue';
import RecruitmentVerification from '../../features/careers/components/RecruitmentVerification.vue';
import { careersCopy } from '../../features/careers/config/copy';

useSeo();
const route = useRoute();
const router = useRouter();
const { locale } = useI18n();
const copy = computed(() => careersCopy[locale.value === 'ar' ? 'ar' : 'en']);
const document = ref<OpportunityDocument | null>(null);
const loading = ref(true), unavailable = ref(false), missing = ref(false), busy = ref(false);
const form = ref<HTMLFormElement | null>(null);
const fields = reactive({ first_name: '', last_name: '', email: '', phone: '', cover_letter: '', privacy_consent: false });
const errors = reactive<Record<string, string>>({});
const failure = ref('');
const resume = ref<File | null>(null);
const token = ref('');
const verificationNonce = ref(0);
let submissionKey = '';
let mounted = false;
let controller: AbortController | undefined;
const opportunity = computed(() => document.value?.opportunity);
const settings = computed(() => document.value?.settings);
const open = computed(() => !!document.value && isOpportunityOpen(document.value.opportunity, document.value.settings));
const available = computed(() => open.value && !!settings.value?.turnstile_site_key && !!settings.value.privacy_policy_version
  && !!settings.value.privacy_notice_ar && !!settings.value.privacy_notice_en);
const notice = computed(() => locale.value === 'ar' ? settings.value?.privacy_notice_ar : settings.value?.privacy_notice_en);
const slug = computed(() => String(route.params.slug));

async function load() {
  controller?.abort();
  const current = controller = new AbortController();
  loading.value = true; unavailable.value = false; missing.value = false;
  try {
    const value = await fetchOpportunity(slug.value, current.signal);
    if (current.signal.aborted) return;
    if (document.value?.settings.privacy_policy_version !== value.settings.privacy_policy_version) fields.privacy_consent = false;
    document.value = value;
  }
  catch (error) {
    if (!current.signal.aborted) {
      if (error instanceof CareersError && error.status === 404) missing.value = true;
      else unavailable.value = true;
    }
  } finally { if (!current.signal.aborted) loading.value = false; }
}
function chooseResume(event: Event) {
  resume.value = (event.target as HTMLInputElement).files?.[0] || null;
  delete errors.resume;
}
async function submit() {
  if (busy.value || !available.value || !opportunity.value || !settings.value) return;
  for (const key of Object.keys(errors)) delete errors[key];
  failure.value = '';
  if (!fields.first_name.trim()) errors.first_name = copy.value.fieldRequired;
  if (!fields.last_name.trim()) errors.last_name = copy.value.fieldRequired;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())) errors.email = copy.value.invalidEmail;
  const fileError = resumeError(resume.value, settings.value);
  if (fileError) errors.resume = { required: copy.value.resumeRequired, format: copy.value.resumeFormat, size: copy.value.resumeSize }[fileError];
  if (opportunity.value.cover_letter_required && !fields.cover_letter.trim()) errors.cover_letter = copy.value.fieldRequired;
  if (!fields.privacy_consent) errors.privacy_consent = copy.value.consentRequired;
  if (!token.value) errors.turnstile_token = copy.value.verificationRequired;
  if (Object.keys(errors).length) {
    failure.value = copy.value.review;
    await nextTick();
    form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  const data = new FormData();
  for (const key of ['first_name', 'last_name', 'email', 'phone', 'cover_letter'] as const) data.append(key, fields[key].trim());
  data.append('resume', resume.value!, resume.value!.name);
  data.append('privacy_consent', 'true');
  data.append('privacy_policy_version', settings.value.privacy_policy_version);
  data.append('turnstile_token', token.value);
  data.append('submission_key', submissionKey);
  data.append('locale', locale.value === 'ar' ? 'ar' : 'en');
  busy.value = true;
  try {
    const receipt = await submitApplication(slug.value, data, controller?.signal);
    rememberApplicationReceipt(receipt);
    for (const key of ['first_name', 'last_name', 'email', 'phone', 'cover_letter'] as const) fields[key] = '';
    resume.value = null; token.value = ''; fields.privacy_consent = false;
    await router.push(localizedPath('/careers/success', locale.value));
  } catch (error) {
    if (controller?.signal.aborted) return;
    if (error instanceof CareersError && ([404, 410].includes(error.status) || /closed|deadline|not_open/.test(error.code))) {
      failure.value = copy.value.closedDescription;
      if (document.value) document.value.opportunity.status = 'closed';
    } else if (error instanceof CareersError && error.code === 'hr_submission_conflict') failure.value = copy.value.submissionConflict;
    else if (error instanceof CareersError && /^hr_resume_/.test(error.code)) { errors.resume = copy.value.resumeContent; failure.value = copy.value.review; }
    else if (error instanceof CareersError && error.code === 'hr_cover_letter_required') { errors.cover_letter = copy.value.fieldRequired; failure.value = copy.value.review; }
    else if (error instanceof CareersError && error.code === 'hr_verification_failed') { errors.turnstile_token = copy.value.verificationRequired; failure.value = copy.value.review; }
    else if (error instanceof CareersError && error.status === 429) failure.value = copy.value.rateLimit;
    else if (error instanceof CareersError && /privacy.*(?:version|changed)/.test(error.code)) failure.value = copy.value.privacyChanged;
    else failure.value = copy.value.submitError;
    token.value = ''; verificationNonce.value++;
  } finally { busy.value = false; }
}
onMounted(() => { mounted = true; submissionKey = createSubmissionKey(); void load(); });
watch(slug, () => {
  if (!mounted) return;
  submissionKey = createSubmissionKey();
  for (const key of ['first_name', 'last_name', 'email', 'phone', 'cover_letter'] as const) fields[key] = '';
  fields.privacy_consent = false; resume.value = null; token.value = ''; failure.value = ''; verificationNonce.value++;
  void load();
});
onBeforeUnmount(() => controller?.abort());
</script>

<template>
  <CareersLayout>
    <section class="careers-hero">
      <div class="careers-container">
        <a
          class="careers-back"
          :href="localizedPath(`/careers/${slug}`, locale)"
        >{{ copy.backPosition }}</a>
        <span class="careers-eyebrow">{{ copy.eyebrow }}</span>
        <h1>{{ copy.application }}</h1>
        <p
          v-if="opportunity"
          class="careers-intro"
        >
          {{ opportunityText(opportunity, 'title', locale) }}
        </p>
        <p class="careers-intro">
          {{ copy.formIntro }}
        </p>
      </div>
    </section>
    <div class="careers-container careers-body">
      <div
        v-if="loading"
        class="careers-state"
        role="status"
      >
        {{ copy.loading }}
      </div>
      <div
        v-else-if="unavailable"
        class="careers-state"
        role="alert"
      >
        <p>{{ copy.unavailable }}</p><button
          type="button"
          class="careers-button"
          @click="load"
        >
          {{ copy.retry }}
        </button>
      </div>
      <div
        v-else-if="missing"
        class="careers-state"
      >
        <h2>{{ copy.missing }}</h2><a
          class="careers-link"
          :href="localizedPath('/careers', locale)"
        >{{ copy.browse }}</a>
      </div>
      <div
        v-else-if="!open"
        class="careers-state"
      >
        <h2>{{ copy.closed }}</h2><p>{{ copy.closedDescription }}</p><a
          class="careers-link"
          :href="localizedPath('/careers', locale)"
        >{{ copy.browse }}</a>
      </div>
      <div
        v-else-if="!available"
        class="careers-state"
        role="alert"
      >
        <p>{{ copy.verificationMissing }}</p><button
          type="button"
          class="careers-button"
          @click="load"
        >
          {{ copy.retry }}
        </button>
      </div>
      <form
        v-else-if="opportunity && settings"
        ref="form"
        class="careers-panel careers-form"
        data-private="true"
        data-clarity-mask="true"
        novalidate
        :aria-busy="busy"
        @submit.prevent="submit"
      >
        <p class="careers-help">
          {{ copy.privateHint }}
        </p>
        <div
          v-if="failure"
          class="careers-notice"
          role="alert"
          tabindex="-1"
        >
          {{ failure }}
        </div>
        <div class="careers-form-fields">
          <div>
            <label for="hr-first-name">{{ copy.firstName }} *</label><input
              id="hr-first-name"
              v-model="fields.first_name"
              name="first_name"
              autocomplete="given-name"
              maxlength="100"
              required
              :aria-invalid="!!errors.first_name"
              :aria-describedby="errors.first_name ? 'hr-first-name-error' : undefined"
              :disabled="busy"
              data-private="true"
            ><p
              v-if="errors.first_name"
              id="hr-first-name-error"
              class="careers-error"
            >
              {{ errors.first_name }}
            </p>
          </div>
          <div>
            <label for="hr-last-name">{{ copy.lastName }} *</label><input
              id="hr-last-name"
              v-model="fields.last_name"
              name="last_name"
              autocomplete="family-name"
              maxlength="100"
              required
              :aria-invalid="!!errors.last_name"
              :aria-describedby="errors.last_name ? 'hr-last-name-error' : undefined"
              :disabled="busy"
              data-private="true"
            ><p
              v-if="errors.last_name"
              id="hr-last-name-error"
              class="careers-error"
            >
              {{ errors.last_name }}
            </p>
          </div>
          <div>
            <label for="hr-email">{{ copy.email }} *</label><input
              id="hr-email"
              v-model="fields.email"
              name="email"
              type="email"
              dir="ltr"
              autocomplete="email"
              maxlength="254"
              required
              :aria-invalid="!!errors.email"
              :aria-describedby="errors.email ? 'hr-email-error' : undefined"
              :disabled="busy"
              data-private="true"
            ><p
              v-if="errors.email"
              id="hr-email-error"
              class="careers-error"
            >
              {{ errors.email }}
            </p>
          </div>
          <div>
            <label for="hr-phone">{{ copy.phone }}</label><input
              id="hr-phone"
              v-model="fields.phone"
              name="phone"
              type="tel"
              dir="ltr"
              autocomplete="tel"
              maxlength="50"
              :disabled="busy"
              data-private="true"
            >
          </div>
          <div class="careers-form-wide">
            <label for="hr-resume">{{ copy.resume }} *</label><input
              id="hr-resume"
              name="resume"
              type="file"
              accept=".pdf,.doc,.docx,.rtf,.txt,.odt"
              required
              aria-describedby="hr-resume-help hr-resume-error"
              :aria-invalid="!!errors.resume"
              :disabled="busy"
              data-private="true"
              @change="chooseResume"
            ><p
              id="hr-resume-help"
              class="careers-help"
            >
              {{ copy.resumeHelp }}
            </p><p
              v-if="errors.resume"
              id="hr-resume-error"
              class="careers-error"
            >
              {{ errors.resume }}
            </p>
          </div>
          <div class="careers-form-wide">
            <label for="hr-cover-letter">{{ copy.coverLetter }} {{ opportunity.cover_letter_required ? '*' : copy.optional }}</label><textarea
              id="hr-cover-letter"
              v-model="fields.cover_letter"
              name="cover_letter"
              rows="8"
              maxlength="20000"
              :required="opportunity.cover_letter_required"
              :aria-invalid="!!errors.cover_letter"
              :aria-describedby="errors.cover_letter ? 'hr-cover-letter-error' : undefined"
              :disabled="busy"
              data-private="true"
            /><p
              v-if="errors.cover_letter"
              id="hr-cover-letter-error"
              class="careers-error"
            >
              {{ errors.cover_letter }}
            </p>
          </div>
          <section
            class="careers-form-wide careers-privacy"
            tabindex="0"
            :aria-label="copy.privacy"
          >
            <h2>{{ copy.privacy }}</h2><p>{{ notice }}</p><p>{{ copy.retention }}: {{ settings.retention_months.toLocaleString(locale) }} {{ copy.months }}</p><p>{{ copy.privacyVersion }}: {{ settings.privacy_policy_version }}</p>
          </section>
          <div class="careers-form-wide">
            <label
              class="careers-check"
              for="hr-privacy"
            ><input
              id="hr-privacy"
              v-model="fields.privacy_consent"
              name="privacy_consent"
              type="checkbox"
              required
              :aria-invalid="!!errors.privacy_consent"
              :aria-describedby="errors.privacy_consent ? 'hr-privacy-error' : undefined"
              :disabled="busy"
            ><span>{{ copy.consent }}</span></label><p
              v-if="errors.privacy_consent"
              id="hr-privacy-error"
              class="careers-error"
            >
              {{ errors.privacy_consent }}
            </p>
          </div>
          <div class="careers-form-wide">
            <span
              id="hr-verification-label"
              class="careers-label"
            >{{ copy.antiSpam }} *</span><RecruitmentVerification
              :key="verificationNonce"
              :site-key="settings.turnstile_site_key"
              aria-labelledby="hr-verification-label"
              @token="token = $event"
            /><p
              v-if="errors.turnstile_token"
              class="careers-error"
              role="alert"
            >
              {{ errors.turnstile_token }}
            </p>
          </div>
          <div class="careers-form-wide">
            <button
              type="submit"
              class="careers-button careers-primary"
              :disabled="busy"
            >
              {{ busy ? copy.submitting : copy.submit }}
            </button><p class="careers-help">
              {{ copy.quarantine }}
            </p>
          </div>
        </div>
      </form>
    </div>
  </CareersLayout>
</template>
