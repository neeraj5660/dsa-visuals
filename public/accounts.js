(()=>{'use strict';
const $=id=>document.getElementById(id),show=(id,v)=>{$(id).hidden=!v},say=s=>{$('status').textContent=s;$('workspaceStatus').textContent=s};
const api=async(path,data)=>{const r=await fetch('api/accounts/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Pilot accounts require the Cloudflare Worker; GitHub Pages is a static preview.');const v=await r.json();if(!r.ok)throw Object.assign(Error(v.error||'Request failed.'),{status:r.status});return v};
const displaySecret=(title,key)=>{$('secretTitle').textContent=title;$('secret').value=key;show('secretBox',true);$('accessPanel').classList.add('has-secret');$('accessPanel').scrollIntoView({block:'start'})};
$('clearSecret').onclick=()=>{$('secret').value='';show('secretBox',false);$('accessPanel').classList.remove('has-secret')};
const row=(parent,text,actions=[])=>{const li=document.createElement('li');li.textContent=text;for(const [name,fn] of actions){const b=document.createElement('button');b.type='button';b.textContent=name;b.style.margin='4px';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){say(e.message)}finally{b.disabled=false}};li.append(' ',b)}parent.append(li)};
const add=(parent,tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;parent.append(n);return n};
function action(parent,name,fn){const b=add(parent,'button',name,name==='Revoke'?'danger-action':'secondary');b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){say(e.message)}finally{b.disabled=false}}}
const bind=(id,fn)=>{$(id).onsubmit=async e=>{e.preventDefault();const b=$(id).querySelector('button');b.disabled=true;try{await fn()}catch(e){say(e.message)}finally{b.disabled=false}}};
let activityData=null,activityRequest=0,customerRequest=0,customerPage=1;
const labels={accounts:'Pilot accounts',redeemed:'Redeemed accounts',active_grants:'Active trial grants',classrooms:'Active classrooms',seats:'Reserved student seats',visitor_days:'Opt-in browser-days',active_accounts:'Signed-in accounts',demo_views:'Demo views',plan_views:'Plan page views',plan_selects:'Plan selections',sort_starts:'Sorting starts',sort_completions:'Sorting completions',math_starts:'Math starts',math_completions:'Math completions',registrations:'New redemptions',logins:'Account sign-ins','sort.start':'Test sorting starts','sort.complete':'Test sorting completions','math.start':'Test math starts','math.complete':'Test math completions'};
const timeLabel=ts=>new Date(ts*1000).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST';
function metric(parent,k,n,previous){
 const el=document.createElement('div');const tone=/expired|revoked/i.test(k)?'red':/due|pending/i.test(k)?'amber':/classroom|seat/i.test(k)?'purple':/active|redeemed|complete|registration/i.test(k)?'green':'blue';el.className='metric '+tone;
 const title=document.createElement('span');title.textContent=labels[k]||k.replaceAll('_',' ');
 const value=document.createElement('strong');value.textContent=Number(n??0).toLocaleString('en-IN');el.append(title,value);
 if(previous!==undefined){const delta=Number(n||0)-Number(previous||0);const note=document.createElement('small');note.textContent='Previous period: '+Number(previous||0).toLocaleString('en-IN')+' · '+(delta>0?'+':'')+delta;el.append(note)}
 parent.append(el);
}
async function customerDetail(id){
 const v=await api('owner/customer-activity?id='+encodeURIComponent(id));if($('owner').hidden)return;
 $('customerDetailTitle').textContent=v.account.label+' · administrative history';$('customerDetailEvents').replaceChildren();
 const rows=[...v.events.map(x=>({ts:x.ts,event:x.event})),...v.audit.map(x=>({ts:x.created_at,event:x.action}))].sort((a,b)=>b.ts-a.ts);
 for(const a of rows)row($('customerDetailEvents'),timeLabel(a.ts)+' · '+a.event);
 if(!rows.length)row($('customerDetailEvents'),'No recorded activity');show('customerDetail',true);
}
async function refreshCustomers(page=1){
 const request=++customerRequest;
 const params=new URLSearchParams({q:$('customerSearch').value,kind:$('customerKind').value,plan:$('customerPlan').value,state:$('customerState').value,page:String(page)});
 const v=await api('owner/customers?'+params.toString());if(request!==customerRequest||$('owner').hidden)return;
 customerPage=v.page;$('customerPageNote').textContent='Page '+v.page+' · '+v.total+' matching accounts · '+v.definition;
 $('customerPrevious').disabled=v.page<=1;$('customerNext').disabled=v.page*v.limit>=v.total;
 $('customers').replaceChildren();
 if(!v.accounts.length){const td=add(add($('customers'),'tr'),'td','No matching accounts.');td.colSpan=5}
 for(const a of v.accounts){
  const state=a.disabled?'disabled':!a.redeemed?'invited':a.plan!=='free'&&a.plan_expires<=Date.now()/1000?'expired':'redeemed';
  const actions=[['History',()=>customerDetail(a.id)]];
  if(!a.disabled){actions.push(['Recover access',()=>{$('recoveryId').value=a.id;$('recoveryLabel').textContent='Selected: '+a.label;$('recoveryKey').value='';$('recoveryConfirm').checked=false;show('recoveryForm',true);$('recoveryKey').focus()}]);if(a.kind==='customer')actions.push(['Select for grant',()=>{$('grantId').value=a.id;$('grantId').focus()}]);actions.push(['Revoke',async()=>{if(confirm('Disable this account and revoke access?')){await api('owner/revoke',{id:a.id});await refresh()}}])}
  const tr=add($('customers'),'tr'),name=add(tr,'td');add(name,'strong',a.label);add(name,'small',a.kind+' · '+a.id);const plan=add(tr,'td');add(plan,'span',a.plan,'pill '+a.plan);const stateCell=add(tr,'td');add(stateCell,'span',state,'pill '+state);add(tr,'td',timeLabel(a.created_at));const actionCell=add(tr,'td');for(const [label,fn] of actions)action(actionCell,label,fn);
 }
}
bind('recoveryForm',async()=>{
 const id=$('recoveryId').value,ownerKey=$('recoveryKey').value.trim(),confirmed=$('recoveryConfirm').checked;
 $('recoveryKey').value='';
 if(!confirmed)throw Error('Confirm that the account holder has been verified.');
 const v=await api('owner/recover',{id,ownerKey,confirm:true});
 show('recoveryForm',false);$('recoveryConfirm').checked=false;
 displaySecret('Replacement invitation (24 hours) — share privately:',v.inviteCode);
 await refreshCustomers(customerPage);say('Replacement invitation created. Previous login key and sessions revoked.');
});
$('cancelRecovery').onclick=()=>{$('recoveryKey').value='';$('recoveryId').value='';$('recoveryConfirm').checked=false;show('recoveryForm',false)};
let renewalPage=1,renewalRequest=0,renewalTarget=null;
function selectRenewal(a){
 renewalTarget={id:a.id,plan:a.plan,expectedExpiry:a.plan_expires};
 $('renewalTarget').textContent=a.label+' · '+a.plan+' · existing expiry '+timeLabel(a.plan_expires);
 $('renewalConfirm').checked=false;show('renewalForm',true);$('renewalDays').focus();
}
$('cancelRenewal').onclick=()=>{renewalTarget=null;$('renewalConfirm').checked=false;$('renewalTarget').textContent='';show('renewalForm',false)};
async function refreshRenewals(page=1){
 const n=++renewalRequest,v=await api('owner/renewals?filter='+encodeURIComponent($('renewalState').value)+'&page='+page);
 if(n!==renewalRequest||$('owner').hidden)return;
 renewalPage=v.page;$('renewalMetrics').replaceChildren();
 for(const [k,label] of [['active','Active grants'],['due7','Due within 7 days'],['due30','Due within 30 days'],['expired','Expired grants']])metric($('renewalMetrics'),label,v.totals[k]);
 $('renewalNote').textContent='Page '+v.page+' · '+v.total+' matching accounts · '+v.definition;
 $('renewalAccounts').replaceChildren();for(const a of v.accounts)row($('renewalAccounts'),a.label+' · '+a.plan+' · '+(a.plan_expires<=v.asOf?'Expired':'Expires')+' '+timeLabel(a.plan_expires)+(a.redeemed?'':' · Invitation pending'),[['Extend access',()=>selectRenewal(a)]]);
 if(!v.accounts.length)row($('renewalAccounts'),'No matching grants.');
 $('renewalPrevious').disabled=v.page<=1;$('renewalNext').disabled=v.page*v.limit>=v.total;
}
bind('renewalFilter',()=>refreshRenewals(1));
$('renewalPrevious').onclick=()=>refreshRenewals(Math.max(1,renewalPage-1)).catch(e=>say(e.message));
$('renewalNext').onclick=()=>refreshRenewals(renewalPage+1).catch(e=>say(e.message));
bind('renewalForm',async()=>{
 if(!renewalTarget||!$('renewalConfirm').checked)throw Error('Select a grant and confirm renewal.');
 const v=await api('owner/renew',{...renewalTarget,days:Number($('renewalDays').value),confirm:true});
 $('cancelRenewal').click();await Promise.all([refreshRenewals(renewalPage),refreshCustomers(customerPage)]);say('Access extended until '+timeLabel(v.expires)+'. No payment recorded.');
});
bind('customerSearchForm',()=>refreshCustomers(1));
$('customerPrevious').onclick=()=>refreshCustomers(Math.max(1,customerPage-1)).catch(e=>say(e.message));
$('customerNext').onclick=()=>refreshCustomers(customerPage+1).catch(e=>say(e.message));
$('databaseCheck').onclick=async()=>{const b=$('databaseCheck');b.disabled=true;try{const v=await api('owner/database-check',{});$('databaseStatus').textContent=v.ok?'Verified: '+v.requiredTables+' tables, '+v.seatTriggers+' seat triggers and successful transactional read/write/delete. '+(v.productSupportReady?'Support table present.':'Support table missing: '+(v.missingOptional||[]).join(', ')):'Database verification failed.'}catch(e){$('databaseStatus').textContent=e.message}finally{b.disabled=false}};

