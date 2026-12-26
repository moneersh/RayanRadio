/** Private staff-directory validation; no provider credentials or public profile fields. */
import { normalizeStaffSocialLink } from './staff-social-links.mjs';
export const STAFF_PROFILE_SOCIAL_PLATFORMS = Object.freeze(['facebook','instagram','youtube','tiktok','whatsapp','linkedin','x','telegram','snapchat','threads','github','website']);
export const STAFF_PROFILE_SOCIAL_LABELS = Object.freeze(Object.fromEntries([
  ['facebook','Facebook','فيسبوك'],['instagram','Instagram','إنستغرام'],['youtube','YouTube','يوتيوب'],['tiktok','TikTok','تيك توك'],
  ['whatsapp','WhatsApp','واتساب'],['linkedin','LinkedIn','لينكدإن'],['x','X (Twitter)','إكس (تويتر)'],['telegram','Telegram','تيليغرام'],
  ['snapchat','Snapchat','سناب شات'],['threads','Threads','ثريدز'],['github','GitHub','غيت هب'],['website','Personal website','الموقع الشخصي'],
].map(([key,en,ar])=>[key,Object.freeze({en,ar})])));
const hosts = {
  tiktok:['tiktok.com','www.tiktok.com','vm.tiktok.com','vt.tiktok.com'],whatsapp:['wa.me','api.whatsapp.com','whatsapp.com','www.whatsapp.com','chat.whatsapp.com'],
  x:['x.com','www.x.com','twitter.com','www.twitter.com','mobile.twitter.com'],telegram:['t.me','www.t.me','telegram.me','www.telegram.me'],
  snapchat:['snapchat.com','www.snapchat.com'],threads:['threads.net','www.threads.net','threads.com','www.threads.com'],
};
const object = value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const controls = /[\p{Cc}\p{Cf}]/u;
const emailPattern=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
function normalizePrivateFacebookShareLink(value) {
  // Mobile Facebook profile sharing uses this route; it is never a public profile button.
  const match=/^https:\/\/([^/?#]+)(\/[^?#]*)$/i.exec(value);
  if(!match||!/^\/share\/[A-Za-z0-9]+\/?$/.test(match[2]))return null;
  let url;try{url=new globalThis.URL(value);}catch{return null;}
  if(!['facebook.com','www.facebook.com','m.facebook.com'].includes(url.hostname)||match[1].toLowerCase()!==url.hostname)return null;
  return url.href;
}
export const emptyStaffProfileSocialLinks=()=>Object.fromEntries(STAFF_PROFILE_SOCIAL_PLATFORMS.map(key=>[key,'']));
export function normalizeStaffProfileSocialLinks(value={}) {
  if(!object(value)||Object.keys(value).some(key=>!STAFF_PROFILE_SOCIAL_PLATFORMS.includes(key)))return null;
  const result=emptyStaffProfileSocialLinks();
  for(const key of STAFF_PROFILE_SOCIAL_PLATFORMS){
    const raw=value[key]===undefined?'':value[key];if(typeof raw!=='string'||raw.length>2048||controls.test(raw))return null;
    const text=raw.trim();if(!text)continue;
    if(/\s|\\|[<>"`]/u.test(text)||/%(?:00|0a|0d)/i.test(text))return null;
    if(['facebook','instagram','youtube','linkedin','github'].includes(key)){
      const normalized=normalizeStaffSocialLink(key,text)||(key==='facebook'?normalizePrivateFacebookShareLink(text):null);if(!normalized)return null;result[key]=normalized;continue;
    }
    let url;try{url=new globalThis.URL(text);}catch{return null;}
    if(url.protocol!=='https:'||!url.hostname||url.username||url.password||url.href.length>2048)return null;
    if(key!=='website'){
      if(url.port||!hosts[key].includes(url.hostname)||!url.pathname.replaceAll('/',''))return null;
      const first=url.pathname.split('/').filter(Boolean)[0]?.toLowerCase();
      if(['login','logout','settings','share','intent','oauth','accounts'].includes(first))return null;
    }
    result[key]=url.href;
  }
  return result;
}
export function normalizeStaffProfile(value,{requirePhone=false}={}) {
  if(!object(value)||Object.keys(value).some(key=>!['email','firstName','lastName','phone','socialLinks'].includes(key)))return null;
  if(typeof value.email!=='string'||value.email.length>254||controls.test(value.email)||!emailPattern.test(value.email.trim()))return null;
  const name=key=>typeof value[key]==='string'&&value[key].length<=120&&!controls.test(value[key])&&Boolean(value[key].trim());
  if(!name('firstName')||!name('lastName'))return null;
  const phone=value.phone===undefined?'':value.phone;
  if(typeof phone!=='string'||phone.length>80||controls.test(phone)||phone.trim()&&!/^[+\d ()#.,xX-]+$/.test(phone.trim())||requirePhone&&!phone.trim())return null;
  const socialLinks=normalizeStaffProfileSocialLinks(value.socialLinks);if(!socialLinks)return null;
  return {email:value.email.trim().toLowerCase(),firstName:value.firstName.trim(),lastName:value.lastName.trim(),phone:phone.trim(),socialLinks};
}
