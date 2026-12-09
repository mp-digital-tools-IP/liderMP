import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { readSheet } from "read-excel-file/node";

const temp = await mkdtemp(join(tmpdir(),"club-portable-"));
await cp("dist/client",join(temp,"client"),{recursive:true});
await cp("dist/demo",join(temp,"server"),{recursive:true});
const reservation=createServer().listen(0,"127.0.0.1");
await once(reservation,"listening");
const port=reservation.address().port;
await new Promise(r=>reservation.close(r));
const url="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[join(temp,"server","demo.mjs"),"--memory"],{
  cwd:temp,env:{...process.env,CLUB_DEMO_PORT:String(port)},stdio:["ignore","pipe","pipe"],windowsHide:true});
const stopped=once(child,"exit"); let log="";
child.stderr.on("data",s=>log+=s);
try {
  let health;
  for(let i=0;i<60 && child.exitCode===null;i++){
    try {health=await (await fetch(url+"/api/health",{signal:AbortSignal.timeout(800)})).json();break;}
    catch {await sleep(100);}
  }
  assert.equal(health?.release,"0.2.0",log);
  assert.equal(health.mode,"demo");
  assert.match(await (await fetch(url)).text(), /<div id="root">/);
  const illustration=await fetch(url+"/club-assets/club-portal.webp");
  assert.equal(illustration.status,200);
  assert.equal(illustration.headers.get("content-type"),"image/webp");
  for(const role of ["student","mentor","operator","admin"]){
    const login=await fetch(url+"/api/demo/login",{method:"POST",headers:{origin:url,"content-type":"application/json"},body:JSON.stringify({role})});
    assert.equal(login.status,200);
    const cookie=login.headers.get("set-cookie").split(";")[0];
    const view=await (await fetch(url+"/api/snapshot",{headers:{cookie}})).json();
    assert.equal(view.user.role,role);
    if(role==="student") assert.equal(view.people[0].status,"OFFERED");
    if(role==="operator") assert.ok(view.applications.some(a=>a.status==="SUBMITTED") && view.applications.some(a=>a.status==="SCHEDULED"));
    if(role==="mentor") assert.ok(view.meetings.some(m=>Date.parse(m.date)<Date.now()));
    if(role==="admin"){
      const report=await fetch(url+"/api/admin/report?format=xlsx",{headers:{cookie}});
      const rows=await readSheet(Buffer.from(await report.arrayBuffer()),"Операции");
      assert.ok(rows.some(row=>row.includes(-5000)));
    }
  }
  const result={status:"PASS",release:health.release,mode:health.mode,roles:4,illustration:"image/webp",realXlsx:true,noInstalledDependenciesInPortableFolder:true};
  await mkdir("qa/ci",{recursive:true});
  await writeFile("qa/ci/portable.json",JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result));
} finally {
  if(child.exitCode===null) child.kill();
  await stopped;
}
