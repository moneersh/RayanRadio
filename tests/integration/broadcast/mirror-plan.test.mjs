import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildMirrorBaseline, validateMirrorState, planMirror, planApprovedIngest, reconcileMirrorState, isMirrorAudioPath } from '../../../scripts/broadcast/mirror-plan.mjs';

const now = Date.parse('2026-11-28T12:00:00Z');
const digest = value => createHash('md5').update(value).digest('hex');
const config = overrides => ({ serviceId: 332, libraryFolderId: 'library_folder_1234567890', mediaRoot: '', minimumAgeSeconds: 300,
  maximumFileBytes: 500_000_000, maximumRunBytes: 1_000_000_000, maximumFilesPerRun: 20, ...overrides });
const file = (path, tag = path, overrides = {}) => ({ path, size: 100, md5: digest(tag), id: `drive-${path}`, modified: now - 600_000, ...overrides });
const ftp = value => ({ ...value, id: '' });
const base = (files = [], dirs = [], approved = []) => buildMirrorBaseline(config(), files, files.map(ftp), dirs, dirs, approved);
const plan = (state, drive, remote, options = {}) => planMirror(options.config || config(), state, drive, remote, options.driveDirs || [], options.ftpDirs || [], { now });
const filesOnly = value => value.operations.filter(operation => ['copy', 'remove', 'move'].includes(operation.type));

test('baseline is a verified common tree and rejects mismatched content, scope, identities and paths', () => {
  const audio = file('Music/a.MP3'), state = base([audio]);
  assert.equal(state.revision, 1);
  assert.equal(state.files[0].md5, audio.md5);
  assert.deepEqual(state.directories, [{ path: 'Music', driveId: '' }]);
  assert.equal(validateMirrorState(state, config()), state);
  assert.throws(() => buildMirrorBaseline(config(), [audio], [ftp(file(audio.path, 'other'))]), /mirror_baseline_not_equal/);
  assert.throws(() => buildMirrorBaseline(config(), [audio], []), /mirror_baseline_not_equal/);
  assert.throws(() => buildMirrorBaseline(config(), [], [], [{ path: 'empty' }], []), /mirror_baseline_not_equal/);
  for (const changed of [{ ...state, revision: 0 }, { ...state, version: 2 }, { ...state, libraryFolderId: 'another_folder_1234567890' }, { ...state, pending: { unsafe: true } }, { ...state, files: [{ ...state.files[0], path: '../escape.mp3' }] }, { ...state, files: [{ ...state.files[0], path: '.rayan-sync/backup.mp3' }] }, { ...state, files: [...state.files, { ...state.files[0], path: 'Music/B.mp3' }] }]) assert.throws(() => validateMirrorState(changed, config()));
  for (const files of [[audio, { ...audio, path: 'MUSIC/A.mp3', id: 'other-id' }], [file('Café.mp3'), file('Cafe\u0301.mp3')], [file('bad\nname.mp3')], [file('bad.mp3', 'bad', { md5: 'not-a-hash' })]]) assert.throws(() => plan(base(), files, []));
});

test('new stable audio copies either way while controls, hidden, temporary and non-audio files remain outside the mirror', () => {
  const value = plan(base(), [file('new-from-drive.MP3'), { path: '.rayan-sync/state.json', size: 10 }], [ftp(file('News/new-from-ftp.aac'))]);
  assert.deepEqual(filesOnly(value).map(operation => [operation.type, operation.side, operation.path]), [['copy', 'ftp', 'new-from-drive.MP3'], ['copy', 'drive', 'News/new-from-ftp.aac']]);
  assert.equal(value.transferFiles, 2);
  assert.equal(value.transferBytes, 200);
  assert.ok(value.operations.some(operation => operation.type === 'mkdir' && operation.path === 'News' && operation.side === 'drive'));
  for (const path of ['.hidden.mp3', 'hidden/.private/a.mp3', 'a.part.mp3', 'a.rayan-partial.mp3', '~a.mp3', 'a.wav', '.rayan-sync/recovery/a.mp3']) assert.equal(isMirrorAudioPath(path), false);
  assert.equal(isMirrorAudioPath('normal/Track.AAC'), true);
  assert.deepEqual(plan(base(), [{ path: 'cover.jpg', size: 100 }, { path: '.rayan-sync-access', size: 1 }], []).operations, []);
});

