<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { AdminSession } from '../types';
import { hrDownload, hrDownloadUnscanned, hrError, hrRead, hrWrite } from './api';
import { dateLabel, label, permission, titleOf, TRANSITIONS, type ApplicationDelivery, type ApplicationDetail, type ApplicationFile, type ApplicationStatus, type Reviewer } from './types';
import { CMS_TIME_ZONE_LABEL, cmsDateTimeIso } from '../time';

const props = defineProps<{ applicationId: string; session: AdminSession }>();
const emit = defineEmits<{ back: []; changed: []; dirty: [dirty: boolean] }>();
const detail = ref<ApplicationDetail | null>(null), reviewers = ref<Reviewer[]>([]);
const busy = ref(false), loading = ref(true), error = ref(''), success = ref(''), conflict = ref(false);
const note = ref(''), deleteConfirmation = ref('');
const form = reactive({ status: '' as ApplicationStatus | '', rating: '' as number | '', assigned_to: '', reason: '', interview_at: '', interview_details: '', offer_details: '', send_notification: false });
const baseline = ref('');
const dirty = computed(() => baseline.value !== '' && (JSON.stringify(form) !== baseline.value || Boolean(note.value.trim())));
const statusChoices = computed(() => {
  const application = detail.value?.application;
  if (!application) return [];
  const options = application.allowed_statuses || TRANSITIONS[application.status] || [];
  return options.filter(status => !['offer_sent', 'accepted', 'hired'].includes(status) || permission(props.session, 'hr.applications.hire'));
});
const canReview = computed(() => permission(props.session, 'hr.applications.review'));
const superAdmin = computed(() => props.session.hrRole === 'super_admin');
const canDownloadUnscanned = computed(() => superAdmin.value && permission(props.session, 'hr.files.download'));
const deliveryNames = { application_received: 'Applicant confirmation', new_application: 'HR notification', applicant_contact: 'Google Contacts · Applicant' };
const ambiguousDelivery = (item: ApplicationDelivery) => ['hr_contacts_ambiguous', 'hr_notification_ambiguous'].includes(item.last_error || '');
const authorizationRequired = (item: ApplicationDelivery) => /auth|oauth|token|scope|permission/i.test(item.last_error || '');
const deliveryLabel = (item: ApplicationDelivery) => ambiguousDelivery(item) ? 'Manual check required'
  : item.status === 'sent' ? item.event === 'applicant_contact' ? 'Synced' : 'Sent'
    : authorizationRequired(item) ? 'Reconnect Google' : item.status === 'pending' ? 'Queued'
      : item.status === 'sending' ? 'Processing' : 'Delivery unavailable';
