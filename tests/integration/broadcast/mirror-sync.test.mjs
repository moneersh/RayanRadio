import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, mkdir, rm, utimes, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runMirrorSync, createMirrorRemoteTools } from '../../../scripts/broadcast/mirror-sync.mjs';

const clock = Date.parse('2026-11-28T10:00:00Z');
const oldTime = clock - 600_000;
const md5 = data => createHash('md5').update(data).digest('hex');
const notFound = () => Object.assign(new Error('rclone_command_failed'), { failureClass: 'not_found' });
const audio = Buffer.from('Synthetic recording, parsed only by the mocked audio probe.');
const track = 'RayanFM_Synced/Jingles/station.mp3';

async function harness(options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'rayan-mirror-test-'));
  const config = { version: 1, serviceId: 332, sourceRemote: 'approved', approvedFolderId: 'approved_folder_1234567890', destinationRemote: 'ftp', destinationHost: 'ftp.test.invalid',
    destinationPort: 2121, destinationProtocol: 'ftps', mediaRoot: '', destinationDirectory: 'RayanFM_Synced', inventoryRootVerified: true,
    quotaBytes: 10_000_000_000, reserveBytes: 1_000_000_000, minimumAgeSeconds: 300, maximumFileBytes: 500_000_000, maximumRunBytes: 1_000_000_000, maximumFilesPerRun: 20,
    rcloneConfig: path.join(directory, 'rclone.conf'), rcloneBinary: '/usr/bin/rclone', ffprobeBinary: '/usr/bin/ffprobe', stateDirectory: path.join(directory, 'state'),
    libraryRemote: 'library', libraryFolderId: 'library_folder_1234567890', ...options.config };
  await writeFile(config.rcloneConfig, `[approved]\ntype = drive\nscope = drive.readonly\nroot_folder_id = ${config.approvedFolderId}\n[ftp]\ntype = ftp\nhost = ${config.destinationHost}\nport = 2121\nexplicit_tls = true\ntls = false\nno_check_certificate = false\n[library]\ntype = drive\nscope = drive\nroot_folder_id = ${config.libraryFolderId}\nclient_id = 123456-test.apps.googleusercontent.com\nclient_secret = PRIVATE_CLIENT_TEST_VALUE\ntoken = {"refresh_token":"PRIVATE_REFRESH_TEST_VALUE"}\n`, { mode: 0o600 });
  const maps = { drive: new Map(), ftp: new Map(), approved: new Map() };
  const dirs = { drive: new Map(), ftp: new Map(), approved: new Map() };
  let sequence = 0, failAfterActiveMutation = false, failNextHead = false, failNextCheckpoint = false, restoreDuringBackup = false, writes = 0, activeMutations = 0;
  const calls = [];
  const sideOf = remote => remote.startsWith('library:') ? 'drive' : remote.startsWith('ftp:') ? 'ftp' : remote.startsWith('approved:') ? 'approved' : null;
  const relative = remote => remote.slice(remote.indexOf(':') + 1);
  function addParents(side, relativePath) {
    const pieces = relativePath.split('/');
    for (let index = 1; index < pieces.length; index++) {
      const parent = pieces.slice(0, index).join('/');
      if (!dirs[side].has(parent)) dirs[side].set(parent, `${side}-dir-${++sequence}`);
    }
  }
  function add(side, relativePath, payload = audio, overrides = {}) {
    addParents(side, relativePath);
    const existing = maps[side].get(relativePath);
    const file = { data: Buffer.from(payload), modified: oldTime, id: existing?.id || `${side}-file-${++sequence}`, ...overrides };
    maps[side].set(relativePath, file); return file;
  }
  function move(side, from, to) {
    const file = maps[side].get(from); if (!file) throw notFound();
    addParents(side, to); maps[side].set(to, file); maps[side].delete(from);
  }
  function raw(side, relativePath, file) {
    return { Path: relativePath, IsDir: false, Size: file.sizeOverride ?? file.data.length, ModTime: new Date(file.modified).toISOString(),
      ...(side === 'ftp' ? {} : { ID: file.id, Hashes: { MD5: md5(file.data) } }) };
  }
  add('drive', track); add('ftp', track); add('approved', 'Jingles/station.mp3');
  dirs.drive.set('Empty', 'drive-empty'); dirs.ftp.set('Empty', 'ftp-empty');
  const run = async (binary, args) => {
    calls.push({ binary, args });
    if (args[0] === 'version') return 'rclone v1.73.1\nos/version: test';
    if (binary.endsWith('ffprobe')) return JSON.stringify({ format: { format_name: 'mp3', duration: '1' }, streams: [{ codec_type: 'audio', codec_name: 'mp3' }] });
    const command = args[0], side = sideOf(args[1] || ''), rel = side ? relative(args[1]) : null;
    if (command === 'about') return JSON.stringify({ free: options.driveFull ? 0 : 50_000_000_000 });
    if (command === 'cat') {
      const file = maps[side].get(rel); if (!file) throw notFound();
      return file.data.toString('utf8');
    }
    if (command === 'lsjson') {
      if (args.includes('--stat')) {
        if (dirs[side].has(rel)) return JSON.stringify({ Path: path.basename(rel), IsDir: true, Size: -1, ID: dirs[side].get(rel) });
        const file = maps[side].get(rel); if (!file) throw notFound();
        return JSON.stringify(raw(side, rel, file));
      }
      let files = [...maps[side]].map(([p, f]) => raw(side, p, f));
      let directories = [...dirs[side]].map(([p, id]) => ({ Path: p, IsDir: true, Size: -1, ID: id }));
      if (args.includes('--exclude')) { files = files.filter(f => !f.Path.startsWith('.rayan-sync')); directories = directories.filter(f => !f.Path.startsWith('.rayan-sync')); }
      return JSON.stringify([...directories, ...files]);
    }
    if (command === 'hashsum') {
      const ftpRoot = args[2]; assert.equal(ftpRoot, 'ftp:');
      const names = (await readFile(args[args.indexOf('--files-from-raw') + 1], 'utf8')).trim().split('\n');
      return names.map(p => { const f = maps.ftp.get(p); if (!f) throw notFound(); return md5(f.data) + '  ' + p; }).join('\n') + '\n';
    }
    if (command === 'copyto') {
      const sourceSide = sideOf(args[1]), targetSide = sideOf(args[2]);
      if (sourceSide && !targetSide) {
        const file = maps[sourceSide].get(relative(args[1])); if (!file) throw notFound();
        await writeFile(args[2], options.corruptStage ? Buffer.from('bad') : file.data); await utimes(args[2], file.modified / 1000, file.modified / 1000); return '';
      }
      const payload = sourceSide ? maps[sourceSide].get(relative(args[1])).data : await readFile(args[1]);
      const destination = relative(args[2]);
      if (args.includes('--ignore-existing') && maps[targetSide].has(destination)) return '';
      if (destination === '.rayan-sync/HEAD.json' && failNextHead) { failNextHead = false; throw new Error('Provider PRIVATE_REFRESH_TEST_VALUE failure'); }
      if (destination === '.rayan-sync/HEAD.json' && failNextCheckpoint && JSON.parse(payload.toString()).pending === null) { failNextCheckpoint = false; throw new Error('Provider checkpoint failure'); }
      add(targetSide, destination, payload, { modified: targetSide === 'ftp' ? Math.floor(oldTime / 1000) * 1000 : oldTime }); writes++;
      if (!destination.startsWith('.rayan-sync')) { activeMutations++; if (failAfterActiveMutation) { failAfterActiveMutation = false; failNextHead = true; } }
      if (restoreDuringBackup && destination.startsWith('.rayan-sync/recovery/') && destination.endsWith('.mp3')) { restoreDuringBackup = false; add('drive', track); }
      return '';
    }
    if (command === 'mkdir') { addParents(side, rel + '/placeholder'); return ''; }
    if (command === 'rmdir') {
      if ([...maps[side].keys(), ...dirs[side].keys()].some(p => p.startsWith(rel + '/'))) throw new Error('directory_not_empty');
      dirs[side].delete(rel); activeMutations++; return '';
    }
    if (command === 'deletefile') {
      if (!maps[side].has(rel)) throw notFound(); maps[side].delete(rel); activeMutations++; if (failAfterActiveMutation) { failAfterActiveMutation = false; failNextHead = true; } return '';
    }
    if (command === 'moveto') { const to = relative(args[2]); if (maps[side].has(to)) throw new Error('target_exists'); move(side, rel, to); activeMutations++; if (failAfterActiveMutation) { failAfterActiveMutation = false; failNextHead = true; } return ''; }
    throw new Error('Unexpected mocked mirror command');
  };
  return { config, maps, dirs, calls, add, move, run, writes: () => writes, mutations: () => activeMutations, armCommitFailure: () => { failAfterActiveMutation = true; },
    armCheckpointFailure: () => { failNextCheckpoint = true; },
    restoreAtBackup: () => { restoreDuringBackup = true; },
    initialize: () => runMirrorSync(config, { initialize: true, run, now: () => clock }),
    apply: overrides => runMirrorSync(config, { apply: true, run, now: () => clock, ...overrides }),
    close: () => rm(directory, { recursive: true, force: true }) };
}