test('a tracked deletion removes the unchanged counterpart instead of restoring it; deleting both advances the checkpoint', () => {
  const audio = file('a.mp3'), state = base([audio]);
  const driveDeleted = plan(state, [], [ftp(audio)]), ftpDeleted = plan(state, [audio], []);
  assert.deepEqual(filesOnly(driveDeleted).map(operation => [operation.type, operation.side]), [['remove', 'ftp']]);
  assert.deepEqual(filesOnly(ftpDeleted).map(operation => [operation.type, operation.side]), [['remove', 'drive']]);
  assert.equal(filesOnly(driveDeleted)[0].expected.md5, audio.md5);
  assert.deepEqual(filesOnly(driveDeleted)[0].sourceAbsent, { side: 'drive', path: audio.path, exact: true });
  assert.deepEqual(filesOnly(ftpDeleted)[0].sourceAbsent, { side: 'ftp', path: audio.path, exact: true });
  assert.deepEqual(plan(state, [], []).operations, []);
  assert.deepEqual(reconcileMirrorState(config(), state, [], []).files, []);
});

test('Drive file identity and unique FTP hashes mirror renames and moves with destination preconditions', () => {
  const old = file('Old/a.mp3'), state = base([old]);
  const movedDrive = { ...old, path: 'New/renamed.mp3' };
  const fromDrive = plan(state, [movedDrive], [ftp(old)]);
  assert.deepEqual(filesOnly(fromDrive).map(operation => [operation.type, operation.side, operation.from, operation.path]), [['move', 'ftp', old.path, movedDrive.path]]);
  assert.equal(fromDrive.operations[0].type, 'mkdir');
  assert.equal(fromDrive.operations.at(-1).type, 'rmdir');
  assert.equal(filesOnly(fromDrive)[0].sourceExpected.id, old.id);
  assert.deepEqual(filesOnly(fromDrive)[0].sourceAbsent, { side: 'drive', path: old.path, exact: true });
  const movedFtp = ftp({ ...old, path: 'Elsewhere/b.mp3' });
  const fromFtp = plan(state, [old], [movedFtp]);
  assert.deepEqual(filesOnly(fromFtp).map(operation => [operation.type, operation.side, operation.from, operation.path]), [['move', 'drive', old.path, movedFtp.path]]);
  assert.equal(filesOnly(fromFtp)[0].expected.id, old.id);
});

test('rename plus edit copies the complete new source before retiring the old path, and waits while the source is changing', () => {
  const old = file('old.mp3'), state = base([old]), renamed = { ...old, path: 'new.mp3', md5: digest('new-audio') };
  const value = plan(state, [renamed], [ftp(old)]);
  assert.deepEqual(filesOnly(value).map(operation => operation.type), ['copy', 'remove']);
  assert.equal(new Set(filesOnly(value).map(operation => operation.group)).size, 1);
  assert.equal(value.transferBytes, renamed.size);
  assert.equal(filesOnly(value)[1].sourcePath, renamed.path);
  assert.deepEqual(filesOnly(value)[1].sourceAbsent, { side: 'drive', path: old.path, exact: true });
  const waiting = plan(state, [{ ...renamed, modified: now - 1000 }], [ftp(old)]);
  assert.deepEqual(filesOnly(waiting), []);
  assert.equal(waiting.deferred[0].reason, 'waiting_for_stable_source');
});

test('ambiguous same-content FTP relocations copy before removal without choosing arbitrary server-side file identities', () => {
  const old = [file('old-a.mp3', 'same'), file('old-b.mp3', 'same')], state = base(old);
  const remote = [ftp(file('new-c.mp3', 'same')), ftp(file('new-d.mp3', 'same'))];
  const value = plan(state, old, remote);
  assert.equal(filesOnly(value).filter(operation => operation.type === 'move').length, 0);
  assert.equal(filesOnly(value).filter(operation => operation.type === 'copy').length, 2);
  const groups = new Map();
  for (const operation of filesOnly(value)) groups.set(operation.group, [...groups.get(operation.group) || [], operation.type]);
  assert.deepEqual([...groups.values()], [['copy', 'remove'], ['copy', 'remove']]);
});

