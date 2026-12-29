import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {webcrypto} from 'node:crypto';
import {accountFetch} from '../src/accounts.mjs';
import {recoveryCheck,recoveryStatus} from '../src/recovery.mjs';
import {telemetry,istDay} from '../src/activity.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
function env(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');sqlite.exec(readFileSync(new URL('../migrations/0002_pilot_accounts.sql',import.meta.url),'utf8'));
 sqlite.exec(readFileSync(new URL('../migrations/0003_pilot_activity.sql',import.meta.url),'utf8'));sqlite.exec(readFileSync(new URL('../migrations/0004_pilot_product_support.sql',import.meta.url),'utf8'));
 sqlite.exec(readFileSync(new URL('../migrations/0005_pilot_learning.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...args){const s=sqlite.prepare(sql);return {first:async()=>s.get(...args)||null,all:async()=>({results:s.all(...args)}),run:async()=>({meta:{changes:Number(s.run(...args).changes)}}),batchRun:async()=>/^\s*SELECT\b/i.test(sql)?{results:s.all(...args),meta:{changes:0}}:{results:[],meta:{changes:Number(s.run(...args).changes)}}}}}},async batch(ops){sqlite.exec('BEGIN');try{const rs=[];for(const op of ops)rs.push(await op.batchRun());sqlite.exec('COMMIT');return rs}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 return {ACCOUNT_MODE:'pilot',PILOT_OWNER_KEY:'a'.repeat(64),DB,sqlite};
}
const origin='https://pilot.example';
async function call(e,path,body,cookie,otherOrigin=origin){const headers={};if(cookie)headers.cookie=cookie;if(body!==undefined){headers.origin=otherOrigin;headers['content-type']='application/json'}const r=await accountFetch(new Request(origin+'/api/accounts/'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)}),e);return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
test('disabled by default, cross-origin and unauthorized access blocked',async()=>{const e=env();assert.equal((await call({...e,ACCOUNT_MODE:'disabled'},'config')).data.enabled,false);assert.equal((await call({...e,ACCOUNT_MODE:'disabled'},'owner/login',{code:e.PILOT_OWNER_KEY})).status,503);assert.equal((await call(e,'owner/summary')).status,401);assert.equal((await call(e,'owner/login',{code:e.PILOT_OWNER_KEY},null,'https://evil.example')).status,403)});
test('pilot invitations, 40-seat limit, student isolation, expiry, revoke and logout',async()=>{const e=env();const o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});assert.equal(o.status,200);const invited=await call(e,'owner/invite',{label:'Teacher'},o.cookie);assert.equal(invited.status,201);
 const t=await call(e,'redeem',{code:invited.data.inviteCode});assert.equal(t.status,200);assert.equal((await call(e,'redeem',{code:invited.data.inviteCode})).status,401);assert.equal((await call(e,'owner/summary',undefined,t.cookie)).status,403);assert.equal((await call(e,'classroom/roster',undefined,t.cookie)).status,403);
 const g=await call(e,'owner/grant',{id:invited.data.id,plan:'classroom',days:7},o.cookie);assert.equal(g.status,200);assert.equal((await call(e,'feature?name=classroom.roster',undefined,t.cookie)).status,200);
 let first;for(let i=0;i<40;i++){const v=await call(e,'classroom/invite',{label:'Student '+i},t.cookie);assert.equal(v.status,201);if(i===0)first=v.data}
 assert.equal((await call(e,'classroom/invite',{label:'41st'},t.cookie)).status,409);assert.equal((await call(e,'classroom/roster',undefined,t.cookie)).data.used,40);
 const student=await call(e,'redeem',{code:first.inviteCode});assert.equal(student.status,200);assert.equal((await call(e,'me',undefined,student.cookie)).data.entitlement.plan,'pro');assert.equal((await call(e,'classroom/roster',undefined,student.cookie)).status,403);
 assert.equal((await call(e,'classroom/remove',{id:first.id},t.cookie)).status,200);assert.equal((await call(e,'me',undefined,student.cookie)).data.entitlement.plan,'free');assert.equal((await call(e,'classroom/invite',{label:'Replacement'},t.cookie)).status,201);
 e.sqlite.prepare('UPDATE pilot_accounts SET plan_expires=0 WHERE id=?').run(invited.data.id);assert.equal((await call(e,'classroom/roster',undefined,t.cookie)).status,403);assert.equal((await call(e,'feature?name=arena.full',undefined,t.cookie)).status,403);
 assert.equal((await call(e,'owner/revoke',{id:invited.data.id},o.cookie)).status,200);assert.equal((await call(e,'login',{code:t.data.loginKey})).status,401);const report=await call(e,'owner/activity?days=1',undefined,o.cookie);assert.equal(report.status,200);assert.equal(report.data.totals.registrations,2);assert.equal(report.data.totals.active_accounts,2);assert.equal((await call(e,'owner/activity?days=1',undefined,student.cookie)).status,403);assert.equal((await call(e,'logout',{},o.cookie)).status,200);assert.equal((await call(e,'owner/summary',undefined,o.cookie)).status,401);
});
test('activity consent, duplicate-event rejection, IST dates and owner-only reports',async()=>{
 const e=env(),visitor='b'.repeat(64),id='c'.repeat(64);
 const send=async(v,originHeader=origin)=>telemetry(new Request(origin+'/api/telemetry',{method:'POST',headers:{origin:originHeader,'content-type':'application/json'},body:JSON.stringify(v)}),e);
 const event={consent:true,event:'demo.view',visitor,id};
 assert.equal(istDay(Date.parse('2026-12-28T18:29:59Z')/1000),'2026-12-28');
 assert.equal(istDay(Date.parse('2026-12-28T18:30:00Z')/1000),'2026-12-29');
 assert.equal((await send({...event,consent:false})).status,400);
 assert.equal((await send({...event,event:'account.login'})).status,400);
 assert.equal((await send(event,'https://evil.example')).status,403);
 assert.equal((await send(event)).status,200);
 assert.equal((await send(event)).status,200);
 assert.equal((await send({...event,id:'d'.repeat(64),event:'sort.start'})).status,200);
 assert.equal((await send({...event,id:'e'.repeat(64),event:'sort.complete'})).status,200);
 assert.equal(e.sqlite.prepare('SELECT COUNT(*) AS n FROM pilot_activity').get().n,3);
 assert.equal(e.sqlite.prepare('SELECT COUNT(*) AS n FROM pilot_activity WHERE visitor_day=? OR id=?').get(visitor,id).n,0);
 const o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});assert.equal(o.status,200);
 const report=await call(e,'owner/activity?days=7',undefined,o.cookie);assert.equal(report.status,200);
 assert.equal(report.data.daily.length,7);assert.equal(report.data.totals.visitor_days,1);assert.equal(report.data.totals.demo_views,1);assert.equal(report.data.totals.sort_starts,1);assert.equal(report.data.totals.sort_completions,1);assert.equal(report.data.totals.active_accounts,0);
 assert.equal((await call(e,'owner/activity?days=7')).status,401);
 const invite=await call(e,'owner/invite',{label:'Learner'},o.cookie);
 const student=await call(e,'redeem',{code:invite.data.inviteCode});
 assert.equal(student.status,200);
 const login=await call(e,'login',{code:student.data.loginKey});assert.equal(login.status,200);
 const current=await call(e,'owner/activity?days=1',undefined,o.cookie);
 assert.equal(current.data.totals.registrations,1);assert.equal(current.data.totals.logins,1);assert.equal(current.data.totals.active_accounts,1);
 const summary=await call(e,'owner/summary',undefined,o.cookie);
 assert.ok(summary.data.accounts.find(a=>a.id===invite.data.id).last_login>0);
 assert.equal((await call(e,'owner/activity?days=1',undefined,student.cookie)).status,403);
});