test('explicit initialization verifies hashes, creates access markers and durable baseline without deleting active audio', async () => {
  const h = await harness();
  try {
    const result = await h.initialize();
    assert.equal(result.status, 'baseline-complete');
    assert.equal(result.checkpointRevision, 1);
    assert.ok(h.maps.drive.has('.rayan-sync/HEAD.json'));
    assert.ok(h.maps.drive.has('.rayan-sync-access'));
    assert.ok(h.maps.ftp.has('.rayan-sync-access'));
    assert.equal(h.calls.some(c => ['deletefile', 'moveto', 'rmdir'].includes(c.args[0])), false);
    const idle = await h.apply();
    assert.equal(idle.status, 'complete'); assert.equal(idle.copied.length, 0); assert.equal(idle.removed.length, 0);
    assert.equal(idle.usedBytes, audio.length + h.maps.ftp.get('.rayan-sync-access').data.length, 'Whole FTP quota includes hidden marker');
    await assert.rejects(h.initialize(), /mirror_already_initialized/);
  } finally { await h.close(); }
});

test('optional observer reports queued operations, verified work and durable journal progress without sharing mutable plan objects', async () => {
  const h = await harness();
  const events = [];
  try {
    await h.initialize();
    h.add('drive', 'Music/new.mp3');
    const result = await h.apply({ observe: async event => {
      events.push(structuredClone(event));
      if (event.operation) event.operation.path = 'PRIVATE_OBSERVER_REWRITE.mp3';
      if (event.plan?.operations) event.plan.operations.length = 0;
    } });
    assert.equal(result.status, 'complete');
    assert.equal(h.maps.ftp.has('Music/new.mp3'), true);
    assert.equal(h.maps.ftp.has('PRIVATE_OBSERVER_REWRITE.mp3'), false);
    const planned = events.findIndex(event => event.kind === 'plan' && event.plan.operations.some(operation => operation.path === 'Music/new.mp3'));
    const started = events.findIndex(event => event.kind === 'operation-start' && event.operation.path === 'Music/new.mp3');
    const verified = events.findIndex(event => event.kind === 'operation-verified' && event.operation.path === 'Music/new.mp3');
    assert.ok(planned >= 0 && started > planned && verified > started);
    assert.ok(events.slice(verified + 1).some(event => event.kind === 'journal-saved'));
    assert.equal(events.at(-1).kind, 'finished');
    assert.equal(events.at(-1).checkpointRevision, result.checkpointRevision);
    assert.equal(events.at(-1).status, 'complete');
  } finally { await h.close(); }
});

