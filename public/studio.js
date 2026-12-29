(()=>{'use strict';
const $=id=>document.getElementById(id),status=s=>$('status').textContent=s,canvas=$('canvas'),ctx=canvas.getContext('2d');
let scene=null,active=null,url=null;
const api=async(path,data)=>{const r=await fetch('api/accounts/studio/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Studio unavailable');return v};
function lock(v){for(const id of ['generate','play','record'])$(id).disabled=v;$('stop').disabled=!v}
function clear(){if(url)URL.revokeObjectURL(url);url=null;$('download').hidden=true;$('download').removeAttribute('href')}
function draw(index){const f=scene.frames[index],w=canvas.width,h=canvas.height,u=Math.min(w,h),pad=u*.075,bottom=h*.8,bw=(w-2*pad)/f.values.length;
 ctx.fillStyle='#10213b';ctx.fillRect(0,0,w,h);ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='bold '+Math.round(u*.055)+'px system-ui';ctx.fillText(scene.title,w/2,h*.1,w-pad*2);ctx.font=Math.round(u*.033)+'px system-ui';ctx.fillText(scene.algorithm.toUpperCase()+' SORT',w/2,h*.16,w-pad*2);
 for(let i=0;i<f.values.length;i++){const bh=h*.54*f.values[i]/f.values.length;ctx.fillStyle=index===scene.frames.length-1?'#39c99b':f.active.includes(i)?'#ffd166':'#69aafa';ctx.fillRect(pad+i*bw,bottom-bh,bw*.82,bh)}
 ctx.fillStyle='#fff';ctx.fillText(index===scene.frames.length-1?'SORTED':'Sorting in progress',w/2,h*.87,w-pad*2);ctx.fillText(scene.brand||'DSA Visuals',w/2,h*.94,w-pad*2);
}
function finish(job,msg){if(active!==job)return;cancelAnimationFrame(job.raf);if(job.stream)job.stream.getTracks().forEach(t=>t.stop());active=null;lock(false);status(msg)}
function cancel(){const job=active;if(!job)return;job.canceled=true;cancelAnimationFrame(job.raf);if(job.rec&&job.rec.state!=='inactive')job.rec.stop();else finish(job,'Canceled.')}
async function run(record){if(active||!scene)return;const job={};active=job;lock(true);clear();
 try{await api('config');if(active!==job)return;draw(0);
 if(record){if(!canvas.captureStream||typeof MediaRecorder==='undefined')throw Error('Try Chrome or Edge for WebM recording.');
 const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(x=>MediaRecorder.isTypeSupported(x));if(!mime)throw Error('WebM unsupported.');
 job.stream=canvas.captureStream(30);job.rec=new MediaRecorder(job.stream,{mimeType:mime,videoBitsPerSecond:6000000});const chunks=[];
 job.rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
 job.rec.onerror=()=>{job.canceled=true;finish(job,'Recording failed.')};
 job.rec.onstop=()=>{if(active!==job)return;if(job.canceled)return finish(job,'Canceled.');const blob=new Blob(chunks,{type:mime});if(!blob.size)return finish(job,'Empty recording. Try again.');url=URL.createObjectURL(blob);$('download').href=url;$('download').hidden=false;finish(job,'Recording ready.')};job.rec.start();}
 status(record?'Recording — keep tab visible.':'Playing preview.');const start=performance.now();
 function tick(now){if(active!==job||job.canceled)return;const f=Math.min(1,(now-start)/(scene.seconds*1000));draw(f>=.94?scene.frames.length-1:Math.floor(f/.94*(scene.frames.length-1)));if(f<1)job.raf=requestAnimationFrame(tick);else if(job.rec&&job.rec.state==='recording')job.rec.stop();else finish(job,'Preview complete.')}
 job.raf=requestAnimationFrame(tick);
 }catch(e){finish(job,e.message)}}
 $('settings').onsubmit=async e=>{e.preventDefault();if(active)return;const job={};active=job;lock(true);clear();$('preview').hidden=true;scene=null;try{const v=await api('storyboard',{title:$('title').value,brand:$('brand').value,algorithm:$('algorithm').value,format:$('format').value,count:Number($('count').value),seconds:Number($('seconds').value)});if(active!==job)return;scene=v;canvas.width=v.width;canvas.height=v.height;draw(0);$('preview').hidden=false;finish(job,'Preview ready.')}catch(e){finish(job,e.message)}};
 $('play').onclick=()=>run(false);$('record').onclick=()=>run(true);$('stop').onclick=cancel;document.addEventListener('visibilitychange',()=>{if(document.hidden&&active?.rec)cancel()});window.addEventListener('pagehide',()=>{cancel();clear()});
 api('config').then(()=>{$('controls').hidden=false;status('Creator pilot authorized.')}).catch(e=>status(e.message));
})();