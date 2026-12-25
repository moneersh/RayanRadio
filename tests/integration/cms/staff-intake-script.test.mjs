import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../../automation/google-forms/staff-intake.gs', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../../../automation/google-forms/appsscript.json', import.meta.url), 'utf8'));
const ownEmail = 'rayanfm90.2@gmail.com';
const formId = '1R1niQSe7Ix0fistPN6seDAbhiPAdAt2D5zhah8hk8ZE';
const publicAudience = '123456789-project.apps.googleusercontent.com';
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(options = {}) {
  let instant = Date.parse('2026-12-25T18:00:00.000Z'), effectiveUser = options.effectiveUser || ownEmail;
  let fetchHandler, claimsOverride = {}, tokenOverride;
  const properties = new Map(), requests = [], logs = [], triggers = [], deleted = [], responses = new Map();
  const items = []; let nextTrigger = 1, held = false, busy = false, releases = 0;
  const token = () => tokenOverride !== undefined ? tokenOverride : [Buffer.from('{"alg":"RS256"}').toString('base64url'), Buffer.from(JSON.stringify({
    iss: 'https://accounts.google.com', aud: publicAudience, email: ownEmail, email_verified: true, sub: 'verified-owner-sub',
    iat: Math.floor(instant / 1000) - 1, exp: Math.floor(instant / 1000) + 3600, ...claimsOverride,
  })).toString('base64url'), 'fake-signature'].join('.');
  const props = { getProperty: key => properties.has(key) ? properties.get(key) : null,
    setProperty: (key, value) => { properties.set(key, String(value)); return props; },
    deleteProperty: key => { properties.delete(key); return props; }, getProperties: () => Object.fromEntries(properties) };
  const form = { id: options.formId || formId, edits: false, summary: false, collects: true,
    getId() { return this.id; }, collectsEmail() { return this.collects; }, canEditResponse() { return this.edits; }, isPublishingSummary() { return this.summary; },
    setAllowResponseEdits(value) { this.edits = value; return this; }, setPublishingSummary(value) { this.summary = value; return this; },
    getItems: () => items, getResponse: id => responses.get(id) || null,
    getResponses: since => [...responses.values()].filter(value => value.getTimestamp().getTime() >= since.getTime()),
  };
  const lock = { tryLock: () => { if (busy || held) return false; held = true; return true; },
    waitLock: () => { if (busy || held) throw Error('Untrusted lock diagnostics'); held = true; },
    releaseLock: () => { held = false; releases++; } };
  const makeTrigger = (handler, type, triggerForm = null, frequency = null) => ({ id: 'trigger-' + nextTrigger++, handler, type, triggerForm, frequency,
    getHandlerFunction() { return this.handler; }, getEventType() { return this.type; }, getTriggerSource() { return this.type === 'CLOCK' ? 'CLOCK' : 'FORMS'; },
    getTriggerSourceId() { return this.triggerForm; }, getUniqueId() { return this.id; } });
  const scriptApp = { EventType: { ON_FORM_SUBMIT: 'FORM_SUBMIT', CLOCK: 'CLOCK' }, TriggerSource: { FORMS: 'FORMS', CLOCK: 'CLOCK' },
    getIdentityToken: token, getProjectTriggers: () => [...triggers],
    deleteTrigger(value) { deleted.push(value); triggers.splice(triggers.indexOf(value), 1); },
    newTrigger(handler) {
      let type, triggerForm, frequency;
      const builder = { forForm(value) { triggerForm = value.getId(); return builder; }, onFormSubmit() { type = 'FORM_SUBMIT'; return builder; },
        timeBased() { type = 'CLOCK'; return builder; }, everyMinutes(value) { frequency = value; return builder; },
        create() { const trigger = makeTrigger(handler, type, triggerForm, frequency); triggers.push(trigger); return trigger; } };
      return builder;
    },
  };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [instant])); } static now() { return instant; } }
  const context = vm.createContext({ Date: Clock,
    Session: { getEffectiveUser: () => ({ getEmail: () => effectiveUser }) },
    FormApp: { getActiveForm: () => form, ItemType: { TEXT: 'TEXT', CHECKBOX: 'CHECKBOX' }, createTextValidation() {
      const value = {}; const builder = { requireTextLengthLessThanOrEqualTo(maximum) { value.maximum = maximum; return builder; },
        requireTextMatchesPattern(pattern) {
          // Model the native Forms/RE2 restriction which JavaScript's RegExp
          // does not enforce. Oversized counts must fail the installer test.
          for (const match of pattern.matchAll(/\{(\d+)(?:,(\d*))?\}/g)) {
            if (Number(match[1]) > 1000 || match[2] && Number(match[2]) > 1000) throw Error('Invalid RE2 repetition');
          }
          new RegExp(pattern); value.pattern = pattern; return builder;
        }, setHelpText(text) { value.help = text; return builder; }, build: () => value };
      return builder;
    } },
    ScriptApp: scriptApp, LockService: { getScriptLock: () => lock }, PropertiesService: { getScriptProperties: () => props },
    Utilities: { base64DecodeWebSafe: value => [...Buffer.from(value, 'base64url')], newBlob: bytes => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') }) },
    Logger: { log: value => { logs.push(value); } },
    UrlFetchApp: { fetch(url, input) {
      requests.push({ url, input: plain(input) });
      return fetchHandler ? fetchHandler(url, input) : { getResponseCode: () => 200,
        getContentText: () => JSON.stringify({ received: true, submissionId: JSON.parse(input.payload).submissionId, duplicate: false }) };
    } },
  });
  vm.runInContext(source, context, { filename: 'staff-intake.gs' });
  Object.keys(context.STAFF_INTAKE_FIELDS).forEach((key, index) => {
    const item = { id: index + 100, title: context.STAFF_INTAKE_FIELDS[key], type: key === 'consent' ? 'CHECKBOX' : 'TEXT', key,
      getId() { return this.id; }, getTitle() { return this.title; }, getType() { return this.type; }, asTextItem() { return this; }, asCheckboxItem() { return this; },
      setRequired(value) { this.required = value; return this; }, setValidation(value) { this.validation = value; return this; },
      setChoiceValues(value) { this.choices = [...value]; return this; }, showOtherOption(value) { this.other = value; return this; } };
    items.push(item);
  });
  const addResponse = ({ id = 'response-' + (responses.size + 1), email = 'verified@example.test', timestamp = new Date(instant), overrides = {}, extra = [] } = {}) => {
    const values = { firstName: 'PrivateFirst', lastName: 'PrivateLast', phone: '+963 123456789', consent: [context.STAFF_INTAKE_CONSENT],
      instagram: 'https://www.instagram.com/staff/', website: 'https://staff.example.test/', ...overrides };
    const answerList = items.map(item => ({ getItem: () => item, getResponse: () => values[item.key] === undefined ? '' : values[item.key] })).concat(extra);
    const response = { getId: () => id, getRespondentEmail: () => email, getTimestamp: () => new Date(timestamp), getItemResponses: () => answerList };
    responses.set(id, response); return response;
  };
  const state = id => {
    const value = properties.get(context.STAFF_INTAKE_STATE + id); return value ? JSON.parse(value) : null;
  };
  return { context, props, properties, requests, logs, triggers, deleted, form, items, responses, addResponse, state,
    install: () => context.installStaffIntake(), submit: response => context.onStaffFormSubmit({ source: form, response }),
    retry: () => context.retryStaffIntake(), advance: amount => { instant += amount; },
    setFetch: value => { fetchHandler = value; }, setEffectiveUser: value => { effectiveUser = value; },
    setClaims: value => { claimsOverride = value; }, setToken: value => { tokenOverride = value; }, setBusy: value => { busy = value; },
    released: () => releases, isHeld: () => held, makeTrigger };
}