test('throwing and stalled observers cannot fail synchronization or alter its checked commands', async () => {
  const h = await harness();
  try {
    await h.initialize();
    h.add('drive', 'Music/first.mp3');
    assert.equal((await h.apply({ observe: () => { throw new Error('PRIVATE_MONITOR_FAILURE'); } })).status, 'complete');
    h.add('drive', 'Music/second.mp3');
    let stalled = false;
    const began = Date.now();
    assert.equal((await h.apply({ observe: () => { if (!stalled) { stalled = true; return new Promise(() => {}); } } })).status, 'complete');
    assert.ok(Date.now() - began < 1500, 'A never-settling observer has a bounded delay');
    assert.ok(h.maps.ftp.has('Music/first.mp3') && h.maps.ftp.has('Music/second.mp3'));
  } finally { await h.close(); }
});

test('dry-run observers never claim planned tasks were verified and failed copies emit failure before the terminal event', async () => {
  const h = await harness({ corruptStage: true });
  try {
    await h.initialize();
    h.add('drive', 'Music/new.mp3');
    const dry = [];
    await h.apply({ apply: false, observe: event => dry.push(event) });
    assert.ok(dry.some(event => event.kind === 'plan'));
    assert.equal(dry.some(event => event.kind === 'operation-verified'), false);
    const events = [];
    await assert.rejects(h.apply({ observe: event => events.push(event) }), /mirror_staged_source_changed/);
    const start = events.findIndex(event => event.kind === 'operation-start' && event.operation.path === 'Music/new.mp3');
    const failure = events.findIndex(event => event.kind === 'failure');
    assert.ok(start >= 0 && failure > start);
    assert.equal(events.some(event => event.kind === 'operation-verified' && event.operation.path === 'Music/new.mp3'), false);
    assert.equal(events.at(-1).status, 'failed');
  } finally { await h.close(); }
});