test('one-sided edits replace the other version recoverably while concurrent edits and delete-versus-edit conflict', () => {
  const old = file('a.mp3'), state = base([old]), changed = { ...old, md5: digest('changed'), size: 101 };
  const value = plan(state, [changed], [ftp(old)]);
  assert.deepEqual(filesOnly(value).map(operation => [operation.type, operation.side]), [['remove', 'ftp'], ['copy', 'ftp']]);
  assert.equal(filesOnly(value)[0].expected.md5, old.md5);
  assert.equal(filesOnly(value)[1].sourceExpected.md5, changed.md5);
  assert.equal(filesOnly(value)[0].sourceAbsent, undefined);
  assert.equal(filesOnly(value)[0].sourceExpected.md5, changed.md5);
  assert.equal(new Set(filesOnly(value).map(operation => operation.group)).size, 1);
  const both = plan(state, [changed], [ftp({ ...old, md5: digest('another-change') })]);
  assert.deepEqual(filesOnly(both), []);
  assert.equal(both.conflicts[0].reason, 'simultaneous_edits');
  const deletion = plan(state, [], [ftp(changed)]);
  assert.deepEqual(filesOnly(deletion), []);
  assert.equal(deletion.conflicts[0].reason, 'delete_vs_edit');
  assert.deepEqual(filesOnly(plan(state, [changed], [ftp(changed)])), []);
});

test('new conflicting paths never overwrite a destination; case-only file renames carry an explicit safe-hop marker', () => {
  const simultaneous = plan(base(), [file('same.mp3', 'one')], [ftp(file('same.mp3', 'two'))]);
  assert.deepEqual(filesOnly(simultaneous), []);
  assert.equal(simultaneous.conflicts[0].reason, 'simultaneous_additions');
  const old = file('Song.mp3'), state = base([old]);
  const casing = plan(state, [{ ...old, path: 'song.mp3' }], [ftp(old)]);
  assert.deepEqual(casing.conflicts, []);
  assert.equal(filesOnly(casing)[0].type, 'move');
  assert.equal(filesOnly(casing)[0].caseOnly, true);
  assert.equal(filesOnly(casing)[0].from, 'Song.mp3');
  assert.equal(filesOnly(casing)[0].path, 'song.mp3');
  const reverse = plan(state, [old], [ftp({ ...old, path: 'song.mp3' })]);
  assert.equal(filesOnly(reverse)[0].side, 'drive');
  assert.equal(filesOnly(reverse)[0].caseOnly, true);
  const both = plan(state, [{ ...old, path: 'song.mp3' }], [ftp({ ...old, path: 'song.mp3' })]);
  assert.deepEqual(both.conflicts, []);
  assert.deepEqual(filesOnly(both), []);
  const empty = base([], [{ path: 'Empty', id: 'dir-id' }]);
  assert.equal(plan(empty, [], [], { driveDirs: [{ path: 'empty', id: 'dir-id' }], ftpDirs: [{ path: 'Empty' }] }).conflicts[0].reason, 'case_only_rename_requires_review');
});

test('a moved file cannot erase its old counterpart when the new destination has conflicting content', () => {
  const old = file('old.mp3'), target = file('new.mp3', 'unrelated'), state = base([old]);
  const value = plan(state, [old, target], [ftp({ ...old, path: 'new.mp3' })]);
  assert.equal(value.conflicts.some(item => item.path === 'old.mp3' && item.reason === 'rename_destination_conflict'), true);
  assert.equal(filesOnly(value).some(operation => operation.path === 'old.mp3'), false);
});

test('concurrent rename-versus-delete and divergent renames preserve both sides for review', () => {
  const old = file('original.mp3'), state = base([old]), movedDrive = { ...old, path: 'renamed-by-drive.mp3' };
  const deletedRemote = plan(state, [movedDrive], []);
  assert.deepEqual(filesOnly(deletedRemote), []);
  assert.equal(deletedRemote.conflicts.some(item => item.reason === 'delete_vs_rename'), true);
  const deletedDrive = plan(state, [], [ftp({ ...old, path: 'renamed-by-ftp.mp3' })]);
  assert.deepEqual(filesOnly(deletedDrive), []);
  assert.equal(deletedDrive.conflicts.some(item => item.reason === 'delete_vs_rename'), true);
  const divergent = plan(state, [movedDrive], [ftp({ ...old, path: 'renamed-by-ftp.mp3' })]);
  assert.deepEqual(filesOnly(divergent), []);
  assert.equal(divergent.conflicts.some(item => item.reason === 'simultaneous_renames'), true);
  const agreed = plan(state, [movedDrive], [ftp(movedDrive)]);
  assert.deepEqual(filesOnly(agreed), []);
  assert.deepEqual(agreed.conflicts, []);
});

