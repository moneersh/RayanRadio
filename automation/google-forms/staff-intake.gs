/**
 * Bound only to the station's private Staff Information Google Form.
 * The CMS owns staff review, Google Contacts and both confirmation emails.
 * No bearer token, name, email, phone or social URL is stored in Properties.
 */
var STAFF_INTAKE_FORM_ID = '1R1niQSe7Ix0fistPN6seDAbhiPAdAt2D5zhah8hk8ZE';
var STAFF_INTAKE_OWNER = 'rayanfm90.2@gmail.com';
var STAFF_INTAKE_ENDPOINT = 'https://admin.rayanfm.net/api/integrations/staff-intake';
var STAFF_INTAKE_CONFIG = 'rayan.staff.intake.config.v1';
var STAFF_INTAKE_QUEUE = 'rayan.staff.intake.queue.';
var STAFF_INTAKE_STATE = 'rayan.staff.intake.state.';
var STAFF_INTAKE_MAX_RECORDS = 500;
var STAFF_INTAKE_MAX_ATTEMPTS = 8;
var STAFF_INTAKE_MAX_BATCH = 5;
var STAFF_INTAKE_ATTENTION = 'Rayan FM staff intake needs owner attention. Review the private form and script configuration.';
var STAFF_INTAKE_CONSENT = 'I confirm my details are accurate and agree to Rayan FM storing them privately and syncing my staff profile to its Google Contacts. | أؤكد صحة معلوماتي وأوافق على حفظها بشكل خاص ومزامنتها مع جهات اتصال فريق الريان.';
var STAFF_INTAKE_FIELDS = {
  firstName: 'First name | الاسم الأول',
  lastName: 'Last name | اسم العائلة',
  phone: 'Phone number (include country code) | رقم الهاتف مع رمز الدولة',
  facebook: 'Facebook profile URL | رابط فيسبوك',
  instagram: 'Instagram profile URL | رابط إنستغرام',
  youtube: 'YouTube channel URL | رابط قناة يوتيوب',
  tiktok: 'TikTok profile URL | رابط تيك توك',
  whatsapp: 'WhatsApp contact or channel URL | رابط واتساب',
  linkedin: 'LinkedIn profile URL | رابط لينكدإن',
  x: 'X (Twitter) profile URL | رابط إكس',
  snapchat: 'Snapchat profile URL | رابط سناب شات',
  telegram: 'Telegram profile or channel URL | رابط تيليغرام',
  threads: 'Threads profile URL | رابط ثريدز',
  github: 'GitHub profile URL | رابط غيت هب',
  website: 'Personal website URL | رابط الموقع الشخصي',
  consent: 'Staff information consent | الموافقة على حفظ معلومات الفريق'
};
var STAFF_INTAKE_SOCIAL = ['facebook', 'instagram', 'youtube', 'tiktok', 'whatsapp', 'linkedin', 'x', 'telegram', 'snapchat', 'threads', 'github', 'website'];

function staffIntakeOwner_() {
  var email = Session.getEffectiveUser().getEmail();
  if (typeof email !== 'string' || email.toLowerCase() !== STAFF_INTAKE_OWNER) throw new Error(STAFF_INTAKE_ATTENTION);
}

function staffIntakeForm_() {
  staffIntakeOwner_();
  var form = FormApp.getActiveForm();
  if (!form || form.getId() !== STAFF_INTAKE_FORM_ID || form.collectsEmail() !== true
    || form.canEditResponse() !== false || form.isPublishingSummary() !== false) throw new Error(STAFF_INTAKE_ATTENTION);
  return form;
}

