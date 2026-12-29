import {recoveryCheck} from './recovery.mjs';
import {telemetry} from './activity.mjs';
import {accountFetch} from './accounts.mjs';
const PLANS=Object.freeze({pro:{amount:29900,env:'RAZORPAY_PRO_PLAN_ID'},creator:{amount:79900,env:'RAZORPAY_CREATOR_PLAN_ID'},classroom:{amount:249900,env:'RAZORPAY_CLASSROOM_PLAN_ID'}});
const encoder=new TextEncoder();
const now=()=>Math.floor(Date.now()/1000);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
const token=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
async function signed(secret,body,signature){
  if(typeof signature!=='string'||!/^[a-f0-9]{64}$/i.test(signature))return false;
  const k=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',k,Uint8Array.from(signature.match(/../g),x=>parseInt(x,16)),typeof body==='string'?encoder.encode(body):body);
}
function ready(e){return e.CHECKOUT_MODE==='test' && /^rzp_test_/.test(e.RAZORPAY_KEY_ID||'') && !!e.RAZORPAY_KEY_SECRET && !!e.RAZORPAY_WEBHOOK_SECRET && (e.TEST_ACCESS_CODE||'').length>=24 && !!e.DB && Object.values(PLANS).every(p=>/^plan_[A-Za-z0-9]+$/.test(e[p.env]||''));}
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
async function body(req){if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))fail(415,'JSON required');const text=await req.text();if(text.length>8192)fail(413,'Request too large');try{return JSON.parse(text)}catch{fail(400,'Invalid JSON');}}
async function provider(e,path,method='GET',data){
  const r=await fetch('https://api.razorpay.com/v1/'+path,{method,headers:{Authorization:'Basic '+btoa(e.RAZORPAY_KEY_ID+':'+e.RAZORPAY_KEY_SECRET),'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,redirect:'error'});
  if(!r.ok)fail(502,'Razorpay request failed; check test dashboard before retrying.');
  return r.json();
}
async function session(req,e){
  const t=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-dsa_test=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!t)fail(401,'Enter the private test access code.');
  const s=await e.DB.prepare('SELECT id FROM test_sessions WHERE id=? AND expires_at>?').bind(await hash(t),now()).first();
  if(!s)fail(401,'Test session expired. Sign in again.');return s.id;
}
async function sync(e,row){
  const sub=await provider(e,'subscriptions/'+encodeURIComponent(row.provider_id));
  if(sub.id!==row.provider_id||sub.plan_id!==e[PLANS[row.plan].env]||sub.quantity!==1)fail(409,'Subscription mismatch');
  const end=Number.isSafeInteger(sub.current_end)?sub.current_end:0;
  const paid=Number.isSafeInteger(sub.paid_count)?sub.paid_count:0;
  await e.DB.prepare('UPDATE test_subscriptions SET status=?, current_end=?, paid_count=?, updated_at=? WHERE provider_id=?').bind(String(sub.status),end,paid,now(),row.provider_id).run();
  return {plan:row.plan,status:sub.status,currentEnd:end,paidCount:paid,testEntitlement:sub.status==='active'&&paid>0&&end>now(),mode:'test'};
}
async function route(req,e){
  const u=new URL(req.url),p=u.pathname,m=req.method;
  if(p==='/api/checkout/config'&&m==='GET')return json({enabled:ready(e),mode:ready(e)?'test':'disabled'});
  if(!ready(e))fail(503,'Test checkout has not been configured.');
  if(p==='/api/razorpay/webhook'&&m==='POST'){
    const raw=await req.arrayBuffer();if(raw.byteLength>262144)fail(413,'Webhook too large');
    if(!await signed(e.RAZORPAY_WEBHOOK_SECRET,raw,req.headers.get('x-razorpay-signature')))fail(401,'Invalid webhook signature');
    let event;try{event=JSON.parse(new TextDecoder().decode(raw));}catch{fail(400,'Invalid webhook');}
    if(!String(event.event||'').startsWith('subscription.'))return json({received:true});
    const id=event.payload?.subscription?.entity?.id;
    if(!/^sub_[A-Za-z0-9]+$/.test(id||''))return json({received:true});
    const row=await e.DB.prepare('SELECT * FROM test_subscriptions WHERE provider_id=?').bind(id).first();
    if(row)await sync(e,row);
    return json({received:true});
  }
  if(m==='POST'&&req.headers.get('origin')!==u.origin)fail(403,'Same-origin request required');
  if(p==='/api/checkout/session'&&m==='POST'){
    const v=await body(req);
    if(typeof v.code!=='string'||v.code.length>512||await hash(v.code)!==await hash(e.TEST_ACCESS_CODE))fail(401,'Invalid test access code');
    const t=token(),id=await hash(t);await e.DB.prepare('INSERT INTO test_sessions(id,expires_at) VALUES(?,?)').bind(id,now()+86400).run();
    return json({authenticated:true,mode:'test'},200,{'Set-Cookie':'__Host-dsa_test='+t+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400'});
  }
  const sid=await session(req,e);
  if(p==='/api/checkout/session'&&m==='GET')return json({authenticated:true,mode:'test'});
  if(p==='/api/checkout/subscription'&&m==='POST'){
    const v=await body(req),key=v.plan;
    if(!Object.hasOwn(PLANS,key))fail(400,'Invalid plan');
    const plan=PLANS[key],planId=e[plan.env];
    let row=await e.DB.prepare('SELECT * FROM test_subscriptions WHERE session_id=? AND plan=?').bind(sid,key).first();
    if(row?.provider_id){const sub=await provider(e,'subscriptions/'+encodeURIComponent(row.provider_id));if(sub.status!=='created')fail(409,'Existing test subscription: '+sub.status+'. Use status refresh.');return json({key:e.RAZORPAY_KEY_ID,subscriptionId:row.provider_id,mode:'test'});}
    if(row)fail(409,'Creation already attempted. Check test dashboard before resetting.');
    const info=await provider(e,'plans/'+encodeURIComponent(planId));
    if(info.id!==planId||info.period!=='monthly'||info.interval!==1||info.item?.amount!==plan.amount||info.item?.currency!=='INR')fail(409,'Razorpay plan amount or billing frequency does not match.');
    const reservation=await e.DB.prepare("INSERT OR IGNORE INTO test_subscriptions(session_id,plan,status,updated_at) VALUES(?,?,'creating',?)").bind(sid,key,now()).run();
    if(reservation.meta.changes!==1)fail(409,'Subscription creation already attempted.');
    const sub=await provider(e,'subscriptions','POST',{plan_id:planId,total_count:12,quantity:1,customer_notify:0,notes:{dsa_mode:'test',dsa_plan:key}});
    if(!/^sub_[A-Za-z0-9]+$/.test(sub.id||'')||sub.plan_id!==planId)fail(502,'Unexpected subscription response.');
    await e.DB.prepare('UPDATE test_subscriptions SET provider_id=?,status=?,updated_at=? WHERE session_id=? AND plan=?').bind(sub.id,String(sub.status),now(),sid,key).run();
    return json({key:e.RAZORPAY_KEY_ID,subscriptionId:sub.id,mode:'test'});
  }
  if(p==='/api/checkout/verify'&&m==='POST'){
    const v=await body(req);
    if(!/^pay_[A-Za-z0-9]+$/.test(v.razorpay_payment_id||'')||!/^sub_[A-Za-z0-9]+$/.test(v.razorpay_subscription_id||''))fail(400,'Invalid checkout response');
    const row=await e.DB.prepare('SELECT * FROM test_subscriptions WHERE session_id=? AND provider_id=?').bind(sid,v.razorpay_subscription_id).first();
    if(!row)fail(404,'Unknown subscription');
    if(!await signed(e.RAZORPAY_KEY_SECRET,v.razorpay_payment_id+'|'+row.provider_id,v.razorpay_signature))fail(401,'Invalid checkout signature');
    return json(await sync(e,row));
  }
  if(p==='/api/checkout/status'&&m==='GET'){
    const key=u.searchParams.get('plan');if(!Object.hasOwn(PLANS,key))fail(400,'Invalid plan');
    const row=await e.DB.prepare('SELECT * FROM test_subscriptions WHERE session_id=? AND plan=?').bind(sid,key).first();
    return json(row?.provider_id?await sync(e,row):{mode:'test',status:row?'creating':'not_started',testEntitlement:false});
  }
  fail(404,'Unknown API route');
}
export {ready,signed,PLANS};
export default {async scheduled(controller,e){if(e.RECOVERY_MODE!=='verify'||e.ACCOUNT_MODE!=='pilot')return;const v=await recoveryCheck(e,{source:'scheduled'});if(v.status!=='verified')throw Error('D1 recovery verification incomplete. Check configuration and owner recovery centre.');},async fetch(req,e){if(new URL(req.url).pathname==='/api/telemetry'){try{return await telemetry(req,e)}catch{return json({error:'Telemetry unavailable'},503)}}if(new URL(req.url).pathname.startsWith('/api/accounts/'))return accountFetch(req,e);if(!new URL(req.url).pathname.startsWith('/api/'))return e.ASSETS.fetch(req);try{return await route(req,e)}catch(err){return json({error:err.status?err.message:'Checkout temporarily unavailable.'},err.status||500)}}};