test('a retired baseline accepts a verified new-ID copy already converged at the same new path', () => {
  const old = file('Ziad RAHBANI/original.mp3', 'recording'), approved = file('Jingles/original.mp3', 'recording', { id: 'consumed-approved' });
  const state = base([old], [], [approved]), before = structuredClone(state);
  const replacement = { ...old, path: 'Music/General/Copy of original.mp3', id: 'new-drive-copy' };
  const value = plan(state, [replacement], [ftp(replacement)]);
  assert.deepEqual(value.conflicts, []);
  assert.deepEqual(value.operations, []);
  assert.deepEqual(state, before, 'Planning must not change the baseline or consumed ledger');
  const next = reconcileMirrorState(config(), state, [replacement], [ftp(replacement)]);
  assert.equal(next.revision, state.revision + 1);
  assert.deepEqual(next.files.map(item => [item.path, item.driveId]), [[replacement.path, replacement.id]]);
  assert.deepEqual(next.approved, state.approved);
  assert.equal(next.files.some(item => item.path === old.path || item.driveId === old.id), false);
});

test('retired-path convergence requires an exact counterpart and does not waive surviving-ID rename conflicts', () => {
  const old = file('original.mp3', 'recording'), state = base([old]);
  const replacement = { ...old, path: 'Music/General/copy.mp3', id: 'new-drive-copy' }, remote = ftp(replacement);
  const unresolved = [
    [],
    [{ ...replacement, md5: digest('different-content') }],
    [{ ...replacement, size: replacement.size + 1 }],
    [{ ...replacement, path: 'Music/General/Copy.mp3' }],
    [{ ...replacement, path: 'Music/General/other.mp3' }],
  ];
  for (const drive of unresolved) {
    const value = plan(state, drive, [remote]);
    assert.ok(value.conflicts.some(item => item.path === old.path && item.reason === 'delete_vs_rename'));
    assert.equal(filesOnly(value).some(operation => [old.path, remote.path].includes(operation.path)), false);
  }
  const survivingIdentity = { ...old, path: 'renamed-by-drive.mp3' };
  const divergent = plan(state, [replacement, survivingIdentity], [remote]);
  assert.ok(divergent.conflicts.some(item => item.reason === 'simultaneous_renames'));
  assert.deepEqual(filesOnly(divergent), []);
  const ambiguous = plan(state, [survivingIdentity], [remote, ftp({ ...replacement, path: 'another-copy.mp3' })]);
  assert.ok(ambiguous.conflicts.some(item => item.reason === 'rename_identity_ambiguous'));
  assert.deepEqual(filesOnly(ambiguous), []);
});

test('file stability, size and shared run limits defer complete groups without retiring their old versions', () => {
  const old = file('old.mp3'), state = base([old]);
  const value = plan(state, [file('add-first.mp3'), { ...old, path: 'new.mp3', md5: digest('changed') }], [ftp(old)], { config: config({ maximumFilesPerRun: 1 }) });
  assert.deepEqual(filesOnly(value).map(operation => operation.path), ['add-first.mp3']);
  assert.equal(value.deferred.some(item => item.action === 'rename'), true);
  const limits = plan(base(), [file('huge.mp3', 'huge', { size: 151 }), file('unknown.mp3', 'unknown', { modified: 0 }), file('empty.mp3', 'empty', { size: 0 })], [], { config: config({ maximumFileBytes: 150, maximumRunBytes: 200 }) });
  assert.deepEqual(filesOnly(limits), []);
  assert.deepEqual(new Set(limits.deferred.map(item => item.reason)), new Set(['file_exceeds_batch_budget', 'source_modification_time_unavailable', 'empty_audio']));
});

