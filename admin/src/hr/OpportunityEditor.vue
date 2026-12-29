<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import type { AdminSession } from '../types';
import { hrError, hrWrite } from './api';
import { blankOpportunity, permission, titleOf, label, dateLabel, type Opportunity, type OpportunityDraft } from './types';
import RichTextEditor from './RichTextEditor.vue';
import { plainRichText, safeRichText } from './richText';
import { CMS_TIME_ZONE_LABEL, cmsDateTimeInput, cmsDateTimeIso } from '../time';

const props = defineProps<{ opportunity: Opportunity | null; session: AdminSession }>();
const emit = defineEmits<{ saved: [opportunity: Opportunity]; cancel: []; dirty: [dirty: boolean] }>();
const draft = reactive<OpportunityDraft>(blankOpportunity());
const current = ref<Opportunity | null>(null);
const baseline = ref('');
const busy = ref(false), preview = ref(false), error = ref(''), success = ref(''), conflict = ref(false);
const previewLocale = ref<'ar' | 'en'>('ar');
const dirty = computed(() => baseline.value !== '' && JSON.stringify(draft) !== baseline.value);
const slugEdited = ref(false);
const invalidDeadline = ref(false);
const canEdit = computed(() => permission(props.session, current.value ? 'hr.opportunities.update' : 'hr.opportunities.create'));
const locked = computed(() => busy.value || conflict.value || !canEdit.value || current.value?.status === 'archived');
const deadline = computed({ get: () => cmsDateTimeInput(draft.application_deadline), set: value => {
  const instant = cmsDateTimeIso(value);
  invalidDeadline.value = Boolean(value && !instant);
  if (invalidDeadline.value) { error.value = `Enter a valid application deadline in ${CMS_TIME_ZONE_LABEL} time.`; return; }
  draft.application_deadline = instant;
} });
const summary = computed(() => draft[previewLocale.value === 'ar' ? 'description_ar' : 'description'] || draft[draft.language === 'ar' ? 'description_ar' : 'description']);
const selectedTitle = computed(() => previewLocale.value === 'ar' ? draft.title_ar || draft.title : draft.title || draft.title_ar);
function load(value: Opportunity | null) {
  current.value = value;
  slugEdited.value = Boolean(value);
  const fields = blankOpportunity();
  for (const key of Object.keys(fields) as (keyof OpportunityDraft)[]) Object.assign(fields, { [key]: value?.[key] ?? fields[key] });
  Object.assign(draft, fields);
  invalidDeadline.value = false;
  baseline.value = JSON.stringify(draft);
  conflict.value = false; error.value = ''; success.value = ''; preview.value = false;
  previewLocale.value = draft.language;
}
watch(() => props.opportunity, load, { immediate: true });
watch(dirty, value => emit('dirty', value));
watch(() => draft.title, value => {
  if (!current.value && !slugEdited.value) draft.slug = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90);
});
function previewContent(field: 'responsibilities' | 'qualifications') {
  const key = previewLocale.value === 'ar' ? `${field}_ar` as 'responsibilities_ar' | 'qualifications_ar' : field;
  return safeRichText(draft[key]);
}
function validate(publishing = false) {
  if (invalidDeadline.value) { error.value = `Enter a valid application deadline in ${CMS_TIME_ZONE_LABEL} time.`; return false; }
  const title = draft.language === 'ar' ? draft.title_ar : draft.title;
  const description = draft.language === 'ar' ? draft.description_ar : draft.description;
  if (!title.trim()) { error.value = 'Enter a position title in the source language.'; return false; }
  if (publishing && !plainRichText(description).trim()) { error.value = 'Add a position description before publishing.'; return false; }
  if ([draft.description, draft.description_ar, draft.responsibilities, draft.responsibilities_ar, draft.qualifications, draft.qualifications_ar].some(value => value.length > 40000)) { error.value = 'Keep each description and requirements field within 40,000 characters.'; return false; }
  if (draft.vacancies !== null && (!Number.isInteger(draft.vacancies) || draft.vacancies < 1)) { error.value = 'Vacancies must be a positive whole number.'; return false; }
  if (publishing && draft.application_deadline && Date.parse(draft.application_deadline) <= Date.now()) { error.value = 'Choose a future application deadline before publishing.'; return false; }
  return true;
}
async function save(publishing = false) {
  if (locked.value || !validate(publishing)) return null;
  busy.value = true; error.value = ''; success.value = '';
  try {
    const body = { ...draft, vacancies: draft.vacancies || null, ...(current.value ? { revision: current.value.revision } : {}) };
    const result = await hrWrite<{ opportunity: Opportunity }>(current.value ? `/opportunities/${encodeURIComponent(current.value.id)}` : '/opportunities', current.value ? 'PATCH' : 'POST', body, props.session);
    load(result.opportunity);
    success.value = 'Opportunity saved.';
    emit('saved', result.opportunity);
    return result.opportunity;
  } catch (failure) { error.value = hrError(failure); conflict.value = (failure as { status?: number })?.status === 409; return null; }
  finally { busy.value = false; }
}
async function command(action: 'publish' | 'close' | 'archive') {
  const allowed = permission(props.session, action === 'publish' ? 'hr.opportunities.publish' : 'hr.opportunities.close');
  if (!allowed || busy.value || conflict.value) return;
  if (action === 'publish' && !validate(true)) return;
  if (action === 'archive' && !window.confirm('Archive this opportunity? Existing applications will remain available to authorized HR staff.')) return;
  if (action === 'close' && !window.confirm('Close applications for this opportunity? Existing applications will remain saved.')) return;
  let value = current.value;
  if (!value || dirty.value) { value = await save(action === 'publish'); if (!value) return; }
  busy.value = true; error.value = ''; success.value = '';
  try {
    const result = await hrWrite<{ opportunity: Opportunity }>(`/opportunities/${encodeURIComponent(value.id)}/${action}`, 'POST', { revision: value.revision }, props.session);
    load(result.opportunity);
    success.value = action === 'publish' ? 'Opportunity published. Its public page is now available.' : action === 'close' ? 'Applications closed.' : 'Opportunity archived.';
    emit('saved', result.opportunity);
  } catch (failure) { error.value = hrError(failure); conflict.value = (failure as { status?: number })?.status === 409; }
  finally { busy.value = false; }
}
function cancel() { if (!dirty.value || window.confirm('Discard your unsaved opportunity changes?')) emit('cancel'); }
</script>

