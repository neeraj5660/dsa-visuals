(()=>{'use strict';
const $=id=>document.getElementById(id), status=t=>$('status').textContent=t;
const api=async(path,data)=>{const r=await fetch('api/accounts/learning/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Classroom service unavailable. Sign in using the account dashboard.');return v};
const add=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e};
function action(parent,name,fn){const b=add(parent,'button',name);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){status(e.message)}finally{b.disabled=false}}}
let generation=0;
async function refresh(){
 const g=++generation;$('progress').hidden=true;$('teacher').hidden=true;$('list').hidden=true;$('items').replaceChildren();$('students').replaceChildren();
 const v=await api('list');if(g!==generation)return;
 $('teacher').hidden=v.role!=='teacher';$('list').hidden=false;
 if(!v.assignments.length)add($('items'),'p','No assignments yet.');
 for(const a of v.assignments){
  const card=add($('items'),'article','');add(card,'h3',a.title);add(card,'p','Arena: '+a.arena+(a.archived?' · Archived':''));add(card,'p',a.instructions);
  if(v.role==='teacher'){
   add(card,'p',a.completed+' / '+a.students+' reported complete');
   action(card,'View student progress',async()=>{const d=await api('progress?id='+encodeURIComponent(a.id));if(g!==generation)return;$('progressTitle').textContent=a.title+' — student progress';$('students').replaceChildren();for(const s of d.students)add($('students'),'li',s.label+' · '+(s.completed_at?'Reported complete':s.redeemed?'Pending':'Invitation pending'));$('progress').hidden=false;$('progress').scrollIntoView({block:'start'})});
   if(!a.archived)action(card,'Archive',async()=>{if(confirm('Archive this assignment? It will disappear from student lists.')){await api('archive',{id:a.id});await refresh()}});
  }else{
   add(card,'p',a.completed_at?'Reported complete':'Not completed');
   if(!a.completed_at)action(card,'Mark complete',async()=>{if(confirm('Confirm that you completed this assignment. This is self-reported.')){await api('complete',{id:a.id});await refresh()}});
  }
 }
 status(v.definition);
}
$('create').onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;try{await api('create',{title:$('title').value,instructions:$('instructions').value,arena:$('arena').value});$('create').reset();await refresh()}catch(e){status(e.message)}finally{b.disabled=false}};
$('refresh').onclick=()=>refresh().catch(e=>status(e.message));
refresh().catch(e=>status(e.message));
})();