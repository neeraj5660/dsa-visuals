// Private R2 objects are never addressed using user-supplied storage paths.
const catalog=Object.freeze({
 'logic-guide':{feature:'logic',key:'v1/logic-guide.pdf',filename:'dsa-logic-guide.pdf',type:'application/pdf',title:'Logic guide'},
 'standard-export-sample':{feature:'export.standard',key:'v1/standard-export.webm',filename:'dsa-standard-export.webm',type:'video/webm',title:'Standard export sample'},
 'creator-export-sample':{feature:'export.4k',key:'v1/creator-export.webm',filename:'dsa-creator-export.webm',type:'video/webm',title:'Creator export sample'}
});
export async function premiumRoute({e,s,p,m,u,entitlement,fail,out}){
 if(s.role!=='account')fail(403,'Customer account required.');
 const access=await entitlement(e,s.account);
 const enabled=e.PREMIUM_MODE==='pilot'&&!!e.PREMIUM_ASSETS;
 if(p==='premium/catalog'&&m==='GET')return out({enabled,mode:'pilot',plan:access.plan,expires:access.expires,items:Object.entries(catalog).filter(([,item])=>access.features.includes(item.feature)).map(([id,item])=>({id,title:item.title,feature:item.feature})),note:'Private pilot downloads only; full arenas and live video generation are not connected.'});
 if(p==='premium/download'&&m==='GET'){
  const id=u.searchParams.get('id');
  if(!id||!Object.hasOwn(catalog,id))fail(404,'Unknown premium item.');
  const item=catalog[id];
  if(!access.features.includes(item.feature))fail(403,'Active feature permission required.');
  if(!enabled)fail(503,'Private premium storage is not configured.');
  const object=await e.PREMIUM_ASSETS.get(item.key);
  if(!object)fail(404,'Premium item not yet available.');
  return new Response(object.body,{headers:{
   'Content-Type':item.type,'Content-Disposition':'attachment; filename="'+item.filename+'"',
   'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache',
   'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
   'X-Frame-Options':'DENY'
  }});
 }
 fail(404,'Unknown premium route.');
}