test('bound script manifest grants exactly the five required scopes and no Gmail, Contacts, Drive or Sheets access', () => {
  assert.equal(manifest.runtimeVersion, 'V8');
  assert.equal(manifest.timeZone, 'Asia/Amman');
  assert.deepEqual(new Set(manifest.oauthScopes), new Set(['https://www.googleapis.com/auth/forms.currentonly','https://www.googleapis.com/auth/script.scriptapp',
    'https://www.googleapis.com/auth/script.external_request','openid','https://www.googleapis.com/auth/userinfo.email']));
  assert.equal(manifest.oauthScopes.length, 5);
});

test('native social validation stays within RE2 counting limits while preserving the exact 2048-character HTTPS bound', () => {
  const f = fixture(); f.install();
  for (const item of f.items.filter(item => f.context.STAFF_INTAKE_SOCIAL.includes(item.key))) {
    const pattern = item.validation.pattern, matches = value => { const result = new RegExp(pattern).exec(value); return result?.[0] === value; };
    assert.equal(matches('https://' + 'a'.repeat(2040)), true);
    assert.equal(matches('https://' + 'a'.repeat(2041)), false);
    assert.equal(matches('https://a'), true); assert.equal(matches('https://'), false);
    for (const invalid of ['http://example.test/','HTTPS://example.test/','https://a b','https://a\\b','https://a<b','https://a>b','https://a"b','https://a`b','https://a\nb']) assert.equal(matches(invalid), false);
    for (const count of pattern.matchAll(/\{(\d+)(?:,(\d*))?\}/g)) assert.ok(Number(count[1]) <= 1000 && (!count[2] || Number(count[2]) <= 1000));
  }
});