test('owner database health check verifies schema, read/write/delete and blocks non-owners',async()=>{const e=env();const o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});const v=await call(e,'owner/database-check',{},o.cookie);assert.equal(v.status,200);assert.equal(v.data.ok,true);assert.equal(v.data.requiredTables,6);assert.equal(e.sqlite.prepare("SELECT COUNT(*) AS n FROM pilot_rate WHERE bucket LIKE 'health:%'").get().n,0);assert.equal((await call(e,'owner/database-check',{})).status,401);const a=await call(e,'owner/invite',{label:'Learner'},o.cookie);const u=await call(e,'redeem',{code:a.data.inviteCode});assert.equal((await call(e,'owner/database-check',{},u.cookie)).status,403);});

test('owner testing requires owner session, deduplicates and isolates events',async()=>{
 const e=env(),id='f'.repeat(64);
 const o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const invite=await call(e,'owner/invite',{label:'Learner'},o.cookie);
 const user=await call(e,'redeem',{code:invite.data.inviteCode});
 assert.equal((await call(e,'owner/test')).status,401);
 assert.equal((await call(e,'owner/test',undefined,user.cookie)).status,403);
 assert.equal((await call(e,'owner/test',{event:'sort.start',id},user.cookie)).status,403);
 assert.equal((await call(e,'owner/test',{event:'sort.start',id},o.cookie,'https://evil.example')).status,403);
 assert.equal((await call(e,'owner/test',undefined,o.cookie)).data.allowed,true);
 assert.equal((await call(e,'owner/test',{event:'sort.complete',id},o.cookie)).status,409);
 assert.equal((await call(e,'owner/test',{event:'sort.start',id},o.cookie)).status,200);
 assert.equal((await call(e,'owner/test',{event:'sort.start',id},o.cookie)).status,200);
 assert.equal((await call(e,'owner/test',{event:'sort.complete',id},o.cookie)).status,200);
 assert.equal((await call(e,'owner/test',{event:'sort.complete',id},o.cookie)).status,200);
 assert.equal((await call(e,'owner/test',{event:'math.complete',id},o.cookie)).status,409);
 const report=await call(e,'owner/test-report?days=1',undefined,o.cookie);
 assert.equal(report.data.totals['sort.start'],1);assert.equal(report.data.totals['sort.complete'],1);
 const publicReport=await call(e,'owner/activity?days=1',undefined,o.cookie);
 assert.equal(publicReport.data.totals.sort_starts,0);assert.equal(publicReport.data.totals.sort_completions,0);
 const summary=await call(e,'owner/summary',undefined,o.cookie);
 assert.ok(summary.data.audit.every(x=>!x.action.startsWith('owner.test.')));
 await call(e,'logout',{},o.cookie);assert.equal((await call(e,'owner/test',{event:'sort.start',id},o.cookie)).status,401);
});
test('owner customer search, pagination, status filters, history and previous periods',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const invite=await call(e,'owner/invite',{label:'Learner A'},o.cookie);
 const user=await call(e,'redeem',{code:invite.data.inviteCode});
 await call(e,'owner/grant',{id:invite.data.id,plan:'pro',days:7},o.cookie);
 for(let i=0;i<26;i++)await call(e,'owner/invite',{label:'Pending '+i},o.cookie);
 const page=await call(e,'owner/customers?state=invited&page=1',undefined,o.cookie);
 assert.equal(page.status,200);assert.equal(page.data.total,26);assert.equal(page.data.accounts.length,25);
 const page2=await call(e,'owner/customers?state=invited&page=2',undefined,o.cookie);assert.equal(page2.data.accounts.length,1);
 const filtered=await call(e,'owner/customers?q=learner&plan=pro&state=active',undefined,o.cookie);
 assert.equal(filtered.data.total,1);assert.equal(filtered.data.accounts[0].id,invite.data.id);
 const detail=await call(e,'owner/customer-activity?id='+invite.data.id,undefined,o.cookie);
 assert.equal(detail.status,200);assert.equal(detail.data.events[0].event,'account.redeem');assert.ok(detail.data.audit.some(x=>x.action==='pilot.grant.pro'));
 assert.equal((await call(e,'owner/customers',undefined,user.cookie)).status,403);
 assert.equal((await call(e,'owner/customer-activity?id='+invite.data.id,undefined,user.cookie)).status,403);
 const prev=await call(e,'owner/activity?days=7&previous=1',undefined,o.cookie);
 const current=await call(e,'owner/activity?days=7',undefined,o.cookie);
 assert.equal(prev.data.daily.length,7);assert.ok(prev.data.end<current.data.start);assert.equal(prev.data.totals.registrations,0);
});

