"use strict";

const money=cents=>`$${(cents/100).toFixed(2)} USD`;

async function sendOrderEmail(store,transport,from,order){
  if(order.status!=="paid"||order.email_sent_at)return false;
  const details=order.details;
  const lines=[
    "Thank you for your order from Thread & Heritage by Esther.",
    `Order number: ${order.id}`,"",
    ...order.items.map(item=>`${item.product.unit&&item.product.unit!=="piece"?`${item.quantity} ${item.product.unit}${item.quantity===1?"":"s"} of ${item.product.name}`:`${item.quantity} x ${item.product.name}`} - ${money(Math.round(item.product.price*100)*item.quantity)}`),
    "",`Subtotal: ${money(details.subtotal)}`,`Shipping (${details.service}): ${money(details.shippingAmount)}`,
    `Tax: ${money(details.tax)}`,`Total: ${money(details.total)}`,"",
    "Shipping address:",
    details.shipping.name,details.shipping.address.line1,
    ...(details.shipping.address.line2?[details.shipping.address.line2]:[]),
    `${details.shipping.address.city}, ${details.shipping.address.state} ${details.shipping.address.postal_code}`,
    details.shipping.address.country,
    ...(details.shipping.address.country==="CA"?["","Canadian import duties and brokerage may be due on delivery."]:[])
  ];
  await transport.sendMail({
    from,to:details.email,subject:`Your order confirmation - ${order.id}`,text:lines.join("\n"),
    messageId:`<order-${order.id}@thread-heritage.local>`
  });
  store.markEmailSent(order.id,Date.now());
  return true;
}

async function sendShippingEmail(store,transport,from,shipment){
  const order=store.getOrder(shipment.order_id);
  if(!order||order.status!=="paid"||!order.details?.email)throw new Error("Shipping email has no paid order or customer email.");
  const lines=[
    shipment.version>1?"Your shipping information has been updated.":"Your order has shipped.",
    `Order number: ${order.id}`,
    ...(shipment.carrier?[`Carrier: ${shipment.carrier}`]:[]),
    `Tracking number: ${shipment.tracking}`
  ];
  await transport.sendMail({
    from,to:order.details.email,subject:`${shipment.version>1?"Updated tracking":"Your order has shipped"} - ${order.id}`,
    text:lines.join("\n\n"),messageId:`<shipment-${order.id}-${shipment.version}@thread-heritage.local>`
  });
  store.markShipmentEmailSent(order.id,shipment.version,Date.now());
}

module.exports={sendOrderEmail,sendShippingEmail};
