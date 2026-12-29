import {recoveryCheck,recoveryStatus} from './recovery.mjs';
import {subscriptionReport} from './subscriptions.mjs';
import {studioRoute} from './studio.mjs';
import {premiumRoute} from './premium.mjs';
import {assignmentRoute} from './learning.mjs';
import {recordAccountActivity,activityReport,productReport} from './activity.mjs';
const enc=new TextEncoder();
const now=()=>Math.floor(Date.now()/1000);
const hex=x=>Array.from(new Uint8Array(x),v=>v.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const plans=Object.freeze({free:[],pro:['arena.full','logic','export.standard'],creator:['arena.full','logic','export.standard','creator.studio','export.4k','branding'],classroom:['arena.full','logic','export.standard','classroom.roster']});
const COOKIE='__Host-dsa_pilot';
const out=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const ready=e=>e.ACCOUNT_MODE==='pilot'&&!!e.DB&&valid(e.PILOT_OWNER_KEY);
const q=(e,s,...args)=>e.DB.prepare(s).bind(...args);
const first=(e,s,...args)=>q(e,s,...args).first();
const run=(e,s,...args)=>q(e,s,...args).run();
const all=async(e,s,...args)=>(await q(e,s,...args).all()).results;
const cookie=(value,age)=>COOKIE+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
async function input(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))fail(415,'JSON required');
 const s=await req.text();if(s.length>4096)fail(413,'Request too large');let v;try{v=JSON.parse(s)}catch{fail(400,'Invalid JSON')}
 if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'JSON object required');return v;
}
async function throttle(req,e,name){
 const period=Math.floor(now()/600),ip=req.headers.get('cf-connecting-ip')||'unknown';
 const bucket=await digest(e.PILOT_OWNER_KEY+':'+name+':'+ip+':'+period);
 const r=await first(e,'INSERT INTO pilot_rate(bucket,count,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count',bucket,(period+1)*600);
 if(r.count>15)fail(429,'Too many attempts. Try again later.');
}
async function issue(e,account,role,expectedLoginHash=null){
 const t=random(),age=role==='owner'?3600:86400,tokenHash=await digest(t);
 if(role==='account'){
  const result=await run(e,"INSERT INTO pilot_sessions(id,account_id,role,expires_at) SELECT ?,id,'account',? FROM pilot_accounts WHERE id=? AND disabled=0 AND login_hash=?",tokenHash,now()+age,account,expectedLoginHash);
  if(result.meta.changes!==1)fail(401,'Credentials changed. Sign in again.');
 }else await run(e,'INSERT INTO pilot_sessions(id,account_id,role,expires_at) VALUES(?,?,?,?)',tokenHash,account,role,now()+age);
 return cookie(t,age);
}
async function session(req,e){
 const raw=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-dsa_pilot=([a-f0-9]{64})(?:;|$)/)?.[1];
 if(!raw)fail(401,'Sign in first.');
 const s=await first(e,'SELECT * FROM pilot_sessions WHERE id=? AND expires_at>?',await digest(raw),now());
 if(!s)fail(401,'Session expired.');
 if(s.role==='account'){
  const a=await first(e,'SELECT id,label,kind,plan,plan_expires,disabled FROM pilot_accounts WHERE id=?',s.account_id);
  if(!a||a.disabled)fail(403,'Account disabled.');s.account=a;
 }
 return s;
}
async function entitlement(e,a){
 let plan='free',expires=0;
 if(a.kind==='student'){
  const t=await first(e,"SELECT a.plan_expires FROM pilot_seats s JOIN pilot_accounts a ON a.id=s.teacher_id WHERE s.student_id=? AND s.active=1 AND a.disabled=0 AND a.plan='classroom' AND a.plan_expires>?",a.id,now());
  if(t){plan='pro';expires=t.plan_expires;}
 }else if(a.plan_expires>now()&&Object.hasOwn(plans,a.plan)){plan=a.plan;expires=a.plan_expires;}
 return {plan,expires,features:plans[plan],mode:'pilot'};
}
function label(v){if(typeof v!=='string'||!v.trim()||v.trim().length>60)fail(400,'Enter a short alias (1–60 characters).');return v.trim();}
async function invite(e,name,actor,teacherId=null){
 const id=random(),code=random(),created=now();
 const ops=[q(e,'INSERT INTO pilot_accounts(id,label,kind,invite_hash,invite_expires,created_at) VALUES(?,?,?,?,?,?)',id,label(name),teacherId?'student':'customer',await digest(code),created+86400,created)];
 if(teacherId)ops.push(q(e,'INSERT INTO pilot_seats(teacher_id,student_id,created_at) VALUES(?,?,?)',teacherId,id,created));
 ops.push(q(e,'INSERT INTO pilot_audit(actor,action,target,created_at) VALUES(?,?,?,?)',actor,teacherId?'student.invite':'account.invite',id,created));
 try{await e.DB.batch(ops)}catch(err){if(String(err).includes('SEAT_LIMIT_40'))fail(409,'Classroom capacity reached: 40 seats.');if(String(err).includes('CLASSROOM_INACTIVE'))fail(403,'Classroom inactive.');throw err;}
 return {id,inviteCode:code,expires:created+86400};
}
async function route(req,e){
 const u=new URL(req.url),p=u.pathname.slice('/api/accounts/'.length),m=req.method;
 if(p==='config'&&m==='GET')return out({enabled:ready(e),mode:ready(e)?'pilot':'disabled'});
 if(!ready(e))fail(503,'Pilot accounts not configured.');
 if(!['GET','POST'].includes(m))fail(405,'Method not allowed.');
 if(m==='POST'&&req.headers.get('origin')!==u.origin)fail(403,'Same-origin request required.');
 if(p==='owner/login'&&m==='POST'){
  await throttle(req,e,'owner');const v=await input(req);
  if(!valid(v.code)||await digest(v.code)!==await digest(e.PILOT_OWNER_KEY))fail(401,'Invalid credentials.');
  return out({role:'owner'},200,{'Set-Cookie':await issue(e,null,'owner')});
 }
 if(p==='redeem'&&m==='POST'){
  await throttle(req,e,'redeem');const v=await input(req);if(!valid(v.code))fail(401,'Invalid or expired invitation.');
  const key=random(),loginHash=await digest(key),a=await first(e,'UPDATE pilot_accounts SET login_hash=?,invite_hash=NULL,invite_expires=NULL WHERE invite_hash=? AND invite_expires>? AND login_hash IS NULL AND disabled=0 RETURNING id',loginHash,await digest(v.code),now());
  if(!a)fail(401,'Invalid or expired invitation.');
  const sessionCookie=await issue(e,a.id,'account',loginHash);
  // A replacement invitation for a previously redeemed account is a sign-in, not a new registration.
  const recovery=await first(e,"SELECT id FROM pilot_audit WHERE target=? AND action='account.recover' LIMIT 1",a.id).catch(()=>null);
  await recordAccountActivity(e,a.id,recovery?'account.login':'account.redeem').catch(()=>{});
  return out({loginKey:key,role:'account'},200,{'Set-Cookie':sessionCookie});
 }
 if(p==='login'&&m==='POST'){
  await throttle(req,e,'login');const v=await input(req);if(!valid(v.code))fail(401,'Invalid credentials.');
  const loginHash=await digest(v.code),a=await first(e,'SELECT id FROM pilot_accounts WHERE login_hash=? AND disabled=0',loginHash);
  if(!a)fail(401,'Invalid credentials.');
  const sessionCookie=await issue(e,a.id,'account',loginHash);
  await recordAccountActivity(e,a.id,'account.login').catch(()=>{});
  return out({role:'account'},200,{'Set-Cookie':sessionCookie});
 }
 const s=await session(req,e);
 if(p==='logout'&&m==='POST'){await run(e,'DELETE FROM pilot_sessions WHERE id=?',s.id);return out({ok:true},200,{'Set-Cookie':cookie('',0)});}
 if(p==='me'&&m==='GET')return out(s.role==='owner'?{role:'owner',mode:'pilot'}:{role:'account',account:{id:s.account.id,label:s.account.label,kind:s.account.kind},entitlement:await entitlement(e,s.account)});
 if(p==='feature'&&m==='GET'){if(s.role!=='account'||!(await entitlement(e,s.account)).features.includes(u.searchParams.get('name')))fail(403,'Feature not included in active pilot access.');return out({allowed:true,mode:'pilot'});}

 if(p.startsWith('studio/'))return studioRoute({req,e,s,p,m,entitlement,input,fail,out,throttle});
 if(p.startsWith('premium/'))return premiumRoute({e,s,p,m,u,entitlement,fail,out});
 if(p.startsWith('learning/'))return assignmentRoute({req,e,s,p,m,u,first,all,run,input,fail,out,now,random,valid});
 if(p.startsWith('support/')){
  if(s.role!=='account')fail(403,'Customer account required.');
  if(!await first(e,"SELECT name FROM sqlite_master WHERE type='table' AND name='pilot_support'"))fail(503,'Support database setup pending.');
  if(p==='support/list'&&m==='GET')return out({tickets:await all(e,'SELECT id,subject,message,state,reply,created_at,updated_at FROM pilot_support WHERE account_id=? ORDER BY created_at DESC,id LIMIT 50',s.account_id)});
  if(p==='support/create'&&m==='POST'){
   const v=await input(req),subject=typeof v.subject==='string'?v.subject.trim():'',message=typeof v.message==='string'?v.message.trim():'';
   if(!subject||subject.length>100||!message||message.length>1500)fail(400,'Enter a subject (1–100) and message (1–1500 characters).');
   const id=random(),t=now();
   const r=await run(e,"INSERT INTO pilot_support(id,account_id,subject,message,created_at,updated_at) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM pilot_support WHERE account_id=? AND created_at>?)<10",id,s.account_id,subject,message,t,t,s.account_id,t-86400);
   if(r.meta.changes!==1)fail(429,'Daily support ticket limit reached.');
   return out({id,ok:true},201);
  }
 }
 if(p.startsWith('owner/')){
  if(s.role!=='owner')fail(403,'Owner access required.');

  if(p==='owner/product'&&m==='GET')return out(await productReport(e,Number(u.searchParams.get('days'))));
  if(p==='owner/classrooms'&&m==='GET'){
   const classrooms=await all(e,"SELECT a.id,a.label,a.plan_expires,(SELECT COUNT(*) FROM pilot_seats s WHERE s.teacher_id=a.id AND s.active=1) AS used,(SELECT COUNT(*) FROM pilot_seats s JOIN pilot_accounts b ON b.id=s.student_id WHERE s.teacher_id=a.id AND s.active=1 AND b.disabled=0 AND b.login_hash IS NOT NULL) AS redeemed FROM pilot_accounts a WHERE a.kind='customer' AND a.plan='classroom' AND a.disabled=0 AND a.plan_expires>? ORDER BY a.plan_expires,a.id LIMIT 100",now());
   return out({classrooms,capacity:40,limit:100});
  }
  if(p==='owner/classroom-roster'&&m==='GET'){
   const id=u.searchParams.get('id');if(!valid(id))fail(400,'Invalid classroom.');
   const teacher=await first(e,"SELECT id,label,plan_expires FROM pilot_accounts WHERE id=? AND kind='customer' AND plan='classroom' AND disabled=0 AND plan_expires>?",id,now());
   if(!teacher)fail(404,'Active classroom not found.');
   const students=await all(e,"SELECT a.id,a.label,CASE WHEN a.login_hash IS NULL THEN 0 ELSE 1 END AS redeemed,a.disabled,(SELECT MAX(ts) FROM pilot_activity WHERE account_id=a.id) AS last_seen FROM pilot_seats s JOIN pilot_accounts a ON a.id=s.student_id WHERE s.teacher_id=? AND s.active=1 ORDER BY s.created_at,a.id",id);
   return out({teacher,students,capacity:40});
  }
  if(p.startsWith('owner/support')){
   if(!await first(e,"SELECT name FROM sqlite_master WHERE type='table' AND name='pilot_support'"))return out({enabled:false,tickets:[]});
   if(p==='owner/support'&&m==='GET'){
    const state=u.searchParams.get('state')||'all';if(!['all','open','in_progress','resolved'].includes(state))fail(400,'Invalid ticket status.');
    const page=Math.min(10000,Math.max(1,parseInt(u.searchParams.get('page')||'1',10)||1)),where=state==='all'?'':' WHERE t.state=?',args=state==='all'?[]:[state];
    const count=await first(e,'SELECT COUNT(*) AS n FROM pilot_support t'+where,...args);
    const tickets=await all(e,'SELECT t.id,t.subject,t.message,t.state,t.reply,t.created_at,t.updated_at,a.label FROM pilot_support t JOIN pilot_accounts a ON a.id=t.account_id'+where+' ORDER BY t.updated_at DESC,t.id LIMIT 25 OFFSET ?',...args,(page-1)*25);
    return out({enabled:true,tickets,total:Number(count.n),page,limit:25});
   }
   if(p==='owner/support/update'&&m==='POST'){
    const v=await input(req),reply=typeof v.reply==='string'?v.reply.trim():null;
    if(!valid(v.id)||!['open','in_progress','resolved'].includes(v.state)||reply===null||reply.length>1500)fail(400,'Invalid support update.');
    const r=await e.DB.batch([q(e,'UPDATE pilot_support SET state=?,reply=?,updated_at=? WHERE id=?',v.state,reply,now(),v.id),q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) SELECT 'owner',?,id,? FROM pilot_support WHERE id=?",'support.'+v.state,now(),v.id)]);
    if(r[0].meta.changes!==1)fail(404,'Ticket not found.');
    return out({ok:true});
   }
  }
  if(p==='owner/recovery'&&m==='GET')return out(await recoveryStatus(e));
  if(p==='owner/recovery/check'&&m==='POST'){await throttle(req,e,'recovery-check');return out(await recoveryCheck(e));}
  if(p==='owner/security'&&m==='GET'){
   const t=now(),v=await first(e,"SELECT SUM(CASE WHEN role='owner' AND expires_at>? THEN 1 ELSE 0 END) AS owner_sessions,SUM(CASE WHEN role='account' AND expires_at>? THEN 1 ELSE 0 END) AS account_sessions,SUM(CASE WHEN expires_at<=? THEN 1 ELSE 0 END) AS expired_sessions FROM pilot_sessions",t,t,t);
   return out({owner_sessions:Number(v.owner_sessions||0),account_sessions:Number(v.account_sessions||0),expired_sessions:Number(v.expired_sessions||0),owner_session_expires:s.expires_at,mfa:false});
  }
  if(p==='owner/revoke-other-sessions'&&m==='POST'){
   const r=await e.DB.batch([q(e,"DELETE FROM pilot_sessions WHERE role='owner' AND id<>?",s.id),q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) VALUES('owner','owner.sessions.revoke','other-owner-sessions',?)",now())]);
   return out({revoked:r[0].meta.changes});
  }
  if(p==='owner/cleanup-expired'&&m==='POST'){
   const t=now(),r=await e.DB.batch([q(e,'DELETE FROM pilot_sessions WHERE expires_at<=?',t),q(e,'DELETE FROM pilot_rate WHERE expires_at<=?',t),q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) VALUES('owner','maintenance.cleanup','expired-sessions-and-rate-buckets',?)",t)]);
   return out({sessions:r[0].meta.changes,rateBuckets:r[1].meta.changes});
  }
  if(p==='owner/test'&&m==='GET')return out({allowed:true,mode:'owner-test',expires:s.expires_at});
  if(p==='owner/test'&&m==='POST'){
   const v=await input(req);
   if(!valid(v.id)||!['sort.start','sort.complete','math.start','math.complete'].includes(v.event))fail(400,'Invalid owner test event.');
   const action='owner.test.'+v.event;
   if(v.event.endsWith('.complete')){
    const started=await first(e,"SELECT id FROM pilot_audit WHERE actor='owner' AND action=? AND target=?",action.replace('.complete','.start'),v.id);
    if(!started)fail(409,'Test start not found.');
   }
   await run(e,"INSERT INTO pilot_audit(actor,action,target,created_at) SELECT 'owner',?,?,? WHERE NOT EXISTS(SELECT 1 FROM pilot_audit WHERE actor='owner' AND action=? AND target=?)",action,v.id,now(),action,v.id);
   return out({accepted:true,mode:'owner-test'});
  }
  if(p==='owner/test-report'&&m==='GET'){
   const days=[1,7,30].includes(Number(u.searchParams.get('days')))?Number(u.searchParams.get('days')):7;
   const end=now(),start=Math.floor((end+19800)/86400)*86400-19800-(days-1)*86400;
   const counts=await all(e,"SELECT action,COUNT(*) AS n FROM pilot_audit WHERE actor='owner' AND action IN ('owner.test.sort.start','owner.test.sort.complete','owner.test.math.start','owner.test.math.complete') AND created_at>=? AND created_at<=? GROUP BY action",start,end);
   const totals=Object.fromEntries(['sort.start','sort.complete','math.start','math.complete'].map(k=>[k,Number(counts.find(r=>r.action==='owner.test.'+k)?.n||0)]));
   return out({totals,days,mode:'owner-test',timezone:'Asia/Kolkata'});
  }
  if(p==='owner/customers'&&m==='GET'){
   const search=(u.searchParams.get('q')||'').trim().slice(0,80),kind=u.searchParams.get('kind')||'all',plan=u.searchParams.get('plan')||'all',state=u.searchParams.get('state')||'all';
   if(!['all','customer','student'].includes(kind)||!['all','free','pro','creator','classroom'].includes(plan)||!['all','invited','active','expired','disabled'].includes(state))fail(400,'Invalid filters.');
   const page=Math.min(10000,Math.max(1,parseInt(u.searchParams.get('page')||'1',10)||1)),limit=25,t=now();
   const conditions=[],args=[];
   if(search){conditions.push("(instr(lower(label),lower(?))>0 OR instr(id,?)>0)");args.push(search,search)}
   if(kind!=='all'){conditions.push('kind=?');args.push(kind)}
   if(plan!=='all'){conditions.push('plan=?');args.push(plan)}
   if(state==='disabled')conditions.push('disabled=1');
   if(state==='invited')conditions.push('disabled=0 AND login_hash IS NULL');
   if(state==='active')conditions.push("disabled=0 AND login_hash IS NOT NULL AND (plan='free' OR plan_expires>?)"),args.push(t);
   if(state==='expired')conditions.push("disabled=0 AND login_hash IS NOT NULL AND plan<>'free' AND plan_expires<=?"),args.push(t);
   const where=conditions.length?' WHERE '+conditions.join(' AND '):'';
   const count=await first(e,'SELECT COUNT(*) AS n FROM pilot_accounts'+where,...args);
   const accounts=await all(e,"SELECT id,label,kind,plan,plan_expires,disabled,created_at,CASE WHEN login_hash IS NULL THEN 0 ELSE 1 END AS redeemed,(SELECT MAX(ts) FROM pilot_activity WHERE account_id=pilot_accounts.id) AS last_login FROM pilot_accounts"+where+' ORDER BY created_at DESC,id LIMIT ? OFFSET ?',...args,limit,(page-1)*limit);
   return out({accounts,total:Number(count.n),page,limit,definition:'Stored pilot plans; student inherited access is separate.'});
  }
  if(p==='owner/customer-activity'&&m==='GET'){
   const id=u.searchParams.get('id');if(!valid(id))fail(400,'Invalid account.');
   const a=await first(e,'SELECT id,label,kind,plan,plan_expires,disabled,created_at FROM pilot_accounts WHERE id=?',id);if(!a)fail(404,'Account not found.');
   const events=await all(e,'SELECT ts,event FROM pilot_activity WHERE account_id=? ORDER BY ts DESC,id LIMIT 100',id);
   const audit=await all(e,"SELECT action,created_at FROM pilot_audit WHERE target=? AND action NOT LIKE 'owner.test.%' ORDER BY id DESC LIMIT 100",id);
   return out({account:a,events,audit,definition:'Account sign-in/redemption and administrative actions only; anonymous demo activity is not linked to identities.'});
  }
  if(p==='owner/invite'&&m==='POST'){const v=await input(req);return out(await invite(e,v.label,'owner'),201);}
  if(p==='owner/subscriptions'&&m==='GET')return out(await subscriptionReport({e,u,first,all,now,fail}));
  if(p==='owner/renewals'&&m==='GET'){
   const t=now(),base=" FROM pilot_accounts WHERE kind='customer' AND disabled=0 AND plan IN ('pro','creator','classroom')";
   const totals=await first(e,"SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN plan_expires>? THEN 1 ELSE 0 END),0) AS active,COALESCE(SUM(CASE WHEN plan_expires>? AND plan_expires<=? THEN 1 ELSE 0 END),0) AS due7,COALESCE(SUM(CASE WHEN plan_expires>? AND plan_expires<=? THEN 1 ELSE 0 END),0) AS due30,COALESCE(SUM(CASE WHEN plan_expires<=? THEN 1 ELSE 0 END),0) AS expired"+base,t,t,t+7*86400,t,t+30*86400,t);
   const filter=u.searchParams.get('filter')||'due30';
   if(!['due7','due30','expired','all'].includes(filter))fail(400,'Invalid renewal filter.');
   const page=Math.min(10000,Math.max(1,parseInt(u.searchParams.get('page')||'1',10)||1)),where=filter==='expired'?' AND plan_expires<=?':filter==='all'?'':' AND plan_expires>? AND plan_expires<=?',args=filter==='expired'?[t]:filter==='all'?[]:[t,t+(filter==='due7'?7:30)*86400];
   const count=await first(e,'SELECT COUNT(*) AS n'+base+where,...args);
   const accounts=await all(e,'SELECT id,label,plan,plan_expires,CASE WHEN login_hash IS NULL THEN 0 ELSE 1 END AS redeemed'+base+where+' ORDER BY plan_expires,id LIMIT 25 OFFSET ?',...args,(page-1)*25);
   return out({totals,accounts,total:Number(count.n),page,limit:25,asOf:t,definition:'Manual pilot grants only. Includes pending invitations; not paid subscriptions or revenue. Due within 7 days is included in due within 30 days.'});
  }
  if(p==='owner/renew'&&m==='POST'){
   const v=await input(req),t=now();
   if(!valid(v.id)||!['pro','creator','classroom'].includes(v.plan)||!Number.isSafeInteger(v.expectedExpiry)||v.expectedExpiry<0||!Number.isInteger(v.days)||v.days<1||v.days>90||v.confirm!==true)fail(400,'Confirm a valid same-plan renewal of 1–90 days.');
   const expiry=Math.max(t,v.expectedExpiry)+v.days*86400;
   if(expiry>t+365*86400)fail(400,'Renewal cannot extend access beyond 365 days from now.');
   const where=" WHERE id=? AND kind='customer' AND disabled=0 AND plan=? AND plan_expires=?";
   // The audit insert and compare-and-set update share a single transactional D1 batch.
   // A stale or repeated request cannot extend the same expiry twice.
   const r=await e.DB.batch([
    q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) SELECT 'owner',?,id,? FROM pilot_accounts"+where,'pilot.renew.'+v.plan,t,v.id,v.plan,v.expectedExpiry),
    q(e,'UPDATE pilot_accounts SET plan_expires=?'+where,expiry,v.id,v.plan,v.expectedExpiry)
   ]);
   if(r[1].meta.changes!==1)fail(409,'Account or expiry changed. Refresh the renewal list before trying again.');
   return out({ok:true,plan:v.plan,previousExpiry:v.expectedExpiry,expires:expiry,mode:'pilot',billing:'not connected'});
  }
  if(p==='owner/grant'&&m==='POST'){
   const v=await input(req);if(!valid(v.id)||!Object.hasOwn(plans,v.plan)||!Number.isInteger(v.days)||v.days<1||v.days>90)fail(400,'Invalid pilot grant (1–90 days).');
   const expiry=v.plan==='free'?0:now()+v.days*86400;
   const r=await e.DB.batch([q(e,"UPDATE pilot_accounts SET plan=?,plan_expires=? WHERE id=? AND kind='customer' AND disabled=0",v.plan,expiry,v.id),q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) SELECT 'owner',?,id,? FROM pilot_accounts WHERE id=? AND kind='customer' AND disabled=0",'pilot.grant.'+v.plan,now(),v.id)]);
   if(r[0].meta.changes!==1)fail(404,'Customer account not found.');return out({ok:true,plan:v.plan,expires:expiry,mode:'pilot'});
  }
  if(p==='owner/recover'&&m==='POST'){
   await throttle(req,e,'owner-recovery');
   const v=await input(req);
   if(!valid(v.id)||v.confirm!==true)fail(400,'Confirm account recovery and enter a valid account ID.');
   if(!valid(v.ownerKey)||await digest(v.ownerKey)!==await digest(e.PILOT_OWNER_KEY))fail(403,'Owner key verification failed.');
   const code=random(),hash=await digest(code),t=now(),expires=t+86400;
   // Record whether this was a redeemed account before clearing its login hash.
   // All writes are atomic; prior credentials and sessions are invalidated together.
   const result=await e.DB.batch([
    q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) SELECT 'owner',CASE WHEN login_hash IS NOT NULL THEN 'account.recover' ELSE 'account.invite.reissue' END,id,? FROM pilot_accounts WHERE id=? AND disabled=0",t,v.id),
    q(e,'UPDATE pilot_accounts SET invite_hash=?,invite_expires=?,login_hash=NULL WHERE id=? AND disabled=0',hash,expires,v.id),
    q(e,'DELETE FROM pilot_sessions WHERE account_id=? AND EXISTS(SELECT 1 FROM pilot_accounts WHERE id=? AND disabled=0)',v.id,v.id)
   ]);
   if(result[1].meta.changes!==1)fail(404,'Active account not found.');
   return out({id:v.id,inviteCode:code,expires,revokedSessions:result[2].meta.changes},201);
  }
  if(p==='owner/revoke'&&m==='POST'){
   const v=await input(req);if(!valid(v.id))fail(400,'Invalid account.');
   const r=await e.DB.batch([q(e,"UPDATE pilot_accounts SET disabled=1,plan='free',plan_expires=0,invite_hash=NULL,login_hash=NULL WHERE id=? AND disabled=0",v.id),q(e,'DELETE FROM pilot_sessions WHERE account_id=?',v.id),q(e,'UPDATE pilot_seats SET active=0 WHERE student_id=? AND active=1',v.id),q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) SELECT 'owner','account.revoke',id,? FROM pilot_accounts WHERE id=?",now(),v.id)]);
   if(r[0].meta.changes!==1)fail(404,'Active account not found.');return out({ok:true});
  }
  if(p==='owner/database-check'&&m==='POST'){
   const required=['pilot_accounts','pilot_sessions','pilot_seats','pilot_audit','pilot_rate','pilot_activity'];
   const tables=await all(e,"SELECT name FROM sqlite_master WHERE type='table'");
   const triggers=await all(e,"SELECT name FROM sqlite_master WHERE type='trigger'");
   const missing=required.filter(n=>!tables.some(t=>t.name===n));
   const missingTriggers=['pilot_seat_insert_guard','pilot_seat_update_guard'].filter(n=>!triggers.some(t=>t.name===n));
   if(missing.length||missingTriggers.length)return out({ok:false,missing,missingTriggers},409);
   const key='health:'+random();
   const result=await e.DB.batch([q(e,'INSERT INTO pilot_rate(bucket,count,expires_at) VALUES(?,1,?)',key,now()+60),q(e,'SELECT count FROM pilot_rate WHERE bucket=?',key),q(e,'DELETE FROM pilot_rate WHERE bucket=?',key)]);
   const ok=result[0].meta.changes===1&&Number(result[1].results?.[0]?.count)===1&&result[2].meta.changes===1;
   const optionalTables=['pilot_feature_activity','pilot_support'];
   const missingOptional=optionalTables.filter(n=>!tables.some(t=>t.name===n));
   const missingLearning=['pilot_assignments','pilot_assignment_progress'].filter(n=>!tables.some(t=>t.name===n));
   return out({ok,requiredTables:required.length,seatTriggers:2,readWrite:ok,productSupportReady:missingOptional.length===0,missingOptional,learningReady:missingLearning.length===0,missingLearning,checkedAt:now()},ok?200:503);
  }
  if(p==='owner/activity'&&m==='GET')return out(await activityReport(e,Number(u.searchParams.get('days')),u.searchParams.get('previous')==='1'?1:0));
  if(p==='owner/summary'&&m==='GET'){
   const stats=await first(e,"SELECT COUNT(*) AS accounts, SUM(CASE WHEN disabled=0 AND login_hash IS NOT NULL THEN 1 ELSE 0 END) AS redeemed, SUM(CASE WHEN disabled=0 AND plan<>'free' AND plan_expires>? THEN 1 ELSE 0 END) AS active_grants, SUM(CASE WHEN disabled=0 AND plan='classroom' AND plan_expires>? THEN 1 ELSE 0 END) AS classrooms FROM pilot_accounts",now(),now());
   const seats=await first(e,"SELECT COUNT(*) AS seats FROM pilot_seats s JOIN pilot_accounts a ON a.id=s.teacher_id WHERE s.active=1 AND a.disabled=0 AND a.plan='classroom' AND a.plan_expires>?",now());
   return out({stats:{...stats,...seats},accounts:await all(e,'SELECT id,label,kind,plan,plan_expires,disabled,created_at,CASE WHEN login_hash IS NULL THEN 0 ELSE 1 END AS redeemed,(SELECT MAX(ts) FROM pilot_activity WHERE account_id=pilot_accounts.id) AS last_login FROM pilot_accounts ORDER BY created_at DESC,id LIMIT 100'),audit:await all(e,"SELECT actor,action,target,created_at FROM pilot_audit WHERE action NOT LIKE 'owner.test.%' ORDER BY id DESC LIMIT 30"),mode:'pilot',billing:'not connected',premiumStorageReady:e.PREMIUM_MODE==='pilot'&&!!e.PREMIUM_ASSETS});
  }
 }
 if(p.startsWith('classroom/')){
  if(s.role!=='account'||s.account.kind!=='customer'||(await entitlement(e,s.account)).plan!=='classroom')fail(403,'Active Classroom pilot required.');
  const id=s.account.id;
  if(p==='classroom/roster'&&m==='GET'){const students=await all(e,'SELECT a.id,a.label,a.disabled,CASE WHEN a.login_hash IS NULL THEN 0 ELSE 1 END AS redeemed FROM pilot_seats s JOIN pilot_accounts a ON a.id=s.student_id WHERE s.teacher_id=? AND s.active=1 ORDER BY s.created_at,a.id',id);return out({capacity:40,used:students.length,students});}
  if(p==='classroom/invite'&&m==='POST'){const v=await input(req);return out(await invite(e,v.label,id,id),201);}
  if(p==='classroom/remove'&&m==='POST'){
   const v=await input(req);if(!valid(v.id))fail(400,'Invalid student.');
   const r=await e.DB.batch([q(e,'UPDATE pilot_seats SET active=0 WHERE teacher_id=? AND student_id=? AND active=1',id,v.id),q(e,"INSERT INTO pilot_audit(actor,action,target,created_at) SELECT ?,'seat.remove',student_id,? FROM pilot_seats WHERE teacher_id=? AND student_id=? AND active=0",id,now(),id,v.id)]);
   if(r[0].meta.changes!==1)fail(404,'Active student not found.');return out({ok:true});
  }
 }
 fail(404,'Unknown account route.');
}
export async function accountFetch(req,e){try{return await route(req,e)}catch(err){return out({error:err.status?err.message:'Pilot service unavailable.'},err.status||500)}}
