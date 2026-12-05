"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {quoteMock}=require("../ups");
const {createCheckoutRuntime}=require("../checkout-runtime");

test("flat-rate test shipping charges per unit for US and Canada only",async()=>{
  assert.deepEqual(await quoteMock({country:"US"},[{quantity:2},{quantity:1}]),{amount:2400,service:"Flat-rate test shipping (US)"});
  assert.deepEqual(await quoteMock({country:"CA"},[{quantity:1}]),{amount:1500,service:"Flat-rate test shipping (Canada)"});
  await assert.rejects(quoteMock({country:"GB"},[{quantity:1}]),/United States and Canada/);
  await assert.rejects(quoteMock({country:"US"},[]),/No items/);
});

function withEnv(values,run){
  const previous={};
  for(const [key,value] of Object.entries(values)){previous[key]=process.env[key];if(value===undefined)delete process.env[key];else process.env[key]=value;}
  try{return run();}
  finally{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
}
const base={CHECKOUT_ENABLED:"true",UPS_ENV:"mock",STRIPE_SECRET_KEY:"sk_test_fake",STRIPE_PUBLISHABLE_KEY:"pk_test_fake",STRIPE_WEBHOOK_SECRET:"whsec_test",
  UPS_CLIENT_ID:undefined,UPS_CLIENT_SECRET:undefined,UPS_ACCOUNT:undefined,UPS_SHIP_FROM_LINE1:undefined,UPS_SHIP_FROM_CITY:undefined,UPS_SHIP_FROM_STATE:undefined,UPS_SHIP_FROM_POSTAL:undefined,
  SMTP_HOST:"localhost",SMTP_PORT:"587",SMTP_SECURE:"false",SMTP_USER:"user",SMTP_PASSWORD:"password",SMTP_FROM:"shop@example.test"};

test("mock shipping starts without UPS credentials but never with live Stripe keys",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-mock-shipping-"));
  try{
    const catalogFile=path.join(dir,"catalog.json");
    const runtime=withEnv(base,()=>createCheckoutRuntime({catalogFile,initialProducts:[],origin:"http://localhost:4173",dependencies:{transport:{sendMail:async()=>{},close(){}}}}));
    assert.ok(runtime);runtime.close();
    for(const keys of [{STRIPE_SECRET_KEY:"sk_live_fake"},{STRIPE_SECRET_KEY:"rk_live_fake"},{STRIPE_PUBLISHABLE_KEY:"pk_live_fake"}]){
      assert.throws(()=>withEnv({...base,...keys},()=>createCheckoutRuntime({catalogFile,initialProducts:[],origin:"https://shop.example"})),/testing only/);
    }
    assert.throws(()=>withEnv({...base,UPS_ENV:"test"},()=>createCheckoutRuntime({catalogFile,initialProducts:[],origin:"http://localhost:4173"})),/UPS_CLIENT_ID/);
    assert.throws(()=>withEnv({...base,UPS_ENV:"fake"},()=>createCheckoutRuntime({catalogFile,initialProducts:[],origin:"http://localhost:4173"})),/test, production, or mock/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
