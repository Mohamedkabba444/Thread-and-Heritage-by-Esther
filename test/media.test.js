const test=require("node:test");
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const crypto=require("node:crypto");
const fs=require("node:fs");
const net=require("node:net");
const os=require("node:os");
const path=require("node:path");
const zlib=require("node:zlib");

async function unusedPort(){
  const server=net.createServer();
  await new Promise((resolve,reject)=>server.once("error",reject).listen(0,"127.0.0.1",resolve));
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}
async function start(port,dir){
  const env={...process.env,PORT:String(port),HOST:"127.0.0.1",ADMIN_ORIGIN:`http://localhost:${port}`,ADMIN_SETUP_CODE:"test-setup-code-0123",
    CATALOG_FILE:path.join(dir,"catalog.json"),PRODUCT_VIDEO_DIR:path.join(dir,"videos"),CHECKOUT_ENABLED:"false",CUSTOM_REQUEST_TO:""};
  delete env.ADMIN_PASSWORD;
  const child=spawn(process.execPath,[path.join(__dirname,"..","server.js")],{env,stdio:["ignore","pipe","pipe"]});
  let errors="";child.stderr.on("data",chunk=>{errors+=chunk;});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Server did not start: "+errors)),5000);
    child.stdout.on("data",chunk=>{if(String(chunk).includes("listening on")){clearTimeout(timer);resolve();}});
    child.once("exit",code=>{clearTimeout(timer);reject(new Error(`Server exited ${code}: ${errors}`));});
  });
  return child;
}
async function stop(child){
  if(child.exitCode!==null)return;
  const exited=new Promise(resolve=>child.once("exit",resolve));
  child.kill();await exited;
}
// A tiny buffer with a real MP4 signature ("ftyp" at byte 4) followed by filler.
const fakeMp4=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from("ftypisom"),Buffer.alloc(4000,7)]);

test("product videos upload, attach to products, stream with ranges and are validated",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-video-test-"));
  const port=await unusedPort(),origin=`http://localhost:${port}`,password=crypto.randomBytes(8).toString("hex");
  const json={Origin:origin,"Content-Type":"application/json","X-Admin-Request":"1"};
  let child;
  try{
    child=await start(port,dir);
    const setup=await fetch(origin+"/api/admin/setup",{method:"POST",headers:json,body:JSON.stringify({setupCode:"test-setup-code-0123",password})});
    assert.equal(setup.status,201);
    const cookie=setup.headers.get("set-cookie").split(";")[0];
    const upload=(body,type="video/mp4",extra={})=>fetch(origin+"/api/admin/videos",{method:"POST",headers:{Origin:origin,"X-Admin-Request":"1",Cookie:cookie,"Content-Type":type,...extra},body});

    assert.equal((await fetch(origin+"/api/admin/videos",{method:"POST",headers:{Origin:origin,"X-Admin-Request":"1","Content-Type":"video/mp4"},body:fakeMp4})).status,401,"signed-out uploads are refused");
    assert.equal((await upload(fakeMp4,"application/octet-stream")).status,415);
    assert.equal((await upload(Buffer.from("this is not a video at all, honestly"))).status,415,"the file signature is checked");
    assert.equal(fs.readdirSync(path.join(dir,"videos")).length,0,"rejected uploads leave no file behind");

    const uploaded=await upload(fakeMp4);
    assert.equal(uploaded.status,201);
    const {url}=await uploaded.json();
    assert.match(url,/^\/product-videos\/[a-f0-9]{36}\.mp4$/);

    const full=await fetch(origin+url);
    assert.equal(full.status,200);
    assert.equal(full.headers.get("accept-ranges"),"bytes");
    assert.equal(full.headers.get("content-type"),"video/mp4");
    assert.match(full.headers.get("cache-control"),/immutable/);
    assert.deepEqual(Buffer.from(await full.arrayBuffer()),fakeMp4);
    const part=await fetch(origin+url,{headers:{Range:"bytes=4-11"}});
    assert.equal(part.status,206);
    assert.equal(part.headers.get("content-range"),`bytes 4-11/${fakeMp4.length}`);
    assert.equal(await part.text(),"ftypisom");
    assert.equal((await fetch(origin+url,{headers:{Range:"bytes=999999-"}})).status,416);
    assert.equal((await fetch(origin+"/product-videos/"+"b".repeat(36)+".mp4")).status,404);

    const products=await (await fetch(origin+"/api/admin/catalog",{method:"POST",headers:{...json,Cookie:cookie},body:"{}"})).json();
    const {_version,id,...product}=products[0];
    const save=video=>fetch(origin+"/api/admin/products/"+id,{method:"PUT",headers:{...json,Cookie:cookie},body:JSON.stringify({...product,_version:undefined,video})});
    assert.equal((await save("/product-videos/"+"c".repeat(36)+".mp4")).status,400,"only uploaded videos can be attached");
    assert.equal((await save("https://example.com/video.mp4")).status,400);
    assert.equal((await save(url)).status,200);
    assert.equal((await (await fetch(origin+"/api/products")).json())[0].video,url);
    const {video:_omitted,...withoutVideo}=product;
    await fetch(origin+"/api/admin/products/"+id,{method:"PUT",headers:{...json,Cookie:cookie},body:JSON.stringify(withoutVideo)});
    assert.equal((await (await fetch(origin+"/api/products")).json())[0].video,url,"saving without a video field keeps the video");
    assert.equal((await save(null)).status,200);
    assert.equal((await (await fetch(origin+"/api/products")).json())[0].video,null,"the video can be removed");
  }finally{if(child)await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});

