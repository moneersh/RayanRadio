<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { AdminSession } from '../types';
import { hrError, hrRead, hrWrite } from './api';
import type { HrSettings } from './types';

const props = defineProps<{ session: AdminSession }>();
const emit = defineEmits<{ dirty: [dirty: boolean] }>();
const settings = ref<HrSettings | null>(null);
const capabilities = ref<{ private_storage: boolean; turnstile: boolean; scanner: boolean; email: boolean; accepting_applications: boolean } | null>(null);
const draft = reactive({ privacy_policy_version: '', privacy_notice_ar: '', privacy_notice_en: '', retention_months: 12, accepting_applications: false, hr_notification_email: '' });
const baseline = ref('');
const dirty = computed(() => baseline.value !== '' && JSON.stringify(draft) !== baseline.value);
const loading = ref(true), busy = ref(false), conflict = ref(false), error = ref(''), success = ref('');
interface Member { email: string; role: 'hr_manager' | 'hr_reviewer'; active: boolean; revision: number }
const members = ref<Member[]>([]);
const newMember = reactive({ email: '', role: 'hr_reviewer' as Member['role'] });
const superAdmin = computed(() => props.session.hrRole === 'super_admin' || props.session.email.toLowerCase() === 'rayanfm90.2@gmail.com');
const controller = new AbortController();
watch(dirty, value => emit('dirty', value));
function reset(value: HrSettings) {
  settings.value = value;
  Object.assign(draft, Object.fromEntries(Object.keys(draft).map(key => [key, value[key]])));
  baseline.value = JSON.stringify(draft); conflict.value = false;
}
async function load() {
  if (dirty.value && !window.confirm('Replace your unsaved recruitment settings with the latest saved version?')) return;
  loading.value = true; error.value = '';
  try {
    const result = await hrRead<{ settings: HrSettings; capabilities?: typeof capabilities.value }>('/settings', controller.signal);
    reset(result.settings);
    capabilities.value = result.capabilities || null;
    if (superAdmin.value) members.value = (await hrRead<{ members: Member[] }>('/members', controller.signal)).members;
  } catch (failure) { if (!controller.signal.aborted) error.value = hrError(failure); }
  finally { loading.value = false; }
}
async function save() {
  if (!settings.value || busy.value || conflict.value) return;
  busy.value = true; error.value = ''; success.value = '';
  try {
    const result = await hrWrite<{ settings: HrSettings }>('/settings', 'PUT', { ...draft, retention_months: Number(draft.retention_months), revision: settings.value.revision }, props.session);
    reset(result.settings); success.value = 'Recruitment settings saved.';
  } catch (failure) { error.value = hrError(failure); conflict.value = (failure as { status?: number })?.status === 409; }
  finally { busy.value = false; }
}
async function saveMember(member?: Member) {
  if (!superAdmin.value || busy.value) return;
  busy.value = true; error.value = ''; success.value = '';
  try {
    await hrWrite('/members', 'PUT', member ? { ...member } : { email: newMember.email.trim().toLowerCase(), role: newMember.role, active: true }, props.session);
    members.value = (await hrRead<{ members: Member[] }>('/members')).members;
    newMember.email = ''; success.value = 'HR membership saved.';
  } catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
async function removeMember(member: Member) {
  if (!superAdmin.value || busy.value || !window.confirm(`Remove HR access for ${member.email}?`)) return;
  busy.value = true; error.value = ''; success.value = '';
  try {
    await hrWrite('/members', 'DELETE', { email: member.email, revision: member.revision }, props.session);
    members.value = (await hrRead<{ members: Member[] }>('/members')).members; success.value = 'HR membership removed.';
  } catch (failure) { error.value = hrError(failure); }
  finally { busy.value = false; }
}
onMounted(() => { void load(); });
onBeforeUnmount(() => controller.abort());
</script>

<template>
  <section aria-labelledby="hr-settings-title">
    <header class="hr-section-heading">
      <div>
        <p class="eyebrow">
          RECRUITMENT / SETTINGS
        </p><h2 id="hr-settings-title">
          Recruitment settings
        </h2><p>Manage applications, privacy and authorized HR access.</p>
      </div><button
        type="button"
        class="button button-secondary"
        :disabled="busy"
        @click="load"
      >
        Reload saved settings
      </button>
    </header>
    <p
      v-if="loading"
      class="hr-card"
      role="status"
    >
      Loading recruitment settings…
    </p>
    <p
      v-if="error"
      class="notice notice-error"
      role="alert"
    >
      {{ error }}
    </p><p
      v-if="success"
      class="notice notice-success"
      role="status"
    >
      {{ success }}
    </p>
    <p
      v-if="capabilities && (!capabilities.private_storage || !capabilities.turnstile)"
      class="notice notice-error"
      role="status"
    >
      Public application intake is disabled until {{ !capabilities.private_storage && !capabilities.turnstile ? 'private document storage and anti-spam verification are connected' : !capabilities.private_storage ? 'private document storage is connected' : 'anti-spam verification is connected' }}. Opportunities can still be prepared and published.
    </p>
    <form
      v-if="settings"
      class="hr-card"
      @submit.prevent="save"
    >
      <fieldset :disabled="busy || conflict">
        <legend>Application settings</legend>
        <label class="hr-checkbox"><input
          id="hr-accepting-applications"
          v-model="draft.accepting_applications"
          type="checkbox"
        >Accept applications for published, open opportunities</label>
        <p class="hr-help">
          A valid Turnstile configuration is required before the public form can accept submissions. Position deadlines still apply.
        </p>
        <div class="hr-fields">
          <label>HR notification email<input
            id="hr-notification-email"
            v-model="draft.hr_notification_email"
            type="email"
            maxlength="254"
            required
          ></label><label>Unsuccessful application retention (months)<input
            id="hr-retention"
            v-model.number="draft.retention_months"
            type="number"
            min="1"
            max="60"
            step="1"
            required
          ><span class="hr-help">Choose the approved retention period for your recruitment process. Expired personal data and private files are removed by the retention job.</span></label><label>Privacy notice version<input
            id="hr-privacy-version"
            v-model="draft.privacy_policy_version"
            maxlength="80"
            required
          ></label>
        </div>
        <label>Arabic recruitment privacy notice<textarea
          id="hr-privacy-ar"
          v-model="draft.privacy_notice_ar"
          rows="8"
          maxlength="8000"
          dir="rtl"
          lang="ar"
          required
        /></label><label>English recruitment privacy notice<textarea
          id="hr-privacy-en"
          v-model="draft.privacy_notice_en"
          rows="8"
          maxlength="8000"
          lang="en"
          required
        /></label>
      </fieldset>
      <button
        class="button button-primary"
        type="submit"
        :disabled="busy || conflict || !dirty"
      >
        Save recruitment settings
      </button>
    </form>
    <section
      v-if="settings"
      class="hr-card"
    >
      <h3>Private document scanning and email</h3><p>CVs are quarantined until a connected private scanner confirms that they are clean. The Super Admin can explicitly download pending or failed scans as unscanned files after a warning; the file stays quarantined and the download is audited. Infected files remain blocked, and no one can mark a file clean manually.</p><p
        v-if="capabilities || settings.scanner_configured !== undefined"
        class="hr-muted"
      >
        Private scanner: {{ (capabilities?.scanner ?? settings.scanner_configured) ? 'Connected' : 'Awaiting configuration — documents remain quarantined' }}
      </p><p
        v-if="capabilities || settings.email_configured !== undefined"
        class="hr-muted"
      >
        Notification delivery: {{ (capabilities?.email ?? settings.email_configured) ? 'Connected' : 'Awaiting configuration — pending notifications remain queued' }}
      </p><p class="hr-help">
        Applicant confirmations use Arabic or English according to the application language. Applications remain saved if email delivery fails. Interview, offer and rejection emails require an explicit choice when HR saves the corresponding stage.
      </p>
    </section>
    <section
      v-if="superAdmin"
      class="hr-card"
    >
      <h3>HR access</h3><p class="hr-help">
        The existing Super Admin account remains {{ session.email }}. New accounts must also be permitted by the station’s Cloudflare Access sign-in policy. Adding a membership here does not change that policy.
      </p><div class="hr-table-wrap">
        <table class="hr-table">
          <thead>
            <tr>
              <th scope="col">
                Google account
              </th><th scope="col">
                Role
              </th><th scope="col">
                Active
              </th><th scope="col">
                Actions
              </th>
            </tr>
          </thead><tbody>
            <tr
              v-for="member in members"
              :key="member.email"
            >
              <td>{{ member.email }}</td><td>
                <label
                  class="hr-visually-hidden"
                  :for="`hr-role-${member.email}`"
                >Role for {{ member.email }}</label><select
                  :id="`hr-role-${member.email}`"
                  v-model="member.role"
                  :disabled="busy"
                >
                  <option value="hr_manager">
                    HR Manager
                  </option><option value="hr_reviewer">
                    HR Reviewer
                  </option>
                </select>
              </td><td>
                <input
                  v-model="member.active"
                  type="checkbox"
                  :aria-label="`Active HR access for ${member.email}`"
                  :disabled="busy"
                >
              </td><td>
                <div class="hr-actions">
                  <button
                    type="button"
                    class="button button-secondary"
                    :disabled="busy"
                    @click="saveMember(member)"
                  >
                    Save
                  </button><button
                    type="button"
                    class="button button-danger"
                    :disabled="busy"
                    @click="removeMember(member)"
                  >
                    Remove
                  </button>
                </div>
              </td>
            </tr><tr v-if="!members.length">
              <td colspan="4">
                No additional HR accounts are configured.
              </td>
            </tr>
          </tbody>
        </table>
      </div><form
        class="hr-fields hr-member-form"
        @submit.prevent="saveMember()"
      >
        <label>Google account email<input
          id="hr-member-email"
          v-model="newMember.email"
          type="email"
          maxlength="254"
          autocomplete="off"
          required
          :disabled="busy"
        ></label><label>Role<select
          id="hr-member-role"
          v-model="newMember.role"
          :disabled="busy"
        ><option value="hr_reviewer">HR Reviewer</option><option value="hr_manager">HR Manager</option></select></label><button
          class="button button-secondary"
          type="submit"
          :disabled="busy"
        >
          Add HR account
        </button>
      </form><p class="hr-help">
        HR Reviewers see only their assigned applicants. HR Managers can publish opportunities and manage recruitment. Only the Super Admin can delete applicant data or manage these memberships.
      </p>
    </section>
  </section>
</template>
