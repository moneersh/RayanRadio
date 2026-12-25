<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { AdminSession } from './types';
import { newsroomApi, newsroomFailure, newsroomOwner, newsroomPermission, translate, type NewsroomCategory, type NewsroomLocale, type NewsroomSettingsStatus } from './newsroom';
const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const owner = computed(() => newsroomOwner(props.session));
const canManage = computed(() => newsroomPermission(props.session, 'newsroom.categories.manage'));
const categories = ref<NewsroomCategory[]>([]);
const category = reactive({ id: '', nameAr: '', nameEn: '', ownerApproval: false, active: true });
const categoryRevision = ref<number | undefined>();
const pendingDelete = ref<Pick<NewsroomCategory, 'id' | 'revision' | 'nameAr' | 'nameEn'> | null>(null);
const loading = ref(false);
const operation = ref('');
const problem = ref('');
const notice = ref('');
const emailReady = ref<boolean | null>(null);
const notifications = ref<NewsroomSettingsStatus['notifications']>();
let alive = true;
let controller: AbortController | undefined;
async function load() {
  if (loading.value) return;
  loading.value = true; problem.value = ''; pendingDelete.value = null; controller?.abort(); controller = new AbortController();
  try {
    const [saved, groups] = await Promise.all([owner.value || newsroomPermission(props.session, 'newsroom.settings.read') ? newsroomApi.settings(controller.signal) : Promise.resolve(null), newsroomPermission(props.session, 'newsroom.categories.read') ? newsroomApi.categories(controller.signal) : Promise.resolve({ categories: [] })]);
    if (!alive) return;
    emailReady.value = owner.value && saved ? saved.emailReady === true : null;
    notifications.value = owner.value ? saved?.notifications : undefined;
    categories.value = groups.categories;
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) loading.value = false; }
}
function clearCategory() { Object.assign(category, { id: '', nameAr: '', nameEn: '', ownerApproval: false, active: true }); categoryRevision.value = undefined; }
function editCategory(value: NewsroomCategory) {
  if (!canManage.value || operation.value || loading.value) return;
  Object.assign(category, value); categoryRevision.value = value.revision; pendingDelete.value = null;
}
function requestCategoryDeletion(value: NewsroomCategory) {
  if (!canManage.value || operation.value || loading.value || value.id === 'general') return;
  pendingDelete.value = { id: value.id, revision: value.revision, nameAr: value.nameAr, nameEn: value.nameEn };
  problem.value = ''; notice.value = '';
}
async function deleteCategory() {
  if (!canManage.value || operation.value || loading.value || !pendingDelete.value || pendingDelete.value.id === 'general') return;
  const target = pendingDelete.value;
  if (!categories.value.some(value => value.id === target.id && value.revision === target.revision)) {
    pendingDelete.value = null;
    problem.value = t('This record changed. Reload the saved version before trying again.', 'تغيّر هذا السجل. أعد تحميل النسخة المحفوظة قبل المحاولة مجدداً.');
    return;
  }
  operation.value = 'delete-category'; problem.value = ''; notice.value = '';
  try {
    const result = await newsroomApi.deleteCategory(target.id, target.revision);
    if (result?.deleted !== true || result.id !== target.id) throw new Error('Category deletion was not confirmed.');
    if (!alive) return;
    pendingDelete.value = null;
    categories.value = categories.value.filter(value => value.id !== target.id);
    if (categoryRevision.value !== undefined && category.id === target.id) clearCategory();
    await load();
    notice.value = t('Category deleted permanently.', 'تم حذف القسم نهائياً.');
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
async function saveCategory() {
  if (!canManage.value || operation.value || loading.value) return;
  operation.value = 'category'; problem.value = ''; notice.value = ''; pendingDelete.value = null;
  try {
    await newsroomApi.saveCategory({ id: category.id.trim(), nameAr: category.nameAr.trim(), nameEn: category.nameEn.trim(), ownerApproval: category.ownerApproval, active: category.active,
      ...(categoryRevision.value === undefined ? {} : { revision: categoryRevision.value }) });
    if (alive) { clearCategory(); await load(); notice.value = t('Category and approval policy saved.', 'تم حفظ القسم وسياسة الموافقة.'); }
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
    aria-labelledby="newsroom-settings-title"
  >
    <header class="newsroom-page-heading">
      <div>
        <p class="newsroom-eyebrow">
          {{ t('Rayan FM · Newsroom', 'الريّان · غرفة الأخبار') }}
        </p><h1 id="newsroom-settings-title">
          {{ t('Newsroom settings', 'إعدادات غرفة الأخبار') }}
        </h1><p>{{ t('Category approval policies and notification status.', 'سياسات الموافقة لكل قسم وحالة الإشعارات.') }}</p>
      </div><button
        type="button"
        class="button button-secondary"
        :disabled="loading || Boolean(operation)"
        @click="load"
      >
        {{ t('Reload', 'إعادة التحميل') }}
      </button>
    </header>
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
      {{ t('Loading settings…', 'جارٍ تحميل الإعدادات…') }}
    </p>
    <p
      v-if="!canManage"
      class="newsroom-help"
    >
      {{ t('Your access is limited to viewing settings. Authorized category managers manage these policies.', 'صلاحياتك تتيح عرض الإعدادات فقط. يدير مسؤولو الأقسام المخوّلون هذه السياسات.') }}
    </p>
    <aside
      v-if="owner && emailReady !== null"
      class="newsroom-card"
      aria-labelledby="newsroom-mail-title"
    >
      <h2 id="newsroom-mail-title">
        {{ t('Email notifications', 'إشعارات البريد') }}
      </h2>
      <p>{{ emailReady ? t('The private mail service is connected. Notifications are queued for delivery.', 'خدمة البريد الخاصة متصلة. تُضاف الإشعارات إلى قائمة الإرسال.') : t('The mail service is not connected. Saved notifications remain queued until setup is complete.', 'خدمة البريد غير متصلة. تبقى الإشعارات المحفوظة في القائمة حتى اكتمال الإعداد.') }}</p>
      <p v-if="notifications">
        {{ t('Queued:', 'في الانتظار:') }} {{ notifications.pending + notifications.sending }} ·
        {{ t('Sent:', 'مرسلة:') }} {{ notifications.sent }} ·
        {{ t('Needs attention:', 'تحتاج متابعة:') }} {{ notifications.failed + notifications.ambiguous }}
      </p>
      <p
        v-if="notifications && notifications.failed + notifications.ambiguous > 0"
        class="newsroom-help"
      >
        {{ t('A platform owner should review delivery receipts before retrying an uncertain message.', 'على مالك المنصة مراجعة سجلات التسليم قبل إعادة إرسال أي رسالة غير مؤكدة.') }}
      </p>
    </aside>
    <div class="newsroom-settings-grid">
      <section class="newsroom-card">
        <h2>{{ t('Category policies', 'سياسات الأقسام') }}</h2><ul class="newsroom-member-list">
          <li
            v-for="item in categories"
            :key="item.id"
          >
            <div>
              <strong>{{ locale === 'ar' ? item.nameAr : item.nameEn }}</strong><span>{{ item.ownerApproval ? t('Owner approval required', 'موافقة المالك مطلوبة') : t('Authorized accounts can publish directly', 'يمكن للحسابات المخوّلة النشر مباشرة') }}</span><small v-if="!item.active">{{ t('Inactive category', 'قسم غير مفعّل') }}</small><small
                v-if="canManage && item.id === 'general'"
                id="newsroom-category-default-help"
              >{{ t('The default category cannot be deleted.', 'لا يمكن حذف القسم الافتراضي.') }}</small>
            </div><div
              v-if="canManage"
              class="newsroom-actions"
            >
              <button
                type="button"
                class="button button-secondary"
                :disabled="loading || Boolean(operation)"
                @click="editCategory(item)"
              >
                {{ t('Edit', 'تعديل') }}
              </button><button
                type="button"
                class="button button-secondary"
                :disabled="loading || Boolean(operation) || item.id === 'general'"
                :aria-describedby="item.id === 'general' ? 'newsroom-category-default-help' : undefined"
                @click="requestCategoryDeletion(item)"
              >
                {{ t('Delete', 'حذف') }}
              </button>
            </div>
          </li>
        </ul>
        <p
          v-if="canManage"
          class="newsroom-help"
        >
          {{ t('To delete a linked category, reassign its articles and staff access first, or make it inactive instead.', 'لحذف قسم مرتبط، أعد تعيين أخباره وصلاحيات موظفيه أولاً، أو اجعله غير مفعّل بدلاً من ذلك.') }}
        </p>
        <section
          v-if="canManage && pendingDelete"
          class="newsroom-category-delete"
          aria-labelledby="newsroom-category-delete-title"
        >
          <h3 id="newsroom-category-delete-title">
            {{ t('Delete category permanently?', 'حذف القسم نهائياً؟') }}
          </h3>
          <p>{{ t('Permanently delete', 'حذف نهائي للقسم') }} “{{ locale === 'ar' ? pendingDelete.nameAr : pendingDelete.nameEn }}” ({{ pendingDelete.id }})? {{ t('This cannot be undone.', 'لا يمكن التراجع عن هذا الإجراء.') }}</p>
          <div class="newsroom-actions">
            <button
              type="button"
              class="button button-primary"
              :disabled="loading || Boolean(operation)"
              @click="deleteCategory"
            >
              {{ t('Confirm delete', 'تأكيد الحذف') }}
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
        <form
          v-if="canManage"
          class="newsroom-category-form"
          @submit.prevent="saveCategory"
        >
          <h3>{{ categoryRevision === undefined ? t('Add a category', 'إضافة قسم') : t('Edit category policy', 'تعديل سياسة القسم') }}</h3><fieldset :disabled="loading || Boolean(operation)">
            <label for="newsroom-category-id">{{ t('Category ID', 'معرّف القسم') }}</label><input
              id="newsroom-category-id"
              v-model="category.id"
              required
              dir="ltr"
              maxlength="64"
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              :readonly="categoryRevision !== undefined"
              placeholder="breaking-news"
            >
            <label for="newsroom-category-ar">{{ t('Arabic name', 'الاسم بالعربية') }}</label><input
              id="newsroom-category-ar"
              v-model="category.nameAr"
              required
              dir="rtl"
              maxlength="100"
            >
            <label for="newsroom-category-en">{{ t('English name', 'الاسم بالإنجليزية') }}</label><input
              id="newsroom-category-en"
              v-model="category.nameEn"
              required
              dir="ltr"
              maxlength="100"
            >
            <label class="newsroom-check"><input
              v-model="category.ownerApproval"
              type="checkbox"
            >{{ t('Require owner approval before publishing', 'اشتراط موافقة المالك قبل النشر') }}</label><label class="newsroom-check"><input
              v-model="category.active"
              type="checkbox"
            >{{ t('Category active', 'تفعيل القسم') }}</label>
            <div class="newsroom-actions">
              <button
                type="submit"
                class="button button-primary"
              >
                {{ t('Save category', 'حفظ القسم') }}
              </button><button
                v-if="categoryRevision !== undefined"
                type="button"
                class="button button-secondary"
                @click="clearCategory"
              >
                {{ t('Cancel editing', 'إلغاء التعديل') }}
              </button>
            </div>
          </fieldset>
        </form>
      </section>
    </div>
  </section>
</template>

<style scoped>
.newsroom-settings-grid{margin-top:24px}
</style>