test("text files and the public catalog are compressed; private responses are not",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-compress-test-"));
  const port=await unusedPort(),origin=`http://localhost:${port}`;
  let child;
  try{
    child=await start(port,dir);
    const http=require("node:http");
    const get=(route,encoding)=>new Promise((resolve,reject)=>{
      http.get(origin+route,{headers:encoding?{"Accept-Encoding":encoding}:{}},res=>{
        const chunks=[];res.on("data",chunk=>chunks.push(chunk));res.on("end",()=>resolve({res,body:Buffer.concat(chunks)}));
      }).on("error",reject);
    });
    const plain=await get("/styles.css");
    assert.equal(plain.res.headers["content-encoding"],undefined);
    const br=await get("/styles.css","gzip, deflate, br");
    assert.equal(br.res.headers["content-encoding"],"br");
    assert.equal(br.res.headers.vary,"Accept-Encoding");
    assert.ok(br.body.length<plain.body.length/2);
    assert.deepEqual(zlib.brotliDecompressSync(br.body),plain.body);
    const gzip=await get("/main.js","gzip");
    assert.equal(gzip.res.headers["content-encoding"],"gzip");
    assert.deepEqual(zlib.gunzipSync(gzip.body),(await get("/main.js")).body);
    const catalog=await get("/api/products","br");
    assert.equal(catalog.res.headers["content-encoding"],"br");
    assert.ok(Array.isArray(JSON.parse(zlib.brotliDecompressSync(catalog.body))));
    assert.equal((await get("/api/checkout/status","br")).res.headers["content-encoding"],undefined,"other API responses stay uncompressed");
    assert.equal((await get("/assets/hero-wax-print-dress-800.webp","br")).res.headers["content-encoding"],undefined,"images are already compressed");
  }finally{if(child)await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});

test("local development accepts the server's loopback addresses but not other sites",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-origin-test-"));
  const port=await unusedPort(),origin=`http://localhost:${port}`,password=crypto.randomBytes(8).toString("hex");
  let child;
  try{
    child=await start(port,dir);
    const setup=await fetch(origin+"/api/admin/setup",{method:"POST",headers:{Origin:`http://127.0.0.1:${port}`,"Content-Type":"application/json"},body:JSON.stringify({setupCode:"test-setup-code-0123",password})});
    assert.equal(setup.status,201,"a page opened at 127.0.0.1 counts as the shop");
    for(const other of [`http://127.0.0.1:${port+1}`,"https://attacker.example",`https://localhost:${port}`]){
      const response=await fetch(origin+"/api/admin/login",{method:"POST",headers:{Origin:other,"Content-Type":"application/json"},body:JSON.stringify({password})});
      assert.equal(response.status,403,other);
    }
  }finally{if(child)await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});
