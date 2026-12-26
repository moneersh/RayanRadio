<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { defaultMemberGrants, effectiveNewsroomPermissions, NEWSROOM_CAPABILITIES } from '../../shared/newsroom-roles.mjs';
import { STAFF_PROFILE_SOCIAL_LABELS, STAFF_PROFILE_SOCIAL_PLATFORMS, emptyStaffProfileSocialLinks, normalizeStaffProfile } from '../../shared/newsroom-staff.mjs';
import type { AdminSession } from './types';
import { PRIMARY_OWNER, newsroomApi, newsroomFailure, newsroomPermission, newsroomRoleName, platformOwner, staffContactSyncLabel, translate, type NewsroomCapability, type NewsroomCategory, type NewsroomLocale, type NewsroomMember, type NewsroomRoleRecord, type NewsroomStaffProfile } from './newsroom';
import StaffIntake from './StaffIntake.vue';
const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const owner = computed(() => platformOwner(props.session));
const allowed = computed(() => owner.value || newsroomPermission(props.session, 'newsroom.members.assign-writers'));
const members = ref<NewsroomMember[]>([]);
const categories = ref<NewsroomCategory[]>([]);
const roles = ref<NewsroomRoleRecord[]>([]);
const capabilities = ref<NewsroomCapability[]>([]);
const managerScope = ref<string[] | null>([]);
const loading = ref(false);
const saving = ref(false);
const problem = ref('');
const notice = ref('');
const editing = ref<number>();
const revokeEmail = ref('');
const deleteEmail = ref('');
const allCategories = ref(true);
const profileOnly = ref(false);
const profileRevision = ref<number | null>(null);
const importedProfileEmail = ref('');
const pendingAccessProfile = ref<NewsroomStaffProfile | null>(null);
const accessForm = ref<HTMLFormElement>();
const roleSelect = ref<HTMLElement>();
const useProfileButton = ref<HTMLElement>();
const staffIntake = ref<InstanceType<typeof StaffIntake>>();
const form = reactive({ email: '', displayName: '', firstName: '', lastName: '', phone: '', socialLinks: emptyStaffProfileSocialLinks(), role: 'writer', active: true, categoryIds: [] as string[], canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false });
const formSnapshot = () => JSON.stringify({ ...form, allCategories: allCategories.value, profileOnly: profileOnly.value, profileRevision: profileRevision.value, editing: editing.value });
const pristineForm = ref(formSnapshot());
const formDirty = computed(() => formSnapshot() !== pristineForm.value);
const assignedEmails = computed(() => members.value.map(member => member.email));
const hasProfileInput = computed(() => Boolean(form.firstName.trim() || form.lastName.trim() || form.phone.trim() || Object.values(form.socialLinks).some(value => value.trim())));
const savesProfile = computed(() => profileOnly.value || profileRevision.value !== null || hasProfileInput.value);
const reviewerName = computed(() => [form.firstName.trim(), form.lastName.trim()].filter(Boolean).join(' '));
const selectedRole = computed(() => roles.value.find(value => value.id === form.role));
const assignableRoles = computed(() => roles.value.filter(value => value.id !== 'owner' && !value.deletedAt && (value.active || value.id === form.role)));
const canAssignAll = computed(() => owner.value || managerScope.value === null);
const roleHas = (key: string) => selectedRole.value?.permissions.includes(key) === true;
const effective = computed(() => [...effectiveNewsroomPermissions(selectedRole.value, form)]);
const capabilityName = (id: string) => { const value = capabilities.value.find(item => item.id === id), fallback = NEWSROOM_CAPABILITIES.find(item => item.id === id); return (props.locale === 'ar' ? value?.nameAr || fallback?.nameAr || value?.nameEn : value?.nameEn || fallback?.nameEn || value?.nameAr) || id; };
const isOwner = (member: NewsroomMember) => member.email.toLowerCase() === PRIMARY_OWNER;
const memberRoleName = (member: NewsroomMember) => isOwner(member) ? t('Owner', 'المالك') : newsroomRoleName(member, props.locale);
const categoryNames = (ids: string[] | null) => ids === null ? t('All categories', 'جميع الأقسام') : ids.map(id => { const category = categories.value.find(value => value.id === id); return category ? props.locale === 'ar' ? category.nameAr : category.nameEn : id; }).join('، ');
let alive = true;
let controller: AbortController | undefined;
async function load() {
  if (!allowed.value || loading.value) return;
  loading.value = true; problem.value = ''; controller?.abort(); controller = new AbortController();
  try {
    if (owner.value) {
      const [people, groups, catalog] = await Promise.all([newsroomApi.members(controller.signal), newsroomApi.categories(controller.signal), newsroomApi.roles(controller.signal)]);
      if (!alive) return;
      if (!Array.isArray(people.members) || !Array.isArray(groups.categories) || !Array.isArray(catalog.roles) || !Array.isArray(catalog.capabilities)) throw new Error('Invalid access records');
      members.value = people.members; categories.value = groups.categories; roles.value = catalog.roles; capabilities.value = catalog.capabilities;
    } else {
      const result = await newsroomApi.writerCategories(controller.signal);
      if (!alive) return;
      members.value = result.members; categories.value = result.categories; managerScope.value = result.categoryIds;
    }
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) loading.value = false; }
}
async function reloadAll() {
  if (!allowed.value || loading.value || saving.value) return;
  await Promise.all([load(), staffIntake.value?.reload()]);
}
function clear() {
  Object.assign(form, { email: '', displayName: '', firstName: '', lastName: '', phone: '', socialLinks: emptyStaffProfileSocialLinks(), role: 'writer', active: true, categoryIds: [], ...defaultMemberGrants('writer') });
  profileOnly.value = false; profileRevision.value = null;
  allCategories.value = canAssignAll.value; editing.value = undefined; revokeEmail.value = ''; deleteEmail.value = '';
  importedProfileEmail.value = ''; pendingAccessProfile.value = null; problem.value = ''; notice.value = ''; pristineForm.value = formSnapshot();
}
function roleChanged() {
  const defaults = defaultMemberGrants(selectedRole.value?.profile || 'writer');
  Object.assign(form, { canPublish: defaults.canPublish && (roleHas('newsroom.posts.publish') || roleHas('newsroom.posts.publish-unrestricted') || roleHas('newsroom.posts.stop')), canPublishAnnouncements: defaults.canPublishAnnouncements && (roleHas('newsroom.announcements.publish') || roleHas('newsroom.announcements.live')), canPublishBreakingNews: false });
}
function edit(member: NewsroomMember) {
  if (!allowed.value || isOwner(member) || saving.value || loading.value) return;
  Object.assign(form, { email: member.email, displayName: member.displayName || '', firstName: member.firstName || '', lastName: member.lastName || '', phone: member.phone || '', socialLinks: { ...emptyStaffProfileSocialLinks(), ...member.socialLinks }, role: member.role, active: member.active,
    categoryIds: [...(member.categoryIds || [])], canPublish: member.canPublish === true, canPublishAnnouncements: member.canPublishAnnouncements === true, canPublishBreakingNews: member.canPublishBreakingNews === true });
  allCategories.value = member.categoryIds === null; editing.value = member.revision; profileRevision.value = member.profileRevision ?? null; profileOnly.value = false; problem.value = ''; notice.value = '';
  importedProfileEmail.value = ''; pendingAccessProfile.value = null; pristineForm.value = formSnapshot();
}
function editProfile(profile: NewsroomStaffProfile | NewsroomMember) {
  if (!owner.value || saving.value || loading.value) return;
  clear();
  Object.assign(form, { email: profile.email, firstName: profile.firstName || '', lastName: profile.lastName || '', phone: profile.phone || '', socialLinks: { ...emptyStaffProfileSocialLinks(), ...profile.socialLinks } });
  profileRevision.value = 'role' in profile ? profile.profileRevision ?? null : profile.revision;
  profileOnly.value = true; problem.value = ''; notice.value = '';
  pristineForm.value = formSnapshot();
}
async function focusAccessForm() {
  await nextTick();
  if (!alive) return;
  const target = pendingAccessProfile.value ? useProfileButton.value : roleSelect.value;
  (target || accessForm.value)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  target?.focus({ preventScroll: true });
}
function applyAccessProfile(profile: NewsroomStaffProfile) {
  if (!owner.value || saving.value || loading.value) return;
  if (profile.email.toLowerCase() === PRIMARY_OWNER) { editProfile(profile); return; }
  const member = members.value.find(value => value.email.toLowerCase() === profile.email.toLowerCase());
  const contact = member && member.profileRevision && member.profileRevision > profile.revision && member.firstName && member.lastName ? member : profile;
  clear();
  if (member) edit(member);
  else form.role = '';
  Object.assign(form, { email: profile.email, firstName: contact.firstName, lastName: contact.lastName, phone: contact.phone || '', socialLinks: { ...emptyStaffProfileSocialLinks(), ...contact.socialLinks } });
  profileRevision.value = 'role' in contact ? contact.profileRevision ?? null : contact.revision; profileOnly.value = false; importedProfileEmail.value = profile.email;
  pristineForm.value = formSnapshot();
  notice.value = member
    ? t('Saved contact details loaded. Review this account’s role and access, then choose Save access.', 'تم تحميل بيانات الاتصال المحفوظة. راجع دور الحساب وصلاحياته ثم اختر حفظ الصلاحيات.')
    : t('Saved contact details loaded. Choose a role, review access and select Save access to add this person to the Newsroom team.', 'تم تحميل بيانات الاتصال المحفوظة. اختر دوراً وراجع الصلاحيات ثم اختر حفظ الصلاحيات لإضافة الموظف إلى فريق غرفة الأخبار.');
  void focusAccessForm();
}
function assignAccess(profile: NewsroomStaffProfile) {
  if (!owner.value || saving.value || loading.value) return;
  if (formDirty.value) { pendingAccessProfile.value = profile; void focusAccessForm(); return; }
  applyAccessProfile(profile);
}
async function save() {
  if (!allowed.value || saving.value || loading.value || !profileOnly.value && form.email.toLowerCase() === PRIMARY_OWNER) return;
  if (owner.value && !profileOnly.value && (!selectedRole.value || selectedRole.value.deletedAt || !selectedRole.value.active || form.role === 'owner')) { problem.value = t('Choose an active role from the catalog.', 'اختر دوراً مفعّلاً من قائمة الأدوار.'); return; }
  if (!owner.value && editing.value === undefined) return;
  if (!profileOnly.value && !allCategories.value && !form.categoryIds.length) { problem.value = t('Choose at least one category or allow all categories.', 'اختر قسماً واحداً على الأقل أو اسمح بجميع الأقسام.'); return; }
  if (!profileOnly.value && allCategories.value && !canAssignAll.value) return;
  const profile = owner.value && savesProfile.value ? normalizeStaffProfile({ email: form.email, firstName: form.firstName, lastName: form.lastName, phone: form.phone, socialLinks: form.socialLinks }) : null;
  if (owner.value && savesProfile.value && !profile) { problem.value = t('Add both first and last names, a valid email and valid social profile links. Phone numbers may include a country code.', 'أضف الاسم الأول واسم العائلة وبريداً إلكترونياً وروابط حسابات صالحة. يمكن أن يتضمن رقم الهاتف رمز البلد.'); return; }
  saving.value = true; problem.value = ''; notice.value = '';
  try {
    const categoryIds = allCategories.value ? null : [...form.categoryIds];
    const onlyContact = profileOnly.value;
    if (onlyContact && profile) await newsroomApi.saveStaffProfile({ ...profile, revision: profileRevision.value });
    else if (owner.value) await newsroomApi.saveMember({ email: form.email.trim().toLowerCase(), ...(!profile ? { displayName: form.displayName.trim() } : { ...profile, profileRevision: profileRevision.value }), role: form.role, active: form.active,
      categoryIds, canPublish: form.canPublish, canPublishAnnouncements: form.canPublishAnnouncements, canPublishBreakingNews: form.canPublishBreakingNews,
      ...(editing.value === undefined ? {} : { revision: editing.value }) });
    else await newsroomApi.saveWriterCategories(form.email, categoryIds, editing.value!);
    if (!alive) return;
    clear(); await load(); await staffIntake.value?.reload(); notice.value = onlyContact ? t('Staff contact details saved. Google Contacts synchronization is queued.', 'تم حفظ بيانات اتصال الموظف وإضافتها إلى قائمة المزامنة مع جهات اتصال Google.') : t('Role and category access saved.', 'تم حفظ الدور وصلاحيات الأقسام.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) saving.value = false; }
}
async function retryContact(member: NewsroomMember) {
  if (!owner.value || saving.value || loading.value || !member.profileRevision || !['failed', 'pending'].includes(member.contactSync?.status || '')) return;
  saving.value = true; problem.value = ''; notice.value = '';
  try { await newsroomApi.retryStaffContact(member.email, member.profileRevision); if (alive) { await load(); notice.value = t('Google Contacts synchronization is queued.', 'تمت إضافة المزامنة مع جهات اتصال Google إلى قائمة الانتظار.'); } }
  catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) saving.value = false; }
}
async function revoke(member: NewsroomMember) {
  if (!owner.value || saving.value || isOwner(member)) return;
  if (revokeEmail.value !== member.email) { revokeEmail.value = member.email; deleteEmail.value = ''; return; }
  saving.value = true; problem.value = ''; notice.value = '';
  try { await newsroomApi.revokeMember(member.email, member.revision); if (alive) { clear(); await load(); notice.value = t('Newsroom access revoked.', 'تم إلغاء الوصول إلى غرفة الأخبار.'); } }
  catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) saving.value = false; }
}
async function deleteMember(member: NewsroomMember) {
  if (!owner.value || saving.value || isOwner(member)) return;
  if (deleteEmail.value !== member.email) { deleteEmail.value = member.email; revokeEmail.value = ''; return; }
  saving.value = true; problem.value = ''; notice.value = '';
  try { await newsroomApi.deleteMember(member.email, member.revision); if (alive) { clear(); await load(); notice.value = t('User deleted permanently.', 'تم حذف المستخدم نهائياً.'); } }
  catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) saving.value = false; }
}
onMounted(() => { void load(); });
onBeforeUnmount(() => { alive = false; controller?.abort(); });
</script>

