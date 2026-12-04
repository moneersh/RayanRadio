#!/usr/bin/env python3
"""One reviewed, exact-path service-332 metadata migration; no Drive operations.

Public output is aggregate JSON only. All provider output, credentials and audio
stay in a private ephemeral worker. Originals are retained in hidden FTPS backups.
A pair of FTP renames is recoverable, but is not a two-path atomic transaction.
"""
from __future__ import annotations
import argparse, configparser, hashlib, json, os, re, shutil, signal, stat, subprocess, sys, tempfile, unicodedata, uuid
from pathlib import Path, PurePosixPath

SERVICE_ID=332
REMOTE='shoutstream-ftps'
HOST='broadcast.shoutstream.co.uk'
PORT=2121
EXPECTED_COUNTS={'Modern_Tarab':30,'Mountain_Heritage':25,'Gulf':20,'Classic_Tarab':9,'Lebanese_Variety':26,'Fairuz':69,'General':17}
BACKUP_ROOT='.rayan-music-metadata-backup'
TEMP_ROOT='.rayan-music-metadata-tmp'
MAXIMUM_NEW_BYTES=1_800_000_000
QUOTA_BYTES=10_000_000_000
RESERVE_BYTES=1_000_000_000
REPO=Path(__file__).resolve().parents[2]

class CleanupError(Exception):
    """Only an allowlisted-style code may leave the private worker."""
    def __init__(self,code):
        assert re.fullmatch(r'[a-z0-9_]+',code)
        self.code=code
        super().__init__(code)

def require(condition,code):
    if not condition:raise CleanupError(code)

def canonical(value):return unicodedata.normalize('NFC',value).casefold()
def digest_bytes(value):return hashlib.sha256(value).hexdigest()
def plan_digest(plan):
    return digest_bytes(json.dumps({k:v for k,v in plan.items() if k!='plan_sha256'},sort_keys=True,separators=(',',':'),ensure_ascii=False).encode())

def safe_relative(value,hidden=False):
    require(isinstance(value,str) and value and len(value.encode())<2048,'unsafe_path')
    parts=value.split('/')
    require(not value.startswith('/') and ':' not in value and '\\' not in value and all(p not in {'','.','..'} for p in parts),'unsafe_path')
    require(not any(ord(ch)<32 or ord(ch)==127 for ch in value),'unsafe_path')
    require(hidden or not any(p.startswith('.') for p in parts),'unsafe_path')
    return value