test('normal sync refuses missing, corrupt or mismatched checkpoints and access markers without active mutations', async () => {
  const h = await harness();
  try {
    await assert.rejects(h.apply(), /mirror_baseline_required/);
    await h.initialize(); const before = h.mutations();
    const pointer = h.maps.drive.get('.rayan-sync/HEAD.json');
    h.add('drive', '.rayan-sync/HEAD.json', Buffer.from('{invalid'));
    await assert.rejects(h.apply(), /mirror_invalid_json/);
    h.maps.drive.set('.rayan-sync/HEAD.json', pointer);
    h.maps.ftp.delete('.rayan-sync-access');
    await assert.rejects(h.apply(), /rclone_command_failed/);
    assert.equal(h.mutations(), before);
  } finally { await h.close(); }
});

test('Drive deletion removes its FTP counterpart after verified recovery, and Approved intake never resurrects it', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.maps.drive.delete(track);
    const result = await h.apply();
    assert.equal(result.removed.length, 1); assert.equal(result.removed[0].side, 'ftp');
    assert.equal(h.maps.ftp.has(track), false);
    assert.ok([...h.maps.drive].some(([p, f]) => p.startsWith('.rayan-sync/recovery/') && !p.endsWith('.json') && md5(f.data) === md5(audio)));
    assert.equal(result.recovered.length, 1);
    const again = await h.apply(); assert.equal(again.copied.length, 0); assert.equal(h.maps.ftp.has(track), false); assert.equal(h.maps.drive.has(track), false);
  } finally { await h.close(); }
});

test('FTP deletion is mirrored to Drive trash with verified recovery and no permanent purge', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.maps.ftp.delete(track);
    const result = await h.apply();
    assert.equal(result.removed[0].side, 'drive'); assert.equal(h.maps.drive.has(track), false);
    const deletion = h.calls.find(c => c.args[0] === 'deletefile' && c.args[1] === 'library:' + track);
    assert.ok(deletion.args.includes('--drive-use-trash=true'));
    assert.ok(h.calls.every(c => !['purge', 'delete', 'sync', 'bisync'].includes(c.args[0])));
  } finally { await h.close(); }
});

