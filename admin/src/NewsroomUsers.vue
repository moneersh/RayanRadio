<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { AdminSession } from './types';
import { newsroomApi, newsroomFailure, platformOwner, translate, type NewsroomCategory, type NewsroomLocale, type NewsroomMember, type NewsroomRole } from './newsroom';
const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const allowed = computed(() => platformOwner(props.session));
const members = ref<NewsroomMember[]>([]);
const categories = ref<NewsroomCategory[]>([]);
const loading = ref(false);
const saving = ref(false);
const problem = ref('');
const notice = ref('');
const editing = ref<number | undefined>();
const revokeEmail = ref('');
const deleteEmail = ref('');
const allCategories = ref(true);
type AssignableRole = Exclude<NewsroomRole, 'owner'>;
const form = reactive({ email: '', displayName: '', role: 'editor' as AssignableRole, active: true, categoryIds: [] as string[], canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false });
const roles: AssignableRole[] = ['admin', 'manager', 'editor'];
watch(() => form.role, role => { if (role !== 'admin') { form.canPublishAnnouncements = false; form.canPublishBreakingNews = false; } });
watch(() => form.canPublish, allowed => { if (!allowed) form.canPublishBreakingNews = false; });
const roleName = (role: NewsroomRole) => ({ owner: t('Unavailable legacy role', 'دور قديم غير متاح'), admin: t('Admin', 'مسؤول'), manager: t('Manager', 'مدير'), editor: t('Editor', 'محرّر') })[role];
let alive = true;
let controller: AbortController | undefined;
async function load() {
  if (!allowed.value || loading.value) return;
  loading.value = true; problem.value = '';
  controller?.abort(); controller = new AbortController();
  try {
    const [people, groups] = await Promise.all([newsroomApi.members(controller.signal), newsroomApi.categories(controller.signal)]);
    if (!alive) return;
    members.value = people.members; categories.value = groups.categories;
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) loading.value = false; }
}
function clear() { Object.assign(form, { email: '', displayName: '', role: 'editor', active: true, categoryIds: [], canPublish: false, canPublishAnnouncements: false, canPublishBreakingNews: false }); allCategories.value = true; editing.value = undefined; revokeEmail.value = ''; deleteEmail.value = ''; }
function edit(member: NewsroomMember) {
  if (member.email.toLowerCase() === 'rayanfm90.2@gmail.com') return;
  const role: AssignableRole = member.role === 'owner' ? 'editor' : member.role;
  Object.assign(form, { email: member.email, displayName: member.displayName || '', role, active: member.active, categoryIds: [...(member.categoryIds || [])], canPublish: role === 'admin' && member.canPublish, canPublishAnnouncements: role === 'admin' && member.canPublishAnnouncements === true, canPublishBreakingNews: role === 'admin' && member.canPublishBreakingNews === true });
  allCategories.value = member.categoryIds === null; editing.value = member.revision;
  notice.value = member.role === 'owner' ? t('This legacy role is no longer available. Choose Admin, Manager or Editor and save.', 'هذا الدور القديم لم يعد متاحاً. اختر مسؤولاً أو مديراً أو محرّراً ثم احفظ.'): ''; problem.value = '';
}
async function save() {
  if (!allowed.value || saving.value || loading.value) return;
  if (!roles.includes(form.role)) { problem.value = t('Choose Admin, Manager or Editor.', 'اختر مسؤولاً أو مديراً أو محرّراً.'); return; }
  if (!allCategories.value && !form.categoryIds.length) { problem.value = t('Choose at least one category or allow all categories.', 'اختر قسماً واحداً على الأقل أو اسمح بجميع الأقسام.'); return; }
  saving.value = true; problem.value = ''; notice.value = '';
  try {
    await newsroomApi.saveMember({ email: form.email.trim().toLowerCase(), displayName: form.displayName.trim(), role: form.role, active: form.active,
      categoryIds: allCategories.value ? null : [...form.categoryIds],
      canPublish: form.role === 'admin' && form.canPublish,
      canPublishAnnouncements: form.role === 'admin' && form.canPublishAnnouncements,
      canPublishBreakingNews: form.role === 'admin' && form.canPublish && form.canPublishBreakingNews,
      ...(editing.value === undefined ? {} : { revision: editing.value }) });
    if (!alive) return;
    clear(); notice.value = t('Role and category access saved.', 'تم حفظ الدور وصلاحيات الأقسام.'); await load();
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) saving.value = false; }
}
async function revoke(member: NewsroomMember) {
  if (!allowed.value || saving.value || member.email.toLowerCase() === 'rayanfm90.2@gmail.com') return;
  if (revokeEmail.value !== member.email) { revokeEmail.value = member.email; deleteEmail.value = ''; return; }
  saving.value = true; problem.value = ''; notice.value = '';
  try {
    await newsroomApi.revokeMember(member.email, member.revision);
    if (!alive) return;
    clear(); notice.value = t('Newsroom access revoked.', 'تم إلغاء الوصول إلى غرفة الأخبار.'); await load();
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) saving.value = false; }
}
async function deleteMember(member: NewsroomMember) {
  if (!allowed.value || saving.value || member.email.toLowerCase() === 'rayanfm90.2@gmail.com') return;
  if (deleteEmail.value !== member.email) { deleteEmail.value = member.email; revokeEmail.value = ''; return; }
  saving.value = true; problem.value = ''; notice.value = '';
  try {
    await newsroomApi.deleteMember(member.email, member.revision);
    if (!alive) return;
    clear(); notice.value = t('User deleted permanently.', 'تم حذف المستخدم نهائياً.'); await load();
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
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
          {{ t('User management', 'إدارة المستخدمين') }}
        </h1><p>{{ t('The platform owner assigns roles, publishing rights and category access.', 'يحدّد مالك المنصة الأدوار وصلاحيات النشر والوصول إلى الأقسام.') }}</p>
      </div>
      <button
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
      {{ t('Only the platform owner can manage Newsroom users.', 'مالك المنصة وحده يمكنه إدارة مستخدمي غرفة الأخبار.') }}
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
          class="newsroom-card"
          @submit.prevent="save"
        >
          <h2>{{ editing === undefined ? t('Assign a role', 'تعيين دور') : t('Update access', 'تعديل الصلاحيات') }}</h2>
          <fieldset :disabled="loading || saving">
            <label for="newsroom-member-email">{{ t('Google email', 'البريد الإلكتروني لحساب Google') }}</label><input
              id="newsroom-member-email"
              v-model="form.email"
              type="email"
              dir="ltr"
              required
              maxlength="254"
              autocomplete="email"
              :readonly="editing !== undefined"
            >
            <label for="newsroom-member-name">{{ t('Name (optional)', 'الاسم (اختياري)') }}</label><input
              id="newsroom-member-name"
              v-model="form.displayName"
              type="text"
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
            >
              <option
                v-for="role in roles"
                :key="role"
                :value="role"
              >
                {{ roleName(role) }}
              </option>
            </select>
            <p class="newsroom-help">
              {{ t('The platform has one owner. Assign Admin, Manager or Editor access here; only the platform owner controls roles and owner approvals.', 'للمنصة مالك واحد. عيّن هنا دور مسؤول أو مدير أو محرّر؛ وحده مالك المنصة يتحكم بالأدوار وموافقات المالك.') }}
            </p>
            <label class="newsroom-check"><input
              v-model="form.active"
              type="checkbox"
            >{{ t('Access enabled', 'تفعيل الوصول') }}</label>
            <label
              v-if="form.role === 'admin'"
              class="newsroom-check"
            ><input
              v-model="form.canPublish"
              type="checkbox"
            >{{ t('Allow direct publishing when owner approval is not required', 'السماح بالنشر المباشر عند عدم اشتراط موافقة المالك') }}</label>
            <section
              v-if="form.role === 'admin'"
              class="newsroom-direct-permissions"
              aria-labelledby="newsroom-direct-permissions-title"
            >
              <h3 id="newsroom-direct-permissions-title">
                {{ t('Publish without owner approval', 'النشر دون موافقة المالك') }}
              </h3>
              <p class="newsroom-help">
                {{ t('Choose these permissions explicitly. Admins can always send Breaking News banners to the owner for review.', 'امنح هذه الصلاحيات بشكل صريح. يمكن للمسؤولين دائماً إرسال أشرطة الأخبار العاجلة إلى المالك للمراجعة.') }}
              </p>
              <label class="newsroom-check"><input
                id="newsroom-publish-announcements"
                v-model="form.canPublishAnnouncements"
                type="checkbox"
              >{{ t('Publish Breaking News banners without owner approval', 'نشر أشرطة الأخبار العاجلة دون موافقة المالك') }}</label>
              <label class="newsroom-check"><input
                id="newsroom-publish-breaking"
                v-model="form.canPublishBreakingNews"
                type="checkbox"
                :disabled="!form.canPublish"
              >{{ t('Publish Breaking News articles without owner approval', 'نشر مقالات الأخبار العاجلة دون موافقة المالك') }}</label>
              <p
                v-if="!form.canPublish"
                class="newsroom-help"
              >
                {{ t('Enable direct article publishing above to grant Breaking News article publishing.', 'فعّل صلاحية نشر الأخبار مباشرة أعلاه لمنح صلاحية نشر مقالات الأخبار العاجلة.') }}
              </p>
            </section>
            <template v-if="roles.includes(form.role)">
              <label class="newsroom-check"><input
                v-model="allCategories"
                type="checkbox"
              >{{ t('All categories', 'جميع الأقسام') }}</label>
              <fieldset
                v-if="!allCategories"
                class="newsroom-category-options"
              >
                <legend>{{ t('Allowed categories', 'الأقسام المسموح بها') }}</legend><label
                  v-for="category in categories.filter(value => value.active)"
                  :key="category.id"
                  class="newsroom-check"
                ><input
                  v-model="form.categoryIds"
                  type="checkbox"
                  :value="category.id"
                >{{ locale === 'ar' ? category.nameAr : category.nameEn }}</label>
              </fieldset>
            </template>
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
          <h2>{{ t('Newsroom team', 'فريق غرفة الأخبار') }}</h2><p class="newsroom-help">
            {{ t('Active staff sign in with their saved Google email. Roles and category access apply automatically. Revoking access blocks the Newsroom immediately. Delete permanently removes a user assignment.', 'يسجّل الموظفون المفعّلون الدخول بحساب Google المرتبط بالبريد المحفوظ. تُطبَّق الأدوار وصلاحيات الأقسام تلقائياً، ويُمنع الوصول إلى غرفة الأخبار فور إلغاء الصلاحية. يحذف خيار الحذف تعيين المستخدم نهائياً.') }}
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
                >{{ member.email }}</small><span>{{ member.email.toLowerCase() === 'rayanfm90.2@gmail.com' ? t('Platform owner', 'مالك المنصة') : roleName(member.role) }} · {{ member.active ? t('Active', 'مفعّل') : t('Revoked', 'ملغى') }}</span><small>{{ member.categoryIds === null ? t('All categories', 'جميع الأقسام') : member.categoryIds.map(id => { const category = categories.find(value => value.id === id); return category ? locale === 'ar' ? category.nameAr : category.nameEn : id; }).join('، ') }}</small>
              </div><div
                v-if="member.email.toLowerCase() !== 'rayanfm90.2@gmail.com'"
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
                  v-if="member.active"
                  class="button button-secondary"
                  type="button"
                  :disabled="saving || loading"
                  @click="revoke(member)"
                >
                  {{ revokeEmail === member.email ? t('Confirm revoke', 'تأكيد الإلغاء') : t('Revoke', 'إلغاء الوصول') }}
                </button><button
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
            {{ t('No assigned users yet.', 'لم تتم إضافة مستخدمين بعد.') }}
          </p>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.newsroom-direct-permissions{margin:18px 0;padding:16px;border:2px solid #eaa05d;border-radius:12px;background:#fff8ed}.newsroom-direct-permissions h3{margin:0;color:#8a420c}.newsroom-direct-permissions .newsroom-help{color:#71583f}
</style>
