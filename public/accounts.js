(()=>{'use strict';
const $=id=>document.getElementById(id),show=(id,v)=>{$(id).hidden=!v},say=s=>{$('status').textContent=s};
const api=async(path,data)=>{const r=await fetch('api/accounts/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Pilot accounts require the Cloudflare Worker; GitHub Pages is a static preview.');const v=await r.json();if(!r.ok)throw Object.assign(Error(v.error||'Request failed.'),{status:r.status});return v};
const displaySecret=(title,key)=>{$('secretTitle').textContent=title;$('secret').value=key;show('secretBox',true)};
$('clearSecret').onclick=()=>{$('secret').value='';show('secretBox',false)};
const row=(parent,text,actions=[])=>{const li=document.createElement('li');li.textContent=text;for(const [name,fn] of actions){const b=document.createElement('button');b.type='button';b.textContent=name;b.style.margin='4px';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){say(e.message)}finally{b.disabled=false}};li.append(' ',b)}parent.append(li)};
const bind=(id,fn)=>{$(id).onsubmit=async e=>{e.preventDefault();const b=$(id).querySelector('button');b.disabled=true;try{await fn()}catch(e){say(e.message)}finally{b.disabled=false}}};
let activityData=null,activityRequest=0;
$('databaseCheck').onclick=async()=>{const b=$('databaseCheck');b.disabled=true;try{const v=await api('owner/database-check',{});$('databaseStatus').textContent=v.ok?'Verified: '+v.requiredTables+' tables, '+v.seatTriggers+' seat triggers and successful transactional read/write/delete.':'Database verification failed.'}catch(e){$('databaseStatus').textContent=e.message}finally{b.disabled=false}};
async function refreshActivity(){
 const request=++activityRequest;const v=await api('owner/activity?days='+encodeURIComponent($('activityDays').value));if(request!==activityRequest||$('owner').hidden)return;activityData=v;
 $('activityNote').textContent=v.start+' to '+v.end+' IST · '+v.visitor_definition+' '+v.active_definition;
 $('activityMetrics').replaceChildren();
 for(const [k,n] of Object.entries(v.totals)){const el=document.createElement('div');el.className='metric';el.textContent=k.replaceAll('_',' ')+': '+n;$('activityMetrics').append(el)}
 const table=$('activityTable');table.replaceChildren();const fields=['day',...Object.keys(v.totals)];
 const tr=(data,header)=>{const r=document.createElement('tr');for(const item of data){const c=document.createElement(header?'th':'td');c.textContent=item;c.style.cssText='padding:6px;border-bottom:1px solid #ccd7e5;text-align:left;white-space:nowrap';r.append(c)}table.append(r)};
 tr(fields.map(k=>k.replaceAll('_',' ')),true);for(const d of v.daily)tr(fields.map(k=>d[k]),false);
 $('accountActivity').replaceChildren();for(const a of v.recent)row($('accountActivity'),new Date(a.ts*1000).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST · '+a.label+' · '+a.event);
}
bind('activityControls',refreshActivity);
$('activityDays').onchange=()=>refreshActivity().catch(e=>say(e.message));
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('owner').hidden)refreshActivity().catch(e=>say(e.message))});
setInterval(()=>{if(!document.hidden&&!$('owner').hidden)refreshActivity().catch(e=>say(e.message))},15000);
$('activityCsv').onclick=()=>{if(!activityData)return;const fields=['day',...Object.keys(activityData.totals)];const csv=[fields.join(','),...activityData.daily.map(r=>fields.map(k=>r[k]).join(','))].join('\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='dsa-activity-'+activityData.end+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
async function refresh(){
 for(const id of ['account','teacher','owner','logout'])show(id,false);activityRequest++;activityData=null;$('databaseStatus').textContent='Not checked in this session.';$('activityMetrics').replaceChildren();$('activityTable').replaceChildren();$('accountActivity').replaceChildren();$('customers').replaceChildren();$('audit').replaceChildren();$('metrics').replaceChildren();$('students').replaceChildren();
 let me;try{me=await api('me')}catch(e){if([401,403].includes(e.status)){show('credentials',true);say('Private pilot sign-in.');return}throw e}
 show('credentials',false);show('logout',true);
 if(me.role==='owner'){
  show('owner',true);const v=await api('owner/summary');await refreshActivity();$('metrics').replaceChildren();
  for(const [k,n] of Object.entries(v.stats)){const box=document.createElement('div');box.className='metric';box.textContent=k.replaceAll('_',' ')+': '+(n??0);$('metrics').append(box)}
  $('customers').replaceChildren();for(const a of v.accounts)row($('customers'),a.label+' · '+a.kind+' · '+a.plan+' · '+(a.disabled?'disabled':a.redeemed?'redeemed':'invited')+' · '+(a.last_login?'last sign-in '+new Date(a.last_login*1000).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':'no sign-in recorded')+' · '+a.id,a.disabled?[]:[...(a.kind==='customer'?[['Select for grant',()=>{$('grantId').value=a.id;$('grantId').focus()}]]:[]),['Revoke',async()=>{if(confirm('Disable this account and revoke access?')){await api('owner/revoke',{id:a.id});await refresh()}}]]);
  $('audit').replaceChildren();for(const a of v.audit)row($('audit'),new Date(a.created_at*1000).toLocaleString()+' · '+a.action+' · '+a.target);
 }else{
  show('account',true);$('accountText').textContent=me.account.label+' · '+me.entitlement.plan+' pilot'+(me.entitlement.expires?' · expires '+new Date(me.entitlement.expires*1000).toLocaleString():'');$('features').textContent='Permissions: '+(me.entitlement.features.join(', ')||'free demo only');
  if(me.entitlement.plan==='classroom'){show('teacher',true);const v=await api('classroom/roster');$('capacity').textContent=v.used+' / '+v.capacity+' seats reserved';$('students').replaceChildren();for(const a of v.students)row($('students'),a.label+' · '+(a.redeemed?'redeemed':'pending invite'),[['Remove',async()=>{if(confirm('Remove this seat and its inherited access?')){await api('classroom/remove',{id:a.id});await refresh()}}]])}
 }
 say('Signed in · pilot only · no payments.');
}
bind('auth',async()=>{const v=await api($('mode').value,{code:$('key').value.trim()});$('key').value='';if(v.loginKey)displaySecret('Your account login key:',v.loginKey);await refresh()});
bind('customerInvite',async()=>{const v=await api('owner/invite',{label:$('customerLabel').value});$('customerLabel').value='';displaySecret('Customer invitation (24 hours):',v.inviteCode);await refresh()});
bind('studentInvite',async()=>{const v=await api('classroom/invite',{label:$('studentLabel').value});$('studentLabel').value='';displaySecret('Student invitation (24 hours):',v.inviteCode);await refresh()});
bind('grant',async()=>{await api('owner/grant',{id:$('grantId').value.trim(),plan:$('grantPlan').value,days:Number($('days').value)});await refresh()});
$('logout').onclick=async()=>{try{await api('logout',{});$('clearSecret').click();await refresh()}catch(e){say(e.message)}};
(async()=>{try{const c=await api('config');if(!c.enabled)return say('Pilot accounts are not configured. Free demo remains available.');await refresh()}catch(e){say(e.message)}})();
})();