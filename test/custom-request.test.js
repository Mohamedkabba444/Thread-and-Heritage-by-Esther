"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createCustomRequestRuntime,validateRequest}=require("../custom-request");
const {CustomRequestStore}=require("../custom-request-store");

const request={name:"Customer",email:"customer@example.test",category:"Handmade Crochet",product:"",design:"Blue cardigan",measurements:"Medium",media:[]};
const file=(type,bytes)=>({type,data:Buffer.from(bytes).toString("base64")});

test("custom requests validate descriptions, contact and photo or video uploads",()=>{
  assert.ok(validateRequest(request).text.includes("Blue cardigan"));
  assert.ok(validateRequest({...request,product:"Catalog piece",design:""}).text.includes("Catalog piece"));
  assert.ok(validateRequest({...request,design:""}).error);
  assert.ok(validateRequest({...request,email:"bad\nbcc@example.test"}).error);
  assert.ok(validateRequest({...request,category:"Unsewn African Fabrics"}).error);
  const png=file("image/png",[137,80,78,71,13,10,26,10]);
  const mp4=file("video/mp4",[0,0,0,16,102,116,121,112,105,115,111,109]);
  const result=validateRequest({...request,media:[png,mp4]});
  assert.deepEqual(result.attachments.map(item=>item.filename),["inspiration-1.png","inspiration-2.mp4"]);
  assert.ok(validateRequest({...request,media:Array(5).fill(png)}).error);
  assert.ok(validateRequest({...request,media:[{...png,type:"__proto__"}]}).error);
  assert.ok(validateRequest({...request,media:[{...png,type:"image/jpeg"}]}).error);
  const big=Buffer.alloc(15*1024*1024+1);Buffer.from([137,80,78,71,13,10,26,10]).copy(big);
  assert.ok(validateRequest({...request,media:[file("image/png",big)]}).error);
  const first=Buffer.alloc(8*1024*1024),second=Buffer.alloc(7*1024*1024+1);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(first);Buffer.from([137,80,78,71,13,10,26,10]).copy(second);
  assert.equal(validateRequest({...request,media:[file("image/png",first),file("image/png",second.subarray(0,-1))]}).attachments.length,2);
  assert.ok(validateRequest({...request,media:[file("image/png",first),file("image/png",second)]}).error);
});

test("custom request endpoint sends attachments to Esther and reports mail failures",async()=>{
  let message,fail=false;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-custom-"));
  const store=new CustomRequestStore(path.join(dir,"requests.sqlite"));
  const runtime=createCustomRequestRuntime({origin:"http://localhost:5000",from:"shop@example.test",to:"esther@example.test",store,transport:{sendMail:async data=>{message=data;if(fail)throw Object.assign(new Error("mail failed"),{code:"ESMTP"});}}});
  const send=(res,status,data)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(data));};
  const readJson=(req,res,done)=>{let raw="";req.on("data",chunk=>raw+=chunk);req.on("end",()=>done(JSON.parse(raw)));};
  const server=http.createServer((req,res)=>{if(!runtime.handle(req,res,new URL(req.url,"http://localhost").pathname,send,readJson))send(res,404,{});});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const headers={Origin:"http://localhost:5000","Content-Type":"application/json","X-Custom-Request":"1"};
  try{
    assert.deepEqual(await (await fetch(base+"/api/custom-requests/status")).json(),{enabled:true});
    const body={...request,media:[file("image/png",[137,80,78,71,13,10,26,10])]};
    const sendRequest=(overrides={})=>fetch(base+"/api/custom-requests",{method:"POST",headers:{...headers,...overrides},body:JSON.stringify(body)});
    assert.equal((await sendRequest({Origin:"https://other.example"})).status,403);
    const saved=await sendRequest();assert.deepEqual(await saved.json(),{saved:true,emailSent:true});
    assert.equal(message.to,"esther@example.test");
    assert.equal(message.replyTo,request.email);
    assert.equal(message.attachments.length,1);
    assert.ok(message.text.includes("Medium"));
    fail=true;
    const failed=await sendRequest();
    assert.deepEqual(await failed.json(),{saved:true,emailSent:false});
    const pending=store.pending();assert.equal(pending.length,1);
    assert.equal(store.get(pending[0]).emailSent,false);
    assert.deepEqual(Buffer.from(store.attachment(pending[0],0).content),Buffer.from(body.media[0].data,"base64"));
    assert.equal(store.setStatus(pending[0],"completed"),true);
    assert.equal(store.setStatus(pending[0],"invalid"),false);
    assert.equal(store.get(pending[0]).status,"completed");
    const reopened=new CustomRequestStore(path.join(dir,"requests.sqlite"));
    try{
      assert.equal(reopened.get(pending[0]).status,"completed");
      assert.equal(reopened.attachment(pending[0],0).filename,"inspiration-1.png");
    }finally{reopened.close();}
    fail=false;
    await runtime.retryPending();
    assert.equal(store.pending().length,0);
    for(let i=0;i<3;i++)assert.equal((await sendRequest()).status,200);
    assert.equal((await sendRequest()).status,429);
  }finally{
    await new Promise(resolve=>server.close(resolve));runtime.close();store.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
