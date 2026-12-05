"use strict";

const {DatabaseSync}=require("node:sqlite");

class StoreError extends Error{
  constructor(message,code){super(message);this.code=code;}
}

class OrderStore{
  constructor(filename,initialProducts){
    this.db=new DatabaseSync(filename);
    this.db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, data TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity >= 0), version INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('creating','open','paid','expired')),
        session_id TEXT UNIQUE, created_at INTEGER NOT NULL, private_data TEXT, details TEXT, email_sent_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS order_items (
        order_id TEXT NOT NULL REFERENCES orders(id), product_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK(quantity > 0), snapshot TEXT NOT NULL,
        PRIMARY KEY(order_id,product_id)
      );
      CREATE INDEX IF NOT EXISTS order_items_product ON order_items(product_id);
      CREATE TABLE IF NOT EXISTS order_fulfillment (
        order_id TEXT PRIMARY KEY REFERENCES orders(id),
        status TEXT NOT NULL CHECK(status IN ('new','in_progress','fulfilled'))
      );
      CREATE TABLE IF NOT EXISTS shipments (
        order_id TEXT PRIMARY KEY REFERENCES orders(id), version INTEGER NOT NULL,
        tracking TEXT NOT NULL, carrier TEXT NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS shipment_emails (
        order_id TEXT NOT NULL REFERENCES orders(id), version INTEGER NOT NULL,
        tracking TEXT NOT NULL, carrier TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','sent','superseded')),
        sent_at INTEGER, PRIMARY KEY(order_id,version)
      );
    `);
    this.transaction(()=>{
      if(this.db.prepare("SELECT value FROM store_meta WHERE key = 'initialized'").get())return;
      if(!Array.isArray(initialProducts))throw new Error("Initial catalog must be an array.");
      const insert=this.db.prepare("INSERT INTO products(id,data,quantity) VALUES(?,?,?)");
      for(const product of initialProducts){
        if(!product||typeof product.id!=="string"||!Number.isSafeInteger(product.quantity)||product.quantity<0)throw new Error("Invalid product in initial catalog.");
        insert.run(product.id,JSON.stringify(product),product.quantity);
      }
      this.db.prepare("INSERT INTO store_meta(key,value) VALUES('initialized','1')").run();
    });
  }
  transaction(fn){
    this.db.exec("BEGIN IMMEDIATE");
    try{const result=fn();this.db.exec("COMMIT");return result;}
    catch(error){this.db.exec("ROLLBACK");throw error;}
  }
  reserved(id){
    return this.db.prepare(`SELECT COALESCE(SUM(i.quantity),0) AS count FROM order_items i
      JOIN orders o ON o.id=i.order_id WHERE i.product_id=? AND o.status IN ('creating','open')`).get(id).count;
  }
  listProducts(admin=false){
    return this.db.prepare("SELECT id,data,quantity,version FROM products ORDER BY rowid").all().map(row=>{
      const product=JSON.parse(row.data);
      product.quantity=admin?row.quantity:row.quantity-this.reserved(row.id);
      product.unit=product.unit||"piece";
      product.fulfillment=product.fulfillment||["Ready-to-Ship"];
      if(admin)product._version=row.version;
      product.images=Array.isArray(product.images)?product.images:product.photo?[product.photo]:[];
      return product;
    });
  }
  saveProduct(product,expectedVersion){
    return this.transaction(()=>{
      const current=this.db.prepare("SELECT id,version FROM products WHERE id=?").get(product.id);
      if(current&&current.version!==expectedVersion)throw new StoreError("This piece changed since you opened it. Reload and edit it again.","CONFLICT");
      if(product.quantity<this.reserved(product.id))throw new StoreError("Stock cannot be lower than the quantity reserved for checkout.","STOCK_RESERVED");
      if(current)this.db.prepare("UPDATE products SET data=?,quantity=?,version=version+1 WHERE id=?").run(JSON.stringify(product),product.quantity,product.id);
      else this.db.prepare("INSERT INTO products(id,data,quantity) VALUES(?,?,?)").run(product.id,JSON.stringify(product),product.quantity);
      return {...product,_version:current?current.version+1:1};
    });
  }
  deleteProduct(id){
    return this.transaction(()=>{
      if(this.reserved(id))throw new StoreError("This piece is reserved for an active checkout.","STOCK_RESERVED");
      return this.db.prepare("DELETE FROM products WHERE id=?").run(id).changes>0;
    });
  }
  reserve(id,items,createdAt,privateData=null){
    return this.transaction(()=>{
      if(!Array.isArray(items)||items.length<1||items.length>20)throw new StoreError("Your cart must contain between 1 and 20 different pieces.","INVALID_CART");
      const unique=new Set(),snapshots=[];
      for(const item of items){
        if(!item||typeof item.id!=="string"||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>20||unique.has(item.id))throw new StoreError("Your cart contains an invalid quantity or item.","INVALID_CART");
        unique.add(item.id);
        const row=this.db.prepare("SELECT data,quantity FROM products WHERE id=?").get(item.id);
        if(!row)throw new StoreError("A piece in your cart is no longer available in that quantity.","OUT_OF_STOCK");
        const product=JSON.parse(row.data),parcel=product.package;
        if(!(product.fulfillment||["Ready-to-Ship"]).includes("Ready-to-Ship"))throw new StoreError("Custom-made items are not available in ready-to-ship checkout.","CUSTOM_ORDER");
        if(row.quantity-this.reserved(item.id)<item.quantity)throw new StoreError("A piece in your cart is no longer available in that quantity.","OUT_OF_STOCK");
        if(!parcel||!["weight","length","width","height"].every(key=>typeof parcel[key]==="number"&&Number.isFinite(parcel[key])&&parcel[key]>0))throw new StoreError("Shipping information is missing for a piece in your cart. Please contact the shop.","MISSING_PACKAGE");
        if(typeof product.price!=="number"||!Number.isFinite(product.price)||product.price<=0||Math.abs(product.price*100-Math.round(product.price*100))>1e-7)throw new StoreError("A piece in your cart has an invalid price. Please contact the shop.","INVALID_PRICE");
        snapshots.push({product,quantity:item.quantity});
      }
      this.db.prepare("INSERT INTO orders(id,status,created_at,private_data) VALUES(?,'creating',?,?)").run(id,createdAt,privateData?JSON.stringify(privateData):null);
      const insert=this.db.prepare("INSERT INTO order_items(order_id,product_id,quantity,snapshot) VALUES(?,?,?,?)");
      for(const item of snapshots)insert.run(id,item.product.id,item.quantity,JSON.stringify(item.product));
      return snapshots;
    });
  }
  getOrder(id){
    const row=this.db.prepare("SELECT * FROM orders WHERE id=?").get(id);
    if(!row)return null;
    return {...row,private_data:row.private_data?JSON.parse(row.private_data):null,details:row.details?JSON.parse(row.details):null,items:this.db.prepare("SELECT product_id,quantity,snapshot FROM order_items WHERE order_id=?").all(id).map(item=>({product:JSON.parse(item.snapshot),quantity:item.quantity}))};
  }
  setQuote(id,quote){
    return this.transaction(()=>{
      const order=this.getOrder(id);
      if(!order||order.status!=="creating"||!order.private_data)throw new StoreError("Order is not ready for a shipping quote.","INVALID_ORDER");
      this.db.prepare("UPDATE orders SET private_data=? WHERE id=?").run(JSON.stringify({...order.private_data,quote}),id);
    });
  }
  cancelCreating(id){
    return this.db.prepare("UPDATE orders SET status='expired' WHERE id=? AND status='creating' AND session_id IS NULL").run(id).changes===1;
  }
  attachSession(id,sessionId){
    return this.transaction(()=>{
      const order=this.getOrder(id);
      if(!order)throw new StoreError("Order not found.","NOT_FOUND");
      if(order.session_id&&order.session_id!==sessionId)throw new StoreError("Order has a different checkout session.","SESSION_MISMATCH");
      if(order.status==="creating")this.db.prepare("UPDATE orders SET status='open',session_id=? WHERE id=?").run(sessionId,id);
      else if(!order.session_id)this.db.prepare("UPDATE orders SET session_id=? WHERE id=?").run(sessionId,id);
      return this.getOrder(id);
    });
  }
  settle(id,sessionId,details){
    return this.transaction(()=>{
      const order=this.getOrder(id);
      if(!order)throw new StoreError("Order not found.","NOT_FOUND");
      if(order.session_id&&order.session_id!==sessionId)throw new StoreError("Order has a different checkout session.","SESSION_MISMATCH");
      if(order.status==="paid")return false;
      if(order.status==="expired")throw new StoreError("An expired reservation cannot be finalized.","ORDER_EXPIRED");
      const update=this.db.prepare("UPDATE products SET quantity=quantity-?,version=version+1 WHERE id=? AND quantity>=?");
      for(const item of order.items){
        if(update.run(item.quantity,item.product.id,item.quantity).changes!==1)throw new StoreError("Reserved stock is unavailable.","OUT_OF_STOCK");
      }
      this.db.prepare("UPDATE orders SET status='paid',session_id=?,details=? WHERE id=?").run(sessionId,JSON.stringify(details),id);
      return true;
    });
  }
  expire(id,sessionId){
    return this.transaction(()=>{
      const order=this.getOrder(id);
      if(!order)throw new StoreError("Order not found.","NOT_FOUND");
      if(order.session_id&&order.session_id!==sessionId)throw new StoreError("Order has a different checkout session.","SESSION_MISMATCH");
      if(order.status==="paid"||order.status==="expired")return false;
      this.db.prepare("UPDATE orders SET status='expired',session_id=? WHERE id=?").run(sessionId,id);
      return true;
    });
  }
  markEmailSent(id,time){
    return this.db.prepare("UPDATE orders SET email_sent_at=? WHERE id=? AND status='paid' AND email_sent_at IS NULL").run(time,id).changes===1;
  }
  pendingEmails(){
    return this.db.prepare("SELECT id FROM orders WHERE status='paid' AND email_sent_at IS NULL").all().map(row=>this.getOrder(row.id));
  }
  pendingOrders(){
    return this.db.prepare("SELECT id FROM orders WHERE status IN ('creating','open')").all().map(row=>this.getOrder(row.id));
  }
  listAdminOrders(offset){
    const rows=this.db.prepare(`SELECT o.id,COALESCE(f.status,'new') AS fulfillment,
      s.tracking,s.carrier,e.status AS email_status
      FROM orders o LEFT JOIN order_fulfillment f ON f.order_id=o.id
      LEFT JOIN shipments s ON s.order_id=o.id
      LEFT JOIN shipment_emails e ON e.order_id=s.order_id AND e.version=s.version
      WHERE o.status='paid' ORDER BY o.created_at DESC,o.rowid DESC LIMIT 21 OFFSET ?`).all(offset);
    return {items:rows.slice(0,20).map(row=>{
      const order=this.getOrder(row.id);
      return {id:order.id,createdAt:order.created_at,fulfillment:row.tracking?"shipped":row.fulfillment,
        shipment:row.tracking?{tracking:row.tracking,carrier:row.carrier,emailStatus:row.email_status}:null,details:order.details,
        items:order.items.map(item=>({name:item.product.name,unit:item.product.unit||"piece",quantity:item.quantity,price:item.product.price}))};
    }),hasMore:rows.length>20};
  }
  setFulfillment(id,status){
    if(!["new","in_progress","fulfilled"].includes(status))return false;
    return this.transaction(()=>{
      if(!this.db.prepare("SELECT id FROM orders WHERE id=? AND status='paid'").get(id))return false;
      if(this.db.prepare("SELECT order_id FROM shipments WHERE order_id=?").get(id))throw new StoreError("A shipped order cannot be moved back. Correct tracking details instead.","ALREADY_SHIPPED");
      this.db.prepare("INSERT INTO order_fulfillment(order_id,status) VALUES(?,?) ON CONFLICT(order_id) DO UPDATE SET status=excluded.status").run(id,status);
      return true;
    });
  }
  markShipped(id,tracking,carrier){
    if(typeof tracking!=="string"||!tracking.trim()||tracking.trim().length>100||/[\x00-\x1f\x7f]/.test(tracking))throw new StoreError("Enter a tracking number of up to 100 characters on one line.","INVALID_TRACKING");
    if(typeof carrier!=="string"||carrier.trim().length>80||/[\x00-\x1f\x7f]/.test(carrier))throw new StoreError("Enter a carrier of up to 80 characters on one line.","INVALID_TRACKING");
    tracking=tracking.trim();carrier=carrier.trim();
    return this.transaction(()=>{
      const order=this.getOrder(id);
      if(!order||order.status!=="paid")return null;
      if(typeof order.details?.email!=="string"||!order.details.email.trim())throw new StoreError("This order has no customer email address.","MISSING_EMAIL");
      const current=this.db.prepare("SELECT version,tracking,carrier FROM shipments WHERE order_id=?").get(id);
      if(current&&current.tracking===tracking&&current.carrier===carrier)return {changed:false,version:current.version};
      const version=current?current.version+1:1;
      this.db.prepare("UPDATE shipment_emails SET status='superseded' WHERE order_id=? AND status='pending'").run(id);
      this.db.prepare("INSERT INTO shipments(order_id,version,tracking,carrier,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(order_id) DO UPDATE SET version=excluded.version,tracking=excluded.tracking,carrier=excluded.carrier,updated_at=excluded.updated_at").run(id,version,tracking,carrier,Date.now());
      this.db.prepare("INSERT INTO shipment_emails(order_id,version,tracking,carrier,status) VALUES(?,?,?,?,'pending')").run(id,version,tracking,carrier);
      return {changed:true,version};
    });
  }
  pendingShipmentOrders(){
    return this.db.prepare("SELECT DISTINCT order_id FROM shipment_emails WHERE status='pending'").all().map(row=>row.order_id);
  }
  nextShipmentEmail(id){
    return this.db.prepare("SELECT order_id,version,tracking,carrier,status FROM shipment_emails WHERE order_id=? AND status='pending' ORDER BY version LIMIT 1").get(id);
  }
  shipmentEmail(id,version){
    return this.db.prepare("SELECT order_id,version,tracking,carrier,status FROM shipment_emails WHERE order_id=? AND version=?").get(id,version);
  }
  markShipmentEmailSent(id,version,time){
    return this.db.prepare("UPDATE shipment_emails SET status='sent',sent_at=? WHERE order_id=? AND version=? AND status IN ('pending','superseded')").run(time,id,version).changes===1;
  }
  close(){this.db.close();}
}

module.exports={OrderStore,StoreError};