def validate_plan(plan):
    require(isinstance(plan,dict) and plan.get('version')==1 and plan.get('service_id')==SERVICE_ID,'invalid_plan_scope')
    require(plan.get('remote')==REMOTE and plan.get('host')==HOST and plan.get('port')==PORT and plan.get('media_root')=='','invalid_plan_scope')
    require(plan.get('maximum_new_bytes')==MAXIMUM_NEW_BYTES,'invalid_plan_budget')
    require(plan.get('plan_sha256')==plan_digest(plan),'plan_digest_mismatch')
    files=plan.get('files');require(isinstance(files,list) and len(files)==196,'exact_196_tracks_required')
    counts={k:0 for k in EXPECTED_COUNTS};oldkeys=set();newkeys=set();ids=set();total=0
    for row in files:
        require(isinstance(row,dict) and row.get('category') in counts,'invalid_plan_category')
        category=row['category'];counts[category]+=1
        require(isinstance(row.get('id'),str) and re.fullmatch(r'\d{4}',row['id']) and row['id'] not in ids,'invalid_plan_id');ids.add(row['id'])
        for field,seen in [('old_path',oldkeys),('new_path',newkeys)]:
            value=safe_relative(row.get(field));parts=value.split('/')
            require(len(parts)==3 and parts[:2]==['Music',category] and parts[2].lower().endswith('.mp3'),'path_outside_exact_music_category')
            key=canonical(value);require(key not in seen,'ambiguous_plan_paths');seen.add(key)
        require(row['old_path']!=row['new_path'],'unchanged_plan_path')
        for field in ['old_md5','new_md5']:require(isinstance(row.get(field),str) and re.fullmatch('[a-f0-9]{32}',row[field]),'invalid_plan_hash')
        for field in ['old_sha256','new_sha256','mpeg_sha256']:require(isinstance(row.get(field),str) and re.fullmatch('[a-f0-9]{64}',row[field]),'invalid_plan_hash')
        for field in ['old_bytes','new_bytes','mpeg_bytes']:
            require(type(row.get(field)) is int and 1<row[field]<500_000_000,'invalid_plan_size')
        require(row.get('id3v2_major') in (3,4),'invalid_tag_version')
        require(type(row.get('clear_album_artist')) is bool and type(row.get('remove_artwork')) is bool,'invalid_tag_action')
        tags=row.get('tags');require(isinstance(tags,dict) and set(tags)=={'title','artist','album'} and isinstance(tags['title'],str) and tags['title'].strip(),'invalid_tag_values')
        for name,value in tags.items():require(value is None or isinstance(value,str) and value.strip() and not any(ord(c)<32 for c in value),'invalid_tag_values')
        require(isinstance(row.get('retained_artwork_sha256'),list) and all(re.fullmatch('[a-f0-9]{64}',h) for h in row['retained_artwork_sha256']),'invalid_artwork_hash')
        total+=row['new_bytes']
    require(counts==EXPECTED_COUNTS and not oldkeys.intersection(newkeys),'plan_scope_or_collision')
    require(total<=MAXIMUM_NEW_BYTES and total==plan.get('expected_new_bytes'),'new_bytes_budget_exceeded')
    require(sum(f['remove_artwork'] for f in files)==5,'exact_five_artwork_removals_required')
    return plan

def full_hash(path):
    a=hashlib.md5();b=hashlib.sha256();size=0
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):a.update(block);b.update(block);size+=len(block)
    return {'md5':a.hexdigest(),'sha256':b.hexdigest(),'bytes':size}

def footer_v1(path):
    with Path(path).open('rb') as stream:
        if Path(path).stat().st_size<128:return None
        stream.seek(-128,os.SEEK_END);data=stream.read(128)
        return data if data[:3]==b'TAG' else None

def mpeg_hash(path):
    from mutagen.mp3 import MP3
    audio=MP3(path);start=int(audio.info.frame_offset);end=Path(path).stat().st_size-(128 if footer_v1(path) else 0)
    require(0<=start<end,'invalid_mpeg_range');h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        stream.seek(start);left=end-start
        while left:
            block=stream.read(min(left,1024*1024));require(bool(block),'short_mpeg_payload');h.update(block);left-=len(block)
    return h.hexdigest(),end-start

def assert_expected(path,row,kind):
    actual=full_hash(path)
    require(actual=={'md5':row[kind+'_md5'],'sha256':row[kind+'_sha256'],'bytes':row[kind+'_bytes']},kind+'_content_drift')
    require(mpeg_hash(path)==(row['mpeg_sha256'],row['mpeg_bytes']),'mpeg_payload_drift')
    return actual

def load_tags(path):
    from mutagen.id3 import ID3,ID3NoHeaderError
    try:return ID3(path,translate=False,load_v1=False)
    except ID3NoHeaderError:return ID3()

def tag_snapshot(tags,exclude=()):
    values={}
    for key,frame in tags.items():
        if frame.FrameID in exclude:continue
        if frame.FrameID=='APIC':values[key]=(frame.mime,int(frame.type),frame.desc,digest_bytes(frame.data))
        else:values[key]=frame.pprint()
    values['unknown']=[digest_bytes(frame) for frame in getattr(tags,'unknown_frames',[])]
    return values

