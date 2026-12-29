import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
test('public demo loader removes legacy third-party counter before executing embedded HTML',()=>{
 for(const dir of ['','public/']){
  const read=name=>readFileSync(new URL('../'+dir+name,import.meta.url),'utf8');
  const base64=Array.from({length:5},(_,i)=>read('payload-'+i+'.js').match(/"([A-Za-z0-9+/=]+)"/)[1]).join('');
  const decoded=gunzipSync(Buffer.from(base64,'base64')).toString('utf8'),loader=read('index.html');
  const start=loader.indexOf('const html = decoded.replace'),end=loader.indexOf('document.open();',start);
  assert.ok(start>=0&&end>start);
  const html=vm.runInNewContext(loader.slice(start,end)+'\nhtml;', {decoded});
  assert.ok(!html.includes('initVisitorCounter'));assert.ok(!html.includes('countapi.mileshilliard.com'));
  assert.ok(html.includes('function setTab(which)'));assert.ok(html.includes('function eventsBubble'));
 }
});
