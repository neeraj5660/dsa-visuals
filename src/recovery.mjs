// Read-only recovery verification. Never returns or stores credentials, bookmarks or customer rows.
const statuses=new Set(['verified','partial','unavailable']);
const accountId=/^[a-f0-9]{32}$/i, databaseId=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function recoveryConfigured(e){return e.ACCOUNT_MODE==='pilot'&&e.RECOVERY_MODE==='verify'&&!!e.DB&&accountId.test(e.RECOVERY_ACCOUNT_ID||'')&&databaseId.test(e.RECOVERY_DATABASE_ID||'')&&typeof e.RECOVERY_D1_READ_TOKEN==='string'&&e.RECOVERY_D1_READ_TOKEN.length>15}
async function bookmark(e,timestamp,fetcher){
 const url=new URL('https://api.cloudflare.com/client/v4/accounts/'+e.RECOVERY_ACCOUNT_ID+'/d1/database/'+e.RECOVERY_DATABASE_ID+'/time_travel/bookmark');
 if(timestamp)url.searchParams.set('timestamp',timestamp);
 try{const r=await fetcher(url.toString(),{method:'GET',headers:{Authorization:'Bearer '+e.RECOVERY_D1_READ_TOKEN,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)return false;
 const v=await r.json();return v.success===true&&typeof v.result?.bookmark==='string'&&v.result.bookmark.length>0;
 }catch{return false}
}
export async function recoveryCheck(e,{fetcher=fetch,clock=()=>Math.floor(Date.now()/1000),source='manual'}={}){
 if(!recoveryConfigured(e))return {configured:false,status:'not_configured',checkedAt:null};
 const t=clock(),historical=new Date((t-86400)*1000).toISOString();
 const [current,previous]=await Promise.all([bookmark(e,null,fetcher),bookmark(e,historical,fetcher)]);
 const status=current&&previous?'verified':current||previous?'partial':'unavailable';
 await e.DB.prepare("INSERT INTO pilot_audit(actor,action,target,created_at) VALUES('system',?,?,?)").bind('recovery.check.'+status,source==='scheduled'?'scheduled':'manual',t).run();
 return {configured:true,status,checkedAt:t,current,historical24h:previous};
}
export async function recoveryStatus(e){
 const history=(await e.DB.prepare("SELECT action,target,created_at FROM pilot_audit WHERE actor='system' AND action IN ('recovery.check.verified','recovery.check.partial','recovery.check.unavailable') ORDER BY created_at DESC,id DESC LIMIT 10").all()).results;
 const checks=history.map(x=>({status:x.action.slice('recovery.check.'.length),source:x.target==='scheduled'?'scheduled':'manual',checkedAt:x.created_at})).filter(x=>statuses.has(x.status));
 return {configured:recoveryConfigured(e),latest:checks[0]||null,history:checks,scope:'Time Travel bookmark availability only; no restore or independent backup performed.'};
}
