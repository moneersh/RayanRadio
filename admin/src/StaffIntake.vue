<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { STAFF_PROFILE_SOCIAL_LABELS, STAFF_PROFILE_SOCIAL_PLATFORMS, normalizeStaffProfileSocialLinks } from '../../shared/newsroom-staff.mjs';
import type { AdminSession } from './types';
import { CMS_TIME_ZONE } from './time';
import { PRIMARY_OWNER, newsroomApi, newsroomFailure, platformOwner, staffContactSyncLabel, translate, type NewsroomLocale, type NewsroomStaffProfile, type StaffIntakeList, type StaffIntakeSubmission } from './newsroom';

const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale; assignedEmails?: string[]; accessBusy?: boolean }>(), { session: null, locale: 'en', assignedEmails: () => [], accessBusy: false });
const emit = defineEmits<{ saved: []; editProfile: [profile: NewsroomStaffProfile]; assignAccess: [profile: NewsroomStaffProfile] }>();
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const allowed = computed(() => platformOwner(props.session));
const submissions = ref<StaffIntakeSubmission[]>([]);
const integration = ref<StaffIntakeList['integration']>({ formUrl: null, responseSheetUrl: null, folderUrl: null });
const filter = ref<StaffIntakeSubmission['state']>('pending');
const visible = computed(() => submissions.value.filter(value => value.state === filter.value));
const pendingCount = computed(() => submissions.value.filter(value => value.state === 'pending').length);
const loading = ref(false);
const hasLoaded = ref(false);
const loadFailed = ref(false);
const responseCountKnown = computed(() => hasLoaded.value && !loadFailed.value && !loading.value);
const operation = ref('');
const problem = ref('');
const notice = ref('');
const confirmation = ref<{ id: string; action: 'accept' | 'dismiss' } | null>(null);
const busy = computed(() => loading.value || Boolean(operation.value));
let alive = true;
let controller: AbortController | undefined;
let reloadPending = false;
const integrationLinks = computed(() => [
  { label: t('Open staff form', 'فتح استمارة الموظفين'), value: integration.value.formUrl, hosts: ['docs.google.com', 'forms.gle'] },
  { label: t('Responses spreadsheet', 'جدول الردود'), value: integration.value.responseSheetUrl, hosts: ['docs.google.com'] },
  { label: t('Google Drive folder', 'مجلد Google Drive'), value: integration.value.folderUrl, hosts: ['drive.google.com'] },
].flatMap(link => {
  try {
    const url = new URL(link.value || '');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && link.hosts.includes(url.hostname) ? [{ label: link.label, url: url.href }] : [];
  } catch { return []; }
}));
const socialLinks = (submission: StaffIntakeSubmission) => {
  const links = normalizeStaffProfileSocialLinks(submission.socialLinks);
  return links ? STAFF_PROFILE_SOCIAL_PLATFORMS.filter(platform => links[platform]).map(platform => ({ label: STAFF_PROFILE_SOCIAL_LABELS[platform][props.locale], url: links[platform] })) : [];
};
const isOwnerProfile = (profile: NewsroomStaffProfile) => profile.email.toLowerCase() === PRIMARY_OWNER;
const hasAccessAssignment = (profile: NewsroomStaffProfile) => props.assignedEmails.some(email => email.toLowerCase() === profile.email.toLowerCase());
function submittedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(props.locale === 'ar' ? 'ar-SY' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: CMS_TIME_ZONE }).format(date);
}
async function load() {
  if (!allowed.value || busy.value) return;
  loading.value = true; loadFailed.value = false; problem.value = ''; controller?.abort(); controller = new AbortController();
  try {
    const result = await newsroomApi.staffIntake(controller.signal);
    if (!alive) return;
    if (!Array.isArray(result.submissions) || !result.integration) throw Error('Invalid staff responses');
    submissions.value = result.submissions; integration.value = result.integration; confirmation.value = null; hasLoaded.value = true;
  } catch (error) { if (alive) { problem.value = newsroomFailure(error, props.locale); loadFailed.value = true; } }
  finally { if (alive) loading.value = false; }
}
async function reload() {
  if (busy.value) { reloadPending = true; return; }
  await load();
}
watch(busy, value => {
  if (!value && reloadPending && alive) { reloadPending = false; void load(); }
});
async function act(submission: StaffIntakeSubmission, action: 'accept' | 'dismiss') {
  if (!allowed.value || busy.value || submission.state !== 'pending') return;
  if (confirmation.value?.id !== submission.submissionId || confirmation.value.action !== action) {
    confirmation.value = { id: submission.submissionId, action }; notice.value = ''; return;
  }
  operation.value = submission.submissionId; problem.value = ''; notice.value = '';
  try {
    if (action === 'accept') await newsroomApi.acceptStaffIntake(submission.submissionId, submission.revision, submission.profileRevision);
    else await newsroomApi.dismissStaffIntake(submission.submissionId, submission.revision);
    if (!alive) return;
    confirmation.value = null; operation.value = ''; await load();
    notice.value = action === 'accept'
      ? t('Staff contact details saved. Google Contacts synchronization is queued. Website access is managed separately.', 'تم حفظ بيانات الموظف وإضافتها إلى قائمة المزامنة مع جهات اتصال Google. تُدار صلاحيات دخول الموقع بشكل منفصل.')
      : t('Response dismissed. Saved contact details and website access have not changed.', 'تم استبعاد الرد. لم تتغير بيانات الاتصال المحفوظة أو صلاحيات دخول الموقع.');
    if (action === 'accept') emit('saved');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
async function retryContact(profile: NewsroomStaffProfile) {
  if (!allowed.value || busy.value || !['failed', 'pending'].includes(profile.contactSync?.status || '')) return;
  operation.value = profile.email; problem.value = ''; notice.value = '';
  try {
    await newsroomApi.retryStaffContact(profile.email, profile.revision);
    if (!alive) return;
    operation.value = ''; await load(); notice.value = t('Google Contacts synchronization is queued.', 'تمت إضافة المزامنة مع جهات اتصال Google إلى قائمة الانتظار.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
onMounted(() => { void load(); });
onBeforeUnmount(() => { alive = false; controller?.abort(); });
defineExpose({ reload });
</script>

<template>
  <section
    v-if="allowed"
    class="newsroom-card staff-intake"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="staff-intake-title"
  >
    <header class="staff-intake-heading">
      <div>
        <p class="newsroom-eyebrow">
          {{ t('Staff contact information', 'بيانات اتصال الموظفين') }}
        </p><h2 id="staff-intake-title">
          {{ t('Staff form responses', 'ردود استمارة الموظفين') }}
        </h2><p class="newsroom-help">
          {{ t('Review submitted contact and social profiles before saving them. Accepting a response does not assign a role or grant website access.', 'راجع بيانات الاتصال والحسابات الاجتماعية قبل حفظها. لا يمنح قبول الرد دوراً أو صلاحية دخول للموقع.') }}
        </p>
      </div><button
        type="button"
        class="button button-secondary"
        :disabled="busy || accessBusy"
        @click="load"
      >
        {{ t('Reload responses', 'إعادة تحميل الردود') }}
      </button>
    </header>
    <nav
      v-if="integrationLinks.length"
      class="newsroom-actions"
      :aria-label="t('Staff form and response files', 'استمارة الموظفين وملفات الردود')"
    >
      <a
        v-for="link in integrationLinks"
        :key="link.url"
        :href="link.url"
        target="_blank"
        rel="noopener noreferrer"
        class="button button-secondary"
      >{{ link.label }} ↗</a>
    </nav>
    <p
      v-if="integration.intakeEnabled === false"
      class="newsroom-notice staff-intake-activation"
      role="status"
    >
      {{ t('The Google form connection is waiting for activation. Automatic form imports and submission emails will start after activation. You can still save staff contact details and queue Google Contacts synchronization.', 'ينتظر ربط استمارة Google التفعيل. سيبدأ استيراد الردود وإرسال رسائل تأكيدها تلقائياً بعد التفعيل. يمكنك حالياً حفظ بيانات اتصال الموظفين وإضافتها إلى قائمة المزامنة مع جهات اتصال Google.') }}
    </p>
    <p
      v-if="responseCountKnown && !integration.formUrl"
      class="newsroom-help"
    >
      {{ t('The staff form link will appear here once it is connected.', 'سيظهر رابط استمارة الموظفين هنا بعد ربطها.') }}
    </p>
    <p
      v-if="problem"
      class="newsroom-error"
      role="alert"
    >
      {{ problem }}
    </p><p
      v-if="loadFailed && hasLoaded"
      class="newsroom-help"
    >
      {{ t('The response list could not be refreshed. Previously loaded responses are shown.', 'تعذّر تحديث قائمة الردود. تُعرض الردود المحمّلة سابقاً.') }}
    </p><p
      v-if="notice"
      class="newsroom-notice"
      role="status"
    >
      {{ notice }}
    </p><p
      v-if="loading"
      role="status"
    >
      {{ t('Loading staff responses…', 'جارٍ تحميل ردود الموظفين…') }}
    </p>
    <div class="staff-intake-filter">
      <label for="staff-intake-filter">{{ t('Show responses', 'عرض الردود') }}</label><select
        id="staff-intake-filter"
        v-model="filter"
        :disabled="busy || accessBusy"
      >
        <option value="pending">
          {{ t('Pending review', 'بانتظار المراجعة') }}{{ responseCountKnown ? ` · ${pendingCount}` : '' }}
        </option><option value="accepted">
          {{ t('Accepted', 'مقبولة') }}
        </option><option value="dismissed">
          {{ t('Dismissed', 'مستبعدة') }}
        </option>
      </select>
    </div>
    <ul class="staff-intake-list">
      <li
        v-for="submission in visible"
        :key="submission.submissionId"
        class="staff-intake-response"
      >
        <div>
          <h3 dir="auto">
            {{ submission.firstName }} {{ submission.lastName }}
          </h3><dl>
            <div>
              <dt>{{ t('Email', 'البريد الإلكتروني') }}</dt><dd dir="ltr">
                {{ submission.email }}
              </dd>
            </div><div>
              <dt>{{ t('Phone number', 'رقم الهاتف') }}</dt><dd dir="ltr">
                {{ submission.phone || '—' }}
              </dd>
            </div><div><dt>{{ t('Submitted', 'تاريخ الإرسال') }}</dt><dd>{{ submittedAt(submission.submittedAt) }}</dd></div>
          </dl><ul
            v-if="socialLinks(submission).length"
            class="staff-intake-socials"
            :aria-label="t('Submitted social profiles', 'الحسابات الاجتماعية المرسلة')"
          >
            <li
              v-for="link in socialLinks(submission)"
              :key="link.label"
            >
              <a
                :href="link.url"
                target="_blank"
                rel="noopener noreferrer"
              >{{ link.label }} ↗</a>
            </li>
          </ul>
        </div><div
          v-if="submission.state === 'pending'"
          class="staff-intake-review"
        >
          <p
            v-if="submission.currentProfile"
            class="newsroom-help"
          >
            {{ t('This email already has saved contact details. Accepting this response replaces those details with this submission.', 'لهذا البريد بيانات اتصال محفوظة. سيستبدل قبول هذا الرد البيانات المحفوظة بالبيانات المرسلة.') }}
          </p><div
            v-if="confirmation?.id === submission.submissionId"
            class="staff-intake-confirmation"
            role="status"
          >
            <p>{{ confirmation.action === 'accept' ? submission.currentProfile ? t('Replace the saved contact details with this response? Access and roles stay unchanged.', 'هل تريد استبدال بيانات الاتصال المحفوظة بهذا الرد؟ لن تتغير صلاحيات الدخول أو الأدوار.') : t('Save this staff profile and queue it for the Staff label in Google Contacts?', 'هل تريد حفظ ملف الموظف وإضافته إلى قائمة المزامنة ضمن تصنيف Staff في جهات اتصال Google؟') : t('Dismiss this response without changing the saved staff profile?', 'هل تريد استبعاد هذا الرد دون تغيير ملف الموظف المحفوظ؟') }}</p>
          </div><div class="newsroom-actions">
            <button
              type="button"
              class="button button-primary"
              :disabled="busy || accessBusy"
              @click="act(submission, 'accept')"
            >
              {{ confirmation?.id === submission.submissionId && confirmation.action === 'accept' ? submission.currentProfile ? t('Confirm replace', 'تأكيد الاستبدال') : t('Confirm save profile', 'تأكيد حفظ الملف') : t('Accept contact details', 'قبول بيانات الاتصال') }}
            </button><button
              type="button"
              class="button button-secondary"
              :disabled="busy || accessBusy"
              @click="act(submission, 'dismiss')"
            >
              {{ confirmation?.id === submission.submissionId && confirmation.action === 'dismiss' ? t('Confirm dismiss', 'تأكيد الاستبعاد') : t('Dismiss', 'استبعاد') }}
            </button><button
              v-if="confirmation?.id === submission.submissionId"
              type="button"
              class="button button-secondary"
              :disabled="busy || accessBusy"
              @click="confirmation = null"
            >
              {{ t('Cancel', 'إلغاء') }}
            </button>
          </div>
        </div><div v-else-if="submission.state === 'accepted' && submission.currentProfile">
          <p class="newsroom-help staff-contact-sync">
            {{ staffContactSyncLabel(submission.currentProfile.contactSync, locale) }}
          </p><p
            v-if="!isOwnerProfile(submission.currentProfile)"
            class="newsroom-help"
          >
            {{ hasAccessAssignment(submission.currentProfile) ? t('This person has a Newsroom role. Load the saved details to review their access.', 'لدى هذا الموظف دور في غرفة الأخبار. حمّل البيانات المحفوظة لمراجعة صلاحياته.') : t('Add this accepted staff profile to the Newsroom team by choosing a role and saving access.', 'أضف ملف الموظف المقبول إلى فريق غرفة الأخبار باختيار دور وحفظ الصلاحيات.') }}
          </p><div class="newsroom-actions">
            <button
              v-if="!isOwnerProfile(submission.currentProfile)"
              type="button"
              class="button button-primary"
              :disabled="busy || accessBusy"
              @click="emit('assignAccess', submission.currentProfile)"
            >
              {{ hasAccessAssignment(submission.currentProfile) ? t('Edit access', 'تعديل الصلاحيات') : t('Add to Newsroom team', 'إضافة إلى فريق غرفة الأخبار') }}
            </button>
            <button
              v-if="['failed', 'pending'].includes(submission.currentProfile.contactSync?.status || '')"
              type="button"
              class="button button-secondary"
              :disabled="busy || accessBusy"
              @click="retryContact(submission.currentProfile)"
            >
              {{ t('Retry contact sync', 'إعادة محاولة المزامنة') }}
            </button>
            <button
              type="button"
              class="button button-secondary"
              :disabled="busy || accessBusy"
              @click="emit('editProfile', submission.currentProfile)"
            >
              {{ t('Edit contact only', 'تعديل بيانات الاتصال فقط') }}
            </button>
          </div>
        </div>
      </li>
    </ul>
    <p
      v-if="responseCountKnown && !visible.length"
      class="newsroom-help"
    >
      {{ filter === 'pending' ? t('No staff responses are waiting for review.', 'لا توجد ردود موظفين بانتظار المراجعة.') : t('No responses in this group.', 'لا توجد ردود في هذه المجموعة.') }}
    </p>
  </section>
</template>

<style scoped>
.staff-intake{margin-top:24px}.staff-intake-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:20px}.staff-intake-heading h2{margin-bottom:8px}.staff-intake-heading .newsroom-help{max-width:76ch}.staff-intake-filter{max-width:340px;margin-block:20px}.staff-intake-list,.staff-intake-socials{list-style:none;padding:0;margin:0}.staff-intake-response{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;border-top:1px solid #e5eaf3;padding-block:20px}.staff-intake-response h3{margin-top:0;overflow-wrap:anywhere}.staff-intake-response dl{margin:0}.staff-intake-response dl>div{display:grid;grid-template-columns:110px minmax(0,1fr);gap:12px;margin-block:8px;font-size:.875rem;line-height:1.8}.staff-intake-response dt{color:#697b96}.staff-intake-response dd{margin:0;overflow-wrap:anywhere}.staff-intake-socials{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:16px}.staff-intake-socials a{display:inline-flex;min-height:36px;align-items:center;color:#25397c}.staff-intake-confirmation{padding:12px 16px;border:1px solid #e6b98d;border-radius:8px;background:#fff8ed;font-size:.875rem;line-height:1.8}.staff-intake-confirmation p{margin:0}.staff-intake .button{white-space:normal;overflow-wrap:anywhere}@media(max-width:700px){.staff-intake-heading{flex-direction:column}.staff-intake-response{grid-template-columns:minmax(0,1fr);gap:12px}.staff-intake-response dl>div{grid-template-columns:minmax(0,1fr);gap:0}}
</style>
