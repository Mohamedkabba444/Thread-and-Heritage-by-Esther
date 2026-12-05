const test=require("node:test");
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const fs=require("node:fs");
const net=require("node:net");
const os=require("node:os");
const path=require("node:path");
const {AdminCredentials,passwordProblem,codeMatches}=require("../admin-auth");

test("password rules reject short, repetitive and common passwords",()=>{
  assert.match(passwordProblem("short"),/at least 12/);
  assert.match(passwordProblem("aaaaaaaaaaaaaaaa"),/repetitive/);
  assert.match(passwordProblem("Password123456"),/common/);
  assert.match(passwordProblem("ThreadAndHeritage!"),/common/);
  assert.match(passwordProblem("x".repeat(257)),/at most/);
  assert.equal(passwordProblem(42),"Enter a password.");
  assert.equal(passwordProblem("teal yarn harbour lamp"),"");
});

test("setup codes are compared exactly",()=>{
  assert.ok(codeMatches(" abcdefghijkl ","abcdefghijkl"));
  assert.ok(!codeMatches("abcdefghijkm","abcdefghijkl"));
  assert.ok(!codeMatches(undefined,"abcdefghijkl"));
  assert.ok(!codeMatches("anything",null));
});

test("credentials are stored only as a salted scrypt hash",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-admin-auth-"));
  try{
    const file=path.join(dir,"admin-credentials.json"),password="teal yarn harbour lamp";
    const credentials=new AdminCredentials(file);
    assert.equal(credentials.configured,false);
    await credentials.create(password);
    const stored=fs.readFileSync(file,"utf8"),record=JSON.parse(stored);
    assert.ok(!stored.includes(password));
    assert.equal(record.algorithm,"scrypt");assert.equal(record.N,2**17);
    assert.equal(Buffer.from(record.salt,"base64").length,32);
    if(process.platform!=="win32")assert.equal(fs.statSync(file).mode&0o777,0o600);
    await assert.rejects(credentials.create("another password here"),{code:"EXISTS"});
    const reloaded=new AdminCredentials(file);
    assert.ok(await reloaded.verify(password));
    assert.ok(!(await reloaded.verify("teal yarn harbour lamp ")));
    assert.ok(!(await reloaded.verify(undefined)));
    await reloaded.replace("plum loom river cedar");
    assert.ok(!(await reloaded.verify(password)));
    assert.ok(await new AdminCredentials(file).verify("plum loom river cedar"));
    assert.notEqual(JSON.parse(fs.readFileSync(file,"utf8")).salt,record.salt);
    fs.writeFileSync(file,JSON.stringify({...record,N:2**30}));
    assert.throws(()=>new AdminCredentials(file),/invalid/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

async function unusedPort(){
  const server=net.createServer();
  await new Promise((resolve,reject)=>server.once("error",reject).listen(0,"127.0.0.1",resolve));
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}
async function start(port,catalog,env={}){
  const child=spawn(process.execPath,[path.join(__dirname,"..","server.js")],{
    env:{...process.env,PORT:String(port),HOST:"127.0.0.1",ADMIN_ORIGIN:`http://localhost:${port}`,CATALOG_FILE:catalog,CHECKOUT_ENABLED:"false",CUSTOM_REQUEST_TO:"",ADMIN_PASSWORD:"",ADMIN_SETUP_CODE:"",...env},
    stdio:["ignore","pipe","pipe"]
  });
  let output="";
  child.stdout.on("data",chunk=>{output+=chunk;});child.stderr.on("data",chunk=>{output+=chunk;});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Server did not start: "+output)),5000);
    child.stdout.on("data",()=>{if(output.includes("listening on")){clearTimeout(timer);resolve();}});
    child.once("exit",code=>{clearTimeout(timer);reject(new Error(`Server exited ${code}: ${output}`));});
  });
  return {child,output:()=>output};
}
async function stop(child){
  if(child.exitCode!==null)return;
  const exited=new Promise(resolve=>child.once("exit",resolve));
  child.kill();await exited;
}

test("first-run setup needs the console code, then password changes sign out other sessions",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-admin-flow-"));
  const catalog=path.join(dir,"catalog.json"),port=await unusedPort(),origin=`http://localhost:${port}`;
  const headers={Origin:origin,"Content-Type":"application/json","X-Admin-Request":"1"};
  const post=(route,body,extra={})=>fetch(origin+route,{method:"POST",headers:{...headers,...extra},body:JSON.stringify(body)});
  let server;
  try{
    server=await start(port,catalog);
    const code=server.output().match(/Admin setup code: (\S+)/)?.[1];
    assert.ok(code,"the server prints a setup code");
    const page=await fetch(origin+"/admin");
    assert.match(await page.text(),/Create your admin password/);
    assert.match(page.headers.get("content-security-policy"),/script-src 'self';/);
    assert.equal(page.headers.get("x-frame-options"),"DENY");
    assert.equal(page.headers.get("cache-control"),"no-store");

    assert.equal((await post("/api/admin/setup",{setupCode:"wrong-code-123",password:"teal yarn harbour lamp"})).status,401);
    assert.equal((await post("/api/admin/setup",{setupCode:code,password:"short"})).status,400);
    assert.equal((await post("/api/admin/setup",{setupCode:code,password:"teal yarn harbour lamp"},{Origin:"https://attacker.example"})).status,403);
    const setup=await post("/api/admin/setup",{setupCode:code,password:"teal yarn harbour lamp"});
    assert.equal(setup.status,201);
    const first={Cookie:setup.headers.get("set-cookie").split(";")[0]};
    assert.equal((await post("/api/admin/setup",{setupCode:code,password:"another strong phrase"})).status,409);
    assert.ok(!fs.readFileSync(path.join(dir,"admin-credentials.json"),"utf8").includes("teal yarn"));

    const login=await post("/api/admin/login",{password:"teal yarn harbour lamp"});
    assert.equal(login.status,200);
    const second={Cookie:login.headers.get("set-cookie").split(";")[0]};
    const account=await (await post("/api/admin/account",{},second)).json();
    assert.ok(Date.parse(account.passwordChangedAt));

    assert.equal((await post("/api/admin/password",{currentPassword:"wrong password!!",newPassword:"plum loom river cedar"},second)).status,401);
    assert.equal((await post("/api/admin/password",{currentPassword:"teal yarn harbour lamp",newPassword:"password1234"},second)).status,400);
    assert.equal((await post("/api/admin/password",{currentPassword:"teal yarn harbour lamp",newPassword:"teal yarn harbour lamp"},second)).status,400);
    assert.equal((await post("/api/admin/password",{currentPassword:"teal yarn harbour lamp",newPassword:"plum loom river cedar"})).status,401);
    const changed=await post("/api/admin/password",{currentPassword:"teal yarn harbour lamp",newPassword:"plum loom river cedar"},second);
    assert.equal(changed.status,200);
    const third={Cookie:changed.headers.get("set-cookie").split(";")[0]};
    assert.equal((await post("/api/admin/account",{},first)).status,401,"other sessions are signed out");
    assert.equal((await post("/api/admin/account",{},second)).status,401,"the old token of this session is replaced");
    assert.equal((await post("/api/admin/account",{},third)).status,200);
    assert.equal((await post("/api/admin/login",{password:"teal yarn harbour lamp"})).status,401);
    assert.equal((await post("/api/admin/login",{password:"plum loom river cedar"})).status,200);
    assert.match(server.output(),/\[security\].*admin password changed/);

    await stop(server.child);
    server=await start(port,catalog);
    assert.ok(!server.output().includes("Admin setup code"),"no setup code once a password exists");
    assert.equal((await post("/api/admin/login",{password:"plum loom river cedar"})).status,200);
  }finally{if(server)await stop(server.child);fs.rmSync(dir,{recursive:true,force:true});}
});

