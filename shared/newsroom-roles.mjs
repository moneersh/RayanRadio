/** The selectable capability vocabulary is code-owned. Owner authority is never selectable. */
const labels = [
  ['newsroom.access','Newsroom access','الوصول إلى غرفة الأخبار'],
  ['newsroom.posts.read','Read own articles','قراءة الأخبار الخاصة'],
  ['newsroom.posts.create','Create articles','إنشاء الأخبار'],
  ['newsroom.posts.edit-own','Edit own articles','تحرير الأخبار الخاصة'],
  ['newsroom.posts.submit','Submit articles for review','إرسال الأخبار للمراجعة'],
  ['newsroom.posts.read-all','Read category articles','قراءة أخبار الأقسام'],
  ['newsroom.posts.review','Review and return articles','مراجعة الأخبار وإعادتها'],
  ['newsroom.posts.edit-direct','Edit other writers and notify them','تحرير أخبار الكتّاب وإشعارهم'],
  ['newsroom.posts.edit-request','Request author editing consent','طلب موافقة الكاتب على التحرير'],
  ['newsroom.posts.publish','Publish with required approvals','النشر بعد الموافقات المطلوبة'],
  ['newsroom.posts.publish-unrestricted','Publish only unrestricted articles','نشر الأخبار غير المقيّدة فقط'],
  ['newsroom.posts.schedule','Schedule publications','جدولة النشر'],
  ['newsroom.posts.stop','Stop publications (restricted categories also require general publishing)','إيقاف النشر (تتطلب الأقسام المقيّدة صلاحية النشر العامة أيضاً)'],
  ['newsroom.posts.delete','Delete stopped articles','حذف الأخبار المتوقفة'],
  ['newsroom.posts.restore','Restore deleted articles','استعادة الأخبار المحذوفة'],
  ['newsroom.posts.breaking-direct','Direct Breaking News publication','النشر المباشر للأخبار العاجلة'],
  ['newsroom.announcements.read','Read own announcements','قراءة الإعلانات الخاصة'],
  ['newsroom.announcements.create','Create general announcements','إنشاء الإعلانات العامة'],
  ['newsroom.announcements.publish','Publish own announcements','نشر الإعلانات الخاصة'],
  ['newsroom.announcements.live','Create own livestream announcements','إنشاء إعلانات البث المباشر الخاصة'],
  ['newsroom.announcements.manage','Manage other staff announcements','إدارة إعلانات الموظفين الآخرين'],
  ['newsroom.categories.read','Read assigned categories','قراءة الأقسام المعيّنة'],
  ['newsroom.categories.manage','Manage category policies','إدارة سياسات الأقسام'],
  ['newsroom.members.assign-writers','Assign Writer categories','تعيين أقسام الكتّاب'],
  ['newsroom.settings.read','Read newsroom settings','قراءة إعدادات غرفة الأخبار'],
  ['newsroom.reviewers.read','Read eligible reviewers','قراءة المراجعين المؤهلين'],
  ['newsroom.analytics.website.read','View website analytics','عرض تحليلات الموقع الإلكتروني'],
  ['newsroom.analytics.radio.read','View live radio analytics','عرض تحليلات البث الإذاعي المباشر'],
  ['newsroom.analytics.facebook.read','View Facebook analytics','عرض تحليلات فيسبوك'],
];
export const NEWSROOM_CAPABILITIES = Object.freeze(labels.map(([id,nameEn,nameAr]) => Object.freeze({id,nameEn,nameAr})));
export const NEWSROOM_CAPABILITY_IDS = Object.freeze(NEWSROOM_CAPABILITIES.map(value => value.id));
export const NEWSROOM_ROLE_PROFILES = Object.freeze(['writer','publisher','broadcaster','manager']);
export const RESERVED_NEWSROOM_ROLE_IDS = Object.freeze(['owner','admin','editor','legacy-owner']);
const known = new Set(NEWSROOM_CAPABILITY_IDS);
const writer = ['newsroom.access','newsroom.posts.read','newsroom.posts.create','newsroom.posts.edit-own','newsroom.posts.submit','newsroom.categories.read','newsroom.settings.read','newsroom.reviewers.read'];
const publisher = [...writer,'newsroom.posts.read-all','newsroom.posts.review','newsroom.posts.edit-direct','newsroom.posts.publish-unrestricted','newsroom.posts.schedule','newsroom.posts.stop','newsroom.posts.delete','newsroom.posts.restore'];
const manager = [...publisher.filter(value => value !== 'newsroom.posts.publish-unrestricted'),'newsroom.posts.publish','newsroom.posts.edit-request','newsroom.posts.breaking-direct','newsroom.announcements.read','newsroom.announcements.create','newsroom.announcements.publish','newsroom.announcements.live','newsroom.categories.manage','newsroom.members.assign-writers'];
export const DEFAULT_NEWSROOM_ROLES = Object.freeze([
  {id:'writer',nameEn:'Writer',nameAr:'كاتب',profile:'writer',permissions:writer},
  {id:'publisher',nameEn:'Publisher',nameAr:'ناشر',profile:'publisher',permissions:publisher},
  {id:'broadcaster',nameEn:'Broadcaster',nameAr:'مذيع',profile:'broadcaster',permissions:[...writer,'newsroom.announcements.read','newsroom.announcements.live','newsroom.analytics.website.read','newsroom.analytics.radio.read']},
  {id:'manager',nameEn:'Manager',nameAr:'مدير',profile:'manager',permissions:manager},
].map(value => Object.freeze({...value,permissions:Object.freeze(value.permissions)})));
export function rolePermissions(raw) {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(value) && value.length <= known.size && value.every(item => typeof item === 'string' && known.has(item)) && new Set(value).size === value.length ? [...value] : [];
  } catch { return []; }
}
export function validRolePermissions(value) {
  if (!Array.isArray(value) || rolePermissions(value).length !== value.length) return false;
  const has = key => value.includes(`newsroom.${key}`);
  if (value.length && !has('access')) return false;
  const dependencies = {
    'posts.read-all':['posts.read'], 'posts.review':['posts.read-all'], 'posts.edit-direct':['posts.read-all'],
    'posts.edit-request':['posts.read-all'], 'posts.breaking-direct':['posts.publish'],
    'announcements.create':['announcements.read'], 'announcements.publish':['announcements.create'],
    'announcements.live':['announcements.read'], 'announcements.manage':['announcements.read'],
    'categories.manage':['categories.read'], 'members.assign-writers':['categories.read'],
  };
  if (Object.entries(dependencies).some(([key, needs]) => has(key) && needs.some(need => !has(need)))) return false;
  return !has('posts.schedule') || has('posts.publish') || has('posts.publish-unrestricted');
}
export function defaultMemberGrants(profile) {
  return {canPublish:profile === 'publisher' || profile === 'manager',canPublishAnnouncements:profile === 'broadcaster' || profile === 'manager',canPublishBreakingNews:false};
}
export function effectiveNewsroomPermissions(role, {canPublish=false,canPublishAnnouncements=false,canPublishBreakingNews=false}={}) {
  const source = rolePermissions(role?.permissions ?? role?.permissions_json ?? []);
  return new Set(source.filter(key => {
    if (['newsroom.posts.publish','newsroom.posts.publish-unrestricted','newsroom.posts.schedule','newsroom.posts.stop'].includes(key)) return canPublish;
    if (key === 'newsroom.posts.breaking-direct') return canPublish && canPublishBreakingNews && source.includes('newsroom.posts.publish');
    if (key === 'newsroom.announcements.publish') return canPublishAnnouncements;
    return true;
  }));
}
export function isWriterOnlyRole(role) {
  const permissions = rolePermissions(role?.permissions ?? role?.permissions_json ?? []);
  return role?.profile === 'writer' && permissions.includes('newsroom.access') && permissions.every(key => writer.includes(key));
}