test('renames and deletions consume the recovery byte budget in either direction without counting active copies', () => {
  const old = [file('old-a.mp3'), file('old-b.mp3')], state = base(old);
  const renamed = old.map(item => ({ ...item, path: item.path.replace('old-', 'new-') }));
  const limits = config({ maximumFileBytes: 150, maximumRunBytes: 150 });
  for (const [drive, remote, type] of [
    [renamed, old.map(ftp), 'move'],
    [old, renamed.map(ftp), 'move'],
    [[], old.map(ftp), 'remove'],
    [old, [], 'remove'],
  ]) {
    const value = plan(state, drive, remote, { config: limits });
    assert.equal(filesOnly(value).length, 1);
    assert.equal(filesOnly(value)[0].type, type);
    assert.equal(value.recoveryBytes, 100);
    assert.equal(value.transferBytes, 0);
    assert.equal(value.transferFiles, 0);
    assert.equal(value.deferred.filter(item => item.reason === 'run_budget').length, 1);
  }
});

test('recovery and active copies share one cumulative allowance while replacement groups remain atomic', () => {
  const old = file('old.mp3'), state = base([old]), changed = { ...old, md5: digest('edited'), size: 101 };
  const tooSmall = config({ maximumFileBytes: 150, maximumRunBytes: 200 });
  const deferred = plan(state, [changed], [ftp(old)], { config: tooSmall });
  assert.deepEqual(filesOnly(deferred), []);
  assert.deepEqual(deferred.deferred, [{ path: old.path, reason: 'run_budget', action: 'replace' }]);
  assert.equal(deferred.transferBytes, 0);
  assert.equal(deferred.recoveryBytes, 0);
  const exact = plan(state, [changed], [ftp(old)], { config: config({ maximumFileBytes: 150, maximumRunBytes: 201 }) });
  assert.deepEqual(filesOnly(exact).map(item => item.type), ['remove', 'copy']);
  assert.equal(exact.transferBytes, 101);
  assert.equal(exact.recoveryBytes, 100);
  assert.equal(exact.deferred.length, 0);

  const addition = file('add-first.mp3');
  const mixed = plan(state, [addition], [ftp(old)], { config: config({ maximumFileBytes: 150, maximumRunBytes: 150 }) });
  assert.deepEqual(filesOnly(mixed).map(item => item.type), ['copy']);
  assert.equal(mixed.transferBytes, 100);
  assert.equal(mixed.recoveryBytes, 0);
  assert.equal(mixed.deferred.some(item => item.action === 'delete' && item.reason === 'run_budget'), true);
});

test('ambiguous relocation groups account for merged recovery copies before selecting complete groups', () => {
  const old = [file('old-a.mp3', 'same'), file('old-b.mp3', 'same')], state = base(old);
  const remote = [ftp(file('new-c.mp3', 'same')), ftp(file('new-d.mp3', 'same'))];
  const value = plan(state, old, remote, { config: config({ maximumFileBytes: 150, maximumRunBytes: 300 }) });
  assert.deepEqual(filesOnly(value).map(item => item.type), ['copy', 'remove']);
  assert.equal(new Set(filesOnly(value).map(item => item.group)).size, 1);
  assert.equal(value.transferBytes, 100);
  assert.equal(value.recoveryBytes, 100);
  assert.equal(value.deferred.filter(item => item.action === 'rename' && item.reason === 'run_budget').length, 1);
});

test('folder contents and empty directories mirror without recursive purges or removing unmanaged content', () => {
  const audio = file('Old/a.mp3'), state = base([audio], [{ path: 'Old', id: 'dir-old' }, { path: 'Empty', id: 'dir-empty' }]);
  const moved = { ...audio, path: 'New/a.mp3' };
  const value = plan(state, [moved], [ftp(audio)], { driveDirs: [{ path: 'New', id: 'dir-old' }], ftpDirs: [{ path: 'Old' }, { path: 'Empty' }] });
  assert.deepEqual(value.operations.map(operation => [operation.type, operation.path]), [['mkdir', 'New'], ['move', 'New/a.mp3'], ['rmdir', 'Empty'], ['rmdir', 'Old']]);
  const addition = plan(base(), [], [], { driveDirs: [{ path: 'new-empty', id: 'new-dir' }] });
  assert.deepEqual(addition.operations.map(operation => [operation.type, operation.side, operation.path]), [['mkdir', 'ftp', 'new-empty']]);
  const conflict = plan(state, [], [ftp(audio), ftp(file('Old/new.mp3'))], { ftpDirs: [{ path: 'Old' }, { path: 'Empty' }] });
  assert.equal(conflict.conflicts.some(item => item.reason === 'directory_delete_vs_new_content'), true);
  assert.equal(conflict.operations.some(operation => operation.path.startsWith('Old')), false);
  const unmanaged = plan(base([], [{ path: 'old' }]), [], [{ path: 'old/cover.jpg', size: 100 }], { ftpDirs: [{ path: 'old' }] });
  assert.deepEqual(unmanaged.operations, []);
  assert.equal(unmanaged.skipped[0].reason, 'directory_not_empty');
});