<template>
  <section
    class="newsroom-panel"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="newsroom-users-title"
  >
    <header class="newsroom-page-heading">
      <div>
        <p class="newsroom-eyebrow">
          {{ t('Rayan FM · Newsroom', 'الريّان · غرفة الأخبار') }}
        </p><h1 id="newsroom-users-title">
          {{ owner ? t('User management', 'إدارة المستخدمين') : t('Writer category access', 'صلاحيات أقسام الكتّاب') }}
        </h1><p>{{ owner ? t('The platform owner assigns roles, publishing grants and category access.', 'يحدّد مالك المنصة الأدوار ومنح النشر والوصول إلى الأقسام.') : t('Update eligible Writers within your assigned category scope.', 'حدّث أقسام الكتّاب المؤهلين ضمن نطاق أقسامك المعيّن.') }}</p>
      </div><button
        class="button button-secondary"
        type="button"
        :disabled="loading || saving"
        @click="reloadAll"
      >
        {{ t('Reload', 'إعادة التحميل') }}
      </button>
    </header>
    <p
      v-if="!allowed"
      class="newsroom-notice"
      role="alert"
    >
      {{ t('Your account cannot manage Newsroom users.', 'لا يمكن لحسابك إدارة مستخدمي غرفة الأخبار.') }}
    </p>
    <template v-else>
      <p
        v-if="problem"
        class="newsroom-error"
        role="alert"
      >
        {{ problem }}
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
        {{ t('Loading access records…', 'جارٍ تحميل الصلاحيات…') }}
      </p>
      <div class="newsroom-management-grid">
        <form
          v-if="owner || editing !== undefined"
          ref="accessForm"
          class="newsroom-card"
          @submit.prevent="save"
        >
          <h2>{{ profileOnly ? t('Edit contact details', 'تعديل بيانات الاتصال') : owner ? editing === undefined ? t('Assign a role', 'تعيين دور') : t('Update access', 'تعديل الصلاحيات') : t('Update Writer categories', 'تعديل أقسام الكاتب') }}</h2>
          <div
            v-if="pendingAccessProfile"
            class="staff-access-confirmation"
            role="status"
          >
            <p>{{ t('Your current form has unsaved changes. Replace them with the saved contact details for', 'تحتوي الاستمارة الحالية على تعديلات غير محفوظة. هل تريد استبدالها ببيانات الاتصال المحفوظة للموظف') }} <strong dir="auto">{{ pendingAccessProfile.firstName }} {{ pendingAccessProfile.lastName }}</strong>{{ locale === 'ar' ? '؟' : '?' }}</p>
            <div class="newsroom-actions">
              <button
                ref="useProfileButton"
                type="button"
                class="button button-primary"
                :disabled="loading || saving"
                @click="applyAccessProfile(pendingAccessProfile)"
              >
                {{ t('Use this staff profile', 'استخدام ملف الموظف') }}
              </button><button
                type="button"
                class="button button-secondary"
                :disabled="loading || saving"
                @click="pendingAccessProfile = null"
              >
                {{ t('Keep editing', 'متابعة التعديل') }}
              </button>
            </div>
          </div>
          <fieldset :disabled="loading || saving">
            <label for="newsroom-member-email">{{ t('Google email', 'البريد الإلكتروني لحساب Google') }}</label><input
              id="newsroom-member-email"
              v-model="form.email"
              type="email"
              dir="ltr"
              required
              maxlength="254"
              autocomplete="email"
              :readonly="editing !== undefined || profileOnly || Boolean(importedProfileEmail) || !owner"
            >
            <template v-if="owner">
              <section
                class="staff-contact-fields"
                aria-labelledby="staff-contact-fields-title"
              >
                <h3 id="staff-contact-fields-title">
                  {{ t('Private staff contact details', 'بيانات اتصال الموظف الخاصة') }}
                </h3>
                <p class="newsroom-help">
                  {{ t('Saved on the platform and synchronized to the station’s Google Contacts under Staff. These details are not published on the website.', 'تُحفظ في المنصة وتُزامَن مع جهات اتصال Google الخاصة بالمحطة ضمن تصنيف Staff. لا تُنشر هذه البيانات على الموقع.') }}
                </p>
                <div class="staff-name-grid">
                  <div>
                    <label for="newsroom-member-first-name">{{ t('First name', 'الاسم الأول') }}</label><input
                      id="newsroom-member-first-name"
                      v-model="form.firstName"
                      maxlength="120"
                      autocomplete="given-name"
                      dir="auto"
                      :required="savesProfile"
                    >
                  </div><div>
                    <label for="newsroom-member-last-name">{{ t('Last name', 'اسم العائلة') }}</label><input
                      id="newsroom-member-last-name"
                      v-model="form.lastName"
                      maxlength="120"
                      autocomplete="family-name"
                      dir="auto"
                      :required="savesProfile"
                    >
                  </div>
                </div>
                <label for="newsroom-member-phone">{{ t('Phone number', 'رقم الهاتف') }}</label><input
                  id="newsroom-member-phone"
                  v-model="form.phone"
                  type="tel"
                  maxlength="80"
                  autocomplete="tel"
                  dir="ltr"
                >
                <p
                  v-if="reviewerName"
                  class="newsroom-help staff-reviewer-name"
                >
                  {{ t('Reviewer name', 'اسم المراجع') }}: <strong dir="auto">{{ reviewerName }}</strong>
                </p>
                <details class="staff-social-fields">
                  <summary>{{ t('Social profiles and website (optional)', 'الحسابات الاجتماعية والموقع الشخصي (اختياري)') }}</summary><p class="newsroom-help">
                    {{ t('Add full https:// links for the accounts the staff member chooses to share.', 'أضف روابط https:// كاملة للحسابات التي يختار الموظف مشاركتها.') }}
                  </p><template
                    v-for="platform in STAFF_PROFILE_SOCIAL_PLATFORMS"
                    :key="platform"
                  >
                    <label :for="`staff-social-${platform}`">{{ STAFF_PROFILE_SOCIAL_LABELS[platform][locale] }}</label><input
                      :id="`staff-social-${platform}`"
                      v-model="form.socialLinks[platform]"
                      type="url"
                      maxlength="2048"
                      dir="ltr"
                      autocomplete="off"
                      placeholder="https://"
                    >
                  </template>
                </details>
              </section>
              <template v-if="!savesProfile">
                <label for="newsroom-member-name">{{ t('Name (optional)', 'الاسم (اختياري)') }}</label><input
                  id="newsroom-member-name"
                  v-model="form.displayName"
                  maxlength="120"
                  autocomplete="name"
                  dir="auto"
                >
                <p class="newsroom-help">
                  {{ t('Legacy display name. It is kept until first and last names are saved. Email is used when no name is available.', 'اسم العرض السابق. يُحتفَظ به حتى حفظ الاسم الأول واسم العائلة. يُستخدم البريد الإلكتروني عند عدم توفر اسم.') }}
                </p>
              </template>
              <template v-if="!profileOnly">
                <label for="newsroom-member-role">{{ t('Role', 'الدور') }}</label><select
                  id="newsroom-member-role"
                  ref="roleSelect"
                  v-model="form.role"
                  required
                  @change="roleChanged"
                >
                  <option
                    v-if="!form.role"
                    value=""
                    disabled
                  >
                    {{ t('Choose a role', 'اختر دوراً') }}
                  </option><option
                    v-if="form.role && !assignableRoles.some(value => value.id === form.role)"
                    :value="form.role"
                    disabled
                  >
                    {{ form.role }} · {{ t('Unavailable', 'غير متاح') }}
                  </option><option
                    v-for="role in assignableRoles"
                    :key="role.id"
                    :value="role.id"
                  >
                    {{ locale === 'ar' ? role.nameAr : role.nameEn }}
                  </option>
                </select>
                <p
                  v-if="importedProfileEmail"
                  class="newsroom-help"
                >
                  {{ editing === undefined ? t('Choose the role for this staff member, then select Save access to add them to the Newsroom team.', 'اختر دور الموظف ثم اختر حفظ الصلاحيات لإضافته إلى فريق غرفة الأخبار.') : t('Review the role and permissions, then select Save access to save the contact details and access together.', 'راجع الدور والصلاحيات ثم اختر حفظ الصلاحيات لحفظ بيانات الاتصال والصلاحيات معاً.') }}
                </p>
                <p class="newsroom-help">
                  {{ t('The platform has one Owner. Roles and privileges are managed in Roles and privileges. Changing a role applies that profile’s default publishing grants.', 'للمنصة مالك واحد. تُدار الأدوار والصلاحيات في صفحة الأدوار والصلاحيات. يطبّق تغيير الدور منح النشر الافتراضية لنمطه.') }}
                </p>
                <label class="newsroom-check"><input
                  v-model="form.active"
                  type="checkbox"
                >{{ t('Access enabled', 'تفعيل الوصول') }}</label>
                <section
                  class="newsroom-direct-permissions"
                  aria-labelledby="newsroom-direct-permissions-title"
                >
                  <h3 id="newsroom-direct-permissions-title">
                    {{ t('Account publishing grants', 'منح النشر للحساب') }}
                  </h3><p class="newsroom-help">
                    {{ t('A grant works only when the role also includes its matching privilege. Existing grants are preserved when editing the same role.', 'تعمل المنحة فقط عندما يتضمن الدور الصلاحية المطابقة. تُحفظ المنح الحالية عند تعديل الدور نفسه.') }}
                  </p>
                  <label class="newsroom-check"><input
                    id="newsroom-publish-articles"
                    v-model="form.canPublish"
                    type="checkbox"
                    :disabled="!roleHas('newsroom.posts.publish') && !roleHas('newsroom.posts.publish-unrestricted') && !roleHas('newsroom.posts.stop')"
                  >{{ t('Allow article publication actions within the role’s limits', 'السماح بإجراءات نشر الأخبار ضمن حدود الدور') }}</label>
                  <label class="newsroom-check"><input
                    id="newsroom-publish-announcements"
                    v-model="form.canPublishAnnouncements"
                    type="checkbox"
                    :disabled="!roleHas('newsroom.announcements.publish') && !roleHas('newsroom.announcements.live')"
                  >{{ t('Publish Announcements with the role’s privileges', 'نشر الإعلانات وفق صلاحيات الدور') }}</label>
                  <label class="newsroom-check"><input
                    id="newsroom-publish-breaking"
                    v-model="form.canPublishBreakingNews"
                    type="checkbox"
                    :disabled="!form.canPublish || !roleHas('newsroom.posts.breaking-direct')"
                  >{{ t('Publish Breaking News articles without owner approval', 'نشر مقالات الأخبار العاجلة دون موافقة المالك') }}</label>
                </section>
                <details class="newsroom-effective-permissions">
                  <summary>{{ t('Effective privileges for this account', 'الصلاحيات الفعلية لهذا الحساب') }}</summary><ul>
                    <li
                      v-for="id in effective"
                      :key="id"
                    >
                      {{ capabilityName(id) }}
                    </li>
                  </ul>
                </details>
              </template>
            </template>
            <label
              v-if="canAssignAll && !profileOnly"
              class="newsroom-check"
            ><input
              v-model="allCategories"
              type="checkbox"
            >{{ t('All categories', 'جميع الأقسام') }}</label>
            <fieldset
              v-if="!profileOnly && (!allCategories || !canAssignAll)"
              class="newsroom-category-options"
            >
              <legend>{{ t('Allowed categories', 'الأقسام المسموح بها') }}</legend><label
                v-for="category in categories.filter(value => value.active || form.categoryIds.includes(value.id))"
                :key="category.id"
                class="newsroom-check"
              ><input
                v-model="form.categoryIds"
                type="checkbox"
                :value="category.id"
              >{{ locale === 'ar' ? category.nameAr : category.nameEn }}{{ !category.active ? t(' · Inactive', ' · غير مفعّل') : '' }}</label>
            </fieldset>
            <div class="newsroom-actions">
              <button
                class="button button-primary"
                type="submit"
              >
                {{ saving ? t('Saving…', 'جارٍ الحفظ…') : profileOnly ? t('Save contact details', 'حفظ بيانات الاتصال') : t('Save access', 'حفظ الصلاحيات') }}
              </button><button
                v-if="editing !== undefined || profileOnly || importedProfileEmail"
                class="button button-secondary"
                type="button"
                @click="clear"
              >
                {{ t('Cancel editing', 'إلغاء التعديل') }}
              </button>
            </div>
          </fieldset>
        </form>
        <section
          class="newsroom-card"
          :aria-label="t('Newsroom team', 'فريق غرفة الأخبار')"
        >
          <h2>{{ owner ? t('Newsroom team', 'فريق غرفة الأخبار') : t('Eligible Writers', 'الكتّاب المؤهلون') }}</h2><p class="newsroom-help">
            {{ owner ? t('Active staff sign in with their saved Google email. Revoking access blocks the Newsroom immediately. Delete permanently removes a user assignment.', 'يسجّل الموظفون المفعّلون الدخول بحساب Google المرتبط بالبريد المحفوظ. يُمنع الوصول فور إلغاء الصلاحية. يحذف خيار الحذف تعيين المستخدم نهائياً.') : t('Only Writers whose current categories fit your scope appear here. Role and publishing grants are controlled by the Owner.', 'يظهر فقط الكتّاب الذين تقع أقسامهم الحالية ضمن نطاقك. يتحكم المالك بالأدوار ومنح النشر.') }}
          </p>
          <ul class="newsroom-member-list">
            <li
              v-for="member in members"
              :key="member.email"
            >
              <div>
                <strong dir="auto">{{ member.displayName || member.email }}</strong><small
                  v-if="member.displayName"
                  dir="ltr"
                >{{ member.email }}</small><span>{{ memberRoleName(member) }} · {{ member.active ? t('Active', 'مفعّل') : t('Revoked', 'ملغى') }}</span><small>{{ categoryNames(member.categoryIds) }}</small><small
                  v-if="owner && member.phone"
                  dir="ltr"
                  class="staff-phone"
                >{{ member.phone }}</small><small
                  v-if="owner"
                  class="staff-contact-sync"
                >{{ staffContactSyncLabel(member.contactSync, locale) }}</small><small v-if="owner && member.contactSync?.status === 'ambiguous'">{{ t('Check Google Contacts before retrying this update.', 'راجع جهات اتصال Google قبل إعادة محاولة هذا التحديث.') }}</small><small v-if="isOwner(member)">{{ t('Permanent Owner · access cannot be changed', 'المالك الدائم · لا يمكن تغيير الوصول') }}</small>
              </div><div class="newsroom-actions">
                <button
                  v-if="owner"
                  class="button button-secondary"
                  type="button"
                  :disabled="saving || loading"
                  @click="editProfile(member)"
                >
                  {{ t('Edit contact', 'تعديل بيانات الاتصال') }}
                </button>
                <button
                  v-if="owner && member.profileRevision && ['failed', 'pending'].includes(member.contactSync?.status || '')"
                  class="button button-secondary"
                  type="button"
                  :disabled="saving || loading"
                  @click="retryContact(member)"
                >
                  {{ t('Retry contact sync', 'إعادة محاولة المزامنة') }}
                </button>
                <template v-if="!isOwner(member)">
                  <button
                    class="button button-secondary"
                    type="button"
                    :disabled="saving || loading"
                    @click="edit(member)"
                  >
                    {{ t('Edit', 'تعديل') }}
                  </button><button
                    v-if="owner && member.active"
                    class="button button-secondary"
                    type="button"
                    :disabled="saving || loading"
                    @click="revoke(member)"
                  >
                    {{ revokeEmail === member.email ? t('Confirm revoke', 'تأكيد الإلغاء') : t('Revoke', 'إلغاء الوصول') }}
                  </button><button
                    v-if="owner"
                    class="button button-secondary"
                    type="button"
                    :disabled="saving || loading"
                    @click="deleteMember(member)"
                  >
                    {{ deleteEmail === member.email ? t('Confirm delete', 'تأكيد الحذف') : t('Delete user', 'حذف المستخدم') }}
                  </button>
                </template>
              </div>
            </li>
          </ul>
          <p
            v-if="!loading && !members.length"
            class="newsroom-help"
          >
            {{ t('No assigned users available.', 'لا يوجد مستخدمون معيّنون متاحون.') }}
          </p>
        </section>
      </div>
      <StaffIntake
        v-if="owner"
        ref="staffIntake"
        :session="session"
        :locale="locale"
        :assigned-emails="assignedEmails"
        :access-busy="loading || saving"
        @saved="load"
        @edit-profile="editProfile"
        @assign-access="assignAccess"
      />
    </template>
  </section>