test('Drive rename and FTP move preserve counterpart contents and keep recovery copies', async () => {
  const h = await harness();
  try {
    await h.initialize(); const driveId = h.maps.drive.get(track).id;
    const renamed = 'RayanFM_Synced/Jingles/renamed.mp3'; h.move('drive', track, renamed);
    const first = await h.apply(); assert.equal(first.moved[0].side, 'ftp'); assert.equal(h.maps.ftp.has(track), false); assert.ok(h.maps.ftp.has(renamed));
    const moved = 'Relocated/renamed.mp3'; h.move('ftp', renamed, moved);
    const second = await h.apply(); assert.equal(second.moved[0].side, 'drive'); assert.equal(h.maps.drive.has(renamed), false);
    assert.equal(h.maps.drive.get(moved).id, driveId); assert.equal(md5(h.maps.drive.get(moved).data), md5(audio));
    assert.ok(second.recovered.length >= 1);
  } finally { await h.close(); }
});

test('new audio and same-path updates are validated and propagated with recoverable replacement', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.add('ftp', 'new.mp3', Buffer.from('New source recording'));
    const first = await h.apply(); assert.equal(first.copied[0].side, 'drive');
    const changed = Buffer.from('Edited source recording'); h.add('drive', 'new.mp3', changed);
    const second = await h.apply(); assert.equal(second.removed[0].side, 'ftp'); assert.equal(md5(h.maps.ftp.get('new.mp3').data), md5(changed));
    assert.ok(second.recovered.length >= 1);
  } finally { await h.close(); }
});

test('simultaneous edits and fixture-scope escapes fail without active changes', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.add('drive', track, Buffer.from('Drive edits')); h.add('ftp', track, Buffer.from('FTP edits'));
    const before = h.mutations(); const result = await h.apply(); assert.equal(result.status, 'conflicts'); assert.equal(h.mutations(), before);
    h.add('ftp', track, audio); h.add('drive', track, audio); await h.apply();
    h.add('drive', 'outside.mp3');
    await assert.rejects(h.apply({ allowedMutationPrefix: 'Connection_Tests/Only' }), /mirror_mutation_outside_allowed_prefix/);
    assert.equal(h.maps.ftp.has('outside.mp3'), false);
  } finally { await h.close(); }
});

test('empty-directory deletions are mirrored while non-audio contents block destructive directory cleanup', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.dirs.drive.delete('Empty');
    await h.apply(); assert.equal(h.dirs.ftp.has('Empty'), false);
    h.dirs.drive.set('Artwork', 'drive-art'); h.dirs.ftp.set('Artwork', 'ftp-art');
    h.add('drive', 'Artwork/cover.jpg', Buffer.from('image')); h.add('ftp', 'Artwork/cover.jpg', Buffer.from('image'));
    await h.apply(); h.dirs.drive.delete('Artwork'); h.maps.drive.delete('Artwork/cover.jpg');
    const result = await h.apply(); assert.equal(result.status, 'complete'); assert.equal(h.maps.ftp.has('Artwork/cover.jpg'), true); assert.equal(h.dirs.ftp.has('Artwork'), true);
  } finally { await h.close(); }
});

test('dry-run is read-only and new Approved IDs are ingested only once under the shared budget', async () => {
  const h = await harness({ config: { maximumFilesPerRun: 1 } });
  try {
    await h.initialize(); h.add('approved', 'Jingles/new.mp3', Buffer.from('New approved recording'));
    const before = h.writes(); const dry = await runMirrorSync(h.config, { run: h.run, now: () => clock });
    assert.equal(dry.status, 'dry-run-complete'); assert.equal(h.writes(), before);
    const first = await h.apply(); assert.equal(first.approvedIngested.length, 1); assert.equal(h.maps.ftp.has('RayanFM_Synced/Jingles/new.mp3'), false);
    const second = await h.apply(); assert.equal(second.approvedIngested.length, 0); assert.ok(h.maps.ftp.has('RayanFM_Synced/Jingles/new.mp3'));
    h.maps.drive.delete('RayanFM_Synced/Jingles/new.mp3'); await h.apply(); await h.apply(); assert.equal(h.maps.ftp.has('RayanFM_Synced/Jingles/new.mp3'), false);
  } finally { await h.close(); }
});

