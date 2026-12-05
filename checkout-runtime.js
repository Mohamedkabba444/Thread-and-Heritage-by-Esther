"use strict";
const path=require("node:path");
const Stripe=require("stripe");
const nodemailer=require("nodemailer");
const {OrderStore}=require("./order-store");
const {CheckoutService}=require("./checkout");
const {quoteUps,quoteMock}=require("./ups");
const {sendOrderEmail,sendShippingEmail}=require("./order-email");
const {createEmailRetry}=require("./email-retry");

function createCheckoutRuntime({catalogFile,initialProducts,origin,dependencies={}}){
  if(process.env.CHECKOUT_ENABLED!=="true")return null;
  if(!["test","production","mock"].includes(process.env.UPS_ENV||""))throw new Error(`Set UPS_ENV to test, production, or mock (flat-rate test shipping); it is currently ${process.env.UPS_ENV?JSON.stringify(process.env.UPS_ENV.slice(0,20)):"not set"} in this window.`);
  const mockShipping=process.env.UPS_ENV==="mock";
  const upsRequired=mockShipping?[]:["UPS_CLIENT_ID","UPS_CLIENT_SECRET","UPS_ACCOUNT","UPS_SHIP_FROM_LINE1","UPS_SHIP_FROM_CITY","UPS_SHIP_FROM_STATE","UPS_SHIP_FROM_POSTAL"];
  const required=["STRIPE_SECRET_KEY","STRIPE_PUBLISHABLE_KEY","STRIPE_WEBHOOK_SECRET",...upsRequired,"SMTP_HOST","SMTP_PORT","SMTP_USER","SMTP_PASSWORD","SMTP_FROM"];
  const missing=required.filter(key=>!process.env[key]);
  if(missing.length)throw new Error("Checkout configuration missing: "+missing.join(", "));
  const liveStripe=/^(?:sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY)||process.env.STRIPE_PUBLISHABLE_KEY.startsWith("pk_live_");
  if(mockShipping&&liveStripe)throw new Error("UPS_ENV=mock is for testing only and cannot be used with live Stripe keys.");
  if(mockShipping)console.warn("Checkout is using FLAT-RATE TEST SHIPPING (UPS_ENV=mock). Use Stripe test keys only; set up UPS before taking real orders.");
  if(!["true","false"].includes(process.env.SMTP_SECURE||""))throw new Error("Set SMTP_SECURE to true or false.");
  const port=Number(process.env.SMTP_PORT);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error("SMTP_PORT must be a valid port.");
  if(process.env.STRIPE_SECRET_KEY.startsWith("sk_live_")&&(!origin.startsWith("https://")||process.env.UPS_ENV!=="production"))throw new Error("Live Stripe requires HTTPS and production UPS.");
  const dbPath=path.resolve(process.env.ORDER_DB||catalogFile+".sqlite");
  const store=new OrderStore(dbPath,initialProducts);
  const stripe=dependencies.stripe||new Stripe(process.env.STRIPE_SECRET_KEY,{timeout:20000,maxNetworkRetries:1});
  const ups={clientId:process.env.UPS_CLIENT_ID,clientSecret:process.env.UPS_CLIENT_SECRET,account:process.env.UPS_ACCOUNT,production:process.env.UPS_ENV==="production",
    shipFrom:{line1:process.env.UPS_SHIP_FROM_LINE1,city:process.env.UPS_SHIP_FROM_CITY,state:process.env.UPS_SHIP_FROM_STATE,postalCode:process.env.UPS_SHIP_FROM_POSTAL,country:"US"}};
  const transport=dependencies.transport||nodemailer.createTransport({host:process.env.SMTP_HOST,port,secure:process.env.SMTP_SECURE==="true",requireTLS:process.env.SMTP_SECURE!=="true",auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:15000});
  const checkout=new CheckoutService({store,stripe,quote:dependencies.quote||(mockShipping?quoteMock:(address,items)=>quoteUps(ups,address,items)),origin,publishableKey:process.env.STRIPE_PUBLISHABLE_KEY});
  const limits=new Map();
  const shippingInProgress=new Set();
  const emailRetry=createEmailRetry();
  async function sendShipmentEmails(id){
    if(shippingInProgress.has(id))return;
    shippingInProgress.add(id);
    try{
      let shipment;
      while((shipment=store.nextShipmentEmail(id))){
        try{await sendShippingEmail(store,transport,process.env.SMTP_FROM,shipment);emailRetry.succeeded("ship:"+id);}
        catch(error){
          console.error(emailRetry.failed("ship:"+id,"Could not send shipping email "+id,error,Date.now()));
          if(store.shipmentEmail(id,shipment.version)?.status==="pending")break;
        }
      }
    }finally{shippingInProgress.delete(id);}
  }
  let maintenanceRunning=false;
  async function maintenance(){
    if(maintenanceRunning)return;
    maintenanceRunning=true;
    try{
      for(const order of store.pendingOrders()){
        try{
          if(order.status==="creating"&&order.created_at<Date.now()-3600000)store.cancelCreating(order.id);
          else if(order.status==="open"&&order.created_at<Date.now()-1800000)await checkout.processSession(order.session_id);
        }catch(error){console.error("Could not reconcile order",order.id+":",error.message);}
      }
      for(const order of store.pendingEmails()){
        const key="order:"+order.id;
        if(!emailRetry.due(key,Date.now()))continue;
        try{await sendOrderEmail(store,transport,process.env.SMTP_FROM,order);emailRetry.succeeded(key);}
        catch(error){console.error(emailRetry.failed(key,"Could not send order confirmation "+order.id,error,Date.now()));}
      }
      for(const id of store.pendingShipmentOrders())if(emailRetry.due("ship:"+id,Date.now()))await sendShipmentEmails(id);
    }finally{maintenanceRunning=false;}
  }
  const timer=setInterval(()=>{maintenance().catch(error=>console.error("Order maintenance failed:",error.message));},60000);
  timer.unref();
  function handle(req,res,pathname,send,readJson){
    if(pathname==="/api/checkout/status"&&req.method==="GET"){send(res,200,{enabled:true});return true;}
    if(pathname==="/api/checkout"&&req.method==="POST"){
      if(req.headers.origin!==origin||req.headers["x-checkout-request"]!=="1"){send(res,403,{error:`Checkout must be started from ${origin}. Open the shop at that address and try again.`});return true;}
      const key=req.clientIp||req.socket.remoteAddress,now=Date.now(),recent=(limits.get(key)||[]).filter(time=>time>now-600000);
      if(limits.size>=50000)for(const [address,times] of limits)if(!times.some(time=>time>now-600000))limits.delete(address);
      if(!limits.has(key)&&limits.size>=50000){send(res,503,{error:"Checkout is busy. Please try again in a minute."});return true;}
      if(recent.length>=10){send(res,429,{error:"Too many checkout attempts. Please try again later."});return true;}
      recent.push(now);limits.set(key,recent);
      readJson(req,res,body=>{
        checkout.create(body.cart,body.address).then(data=>send(res,200,data)).catch(error=>{
          console.error("Checkout failed:",error.message);
          const known=["INVALID_CART","INVALID_ADDRESS","OUT_OF_STOCK","MISSING_PACKAGE","INVALID_PRICE"].includes(error.code);
          send(res,known?400:503,{error:known?error.message:"Checkout or shipping is temporarily unavailable. Please try again later."});
        });
      });
      return true;
    }
    if(pathname==="/api/checkout/order"&&req.method==="GET"){
      const url=new URL(req.url,origin),order=checkout.publicOrder(url.searchParams.get("order"),url.searchParams.get("token"));
      if(!order){send(res,404,{error:"Order not found."});return true;}
      const saved=store.getOrder(order.number);
      if(saved.status==="open"&&saved.session_id){
        checkout.processSession(saved.session_id).then(()=>{
          send(res,200,checkout.publicOrder(order.number,url.searchParams.get("token")));
          maintenance().catch(error=>console.error("Order maintenance failed:",error.message));
        }).catch(error=>{console.error("Could not check order:",error.message);send(res,503,{error:"Order confirmation is temporarily unavailable."});});
      }else send(res,200,order);
      return true;
    }
    if(pathname==="/api/checkout/cancel"&&req.method==="POST"){
      if(req.headers.origin!==origin||req.headers["x-checkout-request"]!=="1"){send(res,403,{error:`Checkout must be started from ${origin}. Open the shop at that address and try again.`});return true;}
      readJson(req,res,body=>{
        checkout.cancel(body.order,body.token).then(()=>send(res,200,{ok:true})).catch(error=>{
          console.error("Could not cancel checkout:",error.message);
          send(res,409,{error:"The checkout could not be cancelled. Please try again or contact the shop."});
        });
      });
      return true;
    }
    if(pathname==="/api/stripe/webhook"&&req.method==="POST"){
      const chunks=[];let size=0,tooLarge=false;
      req.on("data",chunk=>{size+=chunk.length;if(size>1048576)tooLarge=true;else chunks.push(chunk);});
      req.on("end",()=>{
        if(tooLarge)return send(res,413,{error:"Webhook is too large."});
        let event;
        try{event=stripe.webhooks.constructEvent(Buffer.concat(chunks),req.headers["stripe-signature"],process.env.STRIPE_WEBHOOK_SECRET);}
        catch(error){console.error("Invalid Stripe webhook:",error.message);return send(res,400,{error:"Invalid webhook signature."});}
        if(!["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired"].includes(event.type))return send(res,200,{received:true});
        checkout.processSession(event.data.object.id).then(()=>{
          send(res,200,{received:true});maintenance().catch(error=>console.error("Order maintenance failed:",error.message));
        }).catch(error=>{console.error("Stripe webhook processing failed:",error.message);send(res,500,{error:"Webhook processing failed."});});
      });
      return true;
    }
    return false;
  }
  return {store,handle,sendShipmentEmails,close:()=>{clearInterval(timer);transport.close();store.close();}};
}
module.exports={createCheckoutRuntime};
