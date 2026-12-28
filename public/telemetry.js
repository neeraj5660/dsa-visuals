(()=>{'use strict';
const pref='dsa_analytics_opt_in_v1',store='dsa_analytics_day_v1';
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const day=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
let consent=false,enabled=null,queue=[],sending=false,viewSent=false;
try{consent=localStorage.getItem(pref)==='yes'}catch{}
const path=location.pathname.endsWith('plans.html')?'plans.view':'demo.view';
const endpoint=new URL('api/telemetry',location.href).href;
const panel=document.createElement('aside');panel.id='dsaAnalyticsPanel';panel.setAttribute('aria-label','Optional usage analytics');panel.style.cssText='position:relative;max-width:1100px;margin:12px auto;padding:12px 16px;color:#17243a;background:#f1f5fa;border:1px solid #ccd7e5;border-radius:10px;font:14px/1.5 system-ui;display:flex;flex-wrap:wrap;align-items:center;gap:8px;';
const info=document.createElement('span');info.style.flex='1 1 250px';info.textContent='Optional usage analytics: share anonymous daily browser activity and demo starts/completions, selected methods and elapsed race time. No account identity is sent.';
const toggle=document.createElement('button');toggle.type='button';toggle.style.cssText='padding:8px 12px;color:#fff;background:#173b65;border:0;border-radius:6px;cursor:pointer;';
const status=document.createElement('span');status.setAttribute('role','status');status.style.cssText='flex:1 0 100%;font-size:13px;color:#38506d;';
const retry=document.createElement('button');retry.type='button';retry.textContent='Retry analytics';retry.hidden=true;
function message(s){status.textContent=s}
const sync=()=>{toggle.textContent=consent?'Turn analytics off':'Allow analytics';if(!consent)message('Analytics off — demo runs are not recorded.');else if(enabled===null)message('Checking analytics connection…');else if(!enabled)message('Analytics unavailable on this site.');};
const visitor=()=>{let v;try{v=JSON.parse(localStorage.getItem(store)||'null')}catch{}if(!v||v.day!==day()||!/^[a-f0-9]{64}$/.test(v.id)){v={day:day(),id:rand()};try{localStorage.setItem(store,JSON.stringify(v))}catch{return null}}return v.id};
async function flush(){
 if(!consent||enabled!==true||sending)return;
 sending=true;
 try{
  while(consent&&queue.length){
   const item=queue[0];
   if(item.day!==day()){queue.shift();continue}
   const response=await fetch(endpoint,{method:'POST',credentials:'omit',cache:'no-store',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify(item.payload)});
   if(!response.ok)throw Error('HTTP '+response.status);
   const result=await response.json();if(result.accepted!==true)throw Error('Event not acknowledged');
   if(!consent)break;
   queue.shift();retry.hidden=true;message('Recorded: '+item.payload.event.replaceAll('.',' ')+' — '+new Date().toLocaleTimeString('en-IN')+(result.featureRecorded===false?' (feature detail unavailable)':''));
  }
 }catch(err){if(consent){message('Analytics not recorded yet ('+err.message+'). Retry or check your connection.');retry.hidden=false}}
 finally{sending=false}
}
function send(detail){
 const event=typeof detail==='string'?detail:detail?.event;
 if(!consent)return;
 if(!['demo.view','plans.view','plan.select','sort.start','sort.complete','math.start','math.complete'].includes(event))return;
 const v=visitor();if(!v){message('Browser storage unavailable; analytics not recorded.');return}
 if(queue.length>=30){message('Analytics queue full; retry pending events.');retry.hidden=false;return}
 queue.push({day:day(),payload:{consent:true,event,visitor:v,id:rand(),...(Array.isArray(detail?.features)?{features:detail.features}:{}),...(Number.isInteger(detail?.duration_ms)?{duration_ms:detail.duration_ms}:{})}});void flush();
}
function pageView(){if(consent&&!viewSent){viewSent=true;send(path)}}
async function connect(){
 enabled=null;sync();retry.hidden=true;
 try{const r=await fetch(endpoint,{credentials:'omit',cache:'no-store'});if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw Error('Analytics API unavailable');enabled=(await r.json()).enabled===true;if(!enabled)throw Error('Analytics disabled');if(consent){message('Analytics enabled — waiting for activity.');pageView();void flush()}else sync()}
 catch(err){enabled=false;sync();if(consent){message('Analytics connection failed: '+err.message);retry.hidden=false}}
}
toggle.onclick=()=>{const next=!consent;try{localStorage.setItem(pref,next?'yes':'no');if(!next)localStorage.removeItem(store)}catch{}consent=next;if(!consent){queue=[];viewSent=false;retry.hidden=true;sync();return}sync();pageView();if(enabled!==true)void connect();else{message('Analytics enabled — waiting for activity.');void flush()}};
retry.onclick=()=>{if(enabled===true)void flush();else void connect()};
panel.append(info,toggle,status,retry);
const anchor=document.querySelector('.tabbar')||document.querySelector('main')||document.querySelector('header');
if(anchor)anchor.before(panel);else document.body.prepend(panel);
sync();document.addEventListener('dsa-demo-event',e=>send(e.detail));
document.addEventListener('click',e=>{const el=e.target.closest?.('[data-plan],a[href*="buy.html?plan="]');if(el&&(!el.dataset.plan||['pro','creator','classroom'].includes(el.dataset.plan.toLowerCase())))send('plan.select')},true);
pageView();void connect();
})();