</template>

<style scoped>
.newsroom-direct-permissions{margin:18px 0;padding:16px;border:2px solid #eaa05d;border-radius:12px;background:#fff8ed}.newsroom-direct-permissions h3{margin:0;color:#8a420c}.newsroom-direct-permissions .newsroom-help{color:#71583f}.newsroom-effective-permissions{margin-block:16px}.newsroom-effective-permissions li{color:#293c60;line-height:1.8;overflow-wrap:anywhere}.staff-contact-fields{margin-block:20px;padding-block:4px 16px;border-block-end:1px solid #e5eaf3}.staff-name-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}.staff-social-fields{margin-top:18px}.staff-social-fields summary{font-weight:650;cursor:pointer;font-size:.875rem;line-height:1.8}.staff-reviewer-name strong{overflow-wrap:anywhere}.staff-access-confirmation{margin-block:16px;padding:12px 16px;border:1px solid #e6b98d;border-radius:8px;background:#fff8ed;line-height:1.8}.staff-access-confirmation p{margin-block:0 12px}.newsroom-member-list .newsroom-actions{max-width:52%;flex-wrap:wrap}@media(max-width:700px){.staff-name-grid{grid-template-columns:minmax(0,1fr);gap:0}.newsroom-member-list .newsroom-actions{max-width:100%}}
</style>
