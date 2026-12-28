import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
const code=readFileSync(new URL('../public/telemetry.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup({optIn=false,fail=false}={}){
 const storage=new Map(optIn?[['dsa_analytics_opt_in_v1','yes']]:[]);
 const handlers=new Map(),posts=[];
 let panel,failNext=fail,configResolve;
 const config=new Promise(resolve=>{configResolve=resolve});
 const element=()=>({style:{},children:[],hidden:false,textContent:'',setAttribute(){},append(...children){this.children.push(...children)}});
 const anchor={before(x){panel=x}};
 const document={createElement:element,querySelector(){return anchor},addEventListener(n,h){handlers.set(n,h)},body:{prepend(x){panel=x}}};
 const fetch=async(url,options)=>{
  assert.equal(url,'https://example.com/api/telemetry');
  if(options.method!=='POST'){await config;return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({enabled:true})}}
  const body=JSON.parse(options.body);posts.push(body);
  if(failNext){failNext=false;return {ok:false,status:503}}
  return {ok:true,json:async()=>({accepted:true})};
 };
 const context={document,location:{pathname:'/',href:'https://example.com/'},URL,crypto:webcrypto,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},fetch};
 vm.runInNewContext(code,context);
 return {posts,ready:()=>configResolve(),start:()=>handlers.get('dsa-demo-event')({detail:'sort.start'}),done:()=>handlers.get('dsa-demo-event')({detail:'sort.complete'}),toggle:()=>panel.children[1].onclick(),retry:()=>panel.children[3].onclick(),status:()=>panel.children[2].textContent};
}
test('consent is required; opted-in start and completion are acknowledged',async()=>{
 const h=setup();h.ready();await tick();h.start();h.done();await tick();assert.equal(h.posts.length,0);
 h.toggle();h.start();h.done();await tick();await tick();
 assert.deepEqual(h.posts.map(x=>x.event),['demo.view','sort.start','sort.complete']);assert.match(h.status(),/Recorded: sort complete/);
 h.toggle();h.start();await tick();assert.equal(h.posts.length,3);
});
test('events during configuration are queued and a retry reuses the event ID',async()=>{
 const h=setup({optIn:true,fail:true});h.start();h.done();assert.equal(h.posts.length,0);h.ready();await tick();
 assert.match(h.status(),/not recorded yet/);assert.equal(h.posts.length,1);h.retry();await tick();await tick();
 assert.equal(h.posts[0].id,h.posts[1].id);
 assert.deepEqual(h.posts.slice(1).map(x=>x.event),['demo.view','sort.start','sort.complete']);assert.match(h.status(),/Recorded: sort complete/);
});
