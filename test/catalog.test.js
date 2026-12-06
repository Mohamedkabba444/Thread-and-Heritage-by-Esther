const test=require("node:test");
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const crypto=require("node:crypto");
const fs=require("node:fs");
const net=require("node:net");
const os=require("node:os");
const path=require("node:path");
const {OrderStore}=require("../order-store");

async function unusedPort(){
  const server=net.createServer();
  await new Promise((resolve,reject)=>server.once("error",reject).listen(0,"127.0.0.1",resolve));
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}
const SETUP_CODE="test-setup-code-0123";
/* Starts the server; when a password is given, completes first-time admin setup with it
   (a no-op if this catalog's admin password already exists). */
async function start(port,catalog,password,adminOrigin=`http://localhost:${port}`,extraEnv={}){
  const env={...process.env,PORT:String(port),HOST:"127.0.0.1",ADMIN_ORIGIN:adminOrigin,ADMIN_SETUP_CODE:SETUP_CODE,CATALOG_FILE:catalog,CHECKOUT_ENABLED:"false",CUSTOM_REQUEST_TO:"",...extraEnv};
  delete env.ADMIN_PASSWORD;
  const child=spawn(process.execPath,[path.join(__dirname,"..","server.js")],{
    env,
    stdio:["ignore","pipe","pipe"]
  });
  let errors="";
  child.stderr.on("data",chunk=>{errors+=chunk;});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Server did not start: "+errors)),5000);
    child.stdout.on("data",chunk=>{if(String(chunk).includes("listening on")){clearTimeout(timer);resolve();}});
    child.once("exit",code=>{clearTimeout(timer);reject(new Error(`Server exited ${code}: ${errors}`));});
  });
  if(password){
    const response=await fetch(`http://localhost:${port}/api/admin/setup`,{method:"POST",headers:{Origin:adminOrigin,"Content-Type":"application/json"},body:JSON.stringify({setupCode:SETUP_CODE,password})});
    if(![201,409].includes(response.status))throw new Error("Admin setup failed: "+(await response.text()));
  }
  return child;
}
async function stop(child){
  if(child.exitCode!==null)return;
  const exited=new Promise(resolve=>child.once("exit",resolve));
  child.kill();await exited;
}

test("public images revalidate while private pages and catalog responses remain uncached",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-image-cache-"));
  const catalog=path.join(dir,"catalog.json"),port=await unusedPort(),origin=`http://localhost:${port}`;
  const filename="a".repeat(36)+".png";
  fs.writeFileSync(path.join(dir,filename),"first");
  let child;
  try{
    child=await start(port,catalog,"test-password-123",origin,{PRODUCT_IMAGE_DIR:dir});
    const url=origin+"/product-images/"+filename;
    const first=await fetch(url),etag=first.headers.get("etag");
    assert.equal(first.status,200);
    assert.match(first.headers.get("cache-control"),/must-revalidate/);
    assert.equal(await first.text(),"first");
    const unchanged=await fetch(url,{headers:{"If-None-Match":etag}});
    assert.equal(unchanged.status,304);
    assert.equal(await unchanged.text(),"");
    fs.writeFileSync(path.join(dir,filename),"other");
    const changed=await fetch(url,{headers:{"If-None-Match":etag}});
    assert.equal(changed.status,200);
    assert.notEqual(changed.headers.get("etag"),etag);
    assert.equal(await changed.text(),"other");
    assert.equal((await fetch(origin+"/api/products")).headers.get("cache-control"),"no-store");
    assert.equal((await fetch(origin+"/admin")).headers.get("cache-control"),"no-store");
    assert.equal((await fetch(origin+"/admin.js")).headers.get("cache-control"),"no-store");
    const css=await fetch(origin+"/styles.css");
    assert.match(css.headers.get("cache-control"),/must-revalidate/);
    assert.equal((await fetch(origin+"/styles.css",{headers:{"If-None-Match":css.headers.get("etag")}})).status,304);
    const home=await (await fetch(origin+"/")).text();
    assert.ok(!home.includes("{{ORIGIN}}"));
    assert.ok(home.includes(`<meta property="og:image" content="${origin}/assets/og-image-v2.jpg">`));
  }finally{if(child)await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});

