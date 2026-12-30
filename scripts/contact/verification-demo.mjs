#!/usr/bin/env node
// Local reviewer demo only. No deployments, production data, or production refresh token.
import { cp, mkdir, mkdtemp, readFile, writeFile, symlink, realpath, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';

const root = fileURLToPath(new URL('../../', import.meta.url));
const station = 'rayanfm90.2@gmail.com';
const origin = 'http://127.0.0.1:4317';
const protectedAccounts = new Set(['rayanfm902', 'rayanfm902studio', 'rayanfmstudio', 'rayanfm902socialmedia', 'rayanfm902digitalmarketing', 'rayanfm902ai', 'rayanfm902control', 'rayanfm902editing', 'moneersh1990']);
function dedicated(email) {
  if (typeof email !== 'string' || !/^[a-z0-9.]{6,30}@gmail\.com$/.test(email) ||
      protectedAccounts.has(email.split('@')[0].replaceAll('.', ''))) throw Error('Use a separate, dedicated Gmail account, not a station or personal account or an alias.');
  return email;
}
const isolatedEnv = () => Object.fromEntries(['PATH','HOME','TMPDIR','LANG','LC_ALL','SYSTEMROOT'].flatMap(k => process.env[k] ? [[k, process.env[k]]] : []));
async function run(cwd, file, args, extra = {}) {
  const child = spawn(file, args, { cwd, env: { ...isolatedEnv(), ...extra }, stdio: 'inherit' });
  await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code, signal) => code === 0 || signal === 'SIGINT' ? resolve() : reject(Error('Staging command failed.')));
  });
}
async function edit(dir, name, fn) {
  const target = path.join(dir, name);
  const original = await readFile(target, 'utf8');
  const updated = fn(original);
  if (updated === original) throw Error('Staging source anchor changed: ' + name);
  await writeFile(target, updated);
}
function replaceExactly(source, old, replacement) {
  if (source.split(old).length !== 2) throw Error('Staging source anchor missing or duplicated.');
  return source.replace(old, replacement);
}
async function prepare(account) {
  account = dedicated(account);
  const stage = await mkdtemp(path.join(tmpdir(), 'rayan-oauth-demo-'));
  const source = path.join(stage, 'app');
  await mkdir(source, { mode: 0o700 });
  // Explicit allowlist: never copy .env, .contact-data, Git metadata, or credentials.
  for (const item of ['src','public','shared','config','server/contact','scripts/contact/authorize.mjs','scripts/contact/ops.mjs','contact-server.mjs','index.html','package.json','postcss.config.cjs','tailwind.config.js','tsconfig.json','env.d.ts']) {
    await cp(path.join(root, item), path.join(source, item), { recursive: true });
  }
  await symlink(path.join(root, 'node_modules'), path.join(source, 'node_modules'), 'dir');
  const alias = suffix => account.replace('@', '+' + suffix + '@');
  const emails = [account, alias('inquiry'), alias('staff'), alias('applicant')];
  await edit(source, 'server/contact/google.mjs', s => {
    s = replaceExactly(s, "export const CONTACT_SENDER = '" + station + "';", "export const CONTACT_SENDER = '" + account + "';");
    s = replaceExactly(s, "export const CONTACT_RECIPIENT = 'inquiries@rayanfm.net';", "export const CONTACT_RECIPIENT = '" + account + "';");
    return replaceExactly(s, '  async function send(message) {', '  async function send(message) {\n    if (!' + JSON.stringify(emails) + '.includes(message.to) || !' + JSON.stringify(emails) + '.includes(message.replyTo)) throw new GoogleApiError("demo_recipient_forbidden");');
  });
  await edit(source, 'scripts/contact/authorize.mjs', s => {
    s = replaceExactly(s, "export const GOOGLE_OWNER = '" + station + "';", "export const GOOGLE_OWNER = '" + account + "';");
    s = replaceExactly(s, "include_granted_scopes: 'true'", "include_granted_scopes: 'false'");
    return replaceExactly(s, "console.log('Add these values to the production secret store, restart the backend, then run the read-only Google check.');", "console.log('Staging credentials only. Never upload these to production.');");
  });
  await edit(source, 'server/contact/service.mjs', s => replaceExactly(s, '  input.email = input.email.toLowerCase();', '  input.email = input.email.toLowerCase();\n  if (!' + JSON.stringify([alias('inquiry')]) + '.includes(input.email)) throw new ContactError(400, "invalid_fields");'));
  await edit(source, 'index.html', s => replaceExactly(s, '<body>', '<body><div style="position:fixed;top:0;left:0;right:0;z-index:999999;background:#25397c;color:white;text-align:center;font: bold 14px sans-serif;padding:5px;pointer-events:none">OAUTH REVIEW STAGING · SYNTHETIC DATA · TEST ACCOUNT ONLY</div>'));
  await writeFile(path.join(stage, 'demo.json'), JSON.stringify({ account, inquiry: alias('inquiry'), staff: alias('staff'), applicant: alias('applicant') }), { mode: 0o600 });
  // Explicitly build same-origin contact endpoint; no production Vite env inherited.
  await run(source, process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'config/vite.config.ts'], { VITE_CONTACT_API_BASE_URL: '', VITE_ADSENSE_ENABLED: 'false' });
  console.log('Staging prepared:', stage);
  console.log('Inquiry email:', alias('inquiry'));
  console.log('Next: node scripts/contact/verification-demo.mjs authorize "' + stage + '"');
}
async function loadStage(arg) {
  const stage = await realpath(arg);
  const base = await realpath(tmpdir());
  if (path.dirname(stage) !== base || !path.basename(stage).startsWith('rayan-oauth-demo-') || (await stat(stage)).mode & 0o077) throw Error('Not a private demo directory.');
  const data = JSON.parse(await readFile(path.join(stage,'demo.json'),'utf8'));
  dedicated(data.account);
  for (const kind of ['inquiry','staff','applicant']) if (data[kind] !== data.account.replace('@','+'+kind+'@')) throw Error('Invalid demo metadata.');
  return { stage, source: path.join(stage,'app'), ...data };
}
async function credentials(d) {
  const env = dotenv.parse(await readFile(path.join(d.stage, 'demo-google.env')));
  if (env.GOOGLE_AUTHORIZED_EMAIL !== d.account || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) throw Error('Authorize the dedicated account first.');
  return env;
}
async function authorize(d) {
  // Read only client identity/secret from owner setup file (not its production token).
  const client = dotenv.parse(await readFile(path.join(root,'.contact-google.env')));
  if (existsSync(path.join(d.stage, 'demo-google.env'))) throw Error('Demo already has an authorization; use a clean stage for another recording.');
  const { authorizeGoogle } = await import(pathToFileURL(path.join(d.source,'scripts/contact/authorize.mjs')));
  await authorizeGoogle({ env: { GOOGLE_CLIENT_ID: client.GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: client.GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI: 'http://localhost:3002/oauth/google/callback' }, output: path.join(d.stage,'demo-google.env') });
}
async function serve(d) {
  const env = await credentials(d);
  const secretFile = path.join(d.stage,'challenge-secret');
  if (!existsSync(secretFile)) await writeFile(secretFile,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
  console.log('Open', origin+'/en/contact/');
  console.log('Only accepted inquiry email:', d.inquiry);
  await run(d.source,process.execPath,['contact-server.mjs'],{...env, CONTACT_API_HOST:'127.0.0.1',CONTACT_API_PORT:'4317',CONTACT_SERVE_STATIC:'true',CONTACT_ALLOWED_ORIGINS:origin,CONTACT_DATA_DIR:path.join(d.stage,'data'),CONTACT_CHALLENGE_SECRET:await readFile(secretFile,'utf8')});
}
async function staff(d) {
  const env = await credentials(d);
  const { createGoogleClient } = await import(pathToFileURL(path.join(d.source,'server/contact/google.mjs')));
  const google = createGoogleClient({env});
  const group = await google.ensureStaffGroup();
  const person = await google.resolveStaffContact({firstName:'OAuth Demo',lastName:'Staff',email:d.staff,phone:'',socialLinks:{}});
  await google.labelStaffContact(person.resourceName,group.resourceName);
  await google.resolveStaffContact({firstName:'OAuth Demo',lastName:'Staff Updated',email:d.staff,phone:'',socialLinks:{}},person.resourceName);
  console.log('Synthetic staff contact created or matched, updated, and labeled by the actual Google Contacts client.');
}
async function main() {
  const [command,arg,...extra] = process.argv.slice(2);
  if (!arg || (command === 'applicant' ? extra.length !== 1 : extra.length) || !['prepare','authorize','serve','status','staff','applicant','notifications'].includes(command)) {
    console.log('Usage: node scripts/contact/verification-demo.mjs prepare dedicated@gmail.com\n       node scripts/contact/verification-demo.mjs authorize|serve|status|staff|notifications /path/to/stage\n       node scripts/contact/verification-demo.mjs applicant /path/to/stage contactGroups/ID');
    return;
  }
  if(command==='prepare') return prepare(arg);
  const d=await loadStage(arg);
  if(command==='authorize') return authorize(d);
  if(command==='serve') return serve(d);
  if(command==='staff') return staff(d);
  if(command==='applicant') {
    const env = await credentials(d);
    const { createGoogleClient } = await import(pathToFileURL(path.join(d.source,'server/contact/google.mjs')));
    const google = createGoogleClient({env});
    const group = await google.validateApplicantGroup(extra[0]);
    const person = await google.resolveApplicantContact({first_name:'OAuth Demo',last_name:'Applicant',email:d.applicant,phone:''});
    await google.labelApplicantContact(person.resourceName,group.resourceName);
    console.log('Synthetic applicant contact matched or created and labeled by the actual Google Contacts client.');
    return;
  }
  if(command==='notifications') {
    const env = await credentials(d);
    const { createGoogleClient } = await import(pathToFileURL(path.join(d.source,'server/contact/google.mjs')));
    const google = createGoogleClient({env});
    for(const [to, subject] of [[d.applicant,'[OAuth review] Recruitment receipt'],[d.staff,'[OAuth review] Newsroom workflow notice']]) {
      await google.sendRecruitment({to,subject,text:'Synthetic OAuth verification example only. No actual application or publishing event.',notification_id:'demo-'+randomBytes(12).toString('hex'),created_at:new Date().toISOString()});
      console.log('Synthetic message sent:',subject);
    }
    return;
  }
  return run(d.source,process.execPath,['scripts/contact/ops.mjs','status'],{CONTACT_DATA_DIR:path.join(d.stage,'data')});
}
main().catch(error=>{ console.error(error.message); process.exitCode=1; });