def rebuild_metadata(source,destination,row):
    """Same deterministic, verified implementation used for the reviewed copies."""
    import mutagen
    from mutagen.id3 import TIT2,TPE1,TALB
    require(mutagen.version_string=='1.47.0','mutagen_147_required')
    require(not Path(destination).exists(),'local_destination_exists')
    assert_expected(source,row,'old');shutil.copyfile(source,destination)
    tags=load_tags(destination);excluded={'TIT2','TPE1','TALB'}
    if row['clear_album_artist']:excluded.add('TPE2')
    if row['remove_artwork']:excluded.add('APIC')
    protected=tag_snapshot(tags,excluded);footer=footer_v1(source)
    classes={'title':('TIT2',TIT2),'artist':('TPE1',TPE1),'album':('TALB',TALB)}
    for label,(frame,cls) in classes.items():
        tags.delall(frame);content=row['tags'][label]
        if content:tags.add(cls(encoding=1 if row['id3v2_major']==3 else 3,text=[content]))
    if row['clear_album_artist']:tags.delall('TPE2')
    if row['remove_artwork']:tags.delall('APIC')
    tags.save(destination,v1=0,v2_version=row['id3v2_major'],padding=lambda info:max(1024,min(info.padding,8192)))
    if footer:
        legacy=lambda s:(s or '').encode('latin-1','replace')[:30].ljust(30,b'\0')
        with Path(destination).open('ab') as stream:stream.write(b'TAG'+legacy(row['tags']['title'])+legacy(row['tags']['artist'])+legacy(row['tags']['album'])+footer[93:])
    after=load_tags(destination)
    require(tag_snapshot(after,excluded)==protected,'unrelated_tag_changed')
    for label,(frame,_) in classes.items():
        actual=[str(v) for obj in after.getall(frame) for v in obj.text]
        require(actual==([row['tags'][label]] if row['tags'][label] else []),'rebuilt_core_tag_mismatch')
    require([digest_bytes(p.data) for p in after.getall('APIC')]==row['retained_artwork_sha256'],'artwork_payload_changed')
    assert_expected(destination,row,'new')
    return destination

def private_owned_file(path):
    info=Path(path).lstat()
    require(stat.S_ISREG(info.st_mode) and not Path(path).is_symlink() and info.st_uid==os.getuid() and info.st_mode&0o077==0,'private_owned_file_required')
    return Path(path).read_text()

def ftp_only_config(raw):
    require(isinstance(raw,str) and 0<len(raw)<=1_048_576,'private_config_required')
    parser=configparser.ConfigParser(interpolation=None,strict=True)
    try:parser.read_string(raw)
    except configparser.Error:raise CleanupError('invalid_private_config') from None
    require(REMOTE in parser,'ftp_remote_missing');section=parser[REMOTE]
    exact={'type':'ftp','host':HOST,'port':str(PORT),'explicit_tls':'true','tls':'false','no_check_certificate':'false'}
    for key,expected in exact.items():require(section.get(key,'').strip()==expected,'unsafe_ftp_transport')
    require(not parser.defaults(),'config_defaults_not_permitted')
    # Do not pass Drive credentials, proxy overrides, weakened TLS or config aliases.
    allowed=set(exact)|{'user','pass','description','encoding','disable_epsv','disable_mlsd','writing_mdtm','disable_tls13','concurrency','tls_cache_size','idle_timeout','close_timeout','shut_timeout','force_list_hidden'}
    require(set(section).issubset(allowed),'unexpected_ftp_setting')
    for key in ['user','pass']:
        value=section.get(key,'');require(value and value==value.strip() and len(value)<1024 and not any(ord(c)<32 for c in value),'ftp_credentials_missing')
    for key in ['disable_epsv','disable_mlsd','writing_mdtm','disable_tls13','force_list_hidden']:
        if key in section:require(section[key] in {'true','false'},'invalid_ftp_setting')
    for value in section.values():
        require(not any(ord(ch)<32 for ch in value),'invalid_ftp_setting')
    lines=['['+REMOTE+']']
    lines += [key+' = '+section[key] for key in sorted(section)]
    return '\n'.join(lines)+'\n'