<template>
  <section
    class="hr-editor"
    aria-labelledby="hr-editor-title"
  >
    <header class="hr-section-heading">
      <div>
        <p class="eyebrow">
          OPPORTUNITIES / {{ current ? 'EDIT' : 'CREATE' }}
        </p><h2 id="hr-editor-title">
          {{ current ? titleOf(current) : 'Create an opportunity' }}
        </h2><p>Publish employment, volunteer, internship and freelance opportunities.</p>
      </div>
      <button
        type="button"
        class="button button-secondary"
        @click="cancel"
      >
        Back to opportunities
      </button>
    </header>
    <div
      v-if="error"
      class="notice notice-error"
      role="alert"
    >
      <p>{{ error }}</p><button
        v-if="conflict"
        type="button"
        class="button button-secondary"
        @click="emit('saved', current!); emit('cancel')"
      >
        Reload opportunities
      </button>
    </div>
    <p
      v-if="success"
      class="notice notice-success"
      role="status"
    >
      {{ success }}
    </p>
    <div class="hr-editor-tabs">
      <button
        type="button"
        :aria-pressed="!preview"
        @click="preview = false"
      >
        Edit content
      </button><button
        type="button"
        :aria-pressed="preview"
        @click="preview = true"
      >
        Preview
      </button><span
        v-if="current"
        class="hr-badge"
      >{{ label(current.status) }}</span><span
        v-if="dirty"
        class="hr-muted"
      >Unsaved changes</span>
    </div>
    <form
      v-if="!preview"
      class="hr-card"
      @submit.prevent="save()"
    >
      <fieldset :disabled="locked">
        <legend class="hr-visually-hidden">
          Opportunity content
        </legend>
        <div class="hr-fields">
          <label>Source language<select
            id="hr-language"
            v-model="draft.language"
          ><option value="ar">Arabic</option><option value="en">English</option></select></label>
          <label>Opportunity type<select
            id="hr-opportunity-type"
            v-model="draft.opportunity_type"
            required
          ><option value="employment">Employment</option><option value="volunteer">Volunteer</option><option value="internship">Internship</option><option value="freelance">Freelance</option></select></label>
          <label>Arabic position title <span v-if="draft.language === 'ar'">*</span><input
            id="hr-title-ar"
            v-model="draft.title_ar"
            dir="rtl"
            lang="ar"
            maxlength="200"
            :required="draft.language === 'ar'"
          ></label>
          <label>English position title <span v-if="draft.language === 'en'">*</span><input
            id="hr-title"
            v-model="draft.title"
            lang="en"
            maxlength="200"
            :required="draft.language === 'en'"
          ></label>
          <label>Department<input
            id="hr-department"
            v-model="draft.department"
            list="hr-departments"
            maxlength="120"
          ><datalist id="hr-departments"><option>Programs</option><option>Production</option><option>Editorial</option><option>Marketing</option><option>Administration</option><option>Technology</option></datalist></label>
          <label>Employment type<select
            id="hr-employment-type"
            v-model="draft.employment_type"
          ><option value="">Not specified</option><option value="full_time">Full-time</option><option value="part_time">Part-time</option><option value="contract">Contract</option></select></label>
          <label>Work arrangement<select
            id="hr-work-arrangement"
            v-model="draft.work_arrangement"
          ><option value="">Not specified</option><option value="on_site">On-site</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option></select></label>
          <label>Vacancies<input
            id="hr-vacancies"
            v-model.number="draft.vacancies"
            type="number"
            min="1"
            max="1000"
            step="1"
          ></label>
          <label>Location in Arabic<input
            id="hr-location-ar"
            v-model="draft.location_ar"
            dir="rtl"
            lang="ar"
            maxlength="200"
          ></label>
          <label>Location in English<input
            id="hr-location"
            v-model="draft.location"
            lang="en"
            maxlength="200"
          ></label>
          <label>Application deadline · {{ CMS_TIME_ZONE_LABEL }}<input
            id="hr-deadline"
            v-model="deadline"
            type="datetime-local"
          ><span class="hr-help">Optional. {{ CMS_TIME_ZONE_LABEL }} time; submissions stop at this exact time.</span></label>
          <label>URL slug<input
            id="hr-slug"
            v-model="draft.slug"
            maxlength="100"
            placeholder="Generated automatically when saved"
            @input="slugEdited = true"
          ><span class="hr-help">Use a descriptive, stable address for shared links.</span></label>
        </div>
        <label class="hr-checkbox"><input
          id="hr-cover-required"
          v-model="draft.cover_letter_required"
          type="checkbox"
        >Require a cover letter</label>
        <div class="hr-bilingual-fields">
          <div>
            <RichTextEditor
              id="hr-description-ar"
              v-model="draft.description_ar"
              label="Arabic position description"
              lang="ar"
              :required="draft.language === 'ar'"
              :disabled="locked"
            /><RichTextEditor
              id="hr-responsibilities-ar"
              v-model="draft.responsibilities_ar"
              label="Arabic responsibilities"
              lang="ar"
              :disabled="locked"
            /><RichTextEditor
              id="hr-qualifications-ar"
              v-model="draft.qualifications_ar"
              label="Arabic qualifications"
              lang="ar"
              :disabled="locked"
            />
          </div>
          <div>
            <RichTextEditor
              id="hr-description"
              v-model="draft.description"
              label="English position description"
              :required="draft.language === 'en'"
              :disabled="locked"
            /><RichTextEditor
              id="hr-responsibilities"
              v-model="draft.responsibilities"
              label="English responsibilities"
              :disabled="locked"
            /><RichTextEditor
              id="hr-qualifications"
              v-model="draft.qualifications"
              label="English qualifications"
              :disabled="locked"
            />
          </div>
        </div>
      </fieldset>
      <div class="hr-actions">
        <button
          v-if="canEdit"
          class="button button-primary"
          type="submit"
          :disabled="locked"
        >
          {{ busy ? 'Saving…' : current?.status === 'published' ? 'Save changes' : 'Save draft' }}
        </button><button
          v-if="permission(session, 'hr.opportunities.publish') && current?.status !== 'archived'"
          class="button button-secondary"
          type="button"
          :disabled="busy || conflict"
          @click="command('publish')"
        >
          {{ current?.status === 'closed' ? 'Reopen and publish' : 'Publish' }}
        </button><button
          v-if="current?.status === 'published' && permission(session, 'hr.opportunities.close')"
          class="button button-secondary"
          type="button"
          :disabled="busy || conflict"
          @click="command('close')"
        >
          Close applications
        </button><button
          v-if="current && current.status !== 'archived' && permission(session, 'hr.opportunities.close')"
          class="button button-danger"
          type="button"
          :disabled="busy || conflict"
          @click="command('archive')"
        >
          Archive
        </button>
      </div>
    </form>
    <!-- All preview HTML is filtered through the allowlist in safeRichText. -->
    <!-- eslint-disable vue/no-v-html -->
    <div
      v-else
      class="hr-card hr-preview"
    >
      <div class="hr-actions">
        <button
          type="button"
          :aria-pressed="previewLocale === 'ar'"
          class="button button-secondary"
          @click="previewLocale = 'ar'"
        >
          Arabic preview
        </button><button
          type="button"
          :aria-pressed="previewLocale === 'en'"
          class="button button-secondary"
          @click="previewLocale = 'en'"
        >
          English preview
        </button><a
          v-if="current?.status === 'published'"
          class="button button-secondary"
          :href="`https://rayanfm.net/${previewLocale === 'en' ? 'en/' : ''}careers/${encodeURIComponent(current.slug)}/`"
          target="_blank"
          rel="noopener noreferrer"
        >View public opportunity</a>
      </div>
      <article
        :dir="previewLocale === 'ar' ? 'rtl' : 'ltr'"
        :lang="previewLocale"
      >
        <p class="hr-muted">
          {{ label(draft.opportunity_type) }} · {{ draft.department }}
        </p><h2>{{ selectedTitle || 'Position title' }}</h2><p>{{ label(draft.employment_type) }} · {{ label(draft.work_arrangement) }} · {{ previewLocale === 'ar' ? draft.location_ar : draft.location }}</p><div
          class="hr-prose"
          v-html="safeRichText(summary)"
        /><template
          v-for="field in ['responsibilities', 'qualifications'] as const"
          :key="field"
        >
          <h3>{{ label(field) }}</h3><div
            class="hr-prose"
            v-html="previewContent(field)"
          />
        </template><p v-if="draft.application_deadline">
          Application deadline: {{ dateLabel(draft.application_deadline) }}
        </p><p
          v-if="current?.status !== 'published'"
          class="hr-muted"
        >
          Draft preview — this opportunity is not available to applicants.
        </p>
      </article>
    </div>
    <!-- eslint-enable vue/no-v-html -->
  </section>
</template>
