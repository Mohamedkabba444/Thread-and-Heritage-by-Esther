(function(){
const $=selector=>document.querySelector(selector);
const cart=new Map();
let products=[],active=null,actions=null,checkout=null,stripeLoading=null,preparing=false;
const headers={"Content-Type":"application/json","X-Checkout-Request":"1"};

async function request(url,body){
  const response=await fetch(url,{method:"POST",headers,body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"The request failed.");
  return data;
}
function setMessage(text){$("#cartMessage").textContent=text;}
function render(){
  const items=$("#cartItems");items.replaceChildren();
  let count=0;
  for(const [id,quantity] of cart){
    const product=products.find(item=>item.id===id);
    count+=quantity;
    const row=document.createElement("div"),text=document.createElement("p"),remove=document.createElement("button");
    row.className="cart-item";text.textContent=product?`${product.unit&&product.unit!=="piece"?`${quantity} ${product.unit}${quantity===1?"":"s"} of ${product.name}`:`${quantity} x ${product.name}`} - $${(product.price*quantity).toFixed(2)}`:`${quantity} x Unavailable item - please remove`;
    remove.type="button";remove.className="detail-button";remove.textContent="Remove";remove.disabled=Boolean(active)||preparing;
    remove.onclick=()=>{cart.delete(id);render();};
    row.append(text,remove);items.append(row);
  }
  if(!count)items.textContent="Your cart is empty.";
  $("#cartCount").textContent=String(count);$("#cartCount").classList?.toggle("is-on",count>0);
  $("#startCheckout").disabled=!count||Boolean(active)||preparing;
}
window.addEventListener("store-catalog-loaded",event=>{products=event.detail;render();});
if(Array.isArray(window.storeCatalog)){products=window.storeCatalog;render();}
document.addEventListener("click",async event=>{
  const button=event.target.closest("[data-add]");
  if(!button)return;
  if(active||preparing){setMessage("Finish or cancel the current checkout before changing your cart.");if(!$("#cartDialog").open)$("#cartDialog").showModal();return;}
  const selected=products[Number(button.dataset.add)];
  if(!selected)return;
  button.disabled=true;
  try{
    const response=await fetch("/api/products",{headers:{"Accept":"application/json"},cache:"no-store"});
    if(!response.ok)throw new Error("Stock could not be checked. Please try again.");
    const refreshed=await response.json();
    if(!Array.isArray(refreshed))throw new Error("Stock could not be checked. Please try again.");
    products=refreshed;
    window.dispatchEvent(new CustomEvent("store-catalog-refreshed",{detail:products}));
    render();
  }catch(error){
    console.error(error);setMessage("Stock could not be checked. Please try again.");
    if(!$("#cartDialog").open)$("#cartDialog").showModal();
    button.disabled=false;
    return;
  }
  if(active||preparing){setMessage("Finish or cancel the current checkout before changing your cart.");if(!$("#cartDialog").open)$("#cartDialog").showModal();return;}
  const product=products.find(item=>item.id===selected.id);
  if(!product){setMessage("This piece is no longer available.");if(!$("#cartDialog").open)$("#cartDialog").showModal();return;}
  if(!(product.fulfillment||["Ready-to-Ship"]).includes("Ready-to-Ship")){setMessage("Custom-made items are not available in ready-to-ship checkout.");$("#cartDialog").showModal();return;}
  const quantity=cart.get(product.id)||0;
  if(quantity>=product.quantity){setMessage("No more of this piece are available.");$("#cartDialog").showModal();return;}
  if([...cart.values()].reduce((sum,value)=>sum+value,0)>=20){setMessage("A cart can contain at most 20 items.");$("#cartDialog").showModal();return;}
  cart.set(product.id,quantity+1);setMessage("Added to your cart.");render();showAddedToast(product);
});
let toastTimer=null;
function showAddedToast(product){
  const toast=$("#cartToast");
  if(!toast||typeof setTimeout!=="function")return;
  $("#cartToastText").textContent=`${product.name} added to your cart.`;
  toast.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toast.hidden=true;},5000);
}
$("#cartToastView").onclick=()=>{$("#cartToast").hidden=true;$("#cartDialog").showModal();};
$("#openCart").onclick=()=>{$("#cartDialog").showModal();};
$("#cartClose").onclick=()=>$("#cartDialog").close();
$("#cartDialog").addEventListener("click",event=>{if(event.target===event.currentTarget)event.currentTarget.close();});
function loadStripe(){
  if(!stripeLoading)stripeLoading=new Promise((resolve,reject)=>{
    const script=document.createElement("script");script.src="https://js.stripe.com/endive/stripe.js";
    script.onload=()=>resolve();script.onerror=()=>{
      script.remove();stripeLoading=null;
      reject(new Error("Secure payment form could not be loaded. Choose Change shipping to cancel checkout, then try again."));
    };
    document.head.append(script);
  });
  return stripeLoading;
}
function showTotal(session){
  $("#checkoutTotal").textContent=`Total including shipping and tax: ${session.total.total.amount}`;
  /* Stripe validates the payment details on confirm, so the button stays usable; canConfirm does not always update when card fields are completed. */
  $("#payButton").disabled=false;
}
$("#shippingForm").onsubmit=async event=>{
  event.preventDefault();
  if(active||preparing||!cart.size)return;
  preparing=true;
  setMessage("Calculating shipping and preparing secure checkout...");
  render();
  try{
    const address=Object.fromEntries(new FormData(event.currentTarget).entries());
    const result=await request("/api/checkout",{cart:[...cart].map(([id,quantity])=>({id,quantity})),address});
    const returnUrl=new URL(result.returnUrl);
    active={order:result.order,token:returnUrl.searchParams.get("token")};
    $("#shippingForm").hidden=true;$("#paymentSection").hidden=false;render();
    await loadStripe();
    const stripe=Stripe(result.publishableKey);
    checkout=stripe.initCheckoutElementsSdk({clientSecret:result.clientSecret});
    const loaded=await checkout.loadActions();
    if(loaded.type==="error")throw new Error(loaded.error.message);
    actions=loaded.actions;
    /* The server set the shipping address and rate on the session before returning it (shipping details are server-only).
       Stripe.js only picks up server-side changes through runServerUpdate, so refresh once before showing the payment form. */
    const synced=await actions.runServerUpdate(()=>Promise.resolve());
    if(synced?.type==="error")throw new Error(synced.error.message);
    checkout.createContactDetailsElement().mount("#contact-element");
    checkout.createPaymentElement().mount("#payment-element");
    checkout.on("change",showTotal);
    showTotal(actions.getSession());
    setMessage("Review the total and enter your payment details.");
  }catch(error){setMessage(error.message);}
  finally{preparing=false;render();}
};
$("#payButton").onclick=async()=>{
  if(!actions)return;
  $("#payButton").disabled=true;setMessage("Processing your payment...");
  try{
    const result=await actions.confirm();
    if(result.type==="error")throw new Error(result.error.message);
  }catch(error){setMessage(error.message);$("#payButton").disabled=false;}
};
$("#changeShipping").onclick=async()=>{
  if(!active)return;
  $("#changeShipping").disabled=true;$("#payButton").disabled=true;
  try{
    await request("/api/checkout/cancel",{order:active.order,token:active.token});
    active=null;actions=null;checkout=null;
    $("#contact-element").replaceChildren();$("#payment-element").replaceChildren();
    $("#paymentSection").hidden=true;$("#shippingForm").hidden=false;render();
    setMessage("Checkout cancelled. Update your address to calculate shipping again.");
  }catch(error){setMessage(error.message);if(actions)showTotal(actions.getSession());}
  finally{$("#changeShipping").disabled=false;}
};
fetch("/api/checkout/status").then(response=>{
  if(!response.ok)throw new Error("Checkout availability could not be checked.");
  return response.json();
}).then(status=>{
  if(status.enabled){document.body.classList.add("checkout-available");$("#cartBar").hidden=false;$("#checkoutStatus").hidden=true;}
  else $("#checkoutStatus").textContent="Online checkout is currently unavailable. Please contact Esther about ready-to-ship items.";
}).catch(error=>{console.error(error);$("#checkoutStatus").textContent="Online checkout availability could not be checked. Please try again later.";});
})();
