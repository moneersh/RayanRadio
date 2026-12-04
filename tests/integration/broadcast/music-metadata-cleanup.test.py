"""Local deterministic fixtures exercise drift, rollback and interruption recovery."""
import base64, copy, hashlib, importlib.util, json, os, subprocess, tempfile, unittest
from pathlib import Path
from unittest import mock

ROOT=Path(__file__).resolve().parents[3]
SPEC=importlib.util.spec_from_file_location('cleanup',ROOT/'scripts/broadcast/music-metadata-cleanup.py')
c=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(c)
PLAN=json.loads((ROOT/'deployment/broadcast/music-metadata-cleanup-332.json').read_text())

class FakeRemote:
    def __init__(self,files):self.files=dict(files);self.writes=[];self.fail_publish=False
    def capabilities(self):return None
    def inventory(self):return ({c.canonical(p):{'Path':p,'Size':len(b),'IsDir':False} for p,b in self.files.items()},sum(map(len,self.files.values())))
    def stat(self,p):return {'Size':len(self.files[p]),'IsDir':False} if p in self.files else None
    def download(self,p,destination,limit):
        c.require(not Path(destination).exists(),'fixture_destination_exists');Path(destination).write_bytes(self.files[p])
    def upload(self,source,p,limit):
        c.require(p not in self.files,'fixture_no_overwrite');self.files[p]=Path(source).read_bytes();self.writes.append(('upload',p))
    def move(self,source,destination):
        if self.fail_publish and destination.startswith('Music/') and source.endswith('.incomplete'):
            self.fail_publish=False;raise c.CleanupError('fixture_publish_failure')
        c.require(source in self.files and destination not in self.files,'fixture_no_overwrite')
        self.files[destination]=self.files.pop(source);self.writes.append(('move',source,destination))
    def remove_pending(self,p):
        c.require(p.startswith(c.TEMP_ROOT+'/') and p.endswith('.incomplete'),'fixture_delete_scope')
        self.files.pop(p);self.writes.append(('remove_pending',p))

def fake_row(index=1):
    old=('original audio bytes '+str(index)).encode();new=('cleaned metadata audio bytes '+str(index)).encode()
    row={'id':f'{index:04}','category':'Fairuz','old_path':f'Music/Fairuz/Copy of title {index}.mp3','new_path':f'Music/Fairuz/فيروز - title {index}.mp3','mpeg_sha256':'a'*64,'mpeg_bytes':10}
    for prefix,data in [('old',old),('new',new)]:
        row[prefix+'_md5']=hashlib.md5(data).hexdigest();row[prefix+'_sha256']=hashlib.sha256(data).hexdigest();row[prefix+'_bytes']=len(data)
    return row,old,new

class EngineTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.patch=mock.patch.object(c,'mpeg_hash',return_value=('a'*64,10));self.patch.start();self.addCleanup(self.patch.stop)
    def fixture(self,n=2):
        rows=[];files={};outputs={}
        for i in range(1,n+1):
            row,old,new=fake_row(i);rows.append(row);files[row['old_path']]=old;outputs[row['id']]=new
        plan={'files':rows,'plan_sha256':'b'*64,'expected_new_bytes':sum(r['new_bytes'] for r in rows)}
        remote=FakeRemote(files)
        def rebuild(source,destination,row):Path(destination).write_bytes(outputs[row['id']])
        engine=c.CleanupEngine(plan,remote,Path(self.tmp.name),rebuild)
        return engine,remote,rows
    def test_plan_reads_and_rebuilds_all_before_any_write(self):
        engine,remote,rows=self.fixture();report=engine.preflight()
        self.assertEqual(report['verified_originals'],2);self.assertEqual(remote.writes,[])
        self.assertEqual(set(remote.files),{r['old_path'] for r in rows})
    def test_later_source_drift_prevents_all_writes(self):
        engine,remote,rows=self.fixture();remote.files[rows[1]['old_path']]=b'changed source'
        with self.assertRaises(c.CleanupError):engine.preflight()
        self.assertEqual(remote.writes,[])
    def test_unexpected_target_prevents_all_writes(self):
        engine,remote,rows=self.fixture();remote.files[rows[1]['new_path']]=b'unrelated destination'
        with self.assertRaises(c.CleanupError):engine.preflight()
        self.assertEqual(remote.writes,[])
    def test_newly_added_audio_blocks_all_writes(self):
        engine,remote,_=self.fixture();remote.files['Music/Fairuz/new-track.aac']=b'new track'
        with self.assertRaisesRegex(c.CleanupError,'unexpected_active_music_file'):engine.preflight()
        self.assertEqual(remote.writes,[])
    def test_source_drift_after_preflight_prevents_visible_move(self):
        engine,remote,rows=self.fixture(1);engine.preflight();remote.files[rows[0]['old_path']]=b'drift after plan'
        with self.assertRaises(c.CleanupError):engine.apply()
        self.assertEqual(remote.writes,[])
    def test_success_retains_original_backups_and_only_changes_exact_paths(self):
        engine,remote,rows=self.fixture();remote.files['Jingles/station-id.mp3']=b'keep me'
        original=dict(remote.files);engine.preflight();report=engine.apply();self.assertEqual(report['updated'],2)
        for row in rows:
            paths=engine.paths(row);self.assertNotIn(paths['old'],remote.files)
            self.assertEqual(remote.files[paths['backup']],original[paths['old']])
            self.assertEqual(hashlib.md5(remote.files[paths['new']]).hexdigest(),row['new_md5'])
            self.assertNotIn(paths['temp'],remote.files)
        self.assertEqual(remote.files['Jingles/station-id.mp3'],b'keep me')
        self.assertFalse(any(call[0]=='remove_pending' for call in remote.writes))
    def test_publish_failure_restores_original_and_retry_resumes_without_overwrite(self):
        engine,remote,rows=self.fixture(1);row=rows[0];paths=engine.paths(row);original=remote.files[paths['old']]
        engine.preflight();remote.fail_publish=True
        with self.assertRaisesRegex(c.CleanupError,'fixture_publish_failure'):engine.apply()
        self.assertEqual(remote.files[paths['old']],original);self.assertEqual(remote.files[paths['backup']],original)
        self.assertNotIn(paths['new'],remote.files);self.assertIn(paths['temp'],remote.files)
        retrydir=Path(self.tmp.name)/'retry';retrydir.mkdir()
        def rebuild(source,destination,row):Path(destination).write_bytes(fake_row(1)[2])
        retry=c.CleanupEngine(engine.plan,remote,retrydir,rebuild);retry.preflight();self.assertEqual(retry.apply()['updated'],1)
        self.assertNotIn(paths['old'],remote.files);self.assertEqual(remote.files[paths['backup']],original)
    def test_interruption_after_original_move_resumes_from_verified_backup(self):
        engine,remote,rows=self.fixture(1);row=rows[0];paths=engine.paths(row)
        remote.files[paths['backup']]=remote.files.pop(paths['old'])
        engine.preflight();engine.apply();self.assertIn(paths['new'],remote.files);self.assertIn(paths['backup'],remote.files)
    def test_completed_resume_performs_no_writes(self):
        engine,remote,rows=self.fixture(1);engine.preflight();engine.apply();remote.writes.clear()
        directory=Path(self.tmp.name)/'completed';directory.mkdir()
        again=c.CleanupEngine(engine.plan,remote,directory,lambda s,d,r:Path(d).write_bytes(fake_row(1)[2]))
        again.preflight();report=again.apply();self.assertEqual(report['already_complete'],1);self.assertEqual(remote.writes,[])
    def test_drifted_backup_is_never_replaced_or_deleted(self):
        engine,remote,rows=self.fixture(1);paths=engine.paths(rows[0]);remote.files[paths['backup']]=b'unexpected backup'
        with self.assertRaises(c.CleanupError):engine.preflight()
        self.assertEqual(remote.files[paths['backup']],b'unexpected backup');self.assertEqual(remote.writes,[])
    def test_interrupted_partial_is_quarantined_and_resume_never_overwrites_it(self):
        engine,remote,rows=self.fixture(1);row=rows[0];paths=engine.paths(row)
        partial=b'partial upload';remote.files[paths['temp']]=partial
        report=engine.preflight();self.assertEqual(remote.writes,[]);self.assertEqual(report['partial_pending_files'],1)
        engine.apply()
        quarantines=[p for p in remote.files if '/quarantine/' in p]
        self.assertEqual(len(quarantines),1);self.assertEqual(remote.files[quarantines[0]],partial)
        self.assertIn(paths['new'],remote.files);self.assertNotIn(paths['old'],remote.files)
    def test_apply_cannot_skip_global_preflight(self):
        engine,remote,_=self.fixture()
        with self.assertRaisesRegex(c.CleanupError,'full_preflight_required'):engine.apply()
        self.assertEqual(remote.writes,[])

