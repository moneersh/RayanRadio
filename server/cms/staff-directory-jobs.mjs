const missingTable=error=>/no such table:\s*(?:main\.)?newsroom_staff_/i.test(String(error?.message||''));
const currentProfile=`(kind!='contact' OR EXISTS(SELECT 1 FROM newsroom_staff_profiles current_profile WHERE current_profile.email=newsroom_staff_jobs.email AND current_profile.revision=newsroom_staff_jobs.profile_revision))`;

async function delivery(binding,row,signal) {
  const payload=JSON.parse(row.payload_json);
  const path=row.kind==='contact'?'/contact':'/submission-email';
  const response=await binding.fetch(new globalThis.Request('https://staff-directory.internal'+path,{method:'POST',redirect:'manual',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}));
  if(response.status!==200||!/^application\/json\b/i.test(response.headers.get('Content-Type')||'')){
    void response.body?.cancel().catch(()=>{});
    if(response.status===409)return {status:'ambiguous',lastError:'staff_directory_reconciliation_required'};
    if(response.status===400)return {status:'failed',lastError:'staff_directory_invalid'};
    return {status:'pending',lastError:'staff_directory_unavailable'};
  }
  const reader=response.body?.getReader();if(!reader)throw Error('staff_directory_invalid_response');
  const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
  let size=0,raw='';const decoder=new globalThis.TextDecoder('utf-8',{fatal:true});
  try{for(;;){const {value,done}=await reader.read();if(signal.aborted)throw Error('staff_directory_timeout');if(done)break;size+=value.byteLength;if(size>1024)throw Error('staff_directory_invalid_response');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
  finally{signal.removeEventListener('abort',cancel);void reader.cancel().catch(()=>{});}
  if(JSON.parse(raw).success!==true)throw Error('staff_directory_invalid_response');
  return {status:'completed',lastError:null};
}

/** A stable job ID is retained across response loss; provider receipts own deduplication. */
export function createStaffDirectoryJobs({now=Date.now,timeoutMs=20000,logger=globalThis.console}={}) {
  const drain=async(env,maximum=10)=>{
    if(!env.CMS_DB||typeof env.STAFF_DIRECTORY?.fetch!=='function')return {processed:0,configured:false};
    const q=(sql,...args)=>env.CMS_DB.prepare(sql).bind(...args);let processed=0;
    try{
      await q(`UPDATE newsroom_staff_jobs SET status=CASE WHEN NOT ${currentProfile} THEN 'superseded' WHEN attempts>=8 THEN 'ambiguous' ELSE 'pending' END,last_error=CASE WHEN attempts>=8 THEN 'staff_directory_reconciliation_required' ELSE last_error END,lease_token=NULL,lease_until=NULL,updated_at=? WHERE status='processing' AND lease_until<=?`,now(),now()).run();
      await q(`UPDATE newsroom_staff_jobs SET status='superseded',updated_at=? WHERE status='pending' AND NOT ${currentProfile}`,now()).run();
      for(let index=0;index<Math.min(20,Math.max(0,maximum));index++){
        const stamp=now(),token=globalThis.crypto.randomUUID();
        const row=await q(`UPDATE newsroom_staff_jobs SET status='processing',attempts=attempts+1,lease_token=?,lease_until=?,updated_at=? WHERE id=(SELECT id FROM newsroom_staff_jobs WHERE status='pending' AND attempts<8 AND next_attempt_at<=? AND ${currentProfile} ORDER BY created_at,id LIMIT 1) AND status='pending' AND ${currentProfile} RETURNING *`,token,stamp+120000,stamp,stamp).first();
        if(!row)break;processed++;
        const controller=new globalThis.AbortController();let timer,outcome={status:'pending',lastError:'staff_directory_unavailable'};
        try{
          outcome=await Promise.race([delivery(env.STAFF_DIRECTORY,row,controller.signal),new Promise((_,reject)=>{timer=globalThis.setTimeout(()=>{controller.abort();reject(Error('staff_directory_timeout'));},timeoutMs);})]);
        }catch{/* Retain the same ID and ask the private provider receipt on retry. */}
        finally{globalThis.clearTimeout(timer);controller.abort();}
        if(outcome.status==='pending'&&row.attempts>=8)outcome={status:'failed',lastError:'staff_directory_attempts_exhausted'};
        await q(`UPDATE newsroom_staff_jobs SET status=?,last_error=?,next_attempt_at=?,completed_at=?,updated_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND status='processing' AND lease_token=?`,outcome.status,outcome.lastError,now()+Math.min(3600000,60000*2**Math.min(row.attempts-1,6)),outcome.status==='completed'?now():null,now(),row.id,token).run();
      }
      return {processed,configured:true};
    }catch(error){if(!missingTable(error))logger.error(JSON.stringify({event:'cms_staff_directory_jobs_failed'}));return {processed,configured:true,unavailable:true};}
  };
  return {drain};
}
