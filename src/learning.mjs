// Classroom assignments: completion is student-reported, not verified arena performance.
export async function assignmentRoute({req,e,s,p,m,u,first,all,run,input,fail,out,now,random,valid}){
 if(s.role!=='account')fail(403,'Classroom account required.');
 const t=now(),id=s.account_id;
 const teacher=await first(e,"SELECT id FROM pilot_accounts WHERE id=? AND kind='customer' AND plan='classroom' AND disabled=0 AND plan_expires>?",id,t);
 const seat=await first(e,"SELECT s.teacher_id FROM pilot_seats s JOIN pilot_accounts a ON a.id=s.teacher_id WHERE s.student_id=? AND s.active=1 AND a.kind='customer' AND a.disabled=0 AND a.plan='classroom' AND a.plan_expires>?",id,t);
 if(!teacher&&!seat)fail(403,'Active classroom membership required.');
 if((await first(e,"SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('pilot_assignments','pilot_assignment_progress')")).n!==2)fail(503,'Assignment database setup pending.');
 if(p==='learning/list'&&m==='GET'){
  if(teacher){
   const assignments=await all(e,"SELECT a.*,(SELECT COUNT(*) FROM pilot_seats s JOIN pilot_accounts b ON b.id=s.student_id WHERE s.teacher_id=a.teacher_id AND s.active=1 AND b.disabled=0) AS students,(SELECT COUNT(*) FROM pilot_assignment_progress p JOIN pilot_seats s ON s.student_id=p.student_id AND s.teacher_id=a.teacher_id AND s.active=1 JOIN pilot_accounts b ON b.id=s.student_id AND b.disabled=0 WHERE p.assignment_id=a.id) AS completed FROM pilot_assignments a WHERE teacher_id=? ORDER BY archived,created_at DESC,id LIMIT 100",id);
   return out({role:'teacher',assignments,definition:'Student-reported completion; current active roster, including pending invitations.'});
  }
  const assignments=await all(e,"SELECT a.id,a.title,a.instructions,a.arena,a.created_at,p.completed_at FROM pilot_assignments a LEFT JOIN pilot_assignment_progress p ON p.assignment_id=a.id AND p.student_id=? WHERE a.teacher_id=? AND a.archived=0 ORDER BY a.created_at DESC,a.id LIMIT 100",id,seat.teacher_id);
  return out({role:'student',assignments,definition:'Completion is self-reported, not an automated assessment.'});
 }
 if(p==='learning/create'&&m==='POST'){
  if(!teacher)fail(403,'Teacher access required.');
  const v=await input(req),title=typeof v.title==='string'?v.title.trim():'',instructions=typeof v.instructions==='string'?v.instructions.trim():'';
  if(!title||title.length>100||!instructions||instructions.length>1000||!['sorting','math','both'].includes(v.arena))fail(400,'Invalid assignment (title 1–100, instructions 1–1000 characters).');
  const aid=random();
  const result=await run(e,"INSERT INTO pilot_assignments(id,teacher_id,title,instructions,arena,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM pilot_accounts WHERE id=? AND kind='customer' AND plan='classroom' AND disabled=0 AND plan_expires>?) AND (SELECT COUNT(*) FROM pilot_assignments WHERE teacher_id=?)<100",aid,id,title,instructions,v.arena,t,id,t,id);
  if(result.meta.changes!==1)fail(409,'Assignment limit (100 total) reached or classroom inactive.');
  return out({id:aid},201);
 }
 if(p==='learning/progress'&&m==='GET'){
  if(!teacher)fail(403,'Teacher access required.');
  const aid=u.searchParams.get('id');if(!valid(aid))fail(400,'Invalid assignment.');
  if(!await first(e,'SELECT id FROM pilot_assignments WHERE id=? AND teacher_id=?',aid,id))fail(404,'Assignment not found.');
  const students=await all(e,"SELECT b.id,b.label,CASE WHEN b.login_hash IS NULL THEN 0 ELSE 1 END AS redeemed,p.completed_at FROM pilot_seats s JOIN pilot_accounts b ON b.id=s.student_id LEFT JOIN pilot_assignment_progress p ON p.student_id=b.id AND p.assignment_id=? WHERE s.teacher_id=? AND s.active=1 AND b.disabled=0 ORDER BY b.label,b.id",aid,id);
  return out({students,definition:'Current roster; completion is student-reported.'});
 }
 if(p==='learning/archive'&&m==='POST'){
  if(!teacher)fail(403,'Teacher access required.');
  const v=await input(req);if(!valid(v.id))fail(400,'Invalid assignment.');
  const result=await run(e,'UPDATE pilot_assignments SET archived=1 WHERE id=? AND teacher_id=?',v.id,id);
  if(result.meta.changes!==1)fail(404,'Assignment not found.');
  return out({ok:true});
 }
 if(p==='learning/complete'&&m==='POST'){
  if(!seat)fail(403,'Student access required.');
  const v=await input(req);if(!valid(v.id))fail(400,'Invalid assignment.');
  const result=await run(e,"INSERT INTO pilot_assignment_progress(assignment_id,student_id,completed_at) SELECT a.id,?,? FROM pilot_assignments a JOIN pilot_seats s ON s.teacher_id=a.teacher_id AND s.student_id=? AND s.active=1 JOIN pilot_accounts b ON b.id=s.teacher_id AND b.kind='customer' AND b.disabled=0 AND b.plan='classroom' AND b.plan_expires>? JOIN pilot_accounts c ON c.id=s.student_id AND c.disabled=0 WHERE a.id=? AND a.archived=0 ON CONFLICT(assignment_id,student_id) DO NOTHING",id,t,id,t,v.id);
  if(!result.meta.changes&&!await first(e,"SELECT p.assignment_id FROM pilot_assignment_progress p JOIN pilot_assignments a ON a.id=p.assignment_id JOIN pilot_seats s ON s.teacher_id=a.teacher_id AND s.student_id=p.student_id AND s.active=1 JOIN pilot_accounts b ON b.id=s.teacher_id AND b.disabled=0 AND b.plan='classroom' AND b.plan_expires>? WHERE p.assignment_id=? AND p.student_id=? AND a.archived=0",t,v.id,id))fail(404,'Active assignment not found.');
  return out({ok:true,verification:'self-reported'});
 }
 fail(404,'Unknown assignment route.');
}
