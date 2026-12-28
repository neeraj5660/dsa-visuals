import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import vm from 'node:vm';
const files=['index.html','plans.html','buy.html','demo-limit.js','purchase-router.js','about.html','LICENSE.txt',...Array.from({length:5},(_,i)=>'payload-'+i+'.js')];
const read=(name)=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
for(const name of files){
  assert.ok(existsSync(new URL('../public/'+name,import.meta.url)), 'Missing published asset: '+name);
  assert.equal(read(name),readFileSync(new URL('../'+name,import.meta.url),'utf8'),'Root/public mismatch: '+name);
}
const plans=read('plans.html'), buy=read('buy.html'), router=read('purchase-router.js');
const script=buy.match(/<script>([\s\S]*?)<\/script>/)[1];
for(const [key,label,price] of [['pro','Pro','₹299'],['creator','Creator','₹799'],['classroom','Classroom','₹2,499']]){
  assert.ok(plans.includes('href="buy.html?plan='+key+'"'),'Missing plan link: '+key);
  assert.ok(read('demo-limit.js').includes('data-plan="'+label+'"'),'Missing arena plan: '+key);
  const nodes=new Map();
  const document={title:'',getElementById(id){if(!nodes.has(id))nodes.set(id,{textContent:'',children:[],appendChild(x){this.children.push(x)},addEventListener(){}});return nodes.get(id)},createElement(){return {textContent:''}}};
  vm.runInNewContext(script,{document,location:{search:'?plan='+key},URLSearchParams});
  assert.equal(nodes.get('selectedPlanHeading').textContent,label);
  assert.equal(nodes.get('selectedPrice').textContent,price);
  assert.equal(nodes.get('orderPrice').textContent,price);
  let handler, destination, prevented=false;
  vm.runInNewContext(router,{document:{addEventListener(_,fn){handler=fn}},window:{location:{assign(url){destination=url}}},encodeURIComponent});
  handler({target:{closest(){return {dataset:{plan:label}}}},preventDefault(){prevented=true},stopImmediatePropagation(){}});
  assert.equal(destination,'buy.html?plan='+key);
  assert.ok(prevented);
  console.log('PASS '+label+' '+price+' - plan links, arena routing, purchase summary');
}
assert.ok(read('index.html').includes('purchase-router.js'));
console.log('All subscription routing checks passed. Payment processing is not configured.');
