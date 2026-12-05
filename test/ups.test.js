"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {quoteUps}=require("../ups");

test("UPS quotes each package and totals quantities in USD",async()=>{
  const calls=[];
  const fake=async(url,request)=>{
    calls.push({url,request});
    return calls.length===1
      ?{ok:true,json:async()=>({access_token:"test-token"})}
      :{ok:true,json:async()=>({RateResponse:{RatedShipment:{TotalCharges:{CurrencyCode:"USD",MonetaryValue:"12.34"}}}})};
  };
  const config={clientId:"id",clientSecret:"secret",account:"account",shipFrom:{line1:"1 Street",city:"City",state:"NY",postalCode:"10001",country:"US"}};
  const address={name:"Customer",line1:"2 Street",city:"Toronto",state:"ON",postal_code:"M5V 2T6",country:"CA"};
  const items=[{product:{package:{weight:1,length:3,width:2,height:1}},quantity:2}];
  assert.deepEqual(await quoteUps(config,address,items,fake),{amount:2468,service:"UPS Standard"});
  const shipment=JSON.parse(calls[1].request.body).RateRequest.Shipment;
  assert.equal(shipment.Service.Code,"11");
  assert.equal(shipment.ShipTo.Address.PostalCode,"M5V 2T6");
  assert.equal(shipment.Package.PackageWeight.Weight,"1");
});

test("UPS errors and unsupported currencies never become free shipping",async()=>{
  const config={clientId:"id",clientSecret:"secret",account:"account",shipFrom:{line1:"1",city:"City",state:"NY",postalCode:"10001",country:"US"}};
  const address={name:"Customer",line1:"2",city:"City",state:"NY",postal_code:"10001",country:"US"};
  const items=[{product:{package:{weight:1,length:3,width:2,height:1}},quantity:1}];
  let calls=0;
  const fake=async()=>++calls===1?{ok:true,json:async()=>({access_token:"token"})}:{ok:true,json:async()=>({RateResponse:{RatedShipment:{TotalCharges:{CurrencyCode:"CAD",MonetaryValue:"10.00"}}}})};
  await assert.rejects(quoteUps(config,address,items,fake),/invalid USD/);
  await assert.rejects(quoteUps(config,{...address,country:"FR"},items,fake),/United States and Canada/);
});
