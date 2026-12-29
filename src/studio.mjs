const formats=Object.freeze({'16:9':[1920,1080],'9:16':[1080,1920],'1:1':[1080,1080]});
export function storyboard(v){
 if(!Object.hasOwn(formats,v.format)||!['bubble','insertion','selection'].includes(v.algorithm)||!Number.isInteger(v.count)||v.count<8||v.count>32||!Number.isInteger(v.seconds)||v.seconds<5||v.seconds>30||typeof v.title!=='string'||!v.title.trim()||v.title.length>60||typeof v.brand!=='string'||v.brand.length>40)return null;
 const values=Array.from({length:v.count},(_,i)=>i+1);
 for(let i=values.length-1;i>0;i--){const n=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);[values[i],values[n]]=[values[n],values[i]]}
 const frames=[{values:values.slice(),active:[]}];const swap=(i,j)=>{[values[i],values[j]]=[values[j],values[i]];frames.push({values:values.slice(),active:[i,j]})};
 if(v.algorithm==='bubble')for(let end=values.length-1;end>0;end--)for(let i=0;i<end;i++){if(values[i]>values[i+1])swap(i,i+1)}
 if(v.algorithm==='insertion')for(let i=1;i<values.length;i++)for(let j=i;j>0&&values[j-1]>values[j];j--)swap(j-1,j);
 if(v.algorithm==='selection')for(let i=0;i<values.length-1;i++){let min=i;for(let j=i+1;j<values.length;j++)if(values[j]<values[min])min=j;if(min!==i)swap(i,min)}
 frames.push({values:values.slice(),active:[]});
 return {title:v.title.trim(),brand:v.brand.trim(),algorithm:v.algorithm,width:formats[v.format][0],height:formats[v.format][1],seconds:v.seconds,fps:30,frames};
}
export async function studioRoute({req,e,s,p,m,entitlement,input,fail,out,throttle}){
 if(s.role!=='account'||!(await entitlement(e,s.account)).features.includes('creator.studio'))fail(403,'Active Creator access required.');
 if(e.STUDIO_MODE!=='pilot')fail(503,'Creator Studio pilot disabled.');
 if(p==='studio/config'&&m==='GET')return out({enabled:true});
 if(p==='studio/storyboard'&&m==='POST'){await throttle(req,e,'studio:'+s.account_id);const v=storyboard(await input(req));if(!v)fail(400,'Invalid storyboard settings.');return out(v)}
 fail(404,'Unknown studio route.');
}