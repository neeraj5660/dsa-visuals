import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
test('owner workspace markup preserves unique IDs, links and script selectors',()=>{
 const html=read('accounts.html'),js=read('accounts.js'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const m of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),'Missing ID '+m[1]);
 const panels=[...html.matchAll(/data-panel="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(panels.length,9);
 for(const p of panels){assert.ok(ids.includes(p));assert.ok(js.includes(p));}
 assert.match(html,/href="owner\.css\?v=10"/);assert.match(html,/href="subscriptions\.html"/);
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(read('owner.css'),/@media\(max-width:760px\)/);
});
