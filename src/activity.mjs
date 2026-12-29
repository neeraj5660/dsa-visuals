// Legacy telemetry endpoint: intentionally never reads request bodies or writes records.
export const istDay=(ts=Math.floor(Date.now()/1000))=>new Date((ts+19800)*1000).toISOString().slice(0,10);
export async function telemetry(req,e){
 return new Response(JSON.stringify({enabled:false,accepted:false,reason:'Usage tracking disabled'}),{status:req.method==='GET'?200:410,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
}