test('installation maps exact bilingual item IDs, configures privacy and leaves unrelated triggers intact', () => {
  const f = fixture(); f.form.edits = true; f.form.summary = true;
  const foreign = f.makeTrigger('anotherHandler', 'CLOCK'), wrongForm = f.makeTrigger('onStaffFormSubmit', 'FORM_SUBMIT', 'another-form');
  f.triggers.push(foreign, wrongForm);
  f.items[0].id = -100;
  f.install();
  assert.equal(f.form.edits, false); assert.equal(f.form.summary, false); assert.equal(f.form.collects, true);
  const config = JSON.parse(f.properties.get(f.context.STAFF_INTAKE_CONFIG));
  assert.equal(config.formId, formId); assert.equal(config.itemIds.firstName, '-100'); assert.equal(Object.keys(config.itemIds).length, 16);
  assert.deepEqual(f.triggers.filter(value => value.handler === 'retryStaffIntake').map(value => value.frequency), [10]);
  assert.equal(f.triggers.filter(value => value.handler === 'onStaffFormSubmit' && value.triggerForm === formId).length, 1);
  assert.ok(f.triggers.includes(foreign)); assert.ok(f.triggers.includes(wrongForm)); assert.equal(f.deleted.length, 0);
  const consent = f.items.find(item => item.key === 'consent'); assert.deepEqual(consent.choices, [f.context.STAFF_INTAKE_CONSENT]); assert.equal(consent.required, true); assert.equal(consent.other, false);
  assert.equal(f.requests.length, 0); assert.deepEqual(JSON.parse(f.logs[0]), { audience: publicAudience, formId, installed: true });
  const installedCount = f.triggers.length; f.install(); assert.equal(f.triggers.length, installedCount);
});

test('installation safely replaces only duplicate own triggers and never publishes or transmits existing responses', () => {
  const f = fixture(); const response = f.addResponse();
  f.triggers.push(f.makeTrigger('onStaffFormSubmit','FORM_SUBMIT',formId), f.makeTrigger('onStaffFormSubmit','FORM_SUBMIT',formId), f.makeTrigger('retryStaffIntake','CLOCK',null,1));
  f.install();
  assert.equal(f.deleted.length, 2);
  assert.equal(f.triggers.length, 2); assert.equal(f.triggers.find(value => value.handler === 'retryStaffIntake').frequency, 10);
  assert.equal(f.properties.get(f.context.STAFF_INTAKE_QUEUE + response.getId()), '1'); assert.equal(f.requests.length, 0);
  assert.equal(source.includes('.setPublished('), false); assert.equal(source.includes('.setAcceptingResponses('), false);
});

test('wrong installer identities, absent verified collection, wrong forms and duplicate titles fail before trigger installation', () => {
  for (const setup of [f => f.setEffectiveUser('other@example.test'), f => f.setClaims({ email: 'other@example.test' }),
    f => { f.form.id = 'another-form'; }, f => { f.form.collects = false; }, f => { f.items[1].title = f.items[0].title; }]) {
    const f = fixture(); setup(f);
    assert.throws(f.install, error => error.message === f.context.STAFF_INTAKE_ATTENTION);
    assert.equal(f.triggers.length, 0); assert.equal(f.requests.length, 0); assert.equal(f.logs.length, 0); assert.equal(f.isHeld(), false);
  }
});