test("admin privately manages paid orders and custom requests with attachments",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-admin-records-"));
  const catalog=path.join(dir,"catalog.json"),port=await unusedPort(),origin=`http://localhost:${port}`;
  const password=crypto.randomBytes(12).toString("hex"),id="a".repeat(32);
  const piece={id:"piece",name:"Piece",price:25,quantity:1,category:"Handmade Crochet",package:{weight:1,length:1,width:1,height:1}};
  fs.writeFileSync(catalog,JSON.stringify([piece]));
  const store=new OrderStore(catalog+".sqlite",[piece]);
  store.reserve(id,[{id:"piece",quantity:1}],Date.now(),{tokenHash:"private-token-hash"});
  store.settle(id,"session",{email:"customer@example.test",shipping:{name:"Customer",address:{line1:"Street",city:"City",state:"NY",postal_code:"10001",country:"US"}},total:2500,currency:"usd"});
  store.close();
  let child;
  try{
    child=await start(port,catalog,password,origin,{CUSTOM_REQUEST_TO:"esther@example.test",SMTP_HOST:"127.0.0.1",SMTP_PORT:"1",SMTP_SECURE:"false",SMTP_USER:"user",SMTP_PASSWORD:"password",SMTP_FROM:"shop@example.test"});
    const requestBody={name:"Customer",email:"customer@example.test",category:"Handmade Crochet",product:"",design:"Blue cardigan",measurements:"Medium",media:[{type:"image/png",data:Buffer.from([137,80,78,71,13,10,26,10]).toString("base64")}]};
    const submitted=await fetch(origin+"/api/custom-requests",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json","X-Custom-Request":"1"},body:JSON.stringify(requestBody)});
    assert.deepEqual(await submitted.json(),{saved:true,emailSent:false});
    const headers={Origin:origin,"Content-Type":"application/json","X-Admin-Request":"1"};
    assert.equal((await fetch(origin+"/api/admin/orders",{method:"POST",headers,body:'{"offset":0}'})).status,401);
    const login=await fetch(origin+"/api/admin/login",{method:"POST",headers,body:JSON.stringify({password})});
    const auth={...headers,Cookie:login.headers.get("set-cookie").split(";")[0]};
    const call=(route,body={})=>fetch(origin+route,{method:"POST",headers:auth,body:JSON.stringify(body)});
    const orders=await (await call("/api/admin/orders",{offset:0})).json();
    assert.equal(orders.items[0].fulfillment,"new");
    assert.ok(!JSON.stringify(orders).includes("private-token-hash"));
    assert.equal((await call(`/api/admin/orders/${id}/status`,{status:"fulfilled"})).status,200);
    assert.equal((await (await call("/api/admin/orders",{offset:0})).json()).items[0].fulfillment,"fulfilled");
    assert.equal((await call(`/api/admin/orders/${id}/status`,{status:"paid"})).status,400);
    const shipPath=`/api/admin/orders/${id}/ship`;
    assert.equal((await fetch(origin+shipPath,{method:"POST",headers,body:'{"tracking":"TEST"}'})).status,401);
    assert.equal((await call(shipPath,{tracking:""})).status,400);
    assert.equal((await call(shipPath,{tracking:"bad\nnumber"})).status,400);
    assert.deepEqual(await (await call(shipPath,{tracking:"TEST-123"})).json(),{changed:true,emailServiceAvailable:false});
    assert.deepEqual(await (await call(shipPath,{tracking:"TEST-123"})).json(),{changed:false,emailServiceAvailable:false});
    let order=(await (await call("/api/admin/orders",{offset:0})).json()).items[0];
    assert.equal(order.fulfillment,"shipped");assert.equal(order.shipment.emailStatus,"pending");
    assert.equal((await call(`/api/admin/orders/${id}/status`,{status:"new"})).status,409);
    assert.equal((await call(shipPath,{tracking:"TEST-456",carrier:"UPS"})).status,200);
    order=(await (await call("/api/admin/orders",{offset:0})).json()).items[0];
    assert.equal(order.shipment.tracking,"TEST-456");assert.equal(order.shipment.carrier,"UPS");
    const requests=await (await call("/api/admin/custom-requests",{offset:0})).json();
    assert.equal(requests.items.length,1);assert.equal(requests.items[0].emailSent,false);
    const requestId=requests.items[0].id,attachment=`/api/admin/custom-requests/${requestId}/attachments/0`;
    assert.equal((await fetch(origin+attachment,{method:"POST",headers})).status,401);
    assert.equal((await call(attachment)).headers.get("content-type"),"application/octet-stream");
    assert.equal((await fetch(origin+attachment)).status,403);
    assert.equal((await call(`/api/admin/custom-requests/${requestId}/status`,{status:"completed"})).status,200);
    assert.equal((await (await call("/api/admin/custom-requests",{offset:0})).json()).items[0].status,"completed");
  }finally{if(child)await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});

test("checkout migration keeps the database authoritative after checkout is disabled",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-catalog-migration-"));
  const catalog=path.join(dir,"catalog.json"),port=await unusedPort(),origin=`http://localhost:${port}`;
  const password=crypto.randomBytes(12).toString("hex");
  const config={CHECKOUT_ENABLED:"true",STRIPE_SECRET_KEY:"sk_test_fake",STRIPE_PUBLISHABLE_KEY:"pk_test_fake",STRIPE_WEBHOOK_SECRET:"whsec_fake",UPS_CLIENT_ID:"id",UPS_CLIENT_SECRET:"secret",UPS_ACCOUNT:"account",UPS_SHIP_FROM_LINE1:"1 Street",UPS_SHIP_FROM_CITY:"City",UPS_SHIP_FROM_STATE:"NY",UPS_SHIP_FROM_POSTAL:"10001",UPS_ENV:"test",SMTP_HOST:"localhost",SMTP_PORT:"587",SMTP_SECURE:"false",SMTP_USER:"user",SMTP_PASSWORD:"password",SMTP_FROM:"shop@example.test"};
  let child;
  try{
    child=await start(port,catalog,password,origin,config);
    const headers={Origin:origin,"Content-Type":"application/json","X-Admin-Request":"1"};
    const login=await fetch(origin+"/api/admin/login",{method:"POST",headers,body:JSON.stringify({password})});
    const auth={...headers,Cookie:login.headers.get("set-cookie").split(";")[0]};
    const product={name:"Added",category:"Unsewn African Fabrics",cat:"Printed fabric",unit:"meter",fulfillment:["Ready-to-Ship","Custom-Made"],photo:"https://example.com/image.jpg",alt:"Photo",desc:"Description",materials:"Fabric",fibre:"Cotton",fabricType:"Kente",size:"By the meter",care:"Wash cold",allergens:"None",price:19.95,quantity:2};
    const created=await fetch(origin+"/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify(product)});
    assert.equal(created.status,201);
    assert.deepEqual(((await created.json()).fulfillment),product.fulfillment);
    assert.equal((await (await fetch(origin+"/api/products")).json()).find(item=>item.name==="Added").unit,"meter");
    assert.equal((await (await fetch(origin+"/api/products")).json()).length,21);
    assert.equal(JSON.parse(fs.readFileSync(catalog,"utf8")).length,20);
    await stop(child);
    child=await start(port,catalog,password);
    const restarted=await (await fetch(origin+"/api/products")).json();
    assert.equal(restarted.length,21);
    const fabricAfterRestart=restarted.find(item=>item.name==="Added");
    assert.equal(fabricAfterRestart.unit,"meter");assert.equal(fabricAfterRestart.fabricType,"Kente");assert.deepEqual(fabricAfterRestart.fulfillment,product.fulfillment);
    assert.equal((await (await fetch(origin+"/api/checkout/status")).json()).enabled,false);
  }finally{
    if(child)await stop(child);
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("admin protects catalog changes and persists validated CRUD",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-catalog-test-"));
  const catalog=path.join(dir,"catalog.json"),password=crypto.randomBytes(8).toString("hex");
  const port=await unusedPort(),origin=`http://localhost:${port}`;
  let child;
  const call=(route,options={})=>fetch(origin+route,options);
  const headers={"Origin":origin,"Content-Type":"application/json","X-Admin-Request":"1"};
  try{
    child=await start(port,catalog,null,origin,{ADMIN_ENABLED:"false"});
    assert.equal((await call("/admin")).status,503);
    assert.deepEqual(await (await call("/api/custom-requests/status")).json(),{enabled:false});
    assert.equal((await call("/api/custom-requests",{method:"POST"})).status,503);
    await stop(child);
    child=await start(port,catalog,null);
    assert.match(await (await call("/admin")).text(),/Create your admin password/);
    assert.equal((await call("/api/admin/login",{method:"POST",headers,body:JSON.stringify({password})})).status,409);
    await stop(child);
    child=await start(port,catalog,password);
    assert.match(await (await call("/admin")).text(),/Admin sign in/);
    assert.equal((await call("/admin.html")).status,404);
    assert.equal((await call("/catalog.json")).status,404);
    assert.equal((await call("/server.js")).status,404);
    assert.ok(!(await (await call("/admin.js")).text()).includes(password));
    assert.deepEqual(await (await call("/api/catalog-capabilities")).json(),{shippingPackage:true,fabricType:true});
    const initial=await (await call("/api/products")).json();
    assert.equal(initial.length,20);
    assert.ok(initial.every(product=>product.id&&product.category));
    assert.equal(initial.filter(product=>product.category==="Handmade Crochet").length,10);
    assert.equal(initial.filter(product=>product.category==="Sewn African Fabrics").length,10);
    assert.deepEqual(initial[0].images,[initial[0].photo]);
    assert.equal((await call("/api/admin/products",{method:"POST",headers,body:"{}"})).status,401);
    assert.equal((await call("/api/admin/login",{method:"POST",headers:{...headers,Origin:"https://attacker.example"},body:JSON.stringify({password})})).status,403);
    assert.equal((await call("/api/admin/login",{method:"POST",headers,body:JSON.stringify({password:"incorrect"})})).status,401);
    const login=await call("/api/admin/login",{method:"POST",headers,body:JSON.stringify({password})});
    assert.equal(login.status,200);
    const setCookie=login.headers.get("set-cookie");
    assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/SameSite=Strict/);
    assert.doesNotMatch(setCookie,/Max-Age|Expires/i,"the admin sign-in should end when the browser closes");
    const cookie=setCookie.split(";")[0],auth={...headers,Cookie:cookie};
    assert.match(await (await call("/admin",{headers:{Cookie:cookie}})).text(),/Manage your shop/);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:{...auth,Origin:"https://attacker.example"},body:"{}"})).status,403);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},body:"{}"})).status,403);
    const product={name:"<b>Test</b>",category:"Sewn African Fabrics",cat:"Clothing",photo:"https://example.com/image.jpg",alt:"Photo",desc:"Description",materials:"Fabric",fibre:"Cotton",fabricType:" Ankara ",size:"Medium",care:"Wash cold",allergens:"None",price:19.95,quantity:2};
    assert.equal((await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify({...product,quantity:-1})})).status,400);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify({...product,fabricType:"a".repeat(101)})})).status,400);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify({...product,fabricType:3})})).status,400);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify({...product,photo:"javascript:alert(1)"})})).status,400);
    const created=await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify(product)});
    assert.equal(created.status,201);
    const saved=await created.json();
    assert.equal(saved.gender,"");assert.equal(saved.fabricType,"Ankara");
    assert.equal(saved.unit,"piece");assert.deepEqual(saved.fulfillment,["Ready-to-Ship"]);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify({...product,category:"Unsewn African Fabrics"})})).status,400);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify({...product,category:"Unsewn African Fabrics",unit:"piece"})})).status,400);
    assert.equal((await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify({...product,fulfillment:[]})})).status,400);
    const fabric={...product,name:"Fabric by the yard",category:"Unsewn African Fabrics",unit:"yard",fulfillment:["Custom-Made"],quantity:0};
    const fabricResponse=await call("/api/admin/products",{method:"POST",headers:auth,body:JSON.stringify(fabric)});
    assert.equal(fabricResponse.status,201);
    const fabricProduct=await fabricResponse.json();
    assert.equal(fabricProduct.unit,"yard");assert.deepEqual(fabricProduct.fulfillment,["Custom-Made"]);
    assert.equal((await call("/api/admin/products/"+fabricProduct.id,{method:"DELETE",headers:auth})).status,200);
    const url="/api/admin/products/"+saved.id;
    const {fabricType:ignoredFabricType,...legacyProduct}=product;
    const legacyUpdate=await call(url,{method:"PUT",headers:auth,body:JSON.stringify(legacyProduct)});
    assert.equal(legacyUpdate.status,200);assert.equal((await legacyUpdate.json()).fabricType,"Ankara");
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,gender:"x".repeat(101)})})).status,400);
    const parcel={weight:1.25,length:12,width:8,height:3};
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,package:{...parcel,height:0}})})).status,400);
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,package:{weight:1}})})).status,400);
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,package:{...parcel,weight:1.001}})})).status,400);
    const packaged=await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,package:parcel})});
    assert.equal(packaged.status,200);assert.deepEqual((await packaged.json()).package,parcel);
    const jpeg=fs.readFileSync(path.join(__dirname,"..","assets","cot-blanket.jpg"));
    const png=fs.readFileSync(path.join(__dirname,"..","assets","ankara-peplum-dress.png"));
    const imageData=[`data:image/jpeg;base64,${jpeg.toString("base64")}`,`data:image/png;base64,${png.toString("base64")}`];
    assert.equal((await call(url,{method:"PUT",headers,body:JSON.stringify({...product,images:imageData})})).status,401);
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,images:Array(9).fill(product.photo)})})).status,400);
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,images:["data:image/png;base64,YmFk"]})})).status,400);
    const oversized=Buffer.alloc(5*1024*1024+1);
    Buffer.from([137,80,78,71,13,10,26,10]).copy(oversized);
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,images:[`data:image/png;base64,${oversized.toString("base64")}`]})})).status,400);
    const largest=Buffer.alloc(5*1024*1024);
    jpeg.copy(largest);
    const atLimit=await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,images:Array(8).fill(`data:image/jpeg;base64,${largest.toString("base64")}`)})});
    assert.equal(atLimit.status,200);
    assert.equal((await atLimit.json()).images.length,8);
    const imageUpdate=await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,images:imageData,quantity:0})});
    assert.equal(imageUpdate.status,200);
    const withImages=await imageUpdate.json();
    assert.equal(withImages.images.length,2);
    assert.equal(withImages.photo,withImages.images[0]);
    const first=await call(withImages.images[0]),second=await call(withImages.images[1]);
    assert.equal(first.headers.get("content-type"),"image/jpeg");
    assert.equal(second.headers.get("content-type"),"image/png");
    assert.deepEqual(Buffer.from(await first.arrayBuffer()),jpeg);
    assert.deepEqual(Buffer.from(await second.arrayBuffer()),png);
    assert.equal((await call(url,{method:"PUT",headers:{...auth,Origin:"https://attacker.example"},body:JSON.stringify({...product,images:imageData})})).status,403);
    assert.equal((await call(url,{method:"PUT",headers:auth,body:JSON.stringify({...product,images:withImages.images,gender:"Unisex",price:24.50,quantity:0})})).status,200);
    let updated=(await (await call("/api/products")).json()).find(p=>p.id===saved.id);
    assert.equal(updated.quantity,0);assert.equal(updated.price,24.5);
    await stop(child);
    child=await start(port,catalog,password);
    updated=(await (await call("/api/products")).json()).find(p=>p.id===saved.id);
    assert.equal(updated.quantity,0);assert.equal(updated.category,product.category);assert.equal(updated.gender,"Unisex");assert.equal(updated.fabricType,"Ankara");
    assert.deepEqual(updated.package,parcel);
    assert.deepEqual(updated.images,withImages.images);
    assert.equal((await call(updated.images[1])).status,200);
    assert.equal((await call(url,{method:"DELETE",headers:auth})).status,401);
    const relogin=await call("/api/admin/login",{method:"POST",headers,body:JSON.stringify({password})});
    const newAuth={...headers,Cookie:relogin.headers.get("set-cookie").split(";")[0]};
    const changed=await call(url,{method:"PUT",headers:newAuth,body:JSON.stringify({...product,package:null,images:[withImages.images[1]]})});
    assert.equal(changed.status,200);
    const cleared=await changed.json();
    assert.equal(cleared.photo,withImages.images[1]);assert.equal(cleared.package,null);
    assert.equal((await call(url,{method:"DELETE",headers:newAuth})).status,200);
    assert.equal((await call(url,{method:"DELETE",headers:newAuth})).status,404);
    assert.equal((await (await call("/api/products")).json()).length,20);
    const logout=await call("/api/admin/logout",{method:"POST",headers:newAuth});
    assert.equal(logout.status,200);
    assert.match(logout.headers.get("set-cookie"),/Max-Age=0/);
    assert.equal((await call(url,{method:"DELETE",headers:newAuth})).status,401);
    for(let i=0;i<10;i++)assert.equal((await call("/api/admin/login",{method:"POST",headers,body:JSON.stringify({password:"incorrect"})})).status,401);
    assert.equal((await call("/api/admin/login",{method:"POST",headers,body:JSON.stringify({password})})).status,429);
  }finally{
    if(child)await stop(child);
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("HTTPS admin origin sets a secure session cookie",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-catalog-https-test-"));
  const port=await unusedPort(),password=crypto.randomBytes(24).toString("hex");
  let child;
  try{
    child=await start(port,path.join(dir,"catalog.json"),password,"https://shop.example");
    const response=await fetch(`http://localhost:${port}/api/admin/login`,{
      method:"POST",headers:{Origin:"https://shop.example","Content-Type":"application/json"},body:JSON.stringify({password})
    });
    assert.equal(response.status,200);
    assert.match(response.headers.get("set-cookie"),/^__Host-admin_session=[a-f0-9]{64};/);
    assert.match(response.headers.get("set-cookie"),/;\s*Secure/);
    assert.equal(response.headers.get("strict-transport-security"),"max-age=31536000");
  }finally{
    if(child)await stop(child);
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
