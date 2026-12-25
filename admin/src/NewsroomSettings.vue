<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { AdminSession } from './types';
import { newsroomApi, newsroomFailure, newsroomOwner, translate, type NewsroomCategory, type NewsroomLocale, type NewsroomSettings, type NewsroomSettingsStatus } from './newsroom';
const props = withDefaults(defineProps<{ session?: AdminSession | null; locale?: NewsroomLocale }>(), { session: null, locale: 'en' });
const t = (en: string, ar: string) => translate(props.locale, en, ar);
const canManage = computed(() => newsroomOwner(props.session));
const categories = ref<NewsroomCategory[]>([]);
const form = reactive<NewsroomSettings>({ announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, revision: 0 });
const category = reactive({ id: '', nameAr: '', nameEn: '', ownerApproval: false, active: true });
const categoryRevision = ref<number | undefined>();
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
  loading.value = true; problem.value = ''; controller?.abort(); controller = new AbortController();
  try {
    const [saved, groups] = await Promise.all([newsroomApi.settings(controller.signal), newsroomApi.categories(controller.signal)]);
    if (!alive) return;
    emailReady.value = saved.emailReady === true;
    notifications.value = saved.notifications;
    Object.assign(form, { announcementAr: saved.announcementAr, announcementEn: saved.announcementEn, announcementEnabled: saved.announcementEnabled, liveNow: saved.liveNow, revision: saved.revision }); categories.value = groups.categories;
  } catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) loading.value = false; }
}
function clearCategory() { Object.assign(category, { id: '', nameAr: '', nameEn: '', ownerApproval: false, active: true }); categoryRevision.value = undefined; }
function editCategory(value: NewsroomCategory) { Object.assign(category, value); categoryRevision.value = value.revision; }
async function saveSettings() {
  if (!canManage.value || operation.value || loading.value) return;
  operation.value = 'settings'; problem.value = ''; notice.value = '';
  try { await newsroomApi.saveSettings({ ...form }); if (alive) { await load(); notice.value = t('Announcement settings saved.', 'تم حفظ إعدادات الإعلان.'); } }
  catch (error) { if (alive) problem.value = newsroomFailure(error, props.locale); }
  finally { if (alive) operation.value = ''; }
}
async function saveCategory() {
  if (!canManage.value || operation.value || loading.value) return;
  operation.value = 'category'; problem.value = ''; notice.value = '';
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
        </h1><p>{{ t('Announcements, live status and category approval policies.', 'الإعلانات وحالة البث المباشر وسياسات الموافقة لكل قسم.') }}</p>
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
      {{ t('Your access is limited to viewing settings. A Newsroom owner manages these policies.', 'صلاحياتك تتيح عرض الإعدادات فقط. يدير مالك غرفة الأخبار هذه السياسات.') }}
    </p>
    <aside
      v-if="canManage && emailReady !== null"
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
    <div class="newsroom-management-grid">
      <form
        class="newsroom-card"
        @submit.prevent="saveSettings"
      >
        <h2>{{ t('Public announcement', 'الإعلان العام') }}</h2><fieldset :disabled="!canManage || loading || Boolean(operation)">
          <label class="newsroom-check"><input
            v-model="form.announcementEnabled"
            type="checkbox"
          >{{ t('Show announcement banner', 'إظهار شريط الإعلان') }}</label>
          <label for="newsroom-announcement-ar">{{ t('Arabic announcement', 'الإعلان بالعربية') }}</label><textarea
            id="newsroom-announcement-ar"
            v-model="form.announcementAr"
            dir="rtl"
            maxlength="500"
            rows="3"
          />
          <label for="newsroom-announcement-en">{{ t('English announcement', 'الإعلان بالإنجليزية') }}</label><textarea
            id="newsroom-announcement-en"
            v-model="form.announcementEn"
            dir="ltr"
            maxlength="500"
            rows="3"
          />
          <label class="newsroom-check"><input
            v-model="form.liveNow"
            type="checkbox"
          >{{ t('Show “LIVE NOW” status', 'إظهار حالة «مباشر الآن»') }}</label>
          <p class="newsroom-help">
            {{ t('The public site uses the matching language. Keep both announcement versions up to date.', 'يعرض الموقع الإعلان باللغة المطابقة. احرص على تحديث النسختين العربية والإنجليزية.') }}
          </p><button
            v-if="canManage"
            class="button button-primary"
            type="submit"
          >
            {{ operation === 'settings' ? t('Saving…', 'جارٍ الحفظ…') : t('Save announcement', 'حفظ الإعلان') }}
          </button>
        </fieldset>
      </form>
      <section class="newsroom-card">
        <h2>{{ t('Category policies', 'سياسات الأقسام') }}</h2><ul class="newsroom-member-list">
          <li
            v-for="item in categories"
            :key="item.id"
          >
            <div><strong>{{ locale === 'ar' ? item.nameAr : item.nameEn }}</strong><span>{{ item.ownerApproval ? t('Owner approval required', 'موافقة المالك مطلوبة') : t('Authorized admins can publish directly', 'يمكن للمسؤولين المخوّلين النشر مباشرة') }}</span><small v-if="!item.active">{{ t('Inactive category', 'قسم غير مفعّل') }}</small></div><button
              v-if="canManage"
              type="button"
              class="button button-secondary"
              :disabled="loading || Boolean(operation)"
              @click="editCategory(item)"
            >
              {{ t('Edit', 'تعديل') }}
            </button>
          </li>
        </ul>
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
