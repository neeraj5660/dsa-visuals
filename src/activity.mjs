const enc=new TextEncoder();
const now=()=>Math.floor(Date.now()/1000);
export const istDay=(ts=now())=>new Date((ts+19800)*1000).toISOString().slice(0,10);
const hex=x=>Array.from(new Uint8Array(x),b=>b.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const token=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const DEMO_EVENTS=new Set(['demo.view','plans.view','plan.select','sort.start','sort.complete','math.start','math.complete']);
const FEATURES={sort:new Set(['bubble','merge','heap','quick']),math:new Set(['factorial','power2','fibonacci','square'])};
const q=(e,s,...args)=>e.DB.prepare(s).bind(...args);
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function recordAccountActivity(e,id,event){
 if(!['account.redeem','account.login'].includes(event))throw Error('Invalid account event');
 const t=now();await q(e,'INSERT INTO pilot_activity(id,ts,day,account_id,event) VALUES(?,?,?,?,?)',random(),t,istDay(t),id,event).run();
}
export async function telemetry(req,e){
 if(e.ACCOUNT_MODE!=='pilot'||!e.DB||!token(e.PILOT_OWNER_KEY))return json({enabled:false},req.method==='GET'?200:503);
 if(req.method==='GET')return json({enabled:true});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('origin')!==new URL(req.url).origin)return json({error:'Same-origin required'},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return json({error:'JSON required'},415);
 const raw=await req.text();if(raw.length>2048)return json({error:'Too large'},413);
 let v;try{v=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 if(!v||v.consent!==true||!DEMO_EVENTS.has(v.event)||!token(v.visitor)||!token(v.id))return json({error:'Invalid event'},400);
 const arena=v.event.split('.')[0];
 let features=[];
 if(v.features!==undefined){
  if(!FEATURES[arena]||!Array.isArray(v.features)||v.features.length>3||v.features.length<2||new Set(v.features).size!==v.features.length||!v.features.every(f=>FEATURES[arena].has(f)))return json({error:'Invalid feature selection'},400);
  features=v.features;
 }
 if(v.duration_ms!==undefined&&(!v.event.endsWith('.complete')||!Number.isInteger(v.duration_ms)||v.duration_ms<0||v.duration_ms>86400000))return json({error:'Invalid duration'},400);
 const t=now(),day=istDay(t),bucket=await hash(e.PILOT_OWNER_KEY+':telemetry:'+String(req.headers.get('cf-connecting-ip')||'unknown')+':'+Math.floor(t/600));
 const limit=await q(e,'INSERT INTO pilot_rate(bucket,count,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count',bucket,(Math.floor(t/600)+1)*600).first();
 if(limit.count>300)return json({error:'Rate limited'},429);
 const visitor=await hash(e.PILOT_OWNER_KEY+':visitor:'+day+':'+v.visitor);
 const id=await hash(e.PILOT_OWNER_KEY+':event:'+day+':'+v.id);
 await q(e,'INSERT OR IGNORE INTO pilot_activity(id,ts,day,visitor_day,event) VALUES(?,?,?,?,?)',id,t,day,visitor,v.event).run();
 let featureRecorded=null;
 if(features.length){
  try{
   await e.DB.batch(features.map(f=>q(e,'INSERT OR IGNORE INTO pilot_feature_activity(event_id,day,event,feature,duration_ms) SELECT id,day,event,?,? FROM pilot_activity WHERE id=? AND event=?',f,v.duration_ms??null,id,v.event)));
   featureRecorded=true;
  }catch{featureRecorded=false}
 }
 return json({accepted:true,featureRecorded});
}
export async function activityReport(e,days,offset=0){
 if(![1,7,30].includes(days))days=7;
 const t=now()-(offset===1?days*86400:0),end=istDay(t),start=istDay(t-(days-1)*86400);
 const events={'demo_views':'demo.view','plan_views':'plans.view','plan_selects':'plan.select','sort_starts':'sort.start','sort_completions':'sort.complete','math_starts':'math.start','math_completions':'math.complete','registrations':'account.redeem','logins':'account.login'};
 const sums=Object.entries(events).map(([k,v])=>"SUM(CASE WHEN event='"+v+"' THEN 1 ELSE 0 END) AS "+k).join(',');
 const rows=(await q(e,"SELECT day,COUNT(DISTINCT CASE WHEN event IN ('demo.view','plans.view') THEN visitor_day END) AS visitor_days,COUNT(DISTINCT account_id) AS active_accounts,"+sums+" FROM pilot_activity WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day",start,end).all()).results;
 const keys=['visitor_days','active_accounts',...Object.keys(events)],byDay=new Map(rows.map(r=>[r.day,r]));
 const daily=Array.from({length:days},(_,i)=>{const day=istDay(t-(days-1-i)*86400);return {day,...Object.fromEntries(keys.map(k=>[k,Number(byDay.get(day)?.[k]||0)]))}});
 const totals=Object.fromEntries(keys.map(k=>[k,daily.reduce((s,r)=>s+r[k],0)]));
 const distinct=await q(e,'SELECT COUNT(DISTINCT account_id) AS n FROM pilot_activity WHERE day BETWEEN ? AND ? AND account_id IS NOT NULL',start,end).first();
 totals.active_accounts=Number(distinct.n||0);
 const recent=(await q(e,"SELECT p.ts,p.event,a.label FROM pilot_activity p JOIN pilot_accounts a ON a.id=p.account_id WHERE p.day BETWEEN ? AND ? ORDER BY p.ts DESC,p.id LIMIT 50",start,end).all()).results;
 return {start,end,days,timezone:'Asia/Kolkata',totals,daily,recent,visitor_definition:'Opt-in browser-days; not unique people. Demo events are client-reported.',active_definition:'Distinct pilot accounts with successful sign-in or redemption in period; not online presence.'};
}

export async function productReport(e,days){
 if(![1,7,30].includes(days))days=7;
 const t=now(),start=istDay(t-(days-1)*86400),end=istDay(t);
 const recent=await q(e,'SELECT COUNT(DISTINCT visitor_day) AS browsers,COUNT(DISTINCT account_id) AS accounts FROM pilot_activity WHERE ts>=?',t-300).first();
 const exists=await q(e,"SELECT name FROM sqlite_master WHERE type='table' AND name='pilot_feature_activity'").first();
 if(!exists)return {enabled:false,start,end,recent,features:[]};
 const rows=(await q(e,"SELECT feature,SUM(CASE WHEN event LIKE '%.start' THEN 1 ELSE 0 END) AS starts,SUM(CASE WHEN event LIKE '%.complete' THEN 1 ELSE 0 END) AS completions,AVG(CASE WHEN event LIKE '%.complete' THEN duration_ms END) AS avg_ms,COUNT(CASE WHEN event LIKE '%.complete' THEN duration_ms END) AS timed_runs FROM pilot_feature_activity WHERE day BETWEEN ? AND ? GROUP BY feature ORDER BY starts DESC,feature",start,end).all()).results;
 const features=Object.entries(FEATURES).flatMap(([arena,set])=>[...set].map(feature=>({arena,feature,starts:0,completions:0,avg_ms:null,timed_runs:0,...rows.find(r=>r.feature===feature)})));
 return {enabled:true,start,end,recent,features};
}
