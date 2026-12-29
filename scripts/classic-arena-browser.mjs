import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fullArenaResponse} from '../src/full-arena.mjs';
const server=createServer(async(req,res)=>{
 const path=req.url;
 if(path==='/api/accounts/owner/test'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"allowed":true}');return;}
 if(path==='/api/accounts/owner/full-arena'||path==='/api/accounts/owner/full-arena.js'){
  const r=fullArenaResponse(path);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());return;
 }
 res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/api/accounts/owner/full-arena';
const browser=await chromium.launch({headless:true});
try{
 for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:')?r.continue():r.abort());
  await page.goto(url);await page.locator('#sortLanes .lane').first().waitFor();
  assert.equal(await page.locator('#algorithmChoices .choice').count(),14);
  async function hasBars(){return page.locator('#sortLanes canvas').evaluateAll(cs=>cs.every(c=>{const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<pixels.length;i+=4)if(pixels[i]===38&&pixels[i+1]===116&&pixels[i+2]===217)return true;return false}))}
  assert.equal(await hasBars(),true,'Initial canvases must be painted');
  await page.locator('#barCount').selectOption('100000');assert.equal(await hasBars(),true,'Large array preview must be visible');
  await page.locator('#startSort').click();await page.waitForFunction(()=>[...document.querySelectorAll('#sortLanes [data-role=operations]')].every(e=>Number(e.textContent.replaceAll(',',''))>0));
  await page.locator('#pauseSort').click();await page.waitForFunction(()=>document.querySelector('#pauseSort').textContent==='Resume');
  await page.locator('#startSort').click();
  await page.locator('#barCount').selectOption('30');
  await page.locator('#sortSpeed').evaluate(el=>{el.value='5';el.dispatchEvent(new Event('input',{bubbles:true}))});
  await page.locator('#startSort').click();await page.waitForFunction(()=>document.querySelector('#sortResult').classList.contains('show'),{},{timeout:30000});
  assert.equal(await page.locator('#sortResultList .result-row').count(),3);
  assert.ok((await page.locator('#sortStatus').innerText()).includes('Complete'));
  await page.locator('#startSort').click();await page.locator('#tabMath').click();await page.locator('#mathLanes canvas').first().waitFor();
  await page.locator('#tabSorting').click();assert.equal(await hasBars(),true);
  assert.deepEqual(errors,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),'Page should not overflow horizontally');
  await page.screenshot({path:'classic-arena-'+viewport.width+'.png',fullPage:true});await page.close();
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
