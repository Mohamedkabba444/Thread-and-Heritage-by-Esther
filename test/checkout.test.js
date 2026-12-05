"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {OrderStore}=require("../order-store");
const {CheckoutService}=require("../checkout");

const address={name:"Customer",line1:"1 Street",line2:"",city:"City",state:"NY",postal_code:"10001",country:"US"};
const product={id:"piece",name:"Piece",price:25,quantity:1,package:{weight:1,length:3,width:2,height:1}};
function setup(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-checkout-"));
  const store=new OrderStore(path.join(dir,"orders.sqlite"),[product]);
  return {store,cleanup:()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});}};
}

test("quoted checkout confirms a paid order once and requires its private token",async()=>{
  const {store,cleanup}=setup();
  let creation,shippingDetails,paid;
  const stripe={checkout:{sessions:{
    create:async data=>{creation=data;return {id:"cs_one",client_secret:"client-secret"};},
    update:async(id,data)=>{shippingDetails=data.collected_information.shipping_details;return {id,status:"open",currency:"usd",amount_subtotal:2500,automatic_tax:{enabled:true},shipping_cost:{amount_subtotal:750},collected_information:{shipping_details:shippingDetails}};},
    retrieve:async()=>paid,
    expire:async()=>({status:"expired"})
  }}};
  const service=new CheckoutService({store,stripe,quote:async()=>({amount:750,service:"UPS Ground"}),origin:"https://shop.example",publishableKey:"pk_test"});
  try{
    const result=await service.create([{id:"piece",quantity:1}],address);
    assert.equal(creation.permissions.update_shipping_details,"server_only");
    assert.equal(creation.line_items[0].price_data.unit_amount,2500);
    assert.equal(store.listProducts()[0].quantity,0);
    const token=new URL(result.returnUrl).searchParams.get("token");
    assert.equal(service.publicOrder(result.order,"f".repeat(64)),null);
    paid={id:"cs_one",client_reference_id:result.order,metadata:{integration:"thread-heritage",order:result.order},status:"complete",payment_status:"paid",currency:"usd",amount_subtotal:2500,amount_total:3510,shipping_cost:{amount_subtotal:750},automatic_tax:{status:"complete"},customer_details:{email:"customer@example.test"},collected_information:{shipping_details:shippingDetails},total_details:{amount_tax:260}};
    assert.equal(await service.processSession("cs_one"),true);
    assert.equal(await service.processSession("cs_one"),false);
    const confirmation=service.publicOrder(result.order,token);
    assert.equal(confirmation.status,"paid");assert.equal(confirmation.details.total,3510);
    assert.equal(store.listProducts(true)[0].quantity,0);
  }finally{cleanup();}
});

test("shipping failure does not expose a checkout secret or keep stock reserved",async()=>{
  const {store,cleanup}=setup();
  let created=false;
  const stripe={checkout:{sessions:{create:async()=>{created=true;}}}};
  const service=new CheckoutService({store,stripe,quote:async()=>{throw new Error("UPS unavailable");},origin:"https://shop.example",publishableKey:"pk_test"});
  try{
    await assert.rejects(service.create([{id:"piece",quantity:1}],address),/UPS unavailable/);
    assert.equal(created,false);assert.equal(store.listProducts()[0].quantity,1);
  }finally{cleanup();}
});

test("custom-made-only products cannot enter ready-to-ship checkout",async()=>{
  const {store,cleanup}=setup();
  const product=store.listProducts(true)[0];
  store.saveProduct({...product,quantity:0,fulfillment:["Custom-Made"]},product._version);
  const stripe={checkout:{sessions:{create:async()=>{throw new Error("Checkout must not be created.");}}}};
  const service=new CheckoutService({store,stripe,quote:async()=>({amount:750,service:"UPS Ground"}),origin:"https://shop.example",publishableKey:"pk_test"});
  try{
    await assert.rejects(service.create([{id:"piece",quantity:1}],address),/not available in ready-to-ship checkout/);
  }finally{cleanup();}
});

test("a mismatched Stripe quote is not exposed and is cancelled",async()=>{
  const {store,cleanup}=setup();
  const stripe={checkout:{sessions:{
    create:async()=>({id:"cs_one",client_secret:"client-secret"}),
    update:async()=>({status:"open",shipping_cost:{amount_subtotal:0},collected_information:{shipping_details:{}}}),
    expire:async()=>({status:"expired"})
  }}};
  const service=new CheckoutService({store,stripe,quote:async()=>({amount:750,service:"UPS Ground"}),origin:"https://shop.example",publishableKey:"pk_test"});
  try{
    await assert.rejects(service.create([{id:"piece",quantity:1}],address),/did not confirm the shipping quote/);
    assert.equal(store.listProducts()[0].quantity,1);
  }finally{cleanup();}
});
