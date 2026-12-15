#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const quoted = value => `'${String(value).replace(/'/g, "''")}'`;
const actor = 'seed:current-website';
export const SEED_PORTRAIT = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');

/** Historical program import, retained outside the public frontend bundle. */
export function programsSeedSql({ programs = JSON.parse(readFileSync(path.join(root, 'deployment/cms/seed/programs.json'), 'utf8')),
  page = JSON.parse(readFileSync(path.join(root, 'deployment/cms/seed/programs-page.json'), 'utf8')) } = {}) {
  const statements = [`INSERT OR IGNORE INTO cms_programs_page(id,content_json) VALUES(1,${quoted(JSON.stringify(page))});`];
  for (const [index, item] of programs.entries()) {
    const { id, slug, isActive, sortOrder = index, ...content } = item;
    statements.push(`INSERT OR IGNORE INTO cms_programs(id,slug,content_json,active,sort_order) VALUES(${quoted(id)},${quoted(slug)},${quoted(JSON.stringify(content))},${isActive ? 1 : 0},${sortOrder});`);
  }
  return statements.join('\n');
}

/** Idempotent import; existing CMS edits are never overwritten by a repeat run. */
export function staffSeedSql({ data = JSON.parse(readFileSync(path.join(root, 'deployment/cms/seed/staff.json'), 'utf8')), readImage = () => SEED_PORTRAIT } = {}) {
  const statements = [];
  for (const key of ['teamInfo', 'departments']) {
    statements.push(`INSERT OR IGNORE INTO cms_settings(key,value) VALUES(${quoted(key)},${quoted(JSON.stringify(data[key]))});`);
  }
  for (const [index, member] of data.members.entries()) {
    if (!/^images\/staff\/[\w.-]+\.webp$/.test(member.image)) throw new Error('Only current station portraits can be seeded.');
    const image = readImage(member.image);
    if (!image.length || image.length > 768 * 1024) throw new Error('Seed portrait exceeds the CMS photo limit.');
    const digest = createHash('sha256').update(image).digest('hex').slice(0, 16);
    const key = `seed-${member.id}-${digest}.webp`;
    const chunkSize = 24000;
    // D1 limits SQL statements to 100KB. Binary chunks stay below that limit.
    for (let offset = 0; offset < image.length; offset += chunkSize) {
      const chunk = image.subarray(offset, offset + chunkSize).toString('hex');
      statements.push(offset === 0
        ? `INSERT OR IGNORE INTO cms_media(key,content_type,bytes,created_at,created_by) VALUES(${quoted(key)},'image/webp',X'${chunk}',unixepoch()*1000,${quoted(actor)});`
        : `UPDATE cms_media SET bytes=CAST(bytes || X'${chunk}' AS BLOB) WHERE key=${quoted(key)} AND length(bytes)=${offset};`);
    }
    const extras = { speciality: member.speciality, experience: member.experience, ...(member.programs ? { programs: member.programs } : {}) };
    const values = [member.id, member.nameEn, member.nameAr, member.positionEn, member.positionAr, member.bio.en, member.bio.ar, `/media/${key}`, index, JSON.stringify(extras), actor];
    statements.push(`INSERT OR IGNORE INTO cms_staff(id,name_en,name_ar,position_en,position_ar,bio_en,bio_ar,image,sort_order,extras_json,updated_by) VALUES(${values.map(quoted).join(',')});`);
  }
  return statements.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['--local', '--remote'].includes(args[0])) throw new Error('Choose exactly one seed target: --local or --remote.');
  const directory = mkdtempSync(path.join(tmpdir(), 'rayan-cms-seed-'));
  try {
    const filename = path.join(directory, 'seed.sql');
    writeFileSync(filename, `${staffSeedSql()}\n${programsSeedSql()}`, { mode: 0o600 });
    const { stdout } = await promisify(execFile)(process.execPath, [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', 'CMS_DB', args[0], '--config', path.join(root, 'deployment/cms/wrangler.jsonc'), '--file', filename, '--yes'], {
      cwd: root, maxBuffer: 4 * 1024 * 1024, timeout: 300000,
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
    });
    console.log(stdout);
    console.log('Imported the existing staff profiles, portraits and radio programs. Existing CMS edits were preserved.');
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => { console.error('CMS seed failed. Verify the explicit database target and apply CMS migrations first.'); process.exitCode = 1; });
}