test('switching Approved intake to media root preserves the existing baseline and retirement ledger', async () => {
  const h = await harness();
  try {
    await h.initialize();
    const marker = h.maps.ftp.get('.rayan-sync-access').data.toString();
    h.config.destinationDirectory = '';
    const target = 'Music/General/new.mp3';
    h.add('approved', target, Buffer.from('New root approved recording'));
    const imported = await h.apply();
    assert.equal(imported.status, 'complete');
    assert.equal(imported.approvedIngested.length, 1);
    assert.ok(h.maps.drive.has(target));
    const mirrored = await h.apply();
    assert.equal(mirrored.status, 'complete');
    assert.ok(h.maps.ftp.has(target));
    assert.equal(h.maps.drive.has('RayanFM_Synced/' + target), false);
    assert.equal(h.maps.ftp.has('RayanFM_Synced/' + target), false);
    assert.equal(h.maps.ftp.get('.rayan-sync-access').data.toString(), marker, 'Intake prefix is not a new media account scope');
    assert.ok(h.maps.drive.has(track), 'The configuration switch does not move or delete existing media');
    h.maps.drive.delete(target);
    const retired = await h.apply();
    assert.equal(retired.removed.length, 1);
    assert.equal(h.maps.ftp.has(target), false);
    const idle = await h.apply();
    assert.equal(idle.approvedIngested.length, 0);
    assert.equal(h.maps.drive.has(target), false);
    assert.equal(h.maps.ftp.has(target), false);
    assert.ok([...h.maps.drive.keys()].some(p => p.startsWith('.rayan-sync/recovery/') && p.endsWith('.mp3')));
    await assert.rejects(h.initialize(), /mirror_already_initialized/);
  } finally { await h.close(); }
});

test('an interrupted post-delete journal commit resumes without repeating deletion or resurrecting Approved material', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.maps.drive.delete(track); h.armCommitFailure();
    await assert.rejects(h.apply(), /mirror_sync_failed/);
    assert.equal(h.maps.ftp.has(track), false);
    const pointer = JSON.parse(h.maps.drive.get('.rayan-sync/HEAD.json').data.toString());
    assert.ok(pointer.pending?.file, 'Checkpoint retains the durable pre-operation journal');
    assert.ok(h.maps.drive.has('.rayan-sync/' + pointer.pending.file));
    const journalEvents = [];
    const mutations = h.mutations();
    await h.apply({ apply: false, observe: event => journalEvents.push(event) });
    assert.equal(journalEvents.find(event => event.kind === 'plan').scanned, false);
    assert.equal(h.mutations(), mutations);
    const resumed = await h.apply(); assert.equal(resumed.status, 'complete'); assert.equal(resumed.resumingJournal, true);
    assert.equal(h.calls.filter(c => c.args[0] === 'deletefile' && c.args[1] === 'ftp:' + track).length, 1);
    assert.equal(h.maps.drive.has(track), false); assert.equal(h.maps.ftp.has(track), false);
    assert.ok([...h.maps.drive.keys()].some(p => p.startsWith('.rayan-sync/recovery/') && p.endsWith('.mp3')));
  } finally { await h.close(); }
});

