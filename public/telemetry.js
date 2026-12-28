(()=>{'use strict';
const pref='dsa_analytics_opt_in_v1',store='dsa_analytics_day_v1';
const rand=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const day=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
let consent=false,enabled=false;
try{consent=localStorage.getItem(pref)==='yes'}catch{}
const path=location.pathname.endsWith('plans.html')?'plans.view':'demo.view';
const visitor=()=>{let v;try{v=JSON.parse(localStorage.getItem(store)||'null')}catch{}if(!v||v.day!==day()||!/^[a-f0-9]{64}$/.test(v.id)){v={day:day(),id:rand()};try{localStorage.setItem(store,JSON.stringify(v))}catch{return null}}return v.id};
function send(event){if(!consent||!enabled)return;const v=visitor();if(!v)return;fetch('api/telemetry',{method:'POST',credentials:'omit',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,event,visitor:v,id:rand()})}).catch(()=>{})}
const panel=document.createElement('aside');panel.style.cssText='max-width:900px;margin:12px auto;padding:12px;color:#17243a;background:#f1f5fa;border:1px solid #ccd7e5;border-radius:10px;font:14px/1.5 system-ui;';panel.hidden=true;
const info=document.createElement('span');info.textContent='Optional usage analytics: share anonymous daily browser activity and demo starts/completions. No account identity is sent. ';
const toggle=document.createElement('button');toggle.type='button';toggle.style.cssText='margin:4px;padding:6px 10px;color:#fff;background:#173b65;border:0;border-radius:6px;cursor:pointer;';
const sync=()=>{toggle.textContent=consent?'Turn analytics off':'Allow analytics';};
toggle.onclick=()=>{try{localStorage.setItem(pref,consent?'no':'yes');consent=!consent;if(!consent)localStorage.removeItem(store);sync();if(consent)send(path)}catch{}};
panel.append(info,toggle);document.body.append(panel);
document.addEventListener('dsa-demo-event',e=>send(e.detail));
document.addEventListener('click',e=>{const el=e.target.closest?.('[data-plan],a[href*="buy.html?plan="]');if(el&&(!el.dataset.plan||['pro','creator','classroom'].includes(el.dataset.plan.toLowerCase())))send('plan.select')},true);
(async()=>{try{const r=await fetch('api/telemetry',{credentials:'omit',cache:'no-store'});if(!r.headers.get('content-type')?.includes('application/json'))return;enabled=(await r.json()).enabled===true;if(enabled){sync();panel.hidden=false;send(path)}}catch{}})();
})();