function staffIntakeIdentity_() {
  var token = ScriptApp.getIdentityToken();
  if (typeof token !== 'string' || token.length > 16000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Error(STAFF_INTAKE_ATTENTION);
  var claims;
  try { claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(token.split('.')[1])).getDataAsString('UTF-8')); }
  catch (_error) { throw new Error(STAFF_INTAKE_ATTENTION); }
  var seconds = Math.floor(Date.now() / 1000);
  if (!claims || claims.email !== STAFF_INTAKE_OWNER || claims.email_verified !== true
    || ['https://accounts.google.com', 'accounts.google.com'].indexOf(claims.iss) < 0
    || typeof claims.aud !== 'string' || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(claims.aud)
    || typeof claims.sub !== 'string' || !claims.sub || claims.azp != null && claims.azp !== claims.aud
    || !Number.isSafeInteger(claims.iat) || claims.iat > seconds + 30 || claims.iat < seconds - 3900
    || !Number.isSafeInteger(claims.exp) || claims.exp <= seconds) throw new Error(STAFF_INTAKE_ATTENTION);
  // ScriptApp supplies this identity token. The Worker verifies Google's
  // signature, the installed audience, exact owner and form before ingestion.
  return { token: token, audience: claims.aud };
}

function staffIntakeItems_(form, saved) {
  var items = form.getItems(), ids = {}, used = {};
  Object.keys(STAFF_INTAKE_FIELDS).forEach(function (key) {
    var matches = items.filter(function (item) { return item.getTitle() === STAFF_INTAKE_FIELDS[key]; });
    if (matches.length !== 1) throw new Error(STAFF_INTAKE_ATTENTION);
    var item = matches[0], id = String(item.getId());
    if (!/^-?\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || used[id] || item.getType() !== (key === 'consent' ? FormApp.ItemType.CHECKBOX : FormApp.ItemType.TEXT)
      || saved && saved[key] !== id) throw new Error(STAFF_INTAKE_ATTENTION);
    ids[key] = id; used[id] = true;
  });
  return ids;
}

function staffIntakeConfig_(form, properties) {
  var value;
  try { value = JSON.parse(properties.getProperty(STAFF_INTAKE_CONFIG) || 'null'); } catch (_error) { value = null; }
  if (!value || value.version !== 1 || value.formId !== STAFF_INTAKE_FORM_ID || !value.itemIds
    || Object.keys(value.itemIds).length !== Object.keys(STAFF_INTAKE_FIELDS).length) throw new Error(STAFF_INTAKE_ATTENTION);
  staffIntakeItems_(form, value.itemIds);
  return value;
}

