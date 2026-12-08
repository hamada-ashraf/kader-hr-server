const { Client } = require('pg'); const fs=require('fs');
(async()=>{const c=new Client({connectionString:fs.readFileSync('/downloads/kader-deploy/dburl.txt','utf8').trim(),ssl:{rejectUnauthorized:false}});await c.connect();
const q=async(l,s)=>{const r=await c.query(s);console.log('### '+l);console.log(JSON.stringify(r.rows));};
await q('runs','SELECT * FROM payroll_runs ORDER BY id');
await q('device_att',"SELECT a.id,a.work_date,a.kind,e.code,e.name,(p.employee_id IS NOT NULL) has_photo FROM attendance a JOIN employees e ON e.id=a.employee_id LEFT JOIN attendance_photos p ON p.employee_id=a.employee_id AND p.work_date=a.work_date WHERE a.source<>'seed' ORDER BY a.id");
await q('reqs','SELECT id,employee_id,type,status,work_date FROM requests ORDER BY id');
await q('branches','SELECT id,name,city FROM branches ORDER BY id');
await q('sessions_kinds','SELECT kind,count(*) FROM sessions GROUP BY kind');
await c.end();})().catch(e=>{console.error('ERR',e.message);});
