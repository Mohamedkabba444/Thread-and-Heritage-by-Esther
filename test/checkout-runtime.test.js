"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const http=require("node:http");
const Stripe=require("stripe");
const {createCheckoutRuntime}=require("../checkout-runtime");

test("checkout routes verify webhook signatures and finalize a paid order once",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-runtime-"));
  const config={CHECKOUT_ENABLED:"true",STRIPE_SECRET_KEY:"sk_test_fake",STRIPE_PUBLISHABLE_KEY:"pk_test_fake",STRIPE_WEBHOOK_SECRET:"whsec_test",UPS_CLIENT_ID:"id",UPS_CLIENT_SECRET:"secret",UPS_ACCOUNT:"account",UPS_SHIP_FROM_LINE1:"1 Street",UPS_SHIP_FROM_CITY:"City",UPS_SHIP_FROM_STATE:"NY",UPS_SHIP_FROM_POSTAL:"10001",UPS_ENV:"test",SMTP_HOST:"localhost",SMTP_PORT:"587",SMTP_SECURE:"false",SMTP_USER:"user",SMTP_PASSWORD:"password",SMTP_FROM:"shop@example.test"};
  const previous={};
  for(const [key,value] of Object.entries(config)){previous[key]=process.env[key];process.env[key]=value;}
  const product={id:"piece",name:"Piece",price:25,quantity:1,package:{weight:1,length:3,width:2,height:1}};
  const stripe=new Stripe("sk_test_fake");
  let created,shipping,paid=false,failShipping=false,blockShipping=null,shippingStarted=null;
  const messages=[];
  stripe.checkout.sessions.create=async data=>{created=data;return {id:"cs_test_one",client_secret:"client-secret"};};
  stripe.checkout.sessions.update=async(id,data)=>{shipping=data.collected_information.shipping_details;return {id,status:"open",currency:"usd",amount_subtotal:2500,automatic_tax:{enabled:true},shipping_cost:{amount_subtotal:750},collected_information:{shipping_details:shipping}};};
  stripe.checkout.sessions.retrieve=async()=>({id:"cs_test_one",client_reference_id:created.client_reference_id,metadata:created.metadata,status:paid?"complete":"open",payment_status:paid?"paid":"unpaid",currency:"usd",amount_subtotal:2500,amount_total:3510,shipping_cost:{amount_subtotal:750},automatic_tax:{status:"complete"},customer_details:{email:"buyer@example.test"},collected_information:{shipping_details:shipping},total_details:{amount_tax:260}});
  const runtime=createCheckoutRuntime({catalogFile:path.join(dir,"catalog.json"),initialProducts:[product],origin:"http://localhost:5000",dependencies:{stripe,quote:async()=>({amount:750,service:"UPS Ground"}),transport:{sendMail:async message=>{
    if(message.subject.includes("shipped")||message.subject.includes("tracking")){
      if(failShipping)throw new Error("SMTP unavailable");
      if(blockShipping){shippingStarted();await blockShipping;}
    }
    messages.push(message);
  },close:()=>{}}}});
  const send=(res,status,data)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(data));};
  const readJson=(req,res,done)=>{let raw="";req.on("data",chunk=>raw+=chunk);req.on("end",()=>done(JSON.parse(raw)));};
  const server=http.createServer((req,res)=>{
    const pathname=new URL(req.url,"http://localhost").pathname;
    if(!runtime.handle(req,res,pathname,send,readJson))send(res,404,{error:"Not found."});
  });
  try{
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const base=`http://127.0.0.1:${server.address().port}`;
    const response=await fetch(base+"/api/checkout",{method:"POST",headers:{Origin:"http://localhost:5000","Content-Type":"application/json","X-Checkout-Request":"1"},body:JSON.stringify({cart:[{id:"piece",quantity:1}],address:{name:"Buyer",line1:"2 Street",city:"City",state:"NY",postal_code:"10001",country:"US"}})});
    assert.equal(response.status,200);
    assert.deepEqual(created.allowed_payment_method_types,["card"]);
    assert.equal("payment_method_types" in created,false);
    const result=await response.json();
    const payload=JSON.stringify({type:"checkout.session.completed",data:{object:{id:"cs_test_one"}}});
    const call=signature=>fetch(base+"/api/stripe/webhook",{method:"POST",headers:{"stripe-signature":signature},body:payload});
    assert.equal((await call("invalid")).status,400);
    assert.equal(runtime.store.listProducts(true)[0].quantity,1);
    paid=true;
    const signature=stripe.webhooks.generateTestHeaderString({payload,secret:config.STRIPE_WEBHOOK_SECRET});
    assert.equal((await call(signature)).status,200);
    assert.equal((await call(signature)).status,200);
    assert.equal(runtime.store.listProducts(true)[0].quantity,0);
    const orderUrl=new URL(result.returnUrl);
    const confirmation=await fetch(base+"/api/checkout/order"+orderUrl.search);
    assert.equal((await confirmation.json()).status,"paid");
    for(let i=0;i<20&&messages.length===0;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(messages.length,1);
    assert.match(messages[0].text,new RegExp(result.order));
    assert.match(messages[0].text,/Piece/);
    runtime.store.markShipped(result.order,"TRACK-1","UPS");
    failShipping=true;
    await runtime.sendShipmentEmails(result.order);
    assert.equal(runtime.store.listAdminOrders(0).items[0].shipment.emailStatus,"pending");
    failShipping=false;
    await runtime.sendShipmentEmails(result.order);
    assert.equal(messages.length,2);
    assert.match(messages[1].text,/TRACK-1/);
    assert.match(messages[1].text,new RegExp(result.order));
    assert.equal(messages[1].to,"buyer@example.test");
    assert.equal(runtime.store.listAdminOrders(0).items[0].shipment.emailStatus,"sent");
    assert.equal(runtime.store.markShipped(result.order,"TRACK-1","UPS").changed,false);
    const obsolete=runtime.store.markShipped(result.order,"OLD-TRACK","UPS");
    failShipping=true;
    await runtime.sendShipmentEmails(result.order);
    failShipping=false;
    runtime.store.markShipped(result.order,"TRACK-2","UPS");
    assert.equal(runtime.store.shipmentEmail(result.order,obsolete.version).status,"superseded");
    await runtime.sendShipmentEmails(result.order);
    assert.match(messages[2].subject,/Updated tracking/);
    assert.match(messages[2].text,/TRACK-2/);
    runtime.store.markShipped(result.order,"TRACK-3","");
    let release,started;
    blockShipping=new Promise(resolve=>{release=resolve;});
    const waiting=new Promise(resolve=>{started=resolve;});
    shippingStarted=started;
    const sending=runtime.sendShipmentEmails(result.order);
    await waiting;
    runtime.store.markShipped(result.order,"TRACK-4","");
    blockShipping=null;release();
    await sending;
    assert.match(messages[3].text,/TRACK-3/);
    assert.match(messages[4].text,/TRACK-4/);
    assert.equal(runtime.store.pendingShipmentOrders().length,0);
  }finally{
    await new Promise(resolve=>server.close(resolve));runtime.close();
    for(const key of Object.keys(config)){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
