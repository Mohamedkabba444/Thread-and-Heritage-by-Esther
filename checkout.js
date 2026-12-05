"use strict";
const crypto=require("node:crypto");

function hashToken(token){return crypto.createHash("sha256").update(token).digest("hex");}
function invalidAddress(message){const error=new Error(message);error.code="INVALID_ADDRESS";return error;}
function sameShippingDetails(shipping,expected){
  return Boolean(shipping&&shipping.name===expected.name&&shipping.address?.country===expected.country&&
    shipping.address?.postal_code?.replaceAll(" ","").toUpperCase()===expected.postal_code.replaceAll(" ","").toUpperCase()&&
    shipping.address?.line1===expected.line1&&(shipping.address?.line2||"")===expected.line2&&
    shipping.address?.city===expected.city&&shipping.address?.state===expected.state);
}
function validateAddress(input){
  if(!input||typeof input!=="object"||Array.isArray(input))throw invalidAddress("Provide a complete shipping address.");
  const limits={name:100,line1:150,line2:150,city:100,state:50,postal_code:20,country:2};
  const result={};
  for(const [key,max] of Object.entries(limits)){
    const value=input[key]===undefined&&key==="line2"?"":input[key];
    if(typeof value!=="string"||value.length>max||(!value.trim()&&key!=="line2"))throw invalidAddress("Provide a complete shipping address.");
    result[key]=value.trim();
  }
  result.country=result.country.toUpperCase();
  if(!["US","CA"].includes(result.country))throw invalidAddress("Shipping is available only in the United States and Canada.");
  result.state=result.state.toUpperCase();
  if(!/^[A-Z]{2}$/.test(result.state))throw invalidAddress("Enter the two-letter state or province code.");
  const postal=result.country==="US"?/^\d{5}(?:-\d{4})?$/:/^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/;
  if(!postal.test(result.postal_code))throw invalidAddress("Enter a valid ZIP or postal code.");
  return result;
}

