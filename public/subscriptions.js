(()=>{'use strict';
const $=id=>document.getElementById(id),num=n=>Number(n||0).toLocaleString('en-IN'),names={free:'Free',pro:'Pro',creator:'Creator',classroom:'Classroom'},states={active:'Valid access',due7:'Due ≤ 7 days',due30:'Due ≤ 30 days',expired:'Expired',free:'Free',revoked:'Revoked'};
const fmt=t=>t?new Date(t*1000).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):'—';
const status=(msg,error=false)=>{$('status').textContent=msg;$('status').classList.toggle('error',error)};
const api=async(path,data)=>{const r=await fetch('api/accounts/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const v=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(v.error||'Open this dashboard on the Cloudflare Worker and sign in as owner.'),{status:r.status});return v};
function el(parent,tag,text='',cls=''){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;parent.append(n);return n}
let page=1,request=0,report=null,target=null,renewing=false;
const filterValues=()=>({kind:$('kind').value,plan:$('plan').value,status:$('state').value,q:$('search').value});
let applied=filterValues();
function resetRenew(){target=null;$('renewal').hidden=true;$('confirm').checked=false;$('target').textContent='';$('renewStatus').textContent=''}
function selectRenew(a){if(renewing)return;target={id:a.id,plan:a.plan,expectedExpiry:a.expiry};$('target').textContent=a.label+' · '+names[a.plan]+' · current expiry '+fmt(a.expiry)+' IST';$('confirm').checked=false;$('renewal').hidden=false;$('renewStatus').textContent='';$('renewal').scrollIntoView({block:'start'});$('days').focus()}
function draw(v){
 report=v;page=v.page;$('dashboard').hidden=false;
 const k=$('kpis');k.replaceChildren();
 for(const [label,key,detail,color] of [['Valid pilot grants','active','Includes upcoming expiries','green'],['Due within 7 days','due7','Urgent renewals','amber'],['Due within 30 days','due30','Includes next 7 days','amber'],['Expired grants','expired','Eligible for manual reactivation','red'],['Direct customers','customers','All direct account records','blue'],['Free customers','free','Non-revoked free accounts','blue'],['Classroom seats','studentSeats',num(v.totals.redeemedSeats)+' redeemed; inherited access','purple'],['Pending invitations','pending','Direct customers only','purple']]){
  const card=el(k,'article','','kpi '+color);el(card,'div',label,'kpi-label');el(card,'strong',num(v.totals[key]));el(card,'small',detail)
 }
 const pb=$('planBars');pb.replaceChildren();const sum=v.plans.reduce((n,p)=>n+Number(p.total),0);
 for(const p of v.plans){const row=el(pb,'div');const top=el(row,'div','','bar-header');el(top,'span',names[p.plan]);el(top,'span',num(p.total)+' · '+(sum?Math.round(100*p.total/sum):0)+'%');const track=el(row,'div','','track');const bar=el(track,'span','','fill '+p.plan);bar.style.width=(sum?100*p.total/sum:0)+'%';if(p.plan!=='free')el(row,'small',num(p.active)+' valid · '+num(p.expired)+' expired','muted')}
 const out=$('outlook');out.replaceChildren();
 for(const [label,n,color] of [['Valid beyond 30 days',v.totals.active-v.totals.due30,'#17866b'],['Due in 8–30 days',v.totals.due30-v.totals.due7,'#b77a20'],['Due within 7 days',v.totals.due7,'#9a5b00'],['Expired',v.totals.expired,'#ba4351']]){const row=el(out,'div','','outlook-row'),left=el(row,'span');const dot=el(left,'span','','dot');dot.style.setProperty('--dot',color);left.append(document.createTextNode(label));el(row,'strong',num(n))}
 const rows=$('rows');rows.replaceChildren();
 for(const a of v.accounts){const tr=el(rows,'tr'),name=el(tr,'td');el(name,'strong',a.label);el(name,'small',(a.kind==='student'?'Student':'Customer')+(a.redeemed?' · Redeemed':' · Invitation pending'));const plan=el(tr,'td');el(plan,'span',names[a.plan]||a.plan,'pill '+a.plan);if(a.inherited)el(plan,'small','Inherited');const st=el(tr,'td');el(st,'span',states[a.status]||a.status,'pill '+a.status);el(tr,'td',a.expiry?fmt(a.expiry):'—');el(tr,'td',a.expiry?Math.max(0,Math.ceil((a.expiry-v.asOf)/86400))+' days':'—');const action=el(tr,'td');if(a.kind==='customer'&&a.plan!=='free'&&a.status!=='revoked'){const b=el(action,'button','Extend','secondary row-button');b.type='button';b.onclick=()=>selectRenew(a)}else action.textContent='—'}
 if(!v.accounts.length){const tr=el(rows,'tr'),td=el(tr,'td','No matching accounts.');td.colSpan=6}
 $('pageInfo').textContent='Page '+v.page+' of '+Math.max(1,Math.ceil(v.total/v.limit))+' · '+num(v.total)+' matching accounts';
 $('prev').disabled=v.page<=1;$('next').disabled=v.page*v.limit>=v.total;$('csv').disabled=!v.accounts.length;
 status('Updated '+fmt(v.asOf)+' IST · Manual pilot grants, not paid subscriptions.');
}
async function load(p=1){const n=++request;$('refresh').disabled=true;try{const v=await api('owner/subscriptions?'+new URLSearchParams({...applied,page:String(p)}));if(n!==request)return;draw(v)}catch(e){if(n!==request)return;report=null;$('dashboard').hidden=true;resetRenew();status(e.message,true)}finally{if(n===request)$('refresh').disabled=false}}
$('filters').onsubmit=e=>{e.preventDefault();if(renewing)return;applied=filterValues();resetRenew();load(1)};
$('refresh').onclick=()=>{if(!renewing){resetRenew();load(page)}};
$('prev').onclick=()=>{if(!renewing){resetRenew();load(Math.max(1,page-1))}};$('next').onclick=()=>{if(!renewing){resetRenew();load(page+1)}};
$('cancel').onclick=()=>{if(!renewing)resetRenew()};
$('renewForm').onsubmit=async e=>{e.preventDefault();if(!target||renewing||!$('confirm').checked)return;renewing=true;$('renewButton').disabled=true;$('cancel').disabled=true;try{const v=await api('owner/renew',{...target,days:Number($('days').value),confirm:true});resetRenew();await load(1);if(report)status('Access extended until '+fmt(v.expires)+' IST. No payment recorded.')}catch(e){$('renewStatus').textContent=e.message}finally{renewing=false;$('renewButton').disabled=false;$('cancel').disabled=false}};
function csvCell(v){let s=String(v??'');if(/^[\s]*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
$('csv').onclick=()=>{if(!report)return;const lines=[['Account','Account type','Plan','Access status','Redeemed','Expiry IST','Inherited'],...report.accounts.map(a=>[a.label,a.kind,a.plan,a.status,a.redeemed?'yes':'no',fmt(a.expiry),a.inherited?'yes':'no'])];const url=URL.createObjectURL(new Blob([lines.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='dsa-subscriptions-page-'+report.page+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
load();
})();