test('product details are consent-gated, validated, deduplicated and optional before migration',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const send=async(v)=>telemetry(new Request(origin+'/api/telemetry',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(v)}),e);
 const event={consent:true,event:'sort.start',visitor:'b'.repeat(64),id:'c'.repeat(64),features:['bubble','quick']};
 assert.equal((await send({...event,consent:false})).status,400);
 assert.equal((await send({...event,features:['factorial','bubble']})).status,400);
 assert.equal((await send({...event,features:['bubble','bubble']})).status,400);
 assert.equal((await send({...event,duration_ms:10})).status,400);
 assert.equal((await (await send(event)).json()).featureRecorded,true);
 await send(event);
 const complete={...event,id:'d'.repeat(64),event:'sort.complete',duration_ms:1234};
 await send(complete);await send(complete);
 const math={...event,id:'e'.repeat(64),event:'math.start',features:['square','fibonacci']};await send(math);
 const report=await call(e,'owner/product?days=1',undefined,o.cookie);
 assert.equal(report.status,200);assert.equal(report.data.features.find(f=>f.feature==='bubble').starts,1);assert.equal(report.data.features.find(f=>f.feature==='bubble').avg_ms,1234);
 assert.equal(report.data.features.find(f=>f.feature==='square').starts,1);assert.equal(report.data.recent.browsers,1);
 assert.equal((await call(e,'owner/product?days=1')).status,401);
 e.sqlite.exec('DROP TABLE pilot_feature_activity');
 const fallback=await send({...event,id:'f'.repeat(64)});assert.equal(fallback.status,200);assert.equal((await fallback.json()).featureRecorded,false);
 assert.equal((await call(e,'owner/product?days=1',undefined,o.cookie)).data.enabled,false);
});
test('support tickets are isolated by account and owner can update status',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const invite=async label=>{const x=await call(e,'owner/invite',{label},o.cookie);return call(e,'redeem',{code:x.data.inviteCode})};
 const a=await invite('A'),b=await invite('B');
 assert.equal((await call(e,'support/create',{subject:'',message:'x'},a.cookie)).status,400);
 const ticket=await call(e,'support/create',{subject:'Math question',message:'How do I start?'},a.cookie);assert.equal(ticket.status,201);
 assert.equal((await call(e,'support/list',undefined,b.cookie)).data.tickets.length,0);
 assert.equal((await call(e,'owner/support',undefined,a.cookie)).status,403);
 assert.equal((await call(e,'owner/support/update',{id:ticket.data.id,state:'resolved',reply:'Help provided'},o.cookie)).status,200);
 assert.equal((await call(e,'support/list',undefined,a.cookie)).data.tickets[0].reply,'Help provided');
 assert.equal((await call(e,'owner/support?state=resolved',undefined,o.cookie)).data.total,1);
 for(let i=0;i<9;i++)assert.equal((await call(e,'support/create',{subject:'x',message:'y'},a.cookie)).status,201);
 assert.equal((await call(e,'support/create',{subject:'x',message:'y'},a.cookie)).status,429);
});
test('classroom oversight and owner session maintenance',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY}),o2=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const i=await call(e,'owner/invite',{label:'Teacher'},o.cookie),teacher=await call(e,'redeem',{code:i.data.inviteCode});
 await call(e,'owner/grant',{id:i.data.id,plan:'classroom',days:7},o.cookie);
 await call(e,'classroom/invite',{label:'Student'},teacher.cookie);
 const r=await call(e,'owner/classrooms',undefined,o.cookie);assert.equal(r.data.classrooms[0].used,1);
 assert.equal((await call(e,'owner/classroom-roster?id='+i.data.id,undefined,o.cookie)).data.students.length,1);
 assert.equal((await call(e,'owner/classrooms',undefined,teacher.cookie)).status,403);
 assert.equal((await call(e,'owner/security',undefined,o.cookie)).data.owner_sessions,2);
 assert.equal((await call(e,'owner/revoke-other-sessions',{},o.cookie)).data.revoked,1);
 assert.equal((await call(e,'owner/security',undefined,o2.cookie)).status,401);
 e.sqlite.prepare('INSERT INTO pilot_rate(bucket,count,expires_at) VALUES(?,?,?)').run('expired',1,1);
 assert.equal((await call(e,'owner/cleanup-expired',{},o.cookie)).data.rateBuckets,1);
 assert.equal((await call(e,'me',undefined,teacher.cookie)).status,200);
});