/** Run manually once as the station Owner, after reviewing the five scopes. */
function installStaffIntake() {
  var lock = LockService.getScriptLock(), held = false;
  try {
    staffIntakeOwner_();
    var identity = staffIntakeIdentity_(), form = FormApp.getActiveForm();
    if (!form || form.getId() !== STAFF_INTAKE_FORM_ID || form.collectsEmail() !== true) throw new Error(STAFF_INTAKE_ATTENTION);
    lock.waitLock(30000); held = true;
    form.setAllowResponseEdits(false); form.setPublishingSummary(false);
    var ids = staffIntakeItems_(form), properties = PropertiesService.getScriptProperties();
    var old;
    try { old = JSON.parse(properties.getProperty(STAFF_INTAKE_CONFIG) || 'null'); } catch (_error) { old = null; }
    var items = form.getItems();
    Object.keys(ids).forEach(function (key) {
      var item = items.filter(function (candidate) { return String(candidate.getId()) === ids[key]; })[0];
      if (key === 'consent') {
        item.asCheckboxItem().setChoiceValues([STAFF_INTAKE_CONSENT]).showOtherOption(false).setRequired(true);
      } else {
        var text = item.asTextItem(); text.setRequired(['firstName', 'lastName', 'phone'].indexOf(key) >= 0);
        var builder = FormApp.createTextValidation();
        if (key === 'firstName' || key === 'lastName') builder.requireTextLengthLessThanOrEqualTo(120).setHelpText('Use up to 120 characters. | استخدم 120 حرفاً كحد أقصى.');
        else if (key === 'phone') builder.requireTextMatchesPattern('^\\+?[0-9 ()#.,xX-]{1,80}$').setHelpText('Include the country code and use up to 80 characters. | أضف رمز الدولة واستخدم 80 حرفاً كحد أقصى.');
        else builder.requireTextMatchesPattern('^https://[^\\s<>"`\\\\]{1,1000}[^\\s<>"`\\\\]{0,1000}[^\\s<>"`\\\\]{0,40}$').setHelpText('Use a full HTTPS profile link, up to 2048 characters, or leave blank. | أدخل رابط HTTPS كاملاً أو اتركه فارغاً.');
        text.setValidation(builder.build());
      }
    });
    var submit = null, retry = null;
    ScriptApp.getProjectTriggers().forEach(function (trigger) {
      var handler = trigger.getHandlerFunction();
      if (handler === 'onStaffFormSubmit' && trigger.getEventType() === ScriptApp.EventType.ON_FORM_SUBMIT
        && trigger.getTriggerSource() === ScriptApp.TriggerSource.FORMS && trigger.getTriggerSourceId() === STAFF_INTAKE_FORM_ID) {
        if (!submit) submit = trigger; else ScriptApp.deleteTrigger(trigger);
      }
      if (handler === 'retryStaffIntake' && trigger.getEventType() === ScriptApp.EventType.CLOCK
        && trigger.getTriggerSource() === ScriptApp.TriggerSource.CLOCK) {
        if (!retry && old && old.retryMinutes === 10 && trigger.getUniqueId() === old.retryTriggerId) retry = trigger;
        else ScriptApp.deleteTrigger(trigger);
      }
    });
    if (!submit) submit = ScriptApp.newTrigger('onStaffFormSubmit').forForm(form).onFormSubmit().create();
    if (!retry) retry = ScriptApp.newTrigger('retryStaffIntake').timeBased().everyMinutes(10).create();
    properties.setProperty(STAFF_INTAKE_CONFIG, JSON.stringify({ version: 1, formId: STAFF_INTAKE_FORM_ID, itemIds: ids,
      submitTriggerId: submit.getUniqueId(), retryTriggerId: retry.getUniqueId(), retryMinutes: 10 }));
    staffIntakeBackfill_(form, properties);
    Logger.log(JSON.stringify({ audience: identity.audience, formId: STAFF_INTAKE_FORM_ID, installed: true }));
  } catch (_error) { throw new Error(STAFF_INTAKE_ATTENTION); }
  finally { if (held) lock.releaseLock(); }
}

function staffIntakeId_(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new Error(STAFF_INTAKE_ATTENTION);
  return value;
}

function staffIntakeState_(properties, id) {
  var raw = properties.getProperty(STAFF_INTAKE_STATE + id);
  if (raw === null) return { attempts: 0, nextAttempt: 0, updatedAt: Date.now(), status: 'pending' };
  var value;
  try { value = JSON.parse(raw); } catch (_error) { throw new Error(STAFF_INTAKE_ATTENTION); }
  if (!value || ['pending', 'sent', 'attention'].indexOf(value.status) < 0 || !Number.isSafeInteger(value.attempts)
    || value.attempts < 0 || value.attempts > STAFF_INTAKE_MAX_ATTEMPTS || !Number.isSafeInteger(value.nextAttempt)
    || !Number.isSafeInteger(value.updatedAt)) throw new Error(STAFF_INTAKE_ATTENTION);
  return value;
}

function staffIntakeEnqueue_(properties, id) {
  var all = properties.getProperties(), known = {}, total = 0;
  Object.keys(all).forEach(function (key) {
    var recordId = key.indexOf(STAFF_INTAKE_STATE) === 0 ? key.slice(STAFF_INTAKE_STATE.length)
      : key.indexOf(STAFF_INTAKE_QUEUE) === 0 ? key.slice(STAFF_INTAKE_QUEUE.length) : null;
    if (recordId && !known[recordId]) { known[recordId] = true; total++; }
  });
  if (!known[id] && total >= STAFF_INTAKE_MAX_RECORDS) throw new Error(STAFF_INTAKE_ATTENTION);
  // This marker never changes delivery state. If another execution holds the
  // lock, the retry trigger will find the response instead of losing it.
  properties.setProperty(STAFF_INTAKE_QUEUE + id, '1');
}

function staffIntakeText_(value, maximum, required) {
  if (typeof value !== 'string' || value.length > maximum || /[\p{Cc}\p{Cf}]/u.test(value) || required && !value.trim()) throw new Error(STAFF_INTAKE_ATTENTION);
  return value.trim();
}