class RcloneRemote:
    def __init__(self,binary,config,ca_file,workspace,run=subprocess.run):
        self.binary=str(binary);self.config=str(config);self.ca_file=str(ca_file);self.work=Path(workspace);self.runner=run
        self.base=['--config',self.config,'--ca-cert',self.ca_file,'--contimeout','20s','--timeout','90s','--retries','1','--low-level-retries','1','--transfers','1','--checkers','1','--stats','0','--log-level','ERROR','--inplace=false']
        self.environment={k:os.environ[k] for k in ['PATH','HOME','LANG','LC_ALL','TMPDIR'] if k in os.environ}
    def invoke(self,args,missing=False):
        try:result=self.runner([self.binary,*args,*self.base],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=self.environment,timeout=660,check=False)
        except Exception:raise CleanupError('private_transfer_failed') from None
        if result.returncode:
            if missing and result.returncode in (3,4):return None
            raise CleanupError('private_transfer_failed')
        require(len(result.stdout)<=16*1024*1024,'provider_response_too_large')
        return result.stdout
    def path(self,value=''):
        if value:safe_relative(value,hidden=True)
        return REMOTE+':'+value
    def capabilities(self):
        try:features=json.loads(self.invoke(['backend','features',self.path()]))
        except (ValueError,TypeError):raise CleanupError('invalid_remote_features') from None
        require(features.get('Features',{}).get('Move') is True,'server_side_move_required')
    def check_marker(self,library_folder_id):
        require(isinstance(library_folder_id,str) and re.fullmatch('[A-Za-z0-9_-]{10,200}',library_folder_id),'library_scope_required')
        raw=self.invoke(['cat',self.path('.rayan-sync-access'),'--head','4097'])
        require(len(raw)<=4096,'invalid_access_marker')
        try:marker=json.loads(raw)
        except (ValueError,TypeError):raise CleanupError('invalid_access_marker') from None
        require(marker=={'version':1,'serviceId':SERVICE_ID,'libraryFolderId':library_folder_id,'destinationHost':HOST,'destinationPort':PORT,'mediaRoot':''},'access_marker_scope_mismatch')
    def inventory(self):
        try:items=json.loads(self.invoke(['lsjson',self.path(),'--recursive','--no-mimetype','--no-modtime']))
        except (ValueError,TypeError):raise CleanupError('invalid_remote_inventory') from None
        require(isinstance(items,list) and len(items)<=100_000,'invalid_remote_inventory')
        seen={};used=0
        for item in items:
            require(isinstance(item,dict) and type(item.get('IsDir')) is bool,'invalid_remote_inventory')
            relative=safe_relative(item.get('Path'),hidden=True);key=canonical(relative)
            require(key not in seen,'ambiguous_remote_paths');seen[key]=item
            if not item['IsDir']:
                require(type(item.get('Size')) is int and item['Size']>=0,'unknown_remote_size');used+=item['Size']
        return seen,used
    def stat(self,relative):
        raw=self.invoke(['lsjson',self.path(relative),'--stat','--no-mimetype','--no-modtime'],missing=True)
        if raw is None:return None
        try:item=json.loads(raw)
        except (ValueError,TypeError):raise CleanupError('invalid_remote_stat') from None
        require(isinstance(item,dict) and type(item.get('IsDir')) is bool,'invalid_remote_stat')
        require(not item['IsDir'] and type(item.get('Size')) is int and item['Size']>=0,'remote_file_required')
        return item
    def download(self,relative,destination,limit):
        require(not Path(destination).exists(),'local_destination_exists')
        self.invoke(['copyto',self.path(relative),str(destination),'--immutable','--ignore-existing','--max-transfer',str(limit+65536)+'B','--cutoff-mode','HARD'])
    def upload(self,source,relative,limit):
        require(self.stat(relative) is None,'remote_destination_exists')
        self.invoke(['copyto',str(source),self.path(relative),'--immutable','--ignore-existing','--max-transfer',str(limit+65536)+'B','--cutoff-mode','HARD'])
    def move(self,source,destination):
        require(self.stat(source) is not None,'remote_source_missing')
        require(self.stat(destination) is None,'remote_destination_exists')
        # Pinned FTP Move uses Rename. A generic transfer fallback cannot finish
        # any approved file under this zero-byte HARD transfer allowance (pinned 1.73.1 checks >=0).
        self.invoke(['moveto',self.path(source),self.path(destination),'--immutable','--ignore-existing','--max-transfer','0B','--cutoff-mode','HARD'])
        require(self.stat(source) is None and self.stat(destination) is not None,'remote_move_not_completed')
    def remove_pending(self,relative):
        require(relative.startswith(TEMP_ROOT+'/') and relative.endswith('.incomplete'),'pending_delete_scope')
        self.invoke(['deletefile',self.path(relative)])

