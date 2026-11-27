import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { staffSeedSql } from '../../../scripts/cms/seed.mjs';

const migration = name => readFileSync(new URL(`../../../deployment/cms/migrations/${name}`, import.meta.url), 'utf8');
const arabicSourceMigration = migration('0008_staff_arabic_source.sql');
const setup = () => {
  const database = new DatabaseSync(':memory:');
  database.exec(migration('0001_cms.sql'));
  database.exec(migration('0002_optional_staff_details.sql'));
  database.exec(migration('0003_youtube_oauth.sql'));
  database.exec(migration('0004_chairman_message.sql'));
  database.exec(migration('0005_chairman_message_limits.sql'));
  database.exec(migration('0006_facebook_comments.sql'));
  database.exec(migration('0007_staff_social_links.sql'));
  database.exec(staffSeedSql());
  return database;
};

test('Arabic-source migration preserves every profile value, social link, portrait and history entry', () => {
  const database = setup();
  try {
    const socialLinks = JSON.stringify({ facebook: 'https://www.facebook.com/rayanfm90.2', youtube: 'https://youtube.com/@RayanFMRadio' });
    database.prepare('UPDATE cms_staff SET name_en=?,bio_ar=?,position_ar=?,social_links_json=?,extras_json=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=?')
      .run('Manager edited name', 'ع'.repeat(2400), 'ع'.repeat(640), socialLinks, '{"speciality":"Preserved","custom":"existing data"}', 1795708437772, 'manager@example.com', '1');
    database.prepare('UPDATE cms_staff SET active=0,revision=revision+1 WHERE id=?').run('2');
    database.prepare('INSERT INTO cms_rate_limits(actor,bucket,window_start,count) VALUES(?,?,?,?)').run('manager@example.com', 'minute', 60000, 7);
    const rows = table => database.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
    const before = Object.fromEntries(tables.map(table => [table, rows(table)]));

    database.exec('BEGIN');
    database.exec(arabicSourceMigration);
    database.exec('COMMIT');

    for (const table of tables) assert.deepEqual(rows(table), before[table], `${table} values must remain identical`);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name='cms_staff_english_source'").get().count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='index' AND name='cms_staff_public_order'").get().count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='trigger' AND name IN ('cms_staff_capacity','cms_staff_created','cms_staff_changed')").get().count, 3);
    assert.equal(database.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally { database.close(); }
});

test('expanded staff translation bounds retain Arabic and social-link constraints and optional biographies', () => {
  const database = setup();
  try {
    database.exec(arabicSourceMigration);
    const update = (field, value) => database.prepare(`UPDATE cms_staff SET ${field}=? WHERE id='1'`).run(value);
    update('position_en', 'T'.repeat(2560));
    update('bio_en', 'B'.repeat(9600));
    update('position_ar', 'ع'.repeat(640));
    update('bio_ar', 'ع'.repeat(2400));
    for (const [field, value] of [['position_en', 'T'.repeat(2561)], ['bio_en', 'B'.repeat(9601)], ['position_ar', 'ع'.repeat(641)], ['bio_ar', 'ع'.repeat(2401)], ['position_en', ''], ['social_links_json', '[]'], ['social_links_json', 'invalid']]) {
      assert.throws(() => update(field, value), /CHECK constraint/, `${field} must retain its bound`);
    }
    update('bio_en', '');
    update('bio_ar', '');
    const profile = database.prepare("SELECT bio_en,bio_ar FROM cms_staff WHERE id='1'").get();
    assert.deepEqual({ ...profile }, { bio_en: '', bio_ar: '' });
  } finally { database.close(); }
});

test('staff create, edit, archive and capacity protections still work after the migration', () => {
  const database = setup();
  try {
    database.exec(arabicSourceMigration);
    const add = database.prepare('INSERT INTO cms_staff(id,name_en,name_ar,position_en,position_ar,updated_by) VALUES(?,?,?,?,?,?)');
    const insert = id => add.run(id, 'New Presenter', 'مقدم جديد', 'Presenter', 'مقدم برامج', 'manager@example.com');
    insert('added');
    const audit = () => database.prepare("SELECT action,revision,actor FROM cms_audit WHERE staff_id='added' ORDER BY rowid").all();
    assert.deepEqual(audit().map(row => ({ ...row })), [{ action: 'create', revision: 1, actor: 'manager@example.com' }]);
    database.prepare("UPDATE cms_staff SET revision=revision+1,name_en='Edited Presenter' WHERE id='added'").run();
    database.prepare("UPDATE cms_staff SET revision=revision+1,active=0 WHERE id='added'").run();
    assert.deepEqual(audit().map(item => [item.action, item.revision]), [['create', 1], ['update', 2], ['archive', 3]]);
    for (let index = 5; index < 100; index += 1) insert(`capacity-${index}`);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM cms_staff WHERE active=1').get().count, 100);
    assert.throws(() => insert('over-capacity'), /cms:staff_capacity/);
  } finally { database.close(); }
});
