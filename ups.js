"use strict";

const crypto=require("node:crypto");

async function quoteUps(config,address,items,fetcher=fetch){
  if(!config.clientId||!config.clientSecret||!config.account||!config.shipFrom)throw new Error("UPS shipping is not configured.");
  if(!["US","CA"].includes(address.country))throw new Error("Shipping is available only in the United States and Canada.");
  const base=config.production?"https://onlinetools.ups.com":"https://wwwcie.ups.com";
  const tokenResponse=await fetcher(base+"/security/v1/oauth/token",{
    method:"POST",
    headers:{"Authorization":"Basic "+Buffer.from(config.clientId+":"+config.clientSecret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},
    body:"grant_type=client_credentials",
    signal:AbortSignal.timeout(10000)
  });
  if(!tokenResponse.ok)throw new Error(`UPS authentication failed (${tokenResponse.status}).`);
  const token=await tokenResponse.json();
  if(typeof token.access_token!=="string"||!token.access_token)throw new Error("UPS returned an invalid authentication response.");
  const from=config.shipFrom;
  const origin={AddressLine:[from.line1],City:from.city,StateProvinceCode:from.state,PostalCode:from.postalCode,CountryCode:from.country};
  const destination={AddressLine:[address.line1,...(address.line2?[address.line2]:[])],City:address.city,StateProvinceCode:address.state,PostalCode:address.postal_code,CountryCode:address.country,ResidentialAddressIndicator:"Y"};
  const service=address.country==="US"?{Code:"03",Description:"UPS Ground"}:{Code:"11",Description:"UPS Standard"};
  let total=0;
  for(const item of items){
    const parcel=item.product.package;
    const request={RateRequest:{Request:{TransactionReference:{CustomerContext:"Store shipping quote"}},Shipment:{
      Shipper:{Name:"Thread and Heritage",ShipperNumber:config.account,Address:origin},
      ShipFrom:{Name:"Thread and Heritage",Address:origin},
      ShipTo:{Name:address.name,Address:destination},
      Service:service,
      Package:{PackagingType:{Code:"02",Description:"Customer supplied package"},
        Dimensions:{UnitOfMeasurement:{Code:"IN"},Length:String(parcel.length),Width:String(parcel.width),Height:String(parcel.height)},
        PackageWeight:{UnitOfMeasurement:{Code:"LBS"},Weight:String(parcel.weight)}}
    }}};
    const response=await fetcher(base+"/api/rating/v2409/Rate",{
      method:"POST",headers:{"Authorization":"Bearer "+token.access_token,"Content-Type":"application/json","transId":crypto.randomBytes(16).toString("hex"),"transactionSrc":"thread-heritage"},
      body:JSON.stringify(request),signal:AbortSignal.timeout(10000)
    });
    if(!response.ok)throw new Error(`UPS could not provide a shipping quote (${response.status}).`);
    const result=await response.json();
    const rated=result?.RateResponse?.RatedShipment;
    const shipment=Array.isArray(rated)?rated.find(rate=>rate.Service?.Code===service.Code):rated;
    const charges=shipment?.TotalCharges;
    if(charges?.CurrencyCode!=="USD"||typeof charges.MonetaryValue!=="string"||!/^\d+(?:\.\d{1,2})?$/.test(charges.MonetaryValue))throw new Error("UPS returned an invalid USD shipping quote.");
    const cents=Math.round(Number(charges.MonetaryValue)*100);
    if(!Number.isSafeInteger(cents)||cents<=0)throw new Error("UPS returned an invalid shipping amount.");
    total+=cents*item.quantity;
    if(!Number.isSafeInteger(total))throw new Error("UPS returned an invalid shipping total.");
  }
  if(total<=0)throw new Error("UPS did not provide a shipping quote.");
  return {amount:total,service:service.Description};
}

/* Flat-rate quote for testing checkout before UPS is set up (UPS_ENV=mock).
   checkout-runtime refuses this mode with live Stripe keys, so it never reaches real customers. */
const MOCK_RATES={US:{cents:800,service:"Flat-rate test shipping (US)"},CA:{cents:1500,service:"Flat-rate test shipping (Canada)"}};
async function quoteMock(address,items){
  const rate=MOCK_RATES[address.country];
  if(!rate)throw new Error("Shipping is available only in the United States and Canada.");
  const units=items.reduce((sum,item)=>sum+item.quantity,0);
  if(!Number.isSafeInteger(units)||units<=0)throw new Error("No items to ship.");
  return {amount:rate.cents*units,service:rate.service};
}

module.exports={quoteUps,quoteMock,MOCK_RATES};