test('owner recovery rotates credentials and sessions, preserves plan and history, and does not count as registration',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const invite=await call(e,'owner/invite',{label:'Creator'},o.cookie);
 const u=await call(e,'redeem',{code:invite.data.inviteCode});
 const second=await call(e,'login',{code:u.data.loginKey});
 await call(e,'owner/grant',{id:invite.data.id,plan:'creator',days:7},o.cookie);
 const before=(await call(e,'me',undefined,u.cookie)).data.entitlement;
 const body={id:invite.data.id,ownerKey:e.PILOT_OWNER_KEY,confirm:true};
 assert.equal((await call(e,'owner/recover',body)).status,401);
 assert.equal((await call(e,'owner/recover',body,u.cookie)).status,403);
 assert.equal((await call(e,'owner/recover',{...body,ownerKey:'b'.repeat(64)},o.cookie)).status,403);
 assert.equal((await call(e,'owner/recover',{...body,confirm:false},o.cookie)).status,400);
 assert.equal((await call(e,'owner/recover',body,o.cookie,'https://evil.example')).status,403);
 const reset=await call(e,'owner/recover',body,o.cookie);assert.equal(reset.status,201);assert.equal(reset.data.revokedSessions,2);
 assert.equal((await call(e,'me',undefined,u.cookie)).status,401);
 assert.equal((await call(e,'me',undefined,second.cookie)).status,401);
 assert.equal((await call(e,'login',{code:u.data.loginKey})).status,401);
 const replaced=await call(e,'redeem',{code:reset.data.inviteCode});assert.equal(replaced.status,200);
 assert.notEqual(replaced.data.loginKey,u.data.loginKey);
 assert.equal((await call(e,'redeem',{code:reset.data.inviteCode})).status,401);
 assert.deepEqual((await call(e,'me',undefined,replaced.cookie)).data.entitlement,before);
 assert.equal((await call(e,'feature?name=creator.studio',undefined,replaced.cookie)).status,200);
 assert.equal((await call(e,'owner/activity?days=1',undefined,o.cookie)).data.totals.registrations,1);
 assert.ok((await call(e,'owner/customer-activity?id='+invite.data.id,undefined,o.cookie)).data.audit.some(x=>x.action==='account.recover'));
 await call(e,'owner/revoke',{id:invite.data.id},o.cookie);
 assert.equal((await call(e,'owner/recover',body,o.cookie)).status,404);
});
test('database check distinguishes missing optional V3 tables from core health',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 assert.equal((await call(e,'owner/database-check',{},o.cookie)).data.productSupportReady,true);
 e.sqlite.exec('DROP TABLE pilot_support');
 const v=await call(e,'owner/database-check',{},o.cookie);
 assert.equal(v.status,200);assert.equal(v.data.ok,true);assert.equal(v.data.productSupportReady,false);assert.deepEqual(v.data.missingOptional,['pilot_support']);
});

