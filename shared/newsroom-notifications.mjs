/** Events accepted by the private Newsroom mail service. Never an HTTP mail API. */
export const NEWSROOM_NOTIFICATION_EVENTS = Object.freeze([
  'role_assigned', 'role_updated', 'role_revoked', 'article_submitted', 'revisions_submitted',
  'revisions_requested', 'edit_approval_requested', 'edit_approved', 'article_edited',
  'owner_approval_requested', 'article_approved', 'article_scheduled', 'article_cancelled',
  'article_published', 'publication_failed',
  'article_restored', 'article_deleted', 'article_unpublished',
  'announcement_submitted', 'announcement_changes_requested', 'announcement_published',
  'announcement_unpublished', 'announcement_deleted',
]);

const labels = {
  en: {
    role_assigned: 'Welcome to the Rayan FM Newsroom', role_updated: 'Your Newsroom role has changed', role_revoked: 'Your Newsroom access has changed',
    article_submitted: 'An article is ready for review', revisions_submitted: 'Revisions are ready for review', revisions_requested: 'Changes requested for your article',
    edit_approval_requested: 'An administrator requests permission to edit', edit_approved: 'Editing permission approved', article_edited: 'An administrator edited your article',
    owner_approval_requested: 'An article needs owner approval', article_approved: 'Your article was approved', article_scheduled: 'Your article is queued for publication',
    article_cancelled: 'Article publication was cancelled', article_published: 'Your article is published', publication_failed: 'An article needs publication attention',
    article_restored: 'Your article was restored', article_deleted: 'Your article was archived', article_unpublished: 'Your article was withdrawn',
    announcement_submitted: 'A Breaking News banner needs owner approval', announcement_changes_requested: 'Changes requested for your Breaking News banner', announcement_published: 'A Breaking News banner is published',
    announcement_unpublished: 'A Breaking News banner was stopped', announcement_deleted: 'A Breaking News banner was deleted',
  },
  ar: {
    role_assigned: 'مرحباً بك في غرفة أخبار الريان', role_updated: 'تم تحديث دورك في غرفة الأخبار', role_revoked: 'تم تغيير صلاحية دخولك إلى غرفة الأخبار',
    article_submitted: 'خبر جديد جاهز للمراجعة', revisions_submitted: 'التعديلات جاهزة للمراجعة', revisions_requested: 'تعديلات مطلوبة على خبرك',
    edit_approval_requested: 'طلب موافقتك على تعديل الخبر', edit_approved: 'تمت الموافقة على التعديل', article_edited: 'قام المسؤول بتعديل خبرك',
    owner_approval_requested: 'خبر بانتظار موافقة المالك', article_approved: 'تمت الموافقة على خبرك', article_scheduled: 'خبرك في قائمة النشر',
    article_cancelled: 'تم إلغاء نشر الخبر', article_published: 'تم نشر خبرك', publication_failed: 'خبر يحتاج متابعة النشر',
    article_restored: 'تمت استعادة خبرك', article_deleted: 'تمت أرشفة خبرك', article_unpublished: 'تم سحب خبرك من النشر',
    announcement_submitted: 'شريط أخبار عاجلة بانتظار موافقة المالك', announcement_changes_requested: 'تعديلات مطلوبة على شريط الأخبار العاجلة', announcement_published: 'تم نشر شريط الأخبار العاجلة',
    announcement_unpublished: 'تم إيقاف شريط الأخبار العاجلة', announcement_deleted: 'تم حذف شريط الأخبار العاجلة',
  },
};
const clean = (value, max = 2000) => typeof value === 'string'
  ? [...value].filter(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127 || ['\n', '\r', '\t'].includes(char)).join('').slice(0, max) : '';