test('submission uses native collected email and mapped fields, ignoring typed emails, roles and forged event profile content', () => {
  const f = fixture();
  const unknown = [{ getItem: () => ({ getId: () => 99998, getTitle: () => 'Email' }), getResponse: () => 'typed-attacker@example.test' },
    { getItem: () => ({ getId: () => 99999, getTitle: () => 'Role' }), getResponse: () => 'Owner' }];
  f.install(); const response = f.addResponse({ email: 'VERIFIED@Example.test', extra: unknown });
  f.submit({ getId: response.getId, getRespondentEmail: () => 'forged@example.test', firstName: 'forged' });
  assert.equal(f.requests.length, 1);
  const sent = JSON.parse(f.requests[0].input.payload);
  assert.deepEqual(Object.keys(sent).sort(), ['submissionId','formId','submittedAt','firstName','lastName','email','phone','socialLinks','consent'].sort());
  assert.equal(sent.email, 'verified@example.test'); assert.equal(sent.firstName, 'PrivateFirst'); assert.equal(sent.consent, true);
  assert.equal(Object.keys(sent.socialLinks).length, 12); assert.equal(sent.socialLinks.instagram, 'https://www.instagram.com/staff/');
  assert.equal(JSON.stringify(sent).includes('typed-attacker'), false); assert.equal(Object.hasOwn(sent, 'role'), false);
  assert.equal(f.state(response.getId()).status, 'sent'); assert.equal(f.isHeld(), false);
});

test('credentials go only to the fixed station endpoint with redirects disabled and valid received-ID acknowledgement', () => {
  const f = fixture(); f.install(); const response = f.addResponse(); f.submit(response);
  const request = f.requests[0];
  assert.equal(request.url, 'https://admin.rayanfm.net/api/integrations/staff-intake');
  assert.equal(request.input.method, 'post'); assert.equal(request.input.contentType, 'application/json');
  assert.equal(request.input.followRedirects, false); assert.equal(request.input.muteHttpExceptions, true);
  assert.equal(request.input.validateHttpsCertificates === false, false); assert.match(request.input.headers.Authorization, /^Bearer /);
  const stored = JSON.stringify(Object.fromEntries(f.properties));
  for (const value of ['PrivateFirst','PrivateLast','verified@example.test','+963','www.instagram.com',request.input.headers.Authorization]) assert.equal(stored.includes(value), false);
  assert.equal(f.logs.length, 1); assert.equal(f.logs[0].includes(request.input.headers.Authorization.slice(7)), false);
});

test('a busy handler durably queues another response without resetting a completed delivery', () => {
  const f = fixture(); f.install(); const first = f.addResponse(), second = f.addResponse();
  f.setFetch((_url, input) => {
    const id = JSON.parse(input.payload).submissionId;
    if (id === first.getId()) f.submit(second);
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ received: true, submissionId: id }) };
  });
  f.submit(first);
  assert.equal(f.requests.length, 1); assert.equal(f.properties.get(f.context.STAFF_INTAKE_QUEUE + second.getId()), '1');
  f.retry(); assert.equal(f.requests.length, 2); assert.equal(f.state(second.getId()).status, 'sent');
  f.submit(first); assert.equal(f.requests.length, 2); assert.equal(f.state(first.getId()).attempts, 1); assert.equal(f.isHeld(), false);
});

test('retries preserve the response ID, original submission timestamp and payload after backoff', () => {
  const f = fixture(); f.install(); const response = f.addResponse();
  f.setFetch(() => ({ getResponseCode: () => 503, getContentText: () => 'private response' }));
  f.submit(response); assert.equal(f.state(response.getId()).status, 'pending');
  f.retry(); assert.equal(f.requests.length, 1);
  f.advance(10 * 60000); f.retry(); assert.equal(f.requests.length, 2);
  assert.equal(f.requests[0].input.payload, f.requests[1].input.payload);
  assert.equal(JSON.parse(f.requests[1].input.payload).submittedAt, '2026-12-25T18:00:00.000Z');
  assert.equal(f.state(response.getId()).attempts, 2);
});

