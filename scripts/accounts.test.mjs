import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {webcrypto} from 'node:crypto';
import {accountFetch} from '../src/accounts.mjs';
import {telemetry,istDay} from '../src/activity.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
function env(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');sqlite.exec(readFileSync(new URL('../migrations/0002_pilot_accounts.sql',import.meta.url),'utf8'));
 sqlite.exec(readFileSync(new URL('../migrations/0003_pilot_activity.sql',import.meta.url),'utf8'));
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
