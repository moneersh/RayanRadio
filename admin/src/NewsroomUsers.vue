<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { defaultMemberGrants, effectiveNewsroomPermissions } from '../../shared/newsroom-roles.mjs';
import type { AdminSession } from './types';
import { PRIMARY_OWNER, newsroomApi, newsroomFailure, newsroomPermission, newsroomRoleName, platformOwner, translate, type NewsroomCapability, type NewsroomCategory, type NewsroomLocale, type NewsroomMember, type NewsroomRoleRecord } from './newsroom';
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
const form = reactive({ email: '', displayName: '', role: 'writer', active: true, categoryIds: [] as string[], canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false });
const selectedRole = computed(() => roles.value.find(value => value.id === form.role));
const assignableRoles = computed(() => roles.value.filter(value => value.id !== 'owner' && !value.deletedAt && (value.active || value.id === form.role)));
const canAssignAll = computed(() => owner.value || managerScope.value === null);
const roleHas = (key: string) => selectedRole.value?.permissions.includes(key) === true;
const effective = computed(() => [...effectiveNewsroomPermissions(selectedRole.value, form)]);
const capabilityName = (id: string) => { const value = capabilities.value.find(item => item.id === id); return value ? props.locale === 'ar' ? value.nameAr : value.nameEn : id; };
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
function clear() {
  Object.assign(form, { email: '', displayName: '', role: 'writer', active: true, categoryIds: [], ...defaultMemberGrants('writer') });
  allCategories.value = canAssignAll.value; editing.value = undefined; revokeEmail.value = ''; deleteEmail.value = '';
}
function roleChanged() {
  const defaults = defaultMemberGrants(selectedRole.value?.profile || 'writer');
  Object.assign(form, { canPublish: defaults.canPublish && (roleHas('newsroom.posts.publish') || roleHas('newsroom.posts.publish-unrestricted') || roleHas('newsroom.posts.stop')), canPublishAnnouncements: defaults.canPublishAnnouncements && (roleHas('newsroom.announcements.publish') || roleHas('newsroom.announcements.live')), canPublishBreakingNews: false });
}
function edit(member: NewsroomMember) {
  if (!allowed.value || isOwner(member) || saving.value || loading.value) return;
  Object.assign(form, { email: member.email, displayName: member.displayName || '', role: member.role, active: member.active,
    categoryIds: [...(member.categoryIds || [])], canPublish: member.canPublish === true, canPublishAnnouncements: member.canPublishAnnouncements === true, canPublishBreakingNews: member.canPublishBreakingNews === true });
  allCategories.value = member.categoryIds === null; editing.value = member.revision; problem.value = ''; notice.value = '';
}
async function save() {
  if (!allowed.value || saving.value || loading.value || form.email.toLowerCase() === PRIMARY_OWNER) return;
  if (owner.value && (!selectedRole.value || selectedRole.value.deletedAt || !selectedRole.value.active || form.role === 'owner')) { problem.value = t('Choose an active role from the catalog.', 'اختر دوراً مفعّلاً من قائمة الأدوار.'); return; }
  if (!owner.value && editing.value === undefined) return;
  if (!allCategories.value && !form.categoryIds.length) { problem.value = t('Choose at least one category or allow all categories.', 'اختر قسماً واحداً على الأقل أو اسمح بجميع الأقسام.'); return; }
  if (allCategories.value && !canAssignAll.value) return;
  saving.value = true; problem.value = ''; notice.value = '';
  try {
    const categoryIds = allCategories.value ? null : [...form.categoryIds];
    if (owner.value) await newsroomApi.saveMember({ email: form.email.trim().toLowerCase(), displayName: form.displayName.trim(), role: form.role, active: form.active,
      categoryIds, canPublish: form.canPublish, canPublishAnnouncements: form.canPublishAnnouncements, canPublishBreakingNews: form.canPublishBreakingNews,
      ...(editing.value === undefined ? {} : { revision: editing.value }) });
    else await newsroomApi.saveWriterCategories(form.email, categoryIds, editing.value!);
    if (!alive) return;
    clear(); await load(); notice.value = t('Role and category access saved.', 'تم حفظ الدور وصلاحيات الأقسام.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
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
        @click="load"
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
          class="newsroom-card"
          @submit.prevent="save"
        >
          <h2>{{ owner ? editing === undefined ? t('Assign a role', 'تعيين دور') : t('Update access', 'تعديل الصلاحيات') : t('Update Writer categories', 'تعديل أقسام الكاتب') }}</h2>
          <fieldset :disabled="loading || saving">
            <label for="newsroom-member-email">{{ t('Google email', 'البريد الإلكتروني لحساب Google') }}</label><input
              id="newsroom-member-email"
              v-model="form.email"
              type="email"
              dir="ltr"
              required
              maxlength="254"
              autocomplete="email"
              :readonly="editing !== undefined || !owner"
            >
            <template v-if="owner">
              <label for="newsroom-member-name">{{ t('Name (optional)', 'الاسم (اختياري)') }}</label><input
                id="newsroom-member-name"
                v-model="form.displayName"
                maxlength="120"
                autocomplete="name"
                dir="auto"
              >
              <p class="newsroom-help">
                {{ t('Shown with the role in the assigned reviewer list. Email is used when no name is saved.', 'يظهر مع الدور في قائمة المراجعين. يُستخدم البريد الإلكتروني عند عدم حفظ اسم.') }}
              </p>
              <label for="newsroom-member-role">{{ t('Role', 'الدور') }}</label><select
                id="newsroom-member-role"
                v-model="form.role"
                @change="roleChanged"
              >
                <option
                  v-if="!assignableRoles.some(value => value.id === form.role)"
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
            <label
              v-if="canAssignAll"
              class="newsroom-check"
            ><input
              v-model="allCategories"
              type="checkbox"
            >{{ t('All categories', 'جميع الأقسام') }}</label>
            <fieldset
              v-if="!allCategories || !canAssignAll"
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
                {{ saving ? t('Saving…', 'جارٍ الحفظ…') : t('Save access', 'حفظ الصلاحيات') }}
              </button><button
                v-if="editing !== undefined"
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
                >{{ member.email }}</small><span>{{ memberRoleName(member) }} · {{ member.active ? t('Active', 'مفعّل') : t('Revoked', 'ملغى') }}</span><small>{{ categoryNames(member.categoryIds) }}</small><small v-if="isOwner(member)">{{ t('Permanent Owner · access cannot be changed', 'المالك الدائم · لا يمكن تغيير الوصول') }}</small>
              </div><div
                v-if="!isOwner(member)"
                class="newsroom-actions"
              >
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
    </template>
  </section>
</template>

<style scoped>
.newsroom-direct-permissions{margin:18px 0;padding:16px;border:2px solid #eaa05d;border-radius:12px;background:#fff8ed}.newsroom-direct-permissions h3{margin:0;color:#8a420c}.newsroom-direct-permissions .newsroom-help{color:#71583f}.newsroom-effective-permissions{margin-block:16px}
</style>