test('400/409 responses become terminal attention, expose no body and never retry automatically', () => {
  for (const status of [400,409]) {
    const f = fixture(); f.install(); const response = f.addResponse(); let bodyReads = 0;
    f.setFetch(() => ({ getResponseCode: () => status, getContentText: () => { bodyReads++; return 'private-server-body'; } }));
    assert.throws(() => f.submit(response), error => error.message === f.context.STAFF_INTAKE_ATTENTION);
    assert.equal(f.state(response.getId()).status, 'attention'); assert.equal(bodyReads, 0);
    f.advance(86400000); f.retry(); f.submit(response); assert.equal(f.requests.length, 1);
    assert.equal(f.logs.some(value => value.includes('private-server-body')), false); assert.equal(f.isHeld(), false);
  }
});

test('redirects, malformed successes and lost network responses retry at most eight times with stable IDs', () => {
  for (const outcome of [() => ({ getResponseCode: () => 302, getContentText: () => 'redirect' }),
    () => ({ getResponseCode: () => 200, getContentText: () => '{invalid' }),
    () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ received: true, submissionId: 'wrong-id' }) }),
    () => { throw Error('private-network-diagnostic'); }]) {
    const f = fixture(); f.install(); const response = f.addResponse(); f.setFetch(outcome);
    f.submit(response);
    for (let attempt = 2; attempt <= 8; attempt++) { f.advance(6 * 3600000); if (attempt === 8) assert.throws(f.retry, error => error.message === f.context.STAFF_INTAKE_ATTENTION); else f.retry(); }
    assert.equal(f.requests.length, 8); assert.equal(f.state(response.getId()).status, 'attention');
    f.advance(6 * 3600000); f.retry(); assert.equal(f.requests.length, 8); assert.equal(f.isHeld(), false);
  }
});

test('invalid consent, absent collected email and unsafe profile values never reach the station endpoint', () => {
  for (const options of [{ overrides: { consent: [] } }, { overrides: { consent: ['different consent'] } }, { email: '' },
    { overrides: { firstName: 'line\nbreak' } }, { overrides: { phone: 'abc' } },
    { overrides: { website: 'http://insecure.example.test/' } }, { overrides: { website: 'https://user:pass@example.test/' } }]) {
    const f = fixture(); f.install(); const response = f.addResponse(options);
    assert.throws(() => f.submit(response), error => error.message === f.context.STAFF_INTAKE_ATTENTION);
    assert.equal(f.requests.length, 0); assert.equal(f.state(response.getId()).status, 'attention'); assert.equal(f.isHeld(), false);
  }
});

test('changed form settings, item mappings and wrong SDK token owners fail closed', () => {
  for (const change of [f => { f.form.edits = true; }, f => { f.form.summary = true; }, f => { f.form.collects = false; },
    f => { f.items[0].title = 'A different question'; }, f => f.setClaims({ email: 'someone-else@example.test' }),
    f => f.setClaims({ email_verified: false }), f => f.setClaims({ aud: 'https://attacker.example.test/' }), f => f.setToken(null)]) {
    const f = fixture(); f.install(); const response = f.addResponse(); change(f);
    assert.throws(() => f.submit(response), error => error.message === f.context.STAFF_INTAKE_ATTENTION);
    assert.equal(f.requests.length, 0); assert.equal(f.isHeld(), false);
  }
});

test('manual backfill is seven-day and fifty-response bounded and preserves terminal states', () => {
  const f = fixture(); f.install();
  f.addResponse({ id: 'too-old', timestamp: new Date('2026-12-10T00:00:00Z') });
  for (let n = 0; n < 60; n++) f.addResponse({ id: 'recent-' + n, timestamp: new Date(Date.parse('2026-12-25T17:00:00Z') + n * 1000) });
  f.context.queueRecentStaffResponses();
  assert.equal([...f.properties.keys()].filter(key => key.startsWith(f.context.STAFF_INTAKE_QUEUE)).length, 50);
  assert.equal(f.properties.has(f.context.STAFF_INTAKE_QUEUE + 'too-old'), false);
  assert.equal(f.requests.length, 0);
  f.props.setProperty(f.context.STAFF_INTAKE_STATE + 'recent-59', JSON.stringify({ status: 'attention', attempts: 1, nextAttempt: 0, updatedAt: Date.now() }));
  f.props.deleteProperty(f.context.STAFF_INTAKE_QUEUE + 'recent-59'); f.context.queueRecentStaffResponses();
  assert.equal(f.properties.has(f.context.STAFF_INTAKE_QUEUE + 'recent-59'), false);
});