test('checkpoint reconciliation advances converged paths, retains deferred/conflicted baselines and carries the approved ledger', () => {
  const a = file('a.mp3'), b = file('b.mp3'), old = file('removed.mp3'), state = base([a, b, old]);
  const added = file('added.mp3'), changed = { ...b, md5: digest('changed') };
  const next = reconcileMirrorState(config(), state, [a, changed, added], [ftp(a), ftp(b), ftp(added)], [], [], [{ id: 'approved-new', path: 'Jingles/source.mp3', md5: added.md5 }]);
  assert.equal(next.revision, state.revision + 1);
  assert.deepEqual(next.files.map(item => item.path), ['a.mp3', 'added.mp3', 'b.mp3']);
  assert.equal(next.files.find(item => item.path === b.path).md5, b.md5);
  assert.equal(next.approved[0].id, 'approved-new');
  assert.throws(() => reconcileMirrorState(config(), next, [a], [ftp(a)], [], [], [{ id: 'approved-new', path: 'Jingles/other.mp3', md5: a.md5 }]), /approved_ledger_identity_conflict/);
});

test('Approved intake records matching originals once and does not recreate retired or renamed material', () => {
  const approved = file('Music/Morning/a.mp3', 'audio', { id: 'approved-id' }), target = { ...approved, path: 'RayanFM_Synced/' + approved.path, id: 'library-id' };
  const state = buildMirrorBaseline(config(), [target], [ftp(target)], [], [], [approved]);
  assert.equal(state.approved[0].id, approved.id);
  const retired = reconcileMirrorState(config(), state, [], []);
  const consumed = planApprovedIngest(retired, [{ ...approved, path: 'Music/Night/renamed.mp3', md5: digest('edited') }], [], { now, config: config() });
  assert.deepEqual(consumed.operations, []);
  assert.equal(consumed.skipped[0].reason, 'approved_already_consumed');
  const fresh = file('Jingles/new.mp3', 'fresh', { id: 'new-approved' });
  const intake = planApprovedIngest(retired, [fresh], [], { now, config: config() });
  assert.equal(intake.operations[0].sourceSide, 'approved');
  assert.equal(intake.operations[0].path, 'RayanFM_Synced/Jingles/new.mp3');
  assert.equal(intake.consumed[0].id, fresh.id);
  const present = planApprovedIngest(base(), [fresh], [{ ...fresh, path: 'RayanFM_Synced/' + fresh.path, id: 'existing-library-id' }], { now, config: config() });
  assert.deepEqual(present.operations, []);
  assert.equal(present.consumed.length, 1);
  const clash = planApprovedIngest(base(), [fresh], [file('RayanFM_Synced/' + fresh.path, 'another')], { now, config: config() });
  assert.equal(clash.conflicts[0].reason, 'approved_destination_conflict');
  assert.deepEqual(clash.consumed, []);
});

test('cutover seeds unmatched existing Approved IDs without republishing material from before tracking existed', () => {
  const original = file('Jingles/pre-cutover.mp3', 'old-original', { id: 'already-existing-approved' });
  const baseline = buildMirrorBaseline(config(), [], [], [], [], [original]);
  assert.deepEqual(baseline.files, []);
  assert.deepEqual(baseline.approved, [{ id: original.id, path: original.path, md5: original.md5 }]);
  const afterCutover = planApprovedIngest(baseline, [original], [], { now, config: config() });
  assert.deepEqual(afterCutover.operations, []);
  const explicitlyResubmitted = planApprovedIngest(baseline, [{ ...original, id: 'new-approved-copy-id' }], [], { now, config: config() });
  assert.equal(explicitlyResubmitted.operations.length, 1);
  assert.equal(original.path, 'Jingles/pre-cutover.mp3', 'The planner must not mutate the intake original');
});