class CheckoutService{
  constructor({store,stripe,quote,origin,publishableKey}){
    this.store=store;this.stripe=stripe;this.quote=quote;this.origin=origin;this.publishableKey=publishableKey;
  }
  async create(cart,inputAddress){
    const address=validateAddress(inputAddress);
    if(!Array.isArray(cart)||cart.reduce((sum,item)=>sum+(Number.isSafeInteger(item?.quantity)?item.quantity:100),0)>20){const error=new Error("Your cart may contain at most 20 items.");error.code="INVALID_CART";throw error;}
    const id=crypto.randomBytes(16).toString("hex"),token=crypto.randomBytes(32).toString("hex"),createdAt=Date.now();
    const items=this.store.reserve(id,cart,createdAt,{tokenHash:hashToken(token),address});
    let session,creatingSession=false;
    try{
      const shipping=await this.quote(address,items);
      if(!shipping||!Number.isSafeInteger(shipping.amount)||shipping.amount<=0||typeof shipping.service!=="string"||!shipping.service)throw new Error("A valid shipping quote could not be obtained.");
      this.store.setQuote(id,shipping);
      const returnUrl=new URL("/confirmation",this.origin);
      returnUrl.searchParams.set("order",id);returnUrl.searchParams.set("token",token);
      creatingSession=true;
      session=await this.stripe.checkout.sessions.create({
        ui_mode:"elements",mode:"payment",allowed_payment_method_types:["card"],client_reference_id:id,
        metadata:{integration:"thread-heritage",order:id},adaptive_pricing:{enabled:false},
        return_url:returnUrl.toString(),
        expires_at:Math.floor(createdAt/1000)+2100,
        permissions:{update_shipping_details:"server_only"},
        shipping_address_collection:{allowed_countries:["US","CA"]},
        automatic_tax:{enabled:true},
        line_items:items.map(item=>({quantity:item.quantity,price_data:{currency:"usd",unit_amount:Math.round(item.product.price*100),tax_behavior:"exclusive",product_data:{name:item.product.unit&&item.product.unit!=="piece"?`${item.product.name} (per ${item.product.unit})`:item.product.name}}}))
      },{idempotencyKey:"checkout-"+id});
      if(!session.id||!session.client_secret)throw new Error("Stripe returned an incomplete checkout session.");
      this.store.attachSession(id,session.id);
      const updated=await this.stripe.checkout.sessions.update(session.id,{
        collected_information:{shipping_details:{name:address.name,address:{line1:address.line1,line2:address.line2||undefined,city:address.city,state:address.state,postal_code:address.postal_code,country:address.country}}},
        shipping_options:[{shipping_rate_data:{type:"fixed_amount",display_name:shipping.service,fixed_amount:{amount:shipping.amount,currency:"usd"},tax_behavior:"exclusive",tax_code:"txcd_92010001"}}]
      });
      const subtotal=items.reduce((sum,item)=>sum+Math.round(item.product.price*100)*item.quantity,0);
      if(updated.id!==session.id||updated.status!=="open"||updated.currency!=="usd"||updated.amount_subtotal!==subtotal||
         updated.automatic_tax?.enabled!==true||updated.shipping_cost?.amount_subtotal!==shipping.amount||
         !sameShippingDetails(updated.collected_information?.shipping_details,address))throw new Error("Stripe did not confirm the shipping quote.");
      return {order:id,clientSecret:session.client_secret,publishableKey:this.publishableKey,returnUrl:returnUrl.toString()};
    }catch(error){
      if(!creatingSession)this.store.cancelCreating(id);
      else if(session?.id){
        try{
          const expired=await this.stripe.checkout.sessions.expire(session.id);
          if(expired.status==="expired")this.store.expire(id,session.id);
        }catch(expireError){console.error("Could not expire incomplete Stripe checkout:",expireError.message);}
      }
      throw error;
    }
  }
  async processSession(sessionId){
    const session=await this.stripe.checkout.sessions.retrieve(sessionId);
    if(session.metadata?.integration!=="thread-heritage"||session.metadata.order!==session.client_reference_id)return false;
    const order=this.store.getOrder(session.client_reference_id);
    if(!order||!order.private_data?.quote)throw new Error("Stripe session does not match a known quoted order.");
    if(order.session_id&&order.session_id!==session.id)throw new Error("Stripe session does not match the order.");
    if(session.status==="expired")return this.store.expire(order.id,session.id);
    if(session.status!=="complete"||session.payment_status!=="paid")return false;
    const quote=order.private_data.quote;
    const subtotal=order.items.reduce((sum,item)=>sum+Math.round(item.product.price*100)*item.quantity,0);
    const shipping=session.collected_information?.shipping_details;
    const expected=order.private_data.address;
    const tax=session.total_details?.amount_tax;
    if(session.currency!=="usd"||session.amount_subtotal!==subtotal||session.shipping_cost?.amount_subtotal!==quote.amount||
       !Number.isSafeInteger(tax)||tax<0||session.amount_total!==subtotal+quote.amount+tax||
       session.automatic_tax?.status!=="complete"||!session.customer_details?.email||!sameShippingDetails(shipping,expected))
      throw new Error("Paid Stripe session does not match the quoted order; manual review is required.");
    return this.store.settle(order.id,session.id,{
      email:session.customer_details.email,shipping,
      subtotal:session.amount_subtotal,shippingAmount:quote.amount,tax:session.total_details?.amount_tax,total:session.amount_total,currency:session.currency,service:quote.service
    });
  }
  async cancel(id,token){
    if(!this.publicOrder(id,token))throw new Error("Order not found.");
    const order=this.store.getOrder(id);
    if(order.status==="paid")throw new Error("This order has already been paid.");
    if(order.status==="expired")return;
    if(!order.session_id)throw new Error("This checkout is still being prepared.");
    const result=await this.stripe.checkout.sessions.expire(order.session_id);
    if(result.status!=="expired")throw new Error("Checkout could not be cancelled.");
    this.store.expire(id,order.session_id);
  }
  publicOrder(id,token){
    if(typeof id!=="string"||!/^[a-f0-9]{32}$/.test(id)||typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token))return null;
    const order=this.store.getOrder(id);
    if(!order?.private_data?.tokenHash||!crypto.timingSafeEqual(Buffer.from(order.private_data.tokenHash,"hex"),Buffer.from(hashToken(token),"hex")))return null;
    return {number:order.id,status:order.status,items:order.items.map(({product,quantity})=>({name:product.name,unit:product.unit||"piece",price:product.price,quantity})),details:order.status==="paid"?{subtotal:order.details.subtotal,shipping:order.details.shippingAmount,tax:order.details.tax,total:order.details.total,currency:order.details.currency,service:order.details.service}:null};
  }
}

module.exports={CheckoutService,validateAddress};