/** Build bounded plain-text mail exclusively from a saved outbox event. */
export function newsroomNotificationEmail(row) {
  if (!NEWSROOM_NOTIFICATION_EVENTS.includes(row.event)) throw new Error('newsroom_notification_invalid');
  const locale = row.locale === 'en' ? 'en' : 'ar';
  const title = labels[locale][row.event];
  const payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('newsroom_notification_invalid');
  const ar = locale === 'ar';
  const announcement = row.event.startsWith('announcement_');
  const lines = [title];
  if (payload.title) lines.push(`${announcement ? ar ? 'الأخبار العاجلة' : 'Breaking News' : ar ? 'الخبر' : 'Article'}: ${clean(payload.title, 720)}`);
  if (announcement) {
    if (payload.announcementAr) lines.push(`${ar ? 'الأخبار العاجلة بالعربية' : 'Arabic Breaking News'}: ${clean(payload.announcementAr, 500)}`);
    if (payload.announcementEn) lines.push(`${ar ? 'الأخبار العاجلة بالإنجليزية' : 'English Breaking News'}: ${clean(payload.announcementEn, 500)}`);
    if (typeof payload.announcementEnabled === 'boolean') lines.push(`${ar ? 'شريط الأخبار العاجلة' : 'Breaking News banner'}: ${payload.announcementEnabled ? ar ? 'مفعّل' : 'Enabled' : ar ? 'مخفي' : 'Hidden'}`);
    if (Number.isSafeInteger(payload.durationMinutes) && payload.durationMinutes >= 1 && payload.durationMinutes <= 525600) lines.push(`${ar ? 'مدة العرض بالدقائق من وقت النشر' : 'Display minutes from publication'}: ${payload.durationMinutes}`);
    if (row.event === 'announcement_published' && typeof payload.expiresAt === 'string' && Number.isFinite(Date.parse(payload.expiresAt)) && new Date(payload.expiresAt).toISOString() === payload.expiresAt) lines.push(`${ar ? 'ينتهي تلقائياً (UTC)' : 'Automatically ends (UTC)'}: ${payload.expiresAt}`);
    if (typeof payload.liveNow === 'boolean') lines.push(`${ar ? 'مباشر الآن' : 'LIVE NOW'}: ${payload.liveNow ? ar ? 'مفعّل' : 'Enabled' : ar ? 'متوقف' : 'Off'}`);
  }
  if (Number.isSafeInteger(payload.revision) && payload.revision > 0) lines.push(`${ar ? 'النسخة' : 'Revision'}: ${payload.revision}`);
  if (payload.role) lines.push(`${ar ? 'الدور' : 'Role'}: ${clean(payload.role, 30)}`);
  const categories = payload.categoryIds ?? payload.categories;
  if (Array.isArray(categories)) lines.push(`${ar ? 'الأقسام' : 'Categories'}: ${categories.map(value => clean(value, 80)).join(', ').slice(0, 1000)}`);
  if (payload.feedback) lines.push(`${ar ? 'الملاحظات' : 'Feedback'}:\n${clean(payload.feedback, 4000)}`);
  if (payload.changes) {
    const fields = {
      title: ['Title', 'العنوان'], slug: ['Article address', 'رابط الخبر'], summary: ['Summary', 'الملخص'], body: ['Article text', 'نص الخبر'],
      imageUrl: ['Image', 'الصورة'], author: ['Byline', 'اسم الكاتب'], facebookCaption: ['Facebook caption', 'نص فيسبوك'],
      instagramCaption: ['Instagram caption', 'نص إنستغرام'], channels: ['Publication channels', 'قنوات النشر'], removeAt: ['Removal date', 'موعد الإزالة'],
      categoryId: ['Category', 'القسم'], reviewerEmail: ['Assigned reviewer', 'المراجع المكلّف'], requireOwnerApproval: ['Owner approval', 'موافقة المالك'],
    };
    const fieldLabel = key => Object.hasOwn(fields, key) ? fields[key][ar ? 1 : 0] : key;
    const changes = Array.isArray(payload.changes) ? payload.changes.filter(value => typeof value === 'string').map(fieldLabel).join(', ')
      : typeof payload.changes === 'object' ? Object.keys(payload.changes).join(', ') : payload.changes;
    lines.push(`${ar ? 'ملخص التعديلات' : 'Changes'}: ${clean(changes, 2500)}`);
  }
  const actor = payload.actor ?? payload.assignedBy;
  if (actor) lines.push(`${ar ? 'بواسطة' : 'By'}: ${clean(actor, 254)}`);
  lines.push(ar ? 'سجّل الدخول باستخدام حساب Google المرتبط بهذا البريد لمراجعة التفاصيل.' : 'Sign in with the Google account for this email address to review the details.');
  lines.push(announcement ? 'https://admin.rayanfm.net/#/newsroom/announcements' : 'https://admin.rayanfm.net/#/publishing');
  return { notification_id: row.id, event: row.event, to: row.recipient, locale,
    subject: `Rayan FM | ${title}`, text: lines.join('\n\n').slice(0, 11500) };
}