let supportPage=1,supportRequest=0,auxGeneration=0;
async function refreshSecurity(){
 const gen=auxGeneration,v=await api('owner/security');if(gen!==auxGeneration||$('owner').hidden)return;
 $('sessionMetrics').replaceChildren();for(const [k,n] of Object.entries({owner_sessions:v.owner_sessions,account_sessions:v.account_sessions,expired_sessions:v.expired_sessions}))metric($('sessionMetrics'),k,n);
 $('sessionNote').textContent='Current owner session expires '+timeLabel(v.owner_session_expires)+'. Valid sessions do not mean people are online. MFA is not configured.';
}
$('refreshSecurity').onclick=()=>refreshSecurity().catch(e=>say(e.message));
$('revokeOtherSessions').onclick=async()=>{if(!confirm('Sign out every other owner session? This session stays signed in.'))return;try{const v=await api('owner/revoke-other-sessions',{});await refreshSecurity();say(v.revoked+' other owner sessions revoked.')}catch(e){say(e.message)}};
$('cleanupExpired').onclick=async()=>{if(!confirm('Delete expired sessions and rate-limit buckets only? Customer accounts and activity are preserved.'))return;try{const v=await api('owner/cleanup-expired',{});await refreshSecurity();say('Removed '+v.sessions+' expired sessions and '+v.rateBuckets+' rate buckets.')}catch(e){say(e.message)}};
async function ownerRoster(id){
 const gen=auxGeneration,v=await api('owner/classroom-roster?id='+encodeURIComponent(id));if(gen!==auxGeneration||$('owner').hidden)return;
 $('ownerRosterTitle').textContent=v.teacher.label+' · '+v.students.length+' / '+v.capacity+' seats';
 $('ownerRoster').replaceChildren();for(const a of v.students)row($('ownerRoster'),a.label+' · '+(a.redeemed?'redeemed':'pending invitation'));
}
async function refreshClassrooms(){
 const gen=auxGeneration,v=await api('owner/classrooms');if(gen!==auxGeneration||$('owner').hidden)return;
 $('classroomNote').textContent='Showing '+v.classrooms.length+' active classrooms (up to '+v.limit+'). Teacher excluded from seat count.';
 $('ownerClassrooms').replaceChildren();for(const a of v.classrooms){const li=add($('ownerClassrooms'),'li','','classroom-card');add(li,'h4',a.label);add(li,'div',a.used+' / '+v.capacity+' seats reserved · '+a.redeemed+' redeemed');const meter=add(li,'progress','','seat-meter');meter.max=v.capacity;meter.value=a.used;meter.setAttribute('aria-label','Reserved seats for '+a.label);add(li,'div',(v.capacity-a.used)+' available · expires '+timeLabel(a.plan_expires),'hint');action(li,'View roster',()=>ownerRoster(a.id))}
 if(!v.classrooms.length)row($('ownerClassrooms'),'No active classrooms');
}
$('refreshClassrooms').onclick=()=>refreshClassrooms().catch(e=>say(e.message));
async function refreshMyTickets(){
 const gen=auxGeneration;try{const v=await api('support/list');if(gen!==auxGeneration||$('mySupport').hidden)return;$('mySupportNote').textContent='Latest 50 tickets';$('myTickets').replaceChildren();for(const t of v.tickets)row($('myTickets'),t.subject+' · '+t.state+'\n'+t.message+'\nReply: '+(t.reply||'Pending')+'\nUpdated '+timeLabel(t.updated_at));}catch(e){if(gen===auxGeneration)$('mySupportNote').textContent=e.message;}
}
bind('ticketCreate',async()=>{await api('support/create',{subject:$('ticketSubject').value,message:$('ticketMessage').value});$('ticketSubject').value='';$('ticketMessage').value='';await refreshMyTickets();say('Support ticket created.')});
$('refreshMyTickets').onclick=()=>refreshMyTickets();
async function refreshSupport(page=1){
 const request=++supportRequest,gen=auxGeneration,v=await api('owner/support?state='+encodeURIComponent($('supportState').value)+'&page='+page);if(request!==supportRequest||gen!==auxGeneration||$('owner').hidden)return;
 $('ownerTickets').replaceChildren();show('supportUpdate',false);$('supportPrevious').disabled=true;$('supportNext').disabled=true;
 if(!v.enabled){$('supportNote').textContent='Support database setup pending.';return}
 supportPage=v.page;$('supportNote').textContent=v.total+' matching tickets · page '+v.page;$('supportPrevious').disabled=v.page<=1;$('supportNext').disabled=v.page*v.limit>=v.total;
 for(const t of v.tickets){const li=add($('ownerTickets'),'li','','ticket-card');add(li,'h4',t.subject);add(li,'span',t.state.replaceAll('_',' '),'pill '+t.state);add(li,'p',t.label,'hint');add(li,'p',t.message);add(li,'p','Reply: '+(t.reply||'Pending'));action(li,'Reply / update',()=>{$('supportId').value=t.id;$('supportNewState').value=t.state;$('supportReply').value=t.reply;show('supportUpdate',true);$('supportReply').focus()})}
 if(!v.tickets.length)row($('ownerTickets'),'No matching tickets');
}
bind('supportFilter',()=>refreshSupport(1));
$('supportPrevious').onclick=()=>refreshSupport(Math.max(1,supportPage-1)).catch(e=>say(e.message));
$('supportNext').onclick=()=>refreshSupport(supportPage+1).catch(e=>say(e.message));
bind('supportUpdate',async()=>{await api('owner/support/update',{id:$('supportId').value,state:$('supportNewState').value,reply:$('supportReply').value});await refreshSupport(supportPage);say('Support ticket updated.')});