class PolicyTests(unittest.TestCase):
    def test_exact_196_plan_and_digest(self):
        self.assertIs(c.validate_plan(PLAN),PLAN)
        bad=copy.deepcopy(PLAN);bad['files'][0]['new_path']='Jingles/overwrite.mp3';bad['plan_sha256']=c.plan_digest(bad)
        with self.assertRaises(c.CleanupError):c.validate_plan(bad)
        bad=copy.deepcopy(PLAN);bad['files'][0]['tags']['artist']='unexpected artist'
        with self.assertRaisesRegex(c.CleanupError,'plan_digest_mismatch'):c.validate_plan(bad)
    def test_unicode_collision_and_source_target_overlap_rejected(self):
        bad=copy.deepcopy(PLAN);bad['files'][1]['new_path']=bad['files'][0]['new_path'];bad['plan_sha256']=c.plan_digest(bad)
        with self.assertRaises(c.CleanupError):c.validate_plan(bad)
        bad=copy.deepcopy(PLAN);bad['files'][0]['new_path']=bad['files'][1]['old_path'];bad['plan_sha256']=c.plan_digest(bad)
        with self.assertRaises(c.CleanupError):c.validate_plan(bad)
    def test_cloud_gates_manual_main_verified_root_and_reviewed_digest(self):
        good={'BROADCAST_EVENT_NAME':'workflow_dispatch','BROADCAST_REF':'refs/heads/main','BROADCAST_MEDIA_ROOT_VERIFIED':'true','BROADCAST_MEDIA_ROOT':''}
        c.cloud_gate('plan',good,'expected',None)
        c.cloud_gate('apply',good,'expected','expected')
        for change in [{'BROADCAST_REF':'refs/heads/feature'},{'BROADCAST_EVENT_NAME':'schedule'},{'BROADCAST_MEDIA_ROOT':'Other'},{'BROADCAST_MEDIA_ROOT_VERIFIED':'false'}]:
            with self.assertRaises(c.CleanupError):c.cloud_gate('plan',{**good,**change},'expected',None)
        with self.assertRaisesRegex(c.CleanupError,'reviewed_plan_digest_required'):c.cloud_gate('apply',good,'expected','wrong')
    def test_ftp_only_config_strips_drive_and_rejects_tls_or_proxy_overrides(self):
        secret='[rayan-drive]\ntype = drive\ntoken = DO_NOT_TRANSMIT\n[shoutstream-ftps]\ntype = ftp\nhost = broadcast.shoutstream.co.uk\nport = 2121\nexplicit_tls = true\ntls = false\nno_check_certificate = false\nuser = PRIVATE_USER\npass = PRIVATE_OBSCURED_PASSWORD\n'
        result=c.ftp_only_config(secret);self.assertNotIn('DO_NOT_TRANSMIT',result);self.assertNotIn('rayan-drive',result)
        for broken in [secret.replace('no_check_certificate = false','no_check_certificate = true'),secret+'http_proxy = attacker\n',secret.replace('port = 2121','port = 21')]:
            with self.assertRaises(c.CleanupError):c.ftp_only_config(broken)
    def test_rclone_uses_only_exact_operations_and_hard_fallback_guard(self):
        calls=[]
        def runner(argv,**kwargs):
            calls.append((argv,kwargs));return subprocess.CompletedProcess(argv,0,b'',b'')
        remote=c.RcloneRemote('/private/rclone','/private/config','/public/ca','/private/work',runner)
        with mock.patch.object(remote,'stat',side_effect=[{'Size':10},None,None,{'Size':10}]):remote.move('Music/Fairuz/old.mp3',c.BACKUP_ROOT+'/digest/Music/Fairuz/old.mp3')
        argv,options=calls[0];self.assertIn('moveto',argv);self.assertIn('--ignore-existing',argv);self.assertIn('--immutable',argv)
        self.assertEqual(argv[argv.index('--max-transfer')+1],'0B');self.assertEqual(argv[argv.index('--cutoff-mode')+1],'HARD')
        self.assertNotIn('BROADCAST_RCLONE_CONFIG',options['env']);self.assertEqual(options['stderr'],subprocess.PIPE)
    def test_access_marker_binds_existing_station_and_library_without_drive_access(self):
        expected={'version':1,'serviceId':332,'libraryFolderId':'test_library_123456','destinationHost':c.HOST,'destinationPort':2121,'mediaRoot':''}
        def runner(argv,**kwargs):return subprocess.CompletedProcess(argv,0,json.dumps(expected).encode(),b'')
        remote=c.RcloneRemote('/private/rclone','/private/config','/public/ca','/private/work',runner)
        remote.check_marker('test_library_123456')
        with self.assertRaisesRegex(c.CleanupError,'access_marker_scope_mismatch'):remote.check_marker('other_library_123456')
    def test_remote_error_never_exposes_provider_output(self):
        remote=c.RcloneRemote('/private/rclone','/private/config','/public/ca','/private/work',lambda argv,**kw:subprocess.CompletedProcess(argv,1,b'PRIVATE_AUDIO_TITLE',b'PRIVATE_PASSWORD'))
        with self.assertRaises(c.CleanupError) as caught:remote.invoke(['lsjson','shoutstream-ftps:'])
        self.assertEqual(str(caught.exception),'private_transfer_failed')

class AudioTests(unittest.TestCase):
    def test_mpeg_hash_ignores_only_metadata_and_detects_audio_changes(self):
        from mutagen.id3 import ID3,TIT2
        payload=(b'\xff\xfb\x90\x64'+b'\0'*413)*20
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'fixture.mp3';path.write_bytes(payload);before=c.mpeg_hash(path)
            tags=ID3();tags.add(TIT2(encoding=1,text=['عنوان تجريبي']));tags.save(path,v2_version=3)
            self.assertEqual(c.mpeg_hash(path),before)
            with path.open('r+b') as stream:stream.seek(-100,os.SEEK_END);stream.write(b'changed audio')
            self.assertNotEqual(c.mpeg_hash(path),before)

if __name__=='__main__':unittest.main()
