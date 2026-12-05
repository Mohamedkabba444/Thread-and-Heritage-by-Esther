const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

test("a failed payment script can be retried after cancelling checkout",async()=>{
  const elements=new Map(),listeners={},requests=[];
  function element(){
    return {disabled:false,hidden:false,textContent:"",className:"",open:false,
      replaceChildren(){},append(){},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;},remove(){}};
  }
  const document={
    querySelector(selector){if(!elements.has(selector))elements.set(selector,element());return elements.get(selector);},
    createElement:element,
    addEventListener(name,handler){listeners[name]=handler;},
    body:{classList:{add(){}}},
    head:{append(script){
      requests.push("stripe-script");
      queueMicrotask(()=>requests.filter(item=>item==="stripe-script").length===1?script.onerror():script.onload());
    }}
  };
  document.querySelector("#payButton").disabled=true;
  const product={id:"item",name:"Piece",price:10,quantity:1,fulfillment:["Ready-to-Ship"]};
  const fetch=async(url)=>{
    requests.push(url);
    if(url==="/api/products")return {ok:true,json:async()=>[product]};
    if(url==="/api/checkout/status")return {ok:true,json:async()=>({enabled:true})};
    if(url==="/api/checkout")return {ok:true,json:async()=>({order:"order",returnUrl:"https://shop.example/confirmation?token=token",publishableKey:"pk_test",clientSecret:"secret"})};
    if(url==="/api/checkout/cancel")return {ok:true,json:async()=>({ok:true})};
    throw new Error("Unexpected request: "+url);
  };
  const handlers={};
  const window={addEventListener(name,handler){handlers[name]=handler;},dispatchEvent(){}};
  const checkout={loadActions:async()=>({type:"success",actions:{getSession:()=>({total:{total:{amount:"$10.00"}},canConfirm:true}),runServerUpdate:async update=>{requests.push("session-refresh");await update();return {type:"success"};}}}),
    createContactDetailsElement:()=>({mount(){}}),createPaymentElement:()=>({mount(){}}),on(){}};
  const context={document,window,fetch,URL,console,queueMicrotask,
    FormData:class{entries(){return [];}},
    CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},
    Stripe:()=>({initCheckoutElementsSdk:()=>checkout})};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","cart.js"),"utf8"),context);
  handlers["store-catalog-loaded"]({detail:[product]});
  await listeners.click({target:{closest:()=>({dataset:{add:"0"}})}});
  const submit=()=>document.querySelector("#shippingForm").onsubmit({preventDefault(){},currentTarget:{}});
  await submit();
  assert.equal(document.querySelector("#payButton").disabled,true);
  assert.match(document.querySelector("#cartMessage").textContent,/Change shipping/);
  await document.querySelector("#changeShipping").onclick();
  await submit();
  assert.equal(requests.filter(item=>item==="stripe-script").length,2);
  assert.equal(document.querySelector("#payButton").disabled,false);
  assert.equal(requests.filter(item=>item==="session-refresh").length,1);
  assert.match(document.querySelector("#cartMessage").textContent,/Review the total/);
});