class CleanupEngine:
    def __init__(self,plan,remote,workspace,rebuild=rebuild_metadata):
        self.plan=plan;self.remote=remote;self.work=Path(workspace);self.rebuild=rebuild
        self.scope=plan['plan_sha256'];self.run_id=uuid.uuid4().hex
        self.prepared=[]
    def paths(self,row):
        return {'old':row['old_path'],'new':row['new_path'],'backup':BACKUP_ROOT+'/'+self.scope+'/'+row['old_path'],'temp':TEMP_ROOT+'/'+self.scope+'/'+row['id']+'.incomplete'}
    def verify_remote(self,path,row,kind,keep=None):
        info=self.remote.stat(path)
        if info is None:return False
        require(info['Size']==row[kind+'_bytes'],kind+'_content_drift')
        target=Path(keep) if keep is not None else self.work/('proof-'+uuid.uuid4().hex)
        try:
            self.remote.download(path,target,row[kind+'_bytes']);assert_expected(target,row,kind)
        finally:
            if keep is None:target.unlink(missing_ok=True)
        return True
    def observe(self,row,keep_original=None):
        paths=self.paths(row);state={}
        state['old']=self.verify_remote(paths['old'],row,'old',keep=keep_original)
        state['backup']=self.verify_remote(paths['backup'],row,'old',keep=keep_original if not state['old'] else None)
        require(state['old'] or state['backup'],'original_and_backup_missing')
        state['new']=self.verify_remote(paths['new'],row,'new')
        require(not state['new'] or state['backup'],'target_without_verified_backup')
        state['partial_pending']=False
        try:state['temp']=self.verify_remote(paths['temp'],row,'new')
        except CleanupError as error:
            if error.code not in {'new_content_drift','mpeg_payload_drift'}:raise
            # It belongs to this exact immutable plan namespace. Preserve any
            # interrupted/foreign partial by quarantine; never overwrite it.
            state['temp']=False;state['partial_pending']=True
        return state
    def preflight(self):
        self.remote.capabilities();inventory,used=self.remote.inventory()
        approved={canonical(row[key]) for row in self.plan['files'] for key in ['old_path','new_path']}
        audio_extensions={'.mp3','.aac','.m4a','.ogg','.opus','.flac','.wav','.wma'}
        for key,item in inventory.items():
            relative=item['Path']
            if not item['IsDir'] and relative.startswith('Music/') and not any(part.startswith('.') for part in relative.split('/')) and PurePosixPath(relative).suffix.lower() in audio_extensions:
                require(key in approved,'unexpected_active_music_file')
        # Canonical collisions with an exact approved path may not select a
        # similarly spelled existing object silently.
        for row in self.plan['files']:
            for path in self.paths(row).values():
                existing=inventory.get(canonical(path))
                if existing:require(existing['Path']==path and not existing['IsDir'],'remote_path_alias_or_directory')
        additional=0
        for row in self.plan['files']:
            paths=self.paths(row)
            oldlocal=self.work/(row['id']+'.old.mp3');newlocal=self.work/(row['id']+'.new.mp3')
            state=self.observe(row,keep_original=oldlocal)
            assert_expected(oldlocal,row,'old');self.rebuild(oldlocal,newlocal,row)
            assert_expected(newlocal,row,'new')
            if not state['new'] and not state['temp']:additional+=row['new_bytes']
            self.prepared.append((row,oldlocal,newlocal,state))
        require(used+additional+max(f['old_bytes'] for f in self.plan['files'])+RESERVE_BYTES<=QUOTA_BYTES,'remote_quota_reserve_exceeded')
        return {'tracks':len(self.prepared),'already_complete':sum(s['new'] and not s['old'] for _,_,_,s in self.prepared),'remaining':sum(not s['new'] or s['old'] for _,_,_,s in self.prepared),'verified_originals':len(self.prepared),'partial_pending_files':sum(s['partial_pending'] for _,_,_,s in self.prepared),'expected_new_bytes':self.plan['expected_new_bytes'],'current_remote_bytes':used,'maximum_additional_bytes':additional}
    def rollback(self,row,oldlocal):
        paths=self.paths(row)
        # Never overwrite any old or new path. A verified backup stays retained.
        if self.remote.stat(paths['old']) is not None:
            self.verify_remote(paths['old'],row,'old');return
        require(self.verify_remote(paths['backup'],row,'old'),'rollback_backup_missing')
        temporary=TEMP_ROOT+'/'+self.scope+'/'+row['id']+'-rollback-'+self.run_id+'.incomplete'
        self.remote.upload(oldlocal,temporary,row['old_bytes'])
        require(self.verify_remote(temporary,row,'old'),'rollback_upload_missing')
        self.remote.move(temporary,paths['old'])
        require(self.verify_remote(paths['old'],row,'old'),'rollback_verification_failed')
    def apply_one(self,row,oldlocal,newlocal):
        paths=self.paths(row);state=self.observe(row)
        if state['new'] and not state['old']:
            if state['temp']:self.remote.remove_pending(paths['temp'])
            return 'already_complete'
        try:
            if state['partial_pending']:
                quarantine=TEMP_ROOT+'/'+self.scope+'/quarantine/'+row['id']+'-'+self.run_id+'.incomplete'
                self.remote.move(paths['temp'],quarantine)
            if not state['new'] and not state['temp']:
                self.remote.upload(newlocal,paths['temp'],row['new_bytes'])
                require(self.verify_remote(paths['temp'],row,'new'),'uploaded_pending_missing')
            # Re-read the exact source immediately before any visible move.
            if state['old']:
                require(self.verify_remote(paths['old'],row,'old'),'original_missing_before_move')
                backup=paths['backup'] if not state['backup'] else BACKUP_ROOT+'/'+self.scope+'/retry/'+row['id']+'-'+self.run_id+'.original'
                self.remote.move(paths['old'],backup)
                require(self.verify_remote(backup,row,'old'),'backup_verification_failed')
            require(self.verify_remote(paths['backup'],row,'old'),'verified_backup_required')
            if not state['new']:
                require(self.verify_remote(paths['temp'],row,'new'),'verified_pending_required')
                self.remote.move(paths['temp'],paths['new'])
            require(self.verify_remote(paths['new'],row,'new'),'published_file_missing')
            require(self.remote.stat(paths['old']) is None,'old_path_still_present')
            if self.remote.stat(paths['temp']) is not None:
                require(self.verify_remote(paths['temp'],row,'new'),'pending_content_drift');self.remote.remove_pending(paths['temp'])
            return 'updated'
        except BaseException as original_error:
            try:self.rollback(row,oldlocal)
            except BaseException:raise CleanupError('rollback_required_backup_retained') from None
            if isinstance(original_error,CleanupError):raise original_error
            raise CleanupError('apply_interrupted_original_restored') from None
    def apply(self):
        require(len(self.prepared)==len(self.plan['files']),'full_preflight_required')
        complete=0;updated=0
        for row,oldlocal,newlocal,_ in self.prepared:
            result=self.apply_one(row,oldlocal,newlocal)
            complete+=result=='already_complete';updated+=result=='updated'
        # A final whole-scope check is part of success; the original backups stay.
        for row,_,_,_ in self.prepared:
            paths=self.paths(row)
            require(self.remote.stat(paths['old']) is None,'final_old_path_present')
            require(self.verify_remote(paths['new'],row,'new') and self.verify_remote(paths['backup'],row,'old'),'final_scope_verification_failed')
        return {'tracks':len(self.prepared),'updated':updated,'already_complete':complete,'verified_backups':len(self.prepared),'verified_cleaned_files':len(self.prepared)}