test('a completed new-ID copy resumes its journal and commits convergence without recopying or restoring retired paths', async () => {
  const h = await harness({ config: { destinationDirectory: '' } });
  try {
    await h.initialize();
    const beforePointer = JSON.parse(h.maps.drive.get('.rayan-sync/HEAD.json').data.toString());
    const beforeManifest = JSON.parse(h.maps.drive.get('.rayan-sync/' + beforePointer.file).data.toString()).manifest;
    const target = 'Music/General/Copy of station.mp3', replacement = h.add('drive', target);
    assert.notEqual(replacement.id, beforeManifest.files[0].driveId);
    h.maps.drive.delete(track); h.maps.ftp.delete(track); h.armCheckpointFailure();
    await assert.rejects(h.apply(), /mirror_sync_failed/);
    const pendingPointer = JSON.parse(h.maps.drive.get('.rayan-sync/HEAD.json').data.toString());
    const journal = JSON.parse(h.maps.drive.get('.rayan-sync/' + pendingPointer.pending.file).data.toString());
    assert.equal(pendingPointer.revision, beforePointer.revision);
    assert.equal(journal.completed, journal.operations.length, 'Every operation is durably recorded before checkpoint publication fails');
    assert.equal(h.maps.ftp.has(target), true);
    const mutations = h.mutations();
    const resumed = await h.apply();
    assert.equal(resumed.status, 'complete');
    assert.equal(resumed.resumingJournal, true);
    assert.deepEqual(resumed.conflicts, []);
    assert.equal(h.mutations(), mutations, 'Resume must only finish the checkpoint, without repeating active operations');
    const pointer = JSON.parse(h.maps.drive.get('.rayan-sync/HEAD.json').data.toString());
    const manifest = JSON.parse(h.maps.drive.get('.rayan-sync/' + pointer.file).data.toString()).manifest;
    assert.equal(pointer.pending, null);
    assert.equal(pointer.revision, beforePointer.revision + 1);
    assert.deepEqual(manifest.files.map(item => [item.path, item.driveId]), [[target, replacement.id]]);
    assert.deepEqual(manifest.approved, beforeManifest.approved);
    assert.equal(h.maps.drive.has(track), false); assert.equal(h.maps.ftp.has(track), false);
    assert.equal(h.calls.filter(c => c.args[0] === 'copyto' && c.args[2] === 'ftp:' + target).length, 1);
    const idle = await h.apply();
    assert.equal(idle.status, 'complete');
    assert.deepEqual(idle.plan.operations, []);
    assert.deepEqual(idle.conflicts, []);
    assert.equal(h.mutations(), mutations);
  } finally { await h.close(); }
});

test('missing referenced journal or checksum tampering stops recovery without further active mutations', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.add('drive', 'new.mp3'); h.armCommitFailure();
    await assert.rejects(h.apply(), /mirror_sync_failed/);
    const pointer = JSON.parse(h.maps.drive.get('.rayan-sync/HEAD.json').data.toString()), name = '.rayan-sync/' + pointer.pending.file;
    const saved = h.maps.drive.get(name), before = h.mutations();
    h.maps.drive.delete(name); await assert.rejects(h.apply(), /rclone_command_failed/); assert.equal(h.mutations(), before);
    h.add('drive', name, Buffer.from('{"changed":true}')); await assert.rejects(h.apply(), /mirror_journal_hash_mismatch/); assert.equal(h.mutations(), before);
    h.maps.drive.set(name, saved); const resumed = await h.apply(); assert.equal(resumed.status, 'complete');
    assert.equal(h.calls.filter(c => c.args[0] === 'copyto' && c.args[2] === 'ftp:new.mp3').length, 1);
  } finally { await h.close(); }
});

test('a restored initiating path prevents counterpart deletion after recovery backup', async () => {
  const h = await harness();
  try {
    await h.initialize(); h.maps.drive.delete(track); h.restoreAtBackup();
    await assert.rejects(h.apply(), /mirror_initiating_change_reversed/);
    assert.ok(h.maps.drive.has(track)); assert.ok(h.maps.ftp.has(track));
    assert.equal(h.calls.some(c => c.args[0] === 'deletefile'), false);
  } finally { await h.close(); }
});

