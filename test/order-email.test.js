"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {sendOrderEmail}=require("../order-email");

test("email failures stay pending and successful retry includes the order details",async()=>{
  const order={id:"123",status:"paid",email_sent_at:null,items:[{product:{name:"Piece",price:25},quantity:2},{product:{name:"Printed fabric",price:12,unit:"yard"},quantity:2}],details:{email:"buyer@example.test",subtotal:7400,shippingAmount:750,tax:100,total:8250,service:"UPS Standard",shipping:{name:"Buyer",address:{line1:"1 Street",city:"Toronto",state:"ON",postal_code:"M5V 2T6",country:"CA"}}}};
  let marked=false,message;
  const store={markEmailSent:()=>{marked=true;}};
  await assert.rejects(sendOrderEmail(store,{sendMail:async()=>{throw new Error("SMTP unavailable");}},"shop@example.test",order),/SMTP unavailable/);
  assert.equal(marked,false);
  await sendOrderEmail(store,{sendMail:async value=>{message=value;}},"shop@example.test",order);
  assert.equal(marked,true);assert.equal(message.to,order.details.email);
  assert.match(message.text,/Order number: 123/);
  assert.match(message.text,/2 x Piece - \$50\.00/);
  assert.match(message.text,/2 yards of Printed fabric - \$24\.00/);
  assert.match(message.text,/Total: \$82\.50/);
  assert.match(message.text,/duties and brokerage/);
});