const controller = new AbortController();
watch(dirty, value => emit('dirty', value));
function reset(clearNote = true) {
  const value = detail.value?.application;
  if (!value) return;
  Object.assign(form, { status: value.status, rating: value.rating || '', assigned_to: value.assigned_to || '', reason: '', interview_at: '', interview_details: '', offer_details: '', send_notification: false });
  baseline.value = JSON.stringify(form); if (clearNote) note.value = ''; conflict.value = false;
}
async function load() {
  if (dirty.value && !window.confirm('Replace your unsaved applicant changes with the latest saved record?')) return;
  loading.value = true; error.value = '';
  try {
    detail.value = await hrRead<ApplicationDetail>(`/applications/${encodeURIComponent(props.applicationId)}`, controller.signal);
    reset();
    if (permission(props.session, 'hr.applications.assign')) {
      const result = await hrRead<{ reviewers: Reviewer[] }>('/reviewers', controller.signal);
      reviewers.value = result.reviewers || [];
    }
  } catch (failure) { if (!controller.signal.aborted) error.value = hrError(failure); }
  finally { loading.value = false; }
}
async function save() {
  if (!detail.value || !canReview.value || busy.value || conflict.value) return;
  const schedulingInterview = form.status === 'interview_scheduled' && form.status !== detail.value.application.status;
  const interviewAt = schedulingInterview ? cmsDateTimeIso(form.interview_at) : null;
  if (schedulingInterview && !interviewAt) { error.value = `Enter a valid interview date and time in ${CMS_TIME_ZONE_LABEL} time.`; return; }
  busy.value = true; error.value = ''; success.value = '';
  try {
    const application = detail.value.application;
    const body: Record<string, unknown> = { revision: application.revision, rating: form.rating ? Number(form.rating) : null };
    if (form.status !== application.status) body.status = form.status;
    if (permission(props.session, 'hr.applications.assign')) body.assigned_to = form.assigned_to || null;
    if (form.status !== application.status && form.reason.trim()) body.reason = form.reason.trim();
    if (form.status === 'interview_scheduled' && form.status !== application.status) {
      body.interview_at = interviewAt;
      body.interview_details = form.interview_details.trim();
    }
    if (form.status === 'offer_sent' && form.status !== application.status) body.offer_details = form.offer_details.trim();
    if (form.status !== application.status) body.send_notification = form.send_notification;
    await hrWrite(`/applications/${encodeURIComponent(application.id)}`, 'PATCH', body, props.session);
    baseline.value = JSON.stringify(form);
    detail.value = await hrRead<ApplicationDetail>(`/applications/${encodeURIComponent(application.id)}`);
    reset(false); success.value = 'Applicant review saved.'; emit('changed');
  } catch (failure) { error.value = hrError(failure); conflict.value = (failure as { status?: number })?.status === 409; }
  finally { busy.value = false; }
}
async function addNote() {
  if (!detail.value || !canReview.value || busy.value || !note.value.trim()) return;
  busy.value = true; error.value = ''; success.value = '';
  try {
    await hrWrite(`/applications/${encodeURIComponent(detail.value.application.id)}/notes`, 'POST', { note: note.value.trim() }, props.session);
    note.value = '';
    const next = await hrRead<ApplicationDetail>(`/applications/${encodeURIComponent(detail.value.application.id)}`);
    detail.value.notes = next.notes;
    detail.value.history = next.history;
    success.value = 'Confidential note added.';
  } catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
async function download(id: string, filename: string) {
  if (busy.value || !permission(props.session, 'hr.files.download')) return;
  busy.value = true; error.value = '';
  try { await hrDownload(`/files/${encodeURIComponent(id)}/download`, filename, 'document'); }
  catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
async function downloadUnscanned(file: ApplicationFile) {
  if (busy.value || !canDownloadUnscanned.value || !['pending', 'failed'].includes(file.scan_status)) return;
  if (!window.confirm('This resume is unscanned and could contain malware. Download it only if you can open it safely. It will remain quarantined, and this download will be recorded in the audit log. Download the unscanned resume?')) return;
  busy.value = true; error.value = ''; success.value = '';
  try {
    await hrDownloadUnscanned(file.id, file.original_filename, props.session);
    success.value = 'Unscanned resume downloaded. The document remains quarantined and the download was recorded.';
  } catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
async function refreshDelivery() {
  if (!detail.value || busy.value) return;
  busy.value = true; error.value = '';
  try {
    const result = await hrRead<{ delivery: ApplicationDelivery[] }>(`/applications/${encodeURIComponent(detail.value.application.id)}/delivery`, controller.signal);
    detail.value.delivery = result.delivery;
  } catch (failure) { if (!controller.signal.aborted) error.value = hrError(failure); }
  finally { busy.value = false; }
}
async function retryDelivery(item: ApplicationDelivery) {
  if (!detail.value || !superAdmin.value || busy.value || item.status !== 'failed' || ambiguousDelivery(item)) return;
  busy.value = true; error.value = ''; success.value = '';
  try {
    const result = await hrWrite<{ delivery: ApplicationDelivery[] }>(`/applications/${encodeURIComponent(detail.value.application.id)}/delivery`, 'POST', { event: item.event }, props.session);
    detail.value.delivery = result.delivery;
    success.value = 'Delivery queued for retry. Refresh its status after the background job runs.';
  } catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
async function remove() {
  const application = detail.value?.application;
  if (!application || !permission(props.session, 'hr.applications.delete') || deleteConfirmation.value !== application.application_reference || busy.value) return;
  if (!window.confirm('Permanently delete this applicant’s personal data, documents and notes? This cannot be undone.')) return;
  busy.value = true; error.value = '';
  try {
    await hrWrite(`/applications/${encodeURIComponent(application.id)}`, 'DELETE', { revision: application.revision }, props.session);
    emit('dirty', false); emit('changed'); emit('back');
  } catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
function back() { if (!dirty.value || window.confirm('Discard your unsaved applicant changes?')) { emit('dirty', false); emit('back'); } }
onMounted(() => { void load(); });
onBeforeUnmount(() => controller.abort());
defineExpose({ dirty });
</script>

<template>
  <section
    class="hr-applicant"
    aria-labelledby="hr-applicant-title"
    data-private="true"
  >
    <header class="hr-section-heading">
      <div>
        <p class="eyebrow">
          RECRUITMENT / APPLICATION
        </p><h2 id="hr-applicant-title">
          {{ detail ? `${detail.application.first_name} ${detail.application.last_name}` : 'Applicant details' }}
        </h2><p v-if="detail">
          {{ detail.application.application_reference }} · {{ detail.opportunity ? titleOf(detail.opportunity) : detail.application.opportunity_title || detail.application.opportunity_id }}
        </p>
      </div><button
        type="button"
        class="button button-secondary"
        @click="back"
      >
        Back to applications
      </button>
    </header>
    <p
      v-if="loading"
      class="hr-card"
      role="status"
    >
      Loading application…
    </p>
    <div
      v-if="error"
      class="notice notice-error"
      role="alert"
    >
      <p>{{ error }}</p><button
        v-if="conflict"
        type="button"
        class="button button-secondary"
        @click="load"
      >
        Reload saved application
      </button>
    </div>
    <p
      v-if="success"
      class="notice notice-success"
      role="status"
    >
      {{ success }}
    </p>
    <template v-if="detail">
      <div class="hr-applicant-layout">
        <div>
          <section class="hr-card">
            <h3>Application</h3><dl class="hr-facts">
              <div><dt>Email</dt><dd>{{ detail.application.email }}</dd></div><div><dt>Phone</dt><dd>{{ detail.application.phone || 'Not provided' }}</dd></div><div><dt>Received</dt><dd>{{ dateLabel(detail.application.submitted_at) }}</dd></div><div><dt>Current stage</dt><dd><span class="hr-badge">{{ label(detail.application.status) }}</span></dd></div><div><dt>Assigned reviewer</dt><dd>{{ detail.application.assigned_to || 'Unassigned' }}</dd></div><div><dt>Consent</dt><dd>{{ detail.application.privacy_policy_version || 'Recorded' }} · {{ dateLabel(detail.application.consent_at) }}</dd></div><div><dt>Retention until</dt><dd>{{ dateLabel(detail.application.retention_until) }}</dd></div>
            </dl>
          </section>
          <section class="hr-card">
            <h3>Resume and documents</h3><p class="hr-help">
              Documents stay in private storage. Scanned clean documents can be downloaded by authorized HR staff. The Super Admin can explicitly download an unscanned document after a warning; it remains quarantined and the download is audited. Infected documents cannot be downloaded.
            </p><ul
              v-if="detail.files.length"
              class="hr-file-list"
            >
              <li
                v-for="file in detail.files"
                :key="file.id"
              >
                <div>
                  <strong>{{ file.original_filename }}</strong><p class="hr-muted">
                    {{ (file.file_size / 1024).toFixed(1) }} KB · {{ label(file.scan_status) }}<span v-if="['pending', 'failed'].includes(file.scan_status)"> · Unscanned</span>
                  </p>
                </div><button
                  v-if="canDownloadUnscanned && ['pending', 'failed'].includes(file.scan_status)"
                  type="button"
                  class="button button-secondary"
                  :disabled="busy"
                  @click="downloadUnscanned(file)"
                >
                  Download unscanned resume
                </button><button
                  v-else-if="permission(session, 'hr.files.download')"
                  type="button"
                  class="button button-secondary"
                  :disabled="busy || file.scan_status !== 'clean'"
                  @click="download(file.id, file.original_filename)"
                >
                  {{ file.scan_status === 'clean' ? 'Download resume' : file.scan_status === 'infected' ? 'Infected — download blocked' : 'Quarantined' }}
                </button>
              </li>
            </ul><p
              v-else
              class="hr-muted"
            >
              No documents are available.
            </p>
          </section>
          <section class="hr-card">
            <h3>Email and contact delivery</h3><p class="hr-help">
              Application delivery runs in the background. Applicant contact details sync to the Google Contacts Applicant label.
            </p><ul
              v-if="detail.delivery?.length"
              class="hr-file-list"
            >
              <li
                v-for="item in detail.delivery"
                :key="item.event"
              >
                <div>
                  <strong>{{ deliveryNames[item.event] }}</strong><p class="hr-muted">
                    {{ deliveryLabel(item) }}<span v-if="item.sent_at"> · {{ dateLabel(item.sent_at) }}</span>
                  </p><p
                    v-if="ambiguousDelivery(item)"
                    class="hr-help"
                  >
                    Delivery may already have completed. Check Gmail or Google Contacts before any further action; automatic retries are paused to prevent duplicates.
                  </p><p
                    v-else-if="authorizationRequired(item)"
                    class="hr-help"
                  >
                    Reconnect the station Google account to restore delivery, then retry the failed item. The application remains saved.
                  </p>
                </div><button
                  v-if="superAdmin && item.status === 'failed' && !ambiguousDelivery(item)"
                  type="button"
                  class="button button-secondary"
                  :disabled="busy"
                  @click="retryDelivery(item)"
                >
                  Retry failed delivery
                </button>
              </li>
            </ul><p
              v-else
              class="hr-muted"
            >
              No delivery updates are available yet.
            </p><button
              type="button"
              class="button button-secondary"
              :disabled="busy"
              @click="refreshDelivery"
            >
              Refresh delivery status
            </button>
          </section>
          <section class="hr-card">
            <h3>Cover letter</h3><p
              class="hr-preserve"
              dir="auto"
            >
              {{ detail.application.cover_letter || 'No cover letter was provided.' }}
            </p>
          </section>
          <section class="hr-card">
            <h3>Confidential HR notes</h3><p class="hr-help">
              These notes are visible only to authorized recruitment staff.
            </p><ul class="hr-note-list">
              <li
                v-for="item in detail.notes"
                :key="item.id"
              >
                <p
                  class="hr-preserve"
                  dir="auto"
                >
                  {{ item.note }}
                </p><p class="hr-muted">
                  {{ item.author_id }} · {{ dateLabel(item.created_at) }}
                </p>
              </li>
            </ul><form
              v-if="canReview"
              @submit.prevent="addNote"
            >
              <label for="hr-note">Add a confidential note<textarea
                id="hr-note"
                v-model="note"
                rows="4"
                maxlength="8000"
                :disabled="busy"
              /></label><button
                class="button button-secondary"
                type="submit"
                :disabled="busy || !note.trim()"
              >
                Add note
              </button>
            </form>
          </section>
        </div>
        <div>
          <form
            v-if="canReview"
            class="hr-card"
            @submit.prevent="save"
          >
            <h3>Recruitment review</h3><fieldset :disabled="busy || conflict">
              <legend class="hr-visually-hidden">
                Review application
              </legend><label>Stage<select
                id="hr-status"
                v-model="form.status"
              ><option :value="detail.application.status">{{ label(detail.application.status) }}</option><option
                v-for="status in statusChoices"
                :key="status"
                :value="status"
              >{{ label(status) }}</option></select></label><label>Rating<select
                id="hr-rating"
                v-model="form.rating"
              ><option value="">Not rated</option><option
                v-for="rating in 5"
                :key="rating"
                :value="rating"
              >{{ rating }} / 5</option></select></label><label v-if="permission(session, 'hr.applications.assign')">Assigned reviewer<select
                id="hr-assignee"
                v-model="form.assigned_to"
              ><option value="">Unassigned</option><option
                v-if="form.assigned_to && !reviewers.some(item => item.email === form.assigned_to)"
                :value="form.assigned_to"
              >{{ form.assigned_to }} (current)</option><option
                v-for="reviewer in reviewers"
                :key="reviewer.email"
                :value="reviewer.email"
              >{{ reviewer.email }}</option></select></label><label v-if="form.status !== detail.application.status">Reason for stage change<textarea
                id="hr-reason"
                v-model="form.reason"
                maxlength="3000"
                rows="3"
              /></label><template v-if="form.status === 'interview_scheduled' && form.status !== detail.application.status">
                <label>Interview date and time · {{ CMS_TIME_ZONE_LABEL }}<input
                  id="hr-interview-at"
                  v-model="form.interview_at"
                  type="datetime-local"
                  required
                ></label><label>Interview details<textarea
                  id="hr-interview-details"
                  v-model="form.interview_details"
                  maxlength="6000"
                  rows="4"
                  required
                /></label>
              </template><label v-if="form.status === 'offer_sent' && form.status !== detail.application.status">Approved offer details<textarea
                id="hr-offer-details"
                v-model="form.offer_details"
                rows="5"
                maxlength="8000"
                required
              /></label><label
                v-if="['interview_scheduled', 'offer_sent', 'rejected'].includes(form.status) && form.status !== detail.application.status"
                class="hr-checkbox"
              ><input
                id="hr-send-notification"
                v-model="form.send_notification"
                type="checkbox"
              >Send this recruitment update to the applicant</label><p class="hr-help">
                Stage changes and assignments are recorded in the audit history. Recruitment decisions are made by HR staff.
              </p>
            </fieldset><button
              class="button button-primary"
              type="submit"
              :disabled="busy || conflict || JSON.stringify(form) === baseline"
            >
              Save review
            </button>
          </form>
          <section class="hr-card">
            <h3>Status history</h3><ol class="hr-timeline">
              <li
                v-for="item in detail.history"
                :key="item.id"
              >
                <strong>{{ item.previous_status ? `${label(item.previous_status)} → ` : '' }}{{ label(item.new_status) }}</strong><p
                  v-if="item.reason"
                  class="hr-preserve"
                  dir="auto"
                >
                  {{ item.reason }}
                </p><p class="hr-muted">
                  {{ item.changed_by || 'Application received' }} · {{ dateLabel(item.changed_at) }}
                </p>
              </li>
            </ol><p
              v-if="!detail.history.length"
              class="hr-muted"
            >
              No stage changes have been recorded.
            </p>
          </section>
          <section
            v-if="permission(session, 'hr.applications.delete')"
            class="hr-card hr-danger-zone"
          >
            <h3>Delete personal data</h3><p>This permanently removes the applicant’s personal details, private documents and notes. Enter the application reference to continue.</p><label>Application reference<input
              id="hr-delete-reference"
              v-model="deleteConfirmation"
              autocomplete="off"
              :placeholder="detail.application.application_reference"
            ></label><button
              type="button"
              class="button button-danger"
              :disabled="busy || deleteConfirmation !== detail.application.application_reference"
              @click="remove"
            >
              Delete applicant data
            </button>
          </section>
        </div>
      </div>
    </template>
  </section>
</template>