function staffIntakeEnvelope_(form, response, config) {
  var id = staffIntakeId_(response.getId()), answers = {};
  response.getItemResponses().forEach(function (itemResponse) {
    var itemId = String(itemResponse.getItem().getId());
    if (Object.prototype.hasOwnProperty.call(answers, itemId)) throw new Error(STAFF_INTAKE_ATTENTION);
    answers[itemId] = itemResponse.getResponse();
  });
  var consent = answers[config.itemIds.consent];
  if (!Array.isArray(consent) || consent.length !== 1 || consent[0] !== STAFF_INTAKE_CONSENT) throw new Error(STAFF_INTAKE_ATTENTION);
  var email = response.getRespondentEmail();
  if (typeof email !== 'string' || /[\p{Cc}\p{Cf}]/u.test(email) || email.length > 254
    || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email.trim())) throw new Error(STAFF_INTAKE_ATTENTION);
  var timestamp = response.getTimestamp(), submittedAt;
  if (!timestamp || typeof timestamp.toISOString !== 'function') throw new Error(STAFF_INTAKE_ATTENTION);
  submittedAt = timestamp.toISOString();
  var socialLinks = {};
  STAFF_INTAKE_SOCIAL.forEach(function (platform) {
    var raw = answers[config.itemIds[platform]];
    var value = raw == null ? '' : staffIntakeText_(raw, 2048, false);
    if (value && (!/^https:\/\/[^\s\\<>"`]+$/i.test(value) || /%(?:00|0a|0d)/i.test(value)
      || value.slice(value.indexOf('//') + 2).split(/[/?#]/)[0].indexOf('@') >= 0)) throw new Error(STAFF_INTAKE_ATTENTION);
    socialLinks[platform] = value;
  });
  var phone = staffIntakeText_(answers[config.itemIds.phone], 80, true);
  if (!/^[+\d ()#.,xX-]+$/.test(phone)) throw new Error(STAFF_INTAKE_ATTENTION);
  return { submissionId: id, formId: form.getId(), submittedAt: submittedAt,
    firstName: staffIntakeText_(answers[config.itemIds.firstName], 120, true), lastName: staffIntakeText_(answers[config.itemIds.lastName], 120, true),
    email: email.trim().toLowerCase(), phone: phone, socialLinks: socialLinks, consent: true };
}

function staffIntakeDeliver_(form, config, properties, id) {
  var state = staffIntakeState_(properties, id), now = Date.now();
  if (state.status !== 'pending') { properties.deleteProperty(STAFF_INTAKE_QUEUE + id); return false; }
  if (state.nextAttempt > now) return false;
  if (state.attempts >= STAFF_INTAKE_MAX_ATTEMPTS) {
    state.status = 'attention'; state.updatedAt = now; properties.setProperty(STAFF_INTAKE_STATE + id, JSON.stringify(state));
    properties.deleteProperty(STAFF_INTAKE_QUEUE + id); return true;
  }
  state.attempts++; state.updatedAt = now;
  properties.setProperty(STAFF_INTAKE_STATE + id, JSON.stringify(state));
  var terminal = false, success = false, prepared = false;
  try {
    var response = form.getResponse(id);
    if (!response || response.getId() !== id) throw new Error(STAFF_INTAKE_ATTENTION);
    var payload = staffIntakeEnvelope_(form, response, config), identity = staffIntakeIdentity_();
    prepared = true;
    var received = UrlFetchApp.fetch(STAFF_INTAKE_ENDPOINT, { method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + identity.token }, payload: JSON.stringify(payload),
      followRedirects: false, muteHttpExceptions: true });
    var status = received.getResponseCode();
    if (status === 200) {
      var body = received.getContentText();
      if (typeof body === 'string' && body.length <= 1024) {
        try { var result = JSON.parse(body); success = !!result && !Array.isArray(result) && result.received === true && result.submissionId === id; }
        catch (_error) { /* A malformed success is retried with the same ID. */ }
      }
    }
    terminal = status === 400 || status === 409;
  } catch (_error) { terminal = !prepared; /* No exception, token, profile or provider body is logged. */ }
  if (success) state.status = 'sent';
  else if (terminal || state.attempts >= STAFF_INTAKE_MAX_ATTEMPTS) state.status = 'attention';
  else state.nextAttempt = now + Math.min(6 * 3600000, 10 * 60000 * Math.pow(2, state.attempts - 1));
  state.updatedAt = Date.now(); properties.setProperty(STAFF_INTAKE_STATE + id, JSON.stringify(state));
  if (state.status !== 'pending') properties.deleteProperty(STAFF_INTAKE_QUEUE + id);
  return state.status === 'attention';
}

function staffIntakePrune_(properties) {
  var all = properties.getProperties(), cutoff = Date.now() - 30 * 86400000;
  Object.keys(all).forEach(function (key) {
    if (key.indexOf(STAFF_INTAKE_STATE) !== 0) return;
    var value;
    try { value = JSON.parse(all[key]); } catch (_error) { return; }
    if (value && value.status === 'sent' && value.updatedAt < cutoff) properties.deleteProperty(key);
  });
}

/** Installed Forms trigger. The native collected email is the only email source. */
function onStaffFormSubmit(event) {
  var lock = LockService.getScriptLock(), held = false;
  try {
    var form = staffIntakeForm_(), properties = PropertiesService.getScriptProperties();
    if (!event || !event.source || event.source.getId() !== STAFF_INTAKE_FORM_ID || !event.response) throw new Error(STAFF_INTAKE_ATTENTION);
    var id = staffIntakeId_(event.response.getId());
    staffIntakeEnqueue_(properties, id);
    if (!lock.tryLock(1000)) return;
    held = true;
    var config = staffIntakeConfig_(form, properties);
    if (staffIntakeDeliver_(form, config, properties, id)) throw new Error(STAFF_INTAKE_ATTENTION);
  } catch (_error) { throw new Error(STAFF_INTAKE_ATTENTION); }
  finally { if (held) lock.releaseLock(); }
}

/** Ten-minute retry trigger, with bounded backoff and a bounded execution batch. */
function retryStaffIntake() {
  var lock = LockService.getScriptLock(), held = false;
  try {
    var form = staffIntakeForm_(), properties = PropertiesService.getScriptProperties();
    if (!lock.tryLock(1000)) return;
    held = true;
    var config = staffIntakeConfig_(form, properties); staffIntakePrune_(properties);
    var all = properties.getProperties(), started = Date.now(), count = 0, attention = false;
    Object.keys(all).filter(function (key) { return key.indexOf(STAFF_INTAKE_QUEUE) === 0; }).sort().some(function (key) {
      if (count >= STAFF_INTAKE_MAX_BATCH || Date.now() - started > 240000) return true;
      var id = staffIntakeId_(key.slice(STAFF_INTAKE_QUEUE.length));
      if (staffIntakeState_(properties, id).nextAttempt > Date.now()) return false;
      count++; attention = staffIntakeDeliver_(form, config, properties, id) || attention; return false;
    });
    if (attention) throw new Error(STAFF_INTAKE_ATTENTION);
  } catch (_error) { throw new Error(STAFF_INTAKE_ATTENTION); }
  finally { if (held) lock.releaseLock(); }
}

function staffIntakeBackfill_(form, properties) {
  var responses = form.getResponses(new Date(Date.now() - 7 * 86400000));
  responses.sort(function (left, right) { return right.getTimestamp().getTime() - left.getTimestamp().getTime(); }).slice(0, 50).forEach(function (response) {
    var id = staffIntakeId_(response.getId());
    if (staffIntakeState_(properties, id).status === 'pending') staffIntakeEnqueue_(properties, id);
  });
}

/** Explicit Owner backfill for a missed trigger: at most 50 responses/7 days. */
function queueRecentStaffResponses() {
  try {
    var form = staffIntakeForm_(), properties = PropertiesService.getScriptProperties();
    staffIntakeConfig_(form, properties); staffIntakeBackfill_(form, properties);
  } catch (_error) { throw new Error(STAFF_INTAKE_ATTENTION); }
}
