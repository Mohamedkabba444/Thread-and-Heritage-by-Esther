(function(){
const params=new URLSearchParams(location.search);
const order=params.get("order"),token=params.get("token");
const title=document.querySelector("#confirmationTitle"),message=document.querySelector("#confirmationMessage"),details=document.querySelector("#confirmationDetails");
const money=cents=>`$${(cents/100).toFixed(2)} USD`;
async function check(attempt=0){
  try{
    const query=new URLSearchParams({order:order||"",token:token||""});
    const response=await fetch("/api/checkout/order?"+query,{headers:{"Accept":"application/json"}});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Order could not be found.");
    if(result.status==="paid"){
      title.textContent="Thank you for your order";
      message.textContent=`Order number: ${result.number}. A confirmation email will be sent to you.`;
      const list=document.createElement("ul");
      result.items.forEach(item=>{const line=document.createElement("li");line.textContent=`${item.unit&&item.unit!=="piece"?`${item.quantity} ${item.unit}${item.quantity===1?"":"s"} of ${item.name}`:`${item.quantity} x ${item.name}`} - ${money(Math.round(item.price*100)*item.quantity)}`;list.append(line);});
      details.append(list);
      for(const [label,value] of [["Subtotal",result.details.subtotal],["Shipping",result.details.shipping],["Tax",result.details.tax],["Total",result.details.total]]){
        const line=document.createElement("p");line.textContent=`${label}: ${money(value)}`;details.append(line);
      }
    }else if(result.status==="expired"){
      title.textContent="Checkout expired";message.textContent="No order was confirmed. Please return to the collection to try again.";
    }else if(attempt<30){
      setTimeout(()=>check(attempt+1),2000);
    }else{
      title.textContent="Confirmation is taking longer than expected";
      message.textContent="Please keep this page and check again later. Contact the shop if you need help.";
    }
  }catch(error){title.textContent="Order confirmation unavailable";message.textContent=error.message;}
}
check();
})();