test('root intake preserves the existing checkpoint and consumed IDs while admitting the reviewed schedule folders', () => {
  const old = file('Jingles/station.mp3', 'original', { id: 'consumed-approved' });
  const library = { ...old, path: 'RayanFM_Synced/Jingles/station.mp3', id: 'existing-library' };
  const state = buildMirrorBaseline(config(), [library], [ftp(library)], [], [], [old]);
  const before = structuredClone(state), root = config({ destinationDirectory: '' });
  assert.equal(validateMirrorState(state, root), state, 'Changing the intake target does not change the paired library scope');
  const paths = [
    ...['General', 'Fairuz', 'Lebanese_Variety', 'Mountain_Heritage', 'Modern_Tarab', 'Gulf', 'Classic_Tarab'].map(name => `Music/${name}/track.mp3`),
    ...['Morning_Show', 'Legal_Current', 'Sawt_Al_Suwayda', 'Rababah_Abu_Talal', 'Anqeed_Nabati_UNCONFIRMED'].map(name => `Recorded_Programs/${name}/episode.aac`),
    'Jingles/Station_IDs/identifier.mp3', 'Advertisements/spot.mp3',
  ];
  const originals = paths.map(path => file(path));
  const value = planApprovedIngest(state, [{ ...old, path: 'Jingles/Station_IDs/renamed.mp3', md5: digest('edited') }, ...originals], [library], { now, config: root });
  assert.deepEqual(value.operations.map(op => op.path).sort(), [...paths].sort());
  assert.ok(value.operations.every(op => op.path === op.sourcePath && op.sourceSide === 'approved' && op.side === 'drive'));
  assert.deepEqual(value.skipped, [{ path: 'Jingles/Station_IDs/renamed.mp3', reason: 'approved_already_consumed' }]);
  assert.deepEqual(state, before, 'Planning root intake must not modify tracking or the consumed ledger');
  const next = reconcileMirrorState(root, state, [library, ...originals], [ftp(library), ...originals.map(ftp)], [], [], value.consumed);
  assert.equal(next.revision, state.revision + 1);
  assert.equal(next.files.some(item => item.path === library.path), true);
  assert.equal(next.approved.length, state.approved.length + originals.length);
  assert.deepEqual(next.approved.find(item => item.id === old.id), state.approved[0]);
});

test('root intake still consumes matching content once and fails closed on collisions and invalid target scopes', () => {
  const root = config({ destinationDirectory: '' }), original = file('Music/General/current.mp3');
  const present = planApprovedIngest(base(), [original], [{ ...original, id: 'library-id' }], { now, config: root });
  assert.deepEqual(present.operations, []);
  assert.deepEqual(present.consumed, [{ id: original.id, path: original.path, md5: original.md5 }]);
  const collision = planApprovedIngest(base(), [original], [file(original.path, 'different-content')], { now, config: root });
  assert.deepEqual(collision.operations, []);
  assert.deepEqual(collision.consumed, []);
  assert.equal(collision.conflicts[0].reason, 'approved_destination_conflict');
  for (const destinationDirectory of [null, '.', '/', '../', 'Music', 'unreviewed', 'RayanFM_Synced/child']) {
    assert.throws(() => planApprovedIngest(base(), [], [], { now, config: config({ destinationDirectory }) }), /invalid_destination_scope/);
  }
  const unreviewed = planApprovedIngest(base(), [file('Music/Other/a.mp3'), file('Recorded_Programs/Other/a.mp3'), file('Jingles/Station_IDs/.private.mp3'), file('Music/Morning/old-layout.mp3'), file('Recorded_Programs/Interviews/old-layout.mp3'), file('Jingles/full-song.mp3')], [], { now, config: root });
  assert.deepEqual(unreviewed.operations, []);
  assert.deepEqual(unreviewed.consumed, []);
  assert.equal(unreviewed.skipped.length, 5, 'Obsolete folders cannot be recreated by new intake after the root migration');
});

test('Approved intake ignores non-categories and waits for stable files under its shared budget', () => {
  const value = planApprovedIngest(base(), [file('root.mp3'), file('Jingles/new.mp3', 'new', { modified: now - 1000 }), file('Jingles/a.mp3'), file('Jingles/b.mp3')], [], { now, config: config({ maximumFilesPerRun: 1 }) });
  assert.equal(value.operations.length, 1);
  assert.equal(value.skipped[0].reason, 'not_approved_category');
  assert.equal(value.deferred.some(item => item.reason === 'waiting_for_stable_source'), true);
  assert.equal(value.deferred.some(item => item.reason === 'run_budget'), true);
});