test("public pages and API responses carry security headers",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-headers-"));
  const port=await unusedPort(),origin=`http://localhost:${port}`;
  let server;
  try{
    server=await start(port,path.join(dir,"catalog.json"),{ADMIN_SETUP_CODE:"configured-setup-code"});
    assert.ok(!server.output().includes("configured-setup-code"),"a configured code is not echoed to logs");
    const home=await fetch(origin+"/");
    const csp=home.headers.get("content-security-policy");
    assert.match(csp,/default-src 'self'/);assert.match(csp,/frame-ancestors 'none'/);assert.match(csp,/object-src 'none'/);
    assert.match(csp,/script-src 'self' https:\/\/js\.stripe\.com/);
    assert.equal(home.headers.get("x-content-type-options"),"nosniff");
    assert.equal(home.headers.get("strict-transport-security"),null,"no HSTS on plain-HTTP development");
    const api=await fetch(origin+"/api/products");
    assert.match(api.headers.get("content-security-policy"),/default-src 'none'/);
    assert.equal(api.headers.get("x-frame-options"),"DENY");
    const head=await fetch(origin+"/",{method:"HEAD"});
    assert.equal(head.status,200);assert.equal(await head.text(),"");
    assert.equal((await fetch(origin+"/admin-credentials.json")).status,404);
    assert.equal((await fetch(origin+"/admin-auth.js")).status,404);
    assert.equal((await fetch(origin+"/assets/../server.js")).status,404);
    const forged=await fetch(origin+"/admin",{headers:{Cookie:"admin_session="+"a".repeat(64)}});
    assert.match(await forged.text(),/Create your admin password/);
  }finally{if(server)await stop(server.child);fs.rmSync(dir,{recursive:true,force:true});}
});