test('oversized or still-changing FTP audio is blocked before reading payloads or making active changes', async () => {
  for (const sample of [
    { overrides: { modified: clock - 299_999 }, status: 'waiting', reason: 'waiting_for_stability' },
    { overrides: { sizeOverride: 8_000_000_000 }, status: 'blocked', reason: 'unknown' },
    { payload: Buffer.alloc(0), status: 'blocked', reason: 'unknown' },
    { overrides: { modified: 0 }, status: 'blocked', reason: 'unknown' },
    { overrides: { sizeOverride: 500_000_001, modified: clock - 1 }, status: 'blocked', reason: 'unknown' },
  ]) {
    const h = await harness();
    try {
      await h.initialize();
      const file = h.add('ftp', 'Music/first.mp3', sample.payload ?? audio, sample.overrides);
      h.add('ftp', 'Music/second.mp3', audio, { modified: clock - 1 });
      const before = h.calls.length, mutations = h.mutations(), events = [];
      await assert.rejects(h.apply({ observe: event => events.push(event) }), /mirror_source_not_stable_or_oversized/);
      assert.equal(h.calls.slice(before).some(c => c.args[0] === 'hashsum' || c.args[0] === 'copyto'), false);
      assert.equal(h.mutations(), mutations);
      const unavailable = events.filter(event => event.kind === 'source-unavailable');
      assert.equal(unavailable.length, 1, 'Only the first fail-fast blocker is reported');
      assert.deepEqual(unavailable[0].operation, { path: 'Music/first.mp3', size: file.sizeOverride ?? file.data.length, side: 'ftp', sourceSide: null });
      assert.equal(unavailable[0].status, sample.status);
      assert.equal(unavailable[0].reason, sample.reason);
      assert.equal(events.at(-1).status, 'failed');
    } finally { await h.close(); }
  }
});

test('case-only filename renames use a recoverable private hop and retain Drive file identity', async () => {
  const h = await harness();
  try {
    await h.initialize(); const originalId = h.maps.drive.get(track).id;
    const upper = track.replace('station.mp3', 'STATION.mp3'); h.move('ftp', track, upper);
    const first = await h.apply(); assert.equal(first.moved.length, 1); assert.equal(first.moved[0].side, 'drive');
    assert.equal(h.maps.drive.has(track), false); assert.equal(h.maps.drive.get(upper).id, originalId);
    h.move('drive', upper, track); const second = await h.apply();
    assert.equal(second.moved[0].side, 'ftp'); assert.equal(h.maps.ftp.has(upper), false); assert.ok(h.maps.ftp.has(track));
    assert.ok(h.calls.filter(c => c.args[0] === 'moveto' && c.args.some(a => typeof a === 'string' && a.includes('.rayan-sync/move-stage/'))).length >= 4);
  } finally { await h.close(); }
});

test('initialization aligns one-sided existing recordings by verified copies and never infers historical deletions', async () => {
  const h = await harness();
  try {
    h.maps.ftp.delete(track);
    h.add('ftp', 'Legacy/other.mp3', Buffer.from('Legacy recording absent from Drive'));
    const initialized = await h.initialize();
    assert.equal(initialized.status, 'baseline-complete'); assert.equal(initialized.copied.length, 2);
    assert.equal(md5(h.maps.ftp.get(track).data), md5(audio));
    assert.equal(md5(h.maps.drive.get('Legacy/other.mp3').data), md5(h.maps.ftp.get('Legacy/other.mp3').data));
    assert.equal(h.calls.some(c => ['deletefile', 'moveto', 'rmdir'].includes(c.args[0])), false);
  } finally { await h.close(); }
});

test('initialization refuses divergent same-path versions without overwriting or copying any active material', async () => {
  const h = await harness();
  try {
    h.add('ftp', track, Buffer.from('Conflicting FTP version'));
    h.add('drive', 'Unmatched/new.mp3');
    const before = h.mutations();
    await assert.rejects(h.initialize(), /mirror_initialize_conflict/);
    assert.equal(h.mutations(), before); assert.equal(h.maps.ftp.has('Unmatched/new.mp3'), false);
    assert.equal(md5(h.maps.ftp.get(track).data), md5(Buffer.from('Conflicting FTP version')));
    assert.equal(h.maps.drive.has('.rayan-sync/HEAD.json'), false);
  } finally { await h.close(); }
});
