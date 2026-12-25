<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { DEFAULT_NEWSROOM_ROLES, NEWSROOM_ROLE_PROFILES, validRolePermissions } from '../../shared/newsroom-roles.mjs';
import type { AdminSession } from './types';
import { newsroomApi, newsroomFailure, platformOwner, translate, type NewsroomCapability, type NewsroomLocale, type NewsroomRoleProfile, type NewsroomRoleRecord } from './newsroom';
const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const allowed = computed(() => platformOwner(props.session));
const roles = ref<NewsroomRoleRecord[]>([]);
const capabilities = ref<NewsroomCapability[]>([]);
const loading = ref(false);
const operation = ref('');
const problem = ref('');
const notice = ref('');
const revision = ref<number>();
const pendingDelete = ref<NewsroomRoleRecord | null>(null);
const form = reactive({ id: '', nameAr: '', nameEn: '', profile: 'writer' as NewsroomRoleProfile, permissions: [...DEFAULT_NEWSROOM_ROLES[0].permissions], active: true });
const baseline = ref(JSON.stringify(form));
const dirty = computed(() => JSON.stringify(form) !== baseline.value);
const groups = computed(() => [
  { name: t('Articles', 'الأخبار'), prefix: 'newsroom.posts.' },
  { name: t('Announcements', 'الإعلانات'), prefix: 'newsroom.announcements.' },
  { name: t('Categories', 'الأقسام'), prefix: 'newsroom.categories.' },
  { name: t('Staff access', 'وصول الموظفين'), prefix: 'newsroom.members.' },
  { name: t('Workspace access', 'الوصول إلى مساحة العمل'), prefix: '' },
].map(group => ({ ...group, items: capabilities.value.filter(value => group.prefix ? value.id.startsWith(group.prefix) : !/newsroom\.(posts|announcements|categories|members)\./.test(value.id)) })));
const roleName = (role: NewsroomRoleRecord) => props.locale === 'ar' ? role.nameAr : role.nameEn;
const profileName = (profile: string) => ({ writer: t('Writer', 'كاتب'), publisher: t('Publisher', 'ناشر'), broadcaster: t('Broadcaster', 'مذيع'), manager: t('Manager', 'مدير') })[profile] || profile;
let alive = true;
let controller: AbortController | undefined;
function reset() {
  Object.assign(form, { id: '', nameAr: '', nameEn: '', profile: 'writer', permissions: [...DEFAULT_NEWSROOM_ROLES[0].permissions], active: true });
  revision.value = undefined; pendingDelete.value = null; baseline.value = JSON.stringify(form);
}
function applyPreset() {
  form.permissions = [...(DEFAULT_NEWSROOM_ROLES.find(value => value.profile === form.profile)?.permissions || [])];
}
async function load() {
  if (!allowed.value || loading.value || operation.value) return;
  loading.value = true; problem.value = ''; controller?.abort(); controller = new AbortController();
  try {
    const result = await newsroomApi.roles(controller.signal);
    if (!alive) return;
    roles.value = result.roles; capabilities.value = result.capabilities;
    if (dirty.value) notice.value = t('Roles refreshed. Your unsaved role changes are kept.', 'تم تحديث الأدوار مع الاحتفاظ بتعديلاتك غير المحفوظة.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) loading.value = false; }
}
function edit(role: NewsroomRoleRecord) {
  if (!allowed.value || role.id === 'owner' || role.deletedAt || operation.value || loading.value) return;
  if (dirty.value) { problem.value = t('Save or cancel your changes before opening another role.', 'احفظ تعديلاتك أو ألغها قبل فتح دور آخر.'); return; }
  Object.assign(form, { id: role.id, nameAr: role.nameAr, nameEn: role.nameEn, profile: role.profile, permissions: [...role.permissions], active: role.active });
  revision.value = role.revision; baseline.value = JSON.stringify(form); pendingDelete.value = null; problem.value = ''; notice.value = '';
}
async function save() {
  if (!allowed.value || loading.value || operation.value || form.id === 'owner') return;
  if (!validRolePermissions(form.permissions)) { problem.value = t('Include Newsroom access and the reading permissions required by the selected actions. Scheduling also requires a publishing permission.', 'أضف الوصول إلى غرفة الأخبار وصلاحيات القراءة اللازمة للإجراءات المحددة. تتطلب الجدولة أيضاً صلاحية نشر.'); return; }
  operation.value = 'save'; problem.value = ''; notice.value = '';
  try {
    await newsroomApi.saveRole({ ...form, id: form.id.trim(), nameAr: form.nameAr.trim(), nameEn: form.nameEn.trim(), permissions: [...form.permissions], ...(revision.value === undefined ? {} : { revision: revision.value }) });
    if (!alive) return;
    reset(); operation.value = ''; await load(); notice.value = t('Role and privileges saved. Assigned accounts use the updated access.', 'تم حفظ الدور والصلاحيات. تُطبّق الصلاحيات المحدّثة على الحسابات المعيّنة.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
async function remove() {
  const role = pendingDelete.value;
  if (!allowed.value || !role || role.id === 'owner' || operation.value || loading.value) return;
  operation.value = 'delete'; problem.value = ''; notice.value = '';
  try {
    const result = await newsroomApi.deleteRole(role.id, role.revision);
    if (result?.deleted !== true || result.id !== role.id) throw new Error('Unconfirmed role removal');
    if (!alive) return;
    if (form.id === role.id) reset();
    pendingDelete.value = null; operation.value = ''; await load(); notice.value = t('Role removed. Reassign its accounts to restore their access.', 'تمت إزالة الدور. أعد تعيين حساباته لاستعادة وصولها.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
onMounted(() => { void load(); });
onBeforeUnmount(() => { alive = false; controller?.abort(); });
</script>

<template>
  <section
    class="newsroom-panel"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="newsroom-roles-title"
  >
    <header class="newsroom-page-heading">
      <div>
        <p class="newsroom-eyebrow">
          {{ t('Rayan FM · Newsroom', 'الريّان · غرفة الأخبار') }}
        </p><h1 id="newsroom-roles-title">
          {{ t('Roles and privileges', 'الأدوار والصلاحيات') }}
        </h1><p>{{ t('Create roles and control the privileges used by their assigned accounts.', 'أنشئ الأدوار وحدّد الصلاحيات المستخدمة لحساباتها المعيّنة.') }}</p>
      </div>
      <button
        class="button button-secondary"
        :disabled="loading || Boolean(operation)"
        @click="load"
      >
        {{ t('Reload', 'إعادة التحميل') }}
      </button>
    </header>
    <p
      v-if="!allowed"
      role="alert"
    >
      {{ t('Only the platform owner can manage roles and privileges.', 'مالك المنصة وحده يمكنه إدارة الأدوار والصلاحيات.') }}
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
        {{ t('Loading roles…', 'جارٍ تحميل الأدوار…') }}
      </p>
      <aside class="newsroom-card newsroom-owner-lock">
        <h2>{{ t('Owner · Locked', 'المالك · محمي') }}</h2><p>{{ t('The platform has one permanent Owner. This account and its full authority cannot be assigned, changed or removed here.', 'للمنصة مالك دائم واحد. لا يمكن تعيين هذا الحساب أو تغيير صلاحياته الكاملة أو إزالته هنا.') }}</p>
      </aside>
      <div class="newsroom-management-grid">
        <form
          class="newsroom-card"
          @submit.prevent="save"
        >
          <h2>{{ revision === undefined ? t('Add a role', 'إضافة دور') : t('Edit role', 'تعديل الدور') }}</h2>
          <fieldset :disabled="loading || Boolean(operation)">
            <label for="newsroom-role-id">{{ t('Role ID', 'معرّف الدور') }}</label><input
              id="newsroom-role-id"
              v-model="form.id"
              required
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              maxlength="80"
              dir="ltr"
              :readonly="revision !== undefined"
            >
            <label for="newsroom-role-en">{{ t('English name', 'الاسم بالإنجليزية') }}</label><input
              id="newsroom-role-en"
              v-model="form.nameEn"
              required
              maxlength="100"
              dir="ltr"
            >
            <label for="newsroom-role-ar">{{ t('Arabic name', 'الاسم بالعربية') }}</label><input
              id="newsroom-role-ar"
              v-model="form.nameAr"
              required
              maxlength="100"
              dir="rtl"
            >
            <label for="newsroom-role-profile">{{ t('Role profile', 'نمط الدور') }}</label><select
              id="newsroom-role-profile"
              v-model="form.profile"
            >
              <option
                v-for="profile in NEWSROOM_ROLE_PROFILES"
                :key="profile"
                :value="profile"
              >
                {{ profileName(profile) }}
              </option>
            </select>
            <p class="newsroom-help">
              {{ t('The profile groups this role. The selected privileges determine access.', 'يحدّد النمط تصنيف الدور. الصلاحيات المحدّدة هي التي تتحكم بالوصول.') }}
            </p><button
              type="button"
              class="button button-secondary"
              @click="applyPreset"
            >
              {{ t('Apply profile privileges', 'تطبيق صلاحيات النمط') }}
            </button>
            <label class="newsroom-check"><input
              v-model="form.active"
              type="checkbox"
            >{{ t('Role active', 'تفعيل الدور') }}</label>
            <section
              v-for="group in groups"
              :key="group.name"
              class="newsroom-role-capabilities"
            >
              <h3>{{ group.name }}</h3><label
                v-for="capability in group.items"
                :key="capability.id"
                class="newsroom-check"
              ><input
                v-model="form.permissions"
                type="checkbox"
                :value="capability.id"
              >{{ locale === 'ar' ? capability.nameAr : capability.nameEn }}</label>
            </section>
            <p class="newsroom-help">
              {{ t('Article publishing, announcement publishing and direct Breaking News publishing also require the account’s explicit publishing grants.', 'يتطلب نشر الأخبار ونشر الإعلانات والنشر المباشر للأخبار العاجلة أيضاً منح الحساب صلاحيات النشر الصريحة.') }}
            </p>
            <div class="newsroom-actions">
              <button
                type="submit"
                class="button button-primary"
              >
                {{ t('Save role', 'حفظ الدور') }}
              </button><button
                type="button"
                class="button button-secondary"
                @click="reset"
              >
                {{ t('Cancel editing', 'إلغاء التعديل') }}
              </button>
            </div>
          </fieldset>
        </form>
        <section class="newsroom-card">
          <h2>{{ t('Role catalog', 'قائمة الأدوار') }}</h2><ul class="newsroom-member-list">
            <li
              v-for="role in roles.filter(value => !['owner', 'legacy-owner'].includes(value.id))"
              :key="role.id"
            >
              <div><strong>{{ roleName(role) }}</strong><small>{{ role.id }} · {{ profileName(role.profile) }}</small><span>{{ role.deletedAt ? t('Removed', 'تمت إزالته') : role.active ? t('Active', 'مفعّل') : t('Inactive', 'غير مفعّل') }} · {{ role.assignedCount || 0 }} {{ t('assigned accounts', 'حسابات معيّنة') }}</span></div><div
                v-if="!role.deletedAt"
                class="newsroom-actions"
              >
                <button
                  type="button"
                  class="button button-secondary"
                  :disabled="loading || Boolean(operation)"
                  @click="edit(role)"
                >
                  {{ t('Edit', 'تعديل') }}
                </button><button
                  type="button"
                  class="button button-secondary"
                  :disabled="loading || Boolean(operation)"
                  @click="pendingDelete = role"
                >
                  {{ t('Remove role', 'إزالة الدور') }}
                </button>
              </div>
            </li>
          </ul>
          <section
            v-if="pendingDelete"
            class="newsroom-role-delete"
          >
            <h3>{{ t('Remove role?', 'إزالة الدور؟') }}</h3><p><strong>{{ roleName(pendingDelete) }} ({{ pendingDelete.id }})</strong></p><p>{{ pendingDelete.assignedCount || 0 }} {{ t('assigned accounts will lose access until the Owner assigns them another role. No account is promoted automatically.', 'حسابات معيّنة ستفقد الوصول حتى يعيّن لها المالك دوراً آخر. لا تتم ترقية أي حساب تلقائياً.') }}</p><div class="newsroom-actions">
              <button
                type="button"
                class="button button-primary"
                :disabled="loading || Boolean(operation)"
                @click="remove"
              >
                {{ t('Confirm removal', 'تأكيد الإزالة') }}
              </button><button
                type="button"
                class="button button-secondary"
                :disabled="loading || Boolean(operation)"
                @click="pendingDelete = null"
              >
                {{ t('Cancel', 'إلغاء') }}
              </button>
            </div>
          </section>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.newsroom-owner-lock{margin-bottom:24px;border-inline-start:4px solid #25397c}.newsroom-role-capabilities{margin-block:20px;padding-block-start:12px;border-block-start:1px solid #dce3ef}.newsroom-role-delete{margin-block-start:20px;padding:18px;border:2px solid #eaa05d;border-radius:12px;background:#fff8ed}
</style>
