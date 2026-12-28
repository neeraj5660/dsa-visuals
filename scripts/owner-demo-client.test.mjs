import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
const code=readFileSync(new URL('../public/demo-limit.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(owner,initial=0){
 const values=new Map([['ng_sorting_math_demo_runs_v1',String(initial)]]),nodes=new Map(),listeners=new Map(),observers=new Map(),posts=[],events=[];
 let allow=true,engineStarts=0;
 const make=()=>({id:'',style:{},textContent:'',disabled:false,children:[],classList:{toggle(){}},setAttribute(){},addEventListener(){},append(...v){this.children.push(...v)},appendChild(v){this.children.push(v)},insertAdjacentHTML(){},before(){},scrollIntoView(){}});
 for(const id of ['startSort','startMath','sortStatus','mathStatus','trialUsed','trialNote','subUsed','tabSorting','tabMath','tabPlans','ownerTestStatus']){const n=make();n.id=id;nodes.set('#'+id,n)}
 const tab=make();nodes.set('.tabbar',tab);
 const doc={cookie:'',head:make(),body:make(),querySelector:s=>nodes.get(s)||null,querySelectorAll:()=>[],createElement:make,addEventListener:(type,fn)=>listeners.set(type,fn),dispatchEvent:e=>events.push(e.detail.event||e.detail)};
 function click(k){const b=nodes.get(k==='sort'?'#startSort':'#startMath');if(b.disabled)return false;let stopped=false;const e={target:{closest:()=>b},preventDefault(){stopped=true},stopImmediatePropagation(){stopped=true}};listeners.get('click')(e);if(!stopped)engineStarts++;return !stopped}
 for(const k of ['sort','math']){const n=nodes.get(k==='sort'?'#startSort':'#startMath');n.textContent='Start';n.click=()=>click(k)}
 class MutationObserver{constructor(fn){this.fn=fn}observe(n){observers.set(n,this.fn)}}
 const context={window:{__DSA_OWNER_TEST__:owner},document:doc,location:{protocol:'https:'},localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},crypto:webcrypto,MutationObserver,CustomEvent:class{constructor(t,v){this.detail=v.detail}},setTimeout:()=>0,clearTimeout(){},requestAnimationFrame(){},addEventListener(){},fetch:async(url,options)=>{assert.equal(url,'api/accounts/owner/test');const v=JSON.parse(options.body);posts.push(v);return allow?{ok:true,json:async()=>({accepted:true})}:{ok:false,status:401}}};
 vm.runInNewContext(code,context);
 return {click,done(k){const n=nodes.get(k==='sort'?'#sortStatus':'#mathStatus');n.textContent='Complete.';observers.get(n)()},posts,events,values,status:()=>nodes.get('#ownerTestStatus').textContent,engineStarts:()=>engineStarts,expire:()=>{allow=false}};
}
test('owner runs bypass only the demo browser allowance and never emit public activity',async()=>{
 const h=setup(true,2);
 for(const k of ['sort','math','sort']){
  h.click(k);await tick();assert.equal(h.posts.at(-1).event,k+'.start');
  h.done(k);await tick();assert.equal(h.posts.at(-1).event,k+'.complete');
  assert.equal(h.posts.at(-2).id,h.posts.at(-1).id);
 }
 assert.equal(h.engineStarts(),3);assert.equal(h.values.get('ng_sorting_math_demo_runs_v1'),'2');assert.deepEqual(h.events,[]);
 h.expire();h.click('sort');await tick();assert.equal(h.engineStarts(),3);assert.match(h.status(),/session expired/);
});
test('normal visitors retain the two-start limit and public events',()=>{
 const h=setup(false);
 h.click('sort');h.done('sort');h.click('math');h.done('math');h.click('sort');
 assert.equal(h.engineStarts(),2);assert.equal(h.values.get('ng_sorting_math_demo_runs_v1'),'2');assert.deepEqual(h.events,['sort.start','sort.complete','math.start','math.complete']);assert.equal(h.posts.length,0);
});