def cloud_gate(mode,environ,expected_digest,confirmed_digest):
    require(mode in {'plan','apply'} and environ.get('BROADCAST_EVENT_NAME')=='workflow_dispatch' and environ.get('BROADCAST_REF')=='refs/heads/main','manual_main_required')
    require(environ.get('BROADCAST_MEDIA_ROOT_VERIFIED')=='true' and environ.get('BROADCAST_MEDIA_ROOT','')=='','verified_ftp_home_root_required')
    if mode=='apply':require(confirmed_digest==expected_digest,'reviewed_plan_digest_required')

def verify_ca(path):
    trusted=REPO/'deployment/broadcast/public-ca/letsencrypt-yr2-chain.pem'
    require(Path(path).read_bytes()==trusted.read_bytes(),'reviewed_ca_bundle_required')
    # Reuse existing signature, validity and trust-anchor checks without a probe.
    code="import {readFileSync} from 'node:fs'; import {verifyOfficialChain} from './scripts/broadcast/check-ftps.mjs'; verifyOfficialChain(readFileSync(process.argv[1],'utf8'));"
    result=subprocess.run(['node','--input-type=module','-e',code,str(path)],cwd=REPO,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,check=False)
    require(result.returncode==0,'reviewed_ca_chain_invalid')

def main(argv=None):
    parser=argparse.ArgumentParser();parser.add_argument('--mode',choices=['plan','apply'],required=True);parser.add_argument('--config',type=Path,required=True);parser.add_argument('--plan',type=Path,required=True);parser.add_argument('--workspace',type=Path,required=True);parser.add_argument('--rclone',type=Path,required=True);parser.add_argument('--ca-file',type=Path,required=True);parser.add_argument('--plan-sha256')
    args=parser.parse_args(argv);workspace=None
    try:
        plan=validate_plan(json.loads(args.plan.read_text()))
        cloud_gate(args.mode,os.environ,plan['plan_sha256'],args.plan_sha256)
        private=ftp_only_config(private_owned_file(args.config));verify_ca(args.ca_file)
        root=Path(os.environ.get('RUNNER_TEMP','')).resolve(strict=True)
        require(args.workspace.is_absolute() and args.workspace.resolve().is_relative_to(root) and args.workspace.resolve()!=root,'private_runner_workspace_required')
        require(not args.workspace.exists() and not args.workspace.is_symlink(),'exclusive_workspace_required')
        args.workspace.mkdir(mode=0o700);workspace=args.workspace
        config=workspace/'ftp-only.conf'
        with config.open('x') as stream:os.chmod(config,0o600);stream.write(private)
        version=subprocess.run([str(args.rclone),'version'],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,check=False)
        require(version.returncode==0 and version.stdout.splitlines()[0]==b'rclone v1.73.1','pinned_rclone_required')
        require(shutil.disk_usage(workspace).free>sum(f['old_bytes']+f['new_bytes'] for f in plan['files'])+1_000_000_000,'private_runner_disk_reserve_required')
        remote=RcloneRemote(args.rclone,config,args.ca_file,workspace)
        remote.check_marker(os.environ.get('BROADCAST_LIBRARY_FOLDER_ID',''))
        engine=CleanupEngine(plan,remote,workspace)
        summary=engine.preflight()
        if args.mode=='apply':summary=engine.apply()
        print(json.dumps({'service_id':SERVICE_ID,'mode':args.mode,'status':'complete','plan_sha256':plan['plan_sha256'],**summary,'drive_operations':0,'audio_transcoded':False},sort_keys=True))
        return 0
    except BaseException as error:
        code=error.code if isinstance(error,CleanupError) else 'private_cleanup_failed'
        print(json.dumps({'service_id':SERVICE_ID,'mode':args.mode,'status':'failed','error':code,'drive_operations':0},sort_keys=True))
        return 1
    finally:
        if workspace is not None:shutil.rmtree(workspace)

if __name__=='__main__':
    signal.signal(signal.SIGTERM,lambda *_:(_ for _ in ()).throw(CleanupError('worker_terminated')))
    sys.exit(main())