test('classroom assignments enforce teacher ownership, active seats and self-reported completion',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 async function teacher(label){const i=await call(e,'owner/invite',{label},o.cookie);const t=await call(e,'redeem',{code:i.data.inviteCode});await call(e,'owner/grant',{id:i.data.id,plan:'classroom',days:7},o.cookie);return t;}
 async function student(t,label){const i=await call(e,'classroom/invite',{label},t.cookie);return {id:i.data.id,...await call(e,'redeem',{code:i.data.inviteCode})};}
 const a=await teacher('Teacher A'),b=await teacher('Teacher B'),x=await student(a,'Student X'),y=await student(b,'Student Y');
 const v={title:'Sorting practice',instructions:'Compare bubble and merge.',arena:'sorting'};
 assert.equal((await call(e,'learning/list')).status,401);
 assert.equal((await call(e,'learning/list',undefined,o.cookie)).status,403);
 assert.equal((await call(e,'learning/create',v,x.cookie)).status,403);
 const created=await call(e,'learning/create',v,a.cookie);assert.equal(created.status,201);const id=created.data.id;
 assert.equal((await call(e,'learning/list',undefined,x.cookie)).data.assignments.length,1);
 assert.equal((await call(e,'learning/list',undefined,y.cookie)).data.assignments.length,0);
 assert.equal((await call(e,'learning/complete',{id},y.cookie)).status,404);
 assert.equal((await call(e,'learning/progress?id='+id,undefined,b.cookie)).status,404);
 assert.equal((await call(e,'learning/progress?id='+id,undefined,x.cookie)).status,403);
 assert.equal((await call(e,'learning/complete',{id},x.cookie)).status,200);
 assert.equal((await call(e,'learning/complete',{id},x.cookie)).status,200);
 assert.equal((await call(e,'learning/list',undefined,a.cookie)).data.assignments[0].completed,1);
 assert.ok((await call(e,'learning/progress?id='+id,undefined,a.cookie)).data.students[0].completed_at);
 assert.equal((await call(e,'learning/archive',{id},b.cookie)).status,404);
 assert.equal((await call(e,'learning/archive',{id},a.cookie)).status,200);
 assert.equal((await call(e,'learning/list',undefined,x.cookie)).data.assignments.length,0);
 assert.equal((await call(e,'learning/complete',{id},x.cookie)).status,404);
 await call(e,'classroom/remove',{id:x.id},a.cookie);
 assert.equal((await call(e,'learning/list',undefined,x.cookie)).status,403);
 e.sqlite.exec('DROP TABLE pilot_assignment_progress');
 assert.equal((await call(e,'learning/list',undefined,a.cookie)).status,503);
 assert.equal((await call(e,'classroom/roster',undefined,a.cookie)).status,200);
});

