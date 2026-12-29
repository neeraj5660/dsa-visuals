// Owner-only report. Inherited student seats never count as direct subscriptions.
const cte=`WITH params AS (SELECT ? AS t), records AS (
 SELECT a.id,a.label,a.kind,a.disabled,CASE WHEN a.login_hash IS NULL THEN 0 ELSE 1 END AS redeemed,
 CASE WHEN a.kind='student' THEN CASE WHEN teacher.id IS NOT NULL AND a.disabled=0 THEN 'pro' ELSE 'free' END ELSE a.plan END AS plan,
 CASE WHEN a.kind='student' THEN CASE WHEN teacher.id IS NOT NULL AND a.disabled=0 THEN teacher.plan_expires ELSE 0 END ELSE a.plan_expires END AS expiry,
 CASE WHEN a.kind='student' AND teacher.id IS NOT NULL AND a.disabled=0 THEN 1 ELSE 0 END AS inherited,
 a.created_at
 FROM pilot_accounts a CROSS JOIN params
 LEFT JOIN pilot_seats seat ON seat.student_id=a.id AND seat.active=1 AND a.kind='student'
 LEFT JOIN pilot_accounts teacher ON teacher.id=seat.teacher_id AND teacher.kind='customer' AND teacher.disabled=0 AND teacher.plan='classroom' AND teacher.plan_expires>params.t
), classified AS (
 SELECT records.*,CASE WHEN disabled=1 THEN 'revoked' WHEN plan='free' THEN 'free'
 WHEN expiry<=params.t THEN 'expired' WHEN expiry<=params.t+604800 THEN 'due7'
 WHEN expiry<=params.t+2592000 THEN 'due30' ELSE 'active' END AS status
 FROM records CROSS JOIN params
) `;
export async function subscriptionReport({e,u,first,all,now,fail}){
 const t=now(),kind=u.searchParams.get('kind')||'customer',plan=u.searchParams.get('plan')||'all',status=u.searchParams.get('status')||'all',search=(u.searchParams.get('q')||'').trim().slice(0,80);
 if(!['all','customer','student'].includes(kind)||!['all','free','pro','creator','classroom'].includes(plan)||!['all','active','due7','due30','expired','free','revoked','pending'].includes(status))fail(400,'Invalid subscription filter.');
 const page=Math.min(10000,Math.max(1,parseInt(u.searchParams.get('page')||'1',10)||1)),limit=25;
 const totals=await first(e,cte+`SELECT COUNT(*) AS accounts,
 COUNT(CASE WHEN kind='customer' THEN 1 END) AS customers,
 COUNT(CASE WHEN kind='customer' AND status IN ('active','due7','due30') THEN 1 END) AS active,
 COUNT(CASE WHEN kind='customer' AND status='due7' THEN 1 END) AS due7,
 COUNT(CASE WHEN kind='customer' AND status IN ('due7','due30') THEN 1 END) AS due30,
 COUNT(CASE WHEN kind='customer' AND status='expired' THEN 1 END) AS expired,
 COUNT(CASE WHEN kind='customer' AND status='free' THEN 1 END) AS free,
 COUNT(CASE WHEN kind='student' AND inherited=1 THEN 1 END) AS studentSeats,
 COUNT(CASE WHEN kind='student' AND inherited=1 AND redeemed=1 THEN 1 END) AS redeemedSeats,
 COUNT(CASE WHEN kind='customer' AND disabled=0 AND redeemed=0 THEN 1 END) AS pending,
 COUNT(CASE WHEN disabled=1 THEN 1 END) AS revoked FROM classified`,t);
 const groups=await all(e,cte+`SELECT plan,COUNT(*) AS total,
 COUNT(CASE WHEN status IN ('active','due7','due30') THEN 1 END) AS active,
 COUNT(CASE WHEN status='expired' THEN 1 END) AS expired
 FROM classified WHERE kind='customer' AND disabled=0 GROUP BY plan`,t);
 const conditions=[],args=[];
 if(kind!=='all'){conditions.push('kind=?');args.push(kind)}
 if(plan!=='all'){conditions.push('plan=?');args.push(plan)}
 if(status==='active')conditions.push("status IN ('active','due7','due30')");
 else if(status==='due30')conditions.push("status IN ('due7','due30')");
 else if(status==='pending')conditions.push("redeemed=0 AND disabled=0");
 else if(status!=='all'){conditions.push('status=?');args.push(status)}
 if(search){conditions.push('(instr(lower(label),lower(?))>0 OR instr(id,?)>0)');args.push(search,search)}
 const where=conditions.length?' WHERE '+conditions.join(' AND '):'';
 const count=await first(e,cte+'SELECT COUNT(*) AS n FROM classified'+where,t,...args);
 const accounts=await all(e,cte+`SELECT id,label,kind,plan,expiry,status,redeemed,inherited,created_at FROM classified`+where+` ORDER BY CASE status WHEN 'due7' THEN 0 WHEN 'expired' THEN 1 WHEN 'due30' THEN 2 WHEN 'active' THEN 3 WHEN 'free' THEN 4 ELSE 5 END,expiry,id LIMIT ? OFFSET ?`,t,...args,limit,(page-1)*limit);
 return {totals,plans:['free','pro','creator','classroom'].map(plan=>groups.find(x=>x.plan===plan)||{plan,total:0,active:0,expired:0}),accounts,page,limit,total:Number(count.n),asOf:t,billing:'not connected',definition:'Manual pilot grants, not paid subscriptions. Active includes pending invitations with valid grants; 7-day expiry is included in 30-day expiry. Student seats are separate from direct subscriptions. Revoked accounts may have their original plan erased.'};
}