async function refreshPremium(){
 const g=auxGeneration;
 try{const v=await api('premium/catalog');if(g!==auxGeneration||$('account').hidden)return;show('premiumPanel',v.items.length>0);$('premiumNote').textContent=v.enabled?'Downloads require current subscription permissions.':'Private download storage not yet enabled.';$('premiumItems').replaceChildren();if(v.enabled)for(const item of v.items){const li=document.createElement('li'),link=document.createElement('a');link.textContent=item.title;link.href='api/accounts/premium/download?id='+encodeURIComponent(item.id);li.append(link);$('premiumItems').append(li)}}catch(e){if(g===auxGeneration&&!$('account').hidden){show('premiumPanel',true);$('premiumNote').textContent=e.message}}
}
const panelTitles={overview:['Overview','Manage your DSA Visuals business.'],customerArea:['Customers','Manage accounts, invitations and access.'],classroomArea:['Classrooms','Monitor seat reservations and roster access.'],supportArea:['Support','Review and respond to customer tickets.'],securityArea:['Security','Inspect database and session health.'],testArea:['Owner testing','Test the public arenas without recording runs.'],auditArea:['Audit log','Review recent administrative activity.']};
function routePanel(){const key=location.hash.slice(1),id=Object.hasOwn(panelTitles,key)?key:'overview';for(const k of Object.keys(panelTitles))show(k,k===id);for(const link of document.querySelectorAll('.owner-nav [data-panel]')){if(link.dataset.panel===id)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current')} $('workspaceTitle').textContent=panelTitles[id][0];$('workspaceSubtitle').textContent=panelTitles[id][1]}
window.addEventListener('hashchange',()=>{if(!$('owner').hidden){routePanel();$('workspaceTitle').focus({preventScroll:true});window.scrollTo(0,0)}});
$('ownerRefresh').onclick=async()=>{try{await refresh()}catch(e){say(e.message)}};
$('ownerSignOut').onclick=()=>$('logout').click();
async function refresh(){
 document.body.classList.remove('owner-mode');
 $('cancelRecovery').click();$('cancelRenewal').click();renewalRequest++;$('renewalMetrics').replaceChildren();$('renewalAccounts').replaceChildren();$('renewalNote').textContent='';show('studioLink',false);show('premiumPanel',false);$('premiumItems').replaceChildren();$('premiumNote').textContent='';
 auxGeneration++;supportRequest++;for(const id of ['myTickets','ownerTickets','ownerClassrooms','ownerRoster','sessionMetrics'])$(id).replaceChildren();for(const id of ['mySupportNote','supportNote','classroomNote','ownerRosterTitle','sessionNote'])$(id).textContent='';show('supportUpdate',false);$('supportReply').value='';$('supportId').value='';$('ticketSubject').value='';$('ticketMessage').value='';for(const id of ['account','teacher','owner','logout','mySupport'])show(id,false);activityRequest++;customerRequest++;activityData=null;show('customerDetail',false);$('customerDetailEvents').replaceChildren();$('databaseStatus').textContent='Not checked in this session.';$('customers').replaceChildren();$('audit').replaceChildren();$('metrics').replaceChildren();$('students').replaceChildren();
 let me;try{me=await api('me')}catch(e){if([401,403].includes(e.status)){show('credentials',true);say('Private pilot sign-in.');return}throw e}
 show('credentials',false);show('logout',true);
 if(me.role==='owner'){
  show('owner',true);document.body.classList.add('owner-mode');routePanel();const v=await api('owner/summary');$('metrics').replaceChildren();
  for(const [k,n] of Object.entries(v.stats))metric($('metrics'),k,n);
  const results=await Promise.allSettled([refreshCustomers(1),refreshSecurity(),refreshClassrooms(),refreshSupport(1),refreshRenewals(1)]);const failed=results.filter(x=>x.status==='rejected');if(failed.length)say('Some reports could not load: '+failed.map(x=>x.reason.message).join('; '));
  $('audit').replaceChildren();for(const a of v.audit)row($('audit'),timeLabel(a.created_at)+' · '+a.action+' · '+a.target);if(failed.length)return;
 }else{
  show('account',true);show('mySupport',true);await refreshMyTickets();$('accountText').textContent=me.account.label+' · '+me.entitlement.plan+' pilot'+(me.entitlement.expires?' · expires '+new Date(me.entitlement.expires*1000).toLocaleString():'');$('features').textContent='Permissions: '+(me.entitlement.features.join(', ')||'free demo only');
  await refreshPremium();
  if(me.entitlement.features.includes('creator.studio')){const g=auxGeneration;try{const v=await api('studio/config');if(g===auxGeneration&&!$('account').hidden)show('studioLink',v.enabled)}catch{}}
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