test('combined classroom schema check is optional and independent of V3',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const initial=await call(e,'owner/database-check',{},o.cookie);
 assert.equal(initial.data.learningReady,true);
 assert.equal(initial.data.productSupportReady,true);
 e.sqlite.exec('DROP TABLE pilot_assignment_progress');
 const after=await call(e,'owner/database-check',{},o.cookie);
 assert.equal(after.status,200);assert.equal(after.data.ok,true);assert.equal(after.data.productSupportReady,true);assert.equal(after.data.learningReady,false);
 assert.deepEqual(after.data.missingLearning,['pilot_assignment_progress']);
});

test('private premium downloads are fail-closed and enforce current entitlement',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 async function customer(label,plan){const i=await call(e,'owner/invite',{label},o.cookie);const u=await call(e,'redeem',{code:i.data.inviteCode});if(plan!=='free')await call(e,'owner/grant',{id:i.data.id,plan,days:7},o.cookie);return {...u,id:i.data.id}}
 const free=await customer('Free','free'),pro=await customer('Pro','pro'),creator=await customer('Creator','creator'),teacher=await customer('Teacher','classroom');
 const invite=await call(e,'classroom/invite',{label:'Student'},teacher.cookie),student=await call(e,'redeem',{code:invite.data.inviteCode});
 const hits=[];
 e.PREMIUM_ASSETS={async get(key){hits.push(key);return {body:'sample'}}};
 async function download(id,cookie){const headers=cookie?{cookie}:{};return accountFetch(new Request(origin+'/api/accounts/premium/download?id='+encodeURIComponent(id),{headers}),e)}
 assert.equal((await download('logic-guide',pro.cookie)).status,503);
 assert.equal(hits.length,0);
 e.PREMIUM_MODE='pilot';
 assert.equal((await download('logic-guide')).status,401);
 assert.equal((await download('logic-guide',o.cookie)).status,403);
 assert.equal((await download('logic-guide',free.cookie)).status,403);
 assert.equal((await download('creator-export-sample',pro.cookie)).status,403);
 assert.equal((await download('../logic-guide',creator.cookie)).status,404);
 assert.equal(hits.length,0);
 assert.equal((await call(e,'premium/catalog',undefined,free.cookie)).data.items.length,0);
 assert.equal((await call(e,'premium/catalog',undefined,creator.cookie)).data.items.length,3);
 const r=await download('logic-guide',pro.cookie);assert.equal(r.status,200);assert.equal(await r.text(),'sample');assert.equal(r.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal(r.headers.get('content-disposition'),'attachment; filename="dsa-logic-guide.pdf"');
 assert.equal((await download('creator-export-sample',creator.cookie)).status,200);
 assert.equal((await download('logic-guide',student.cookie)).status,200);
 await call(e,'classroom/remove',{id:invite.data.id},teacher.cookie);
 assert.equal((await download('logic-guide',student.cookie)).status,403);
 e.sqlite.prepare('UPDATE pilot_accounts SET plan_expires=0 WHERE id=?').run(pro.id);
 assert.equal((await download('logic-guide',pro.cookie)).status,403);
 await call(e,'owner/revoke',{id:creator.id},o.cookie);
 assert.equal((await download('creator-export-sample',creator.cookie)).status,401);
 assert.deepEqual(hits,['v1/logic-guide.pdf','v1/creator-export.webm','v1/logic-guide.pdf']);
});

test('Creator studio gates storyboard, validates input, and sorts correctly',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY}),i=await call(e,'owner/invite',{label:'Creator'},o.cookie),u=await call(e,'redeem',{code:i.data.inviteCode});
 const v={title:'Sorting',brand:'NG',algorithm:'bubble',format:'9:16',count:16,seconds:10};
 assert.equal((await call(e,'studio/config')).status,401);
 assert.equal((await call(e,'studio/config',undefined,u.cookie)).status,403);
 await call(e,'owner/grant',{id:i.data.id,plan:'creator',days:7},o.cookie);
 assert.equal((await call(e,'studio/config',undefined,u.cookie)).status,503);
 e.STUDIO_MODE='pilot';
 assert.equal((await call(e,'studio/storyboard',{...v,count:100000},u.cookie)).status,400);
 for(const algorithm of ['bubble','insertion','selection']){const x=await call(e,'studio/storyboard',{...v,algorithm},u.cookie);assert.equal(x.status,200);assert.equal(x.data.width,1080);assert.equal(x.data.height,1920);assert.deepEqual(x.data.frames.at(-1).values,Array.from({length:16},(_,n)=>n+1));}
 e.sqlite.prepare('UPDATE pilot_accounts SET plan_expires=0 WHERE id=?').run(i.data.id);
 assert.equal((await call(e,'studio/storyboard',v,u.cookie)).status,403);
});

test('manual renewals preserve remaining days, reject stale writes and do not enable billing',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 const i=await call(e,'owner/invite',{label:'Renewal customer'},o.cookie),u=await call(e,'redeem',{code:i.data.inviteCode});
 const g=await call(e,'owner/grant',{id:i.data.id,plan:'creator',days:5},o.cookie);
 const body={id:i.data.id,plan:'creator',expectedExpiry:g.data.expires,days:30,confirm:true};
 assert.equal((await call(e,'owner/renewals')).status,401);
 assert.equal((await call(e,'owner/renewals',undefined,u.cookie)).status,403);
 const due=await call(e,'owner/renewals?filter=due7',undefined,o.cookie);
 assert.equal(due.data.totals.due7,1);assert.equal(due.data.accounts.length,1);
 assert.equal((await call(e,'owner/renew',body,u.cookie)).status,403);
 assert.equal((await call(e,'owner/renew',{...body,confirm:false},o.cookie)).status,400);
 assert.equal((await call(e,'owner/renew',{...body,plan:'pro'},o.cookie)).status,409);
 const renewal=await call(e,'owner/renew',body,o.cookie);
 assert.equal(renewal.status,200);assert.equal(renewal.data.expires,g.data.expires+30*86400);
 assert.equal((await call(e,'owner/renew',body,o.cookie)).status,409);
 assert.equal((await call(e,'me',undefined,u.cookie)).data.entitlement.expires,renewal.data.expires);
 assert.equal((await call(e,'owner/customer-activity?id='+i.data.id,undefined,o.cookie)).data.audit.filter(x=>x.action==='pilot.renew.creator').length,1);
 e.sqlite.prepare('UPDATE pilot_accounts SET plan_expires=1 WHERE id=?').run(i.data.id);
 assert.equal((await call(e,'owner/renewals?filter=expired',undefined,o.cookie)).data.total,1);
 const reactivated=await call(e,'owner/renew',{...body,expectedExpiry:1,days:7},o.cookie);
 assert.equal(reactivated.status,200);assert.ok(reactivated.data.expires>=Math.floor(Date.now()/1000)+7*86400-2);
 await call(e,'owner/revoke',{id:i.data.id},o.cookie);
 assert.equal((await call(e,'owner/renew',{...body,expectedExpiry:reactivated.data.expires},o.cookie)).status,409);
});

test('subscription dashboard counts direct grants separately from inherited seats and filters correctly',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY});
 async function customer(label,plan,days){const i=await call(e,'owner/invite',{label},o.cookie),u=await call(e,'redeem',{code:i.data.inviteCode});if(plan!=='free')await call(e,'owner/grant',{id:i.data.id,plan,days},o.cookie);return {...u,id:i.data.id}}
 const free=await customer('Free user','free',0),pro=await customer('Pro user','pro',5),creator=await customer('Creator user','creator',20),teacher=await customer('Classroom user','classroom',60),expired=await customer('Expired user','pro',1);
 e.sqlite.prepare('UPDATE pilot_accounts SET plan_expires=1 WHERE id=?').run(expired.id);
 const studentInvite=await call(e,'classroom/invite',{label:'Student user'},teacher.cookie);
 const student=await call(e,'redeem',{code:studentInvite.data.inviteCode});
 await call(e,'classroom/invite',{label:'Pending student'},teacher.cookie);
 assert.equal((await call(e,'owner/subscriptions')).status,401);
 assert.equal((await call(e,'owner/subscriptions',undefined,student.cookie)).status,403);
 const v=await call(e,'owner/subscriptions',undefined,o.cookie);
 assert.equal(v.status,200);assert.equal(v.data.totals.customers,5);assert.equal(v.data.totals.active,3);assert.equal(v.data.totals.due7,1);assert.equal(v.data.totals.due30,2);assert.equal(v.data.totals.expired,1);assert.equal(v.data.totals.free,1);assert.equal(v.data.totals.studentSeats,2);assert.equal(v.data.totals.redeemedSeats,1);
 assert.equal(v.data.plans.find(x=>x.plan==='pro').total,2);assert.equal(v.data.accounts.length,5);
 assert.equal((await call(e,'owner/subscriptions?status=due30',undefined,o.cookie)).data.total,2);
 assert.equal((await call(e,'owner/subscriptions?kind=student&plan=pro',undefined,o.cookie)).data.total,2);
 assert.equal((await call(e,'owner/subscriptions?q=creator',undefined,o.cookie)).data.total,1);
 assert.equal((await call(e,'owner/subscriptions?status=unknown',undefined,o.cookie)).status,400);
 await call(e,'classroom/remove',{id:studentInvite.data.id},teacher.cookie);
 assert.equal((await call(e,'owner/subscriptions?kind=student&plan=pro',undefined,o.cookie)).data.total,1);
 await call(e,'owner/revoke',{id:pro.id},o.cookie);
 const revoked=await call(e,'owner/subscriptions?status=revoked',undefined,o.cookie);
 assert.equal(revoked.data.total,1);assert.equal(revoked.data.totals.active,2);
});

test('owner recovery status denies nonowners and defaults to disabled',async()=>{
 const e=env(),o=await call(e,'owner/login',{code:e.PILOT_OWNER_KEY}),i=await call(e,'owner/invite',{label:'Customer'},o.cookie),u=await call(e,'redeem',{code:i.data.inviteCode});
 assert.equal((await call(e,'owner/recovery')).status,401);
 assert.equal((await call(e,'owner/recovery',undefined,u.cookie)).status,403);
 assert.equal((await call(e,'owner/recovery/check',{},u.cookie)).status,403);
 assert.equal((await call(e,'owner/recovery/check',{},o.cookie,'https://evil.example')).status,403);
 const s=await call(e,'owner/recovery',undefined,o.cookie);assert.equal(s.data.configured,false);assert.equal(s.data.latest,null);
 assert.equal((await call(e,'owner/recovery/check',{},o.cookie)).data.status,'not_configured');
});
test('recovery check is read-only, validates current and historical bookmarks, stores only outcome',async()=>{
 const e={...env(),RECOVERY_MODE:'verify',RECOVERY_ACCOUNT_ID:'a'.repeat(32),RECOVERY_DATABASE_ID:'00000000-0000-0000-0000-000000000000',RECOVERY_D1_READ_TOKEN:'test-only-secret-token'};
 const seen=[],clock=()=>1798530000;
 const fetcher=async(url,opts)=>{seen.push({url,method:opts.method});assert.equal(opts.headers.Authorization,'Bearer test-only-secret-token');return new Response(JSON.stringify({success:true,result:{bookmark:'private-bookmark'}}),{status:200})};
 const v=await recoveryCheck(e,{fetcher,clock,source:'scheduled'});assert.equal(v.status,'verified');assert.equal(seen.length,2);assert.ok(seen.every(x=>x.method==='GET'));assert.equal(new URL(seen[1].url).searchParams.get('timestamp'),new Date((clock()-86400)*1000).toISOString());assert.ok(!JSON.stringify(v).includes('private-bookmark'));
 const partial=await recoveryCheck(e,{clock:()=>clock()+1,fetcher:async url=>new URL(url).searchParams.has('timestamp')?new Response('',{status:403}):fetcher(url,{method:'GET',headers:{Authorization:'Bearer test-only-secret-token'}})});
 assert.equal(partial.status,'partial');
 const failed=await recoveryCheck(e,{clock:()=>clock()+2,fetcher:async()=>{throw Error('private-error-token')}});assert.equal(failed.status,'unavailable');
 const report=await recoveryStatus(e);assert.equal(report.latest.status,'unavailable');assert.deepEqual(report.history.map(x=>x.status),['unavailable','partial','verified']);assert.ok(!JSON.stringify(report).includes('private-bookmark'));assert.ok(!JSON.stringify(report).includes('test-only-secret-token'));
 const before=e.sqlite.prepare('SELECT COUNT(*) AS n FROM pilot_audit').get().n;
 assert.equal((await recoveryCheck({...e,RECOVERY_MODE:'disabled'},{fetcher:async()=>{throw Error('must not call')}})).status,'not_configured');assert.equal(e.sqlite.prepare('SELECT COUNT(*) AS n FROM pilot_audit').get().n,before);
});
