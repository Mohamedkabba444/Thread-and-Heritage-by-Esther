"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {Worker}=require("node:worker_threads");
const {OrderStore}=require("../order-store");

test("reservations protect stock and paid orders are applied once",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-orders-"));
  const file=path.join(dir,"orders.sqlite");
  const product={id:"piece",name:"Piece",price:25,quantity:2,package:{weight:1,length:3,width:2,height:1}};
  let first,second;
  try{
    first=new OrderStore(file,[product]);
    second=new OrderStore(file,[]);
    first.reserve("first",[{id:"piece",quantity:1}],Date.now());
    assert.equal(second.listProducts()[0].quantity,1);
    assert.equal(second.listProducts(true)[0].quantity,2);
    second.reserve("second",[{id:"piece",quantity:1}],Date.now());
    assert.throws(()=>first.reserve("third",[{id:"piece",quantity:1}],Date.now()),{code:"OUT_OF_STOCK"});
    assert.throws(()=>first.deleteProduct("piece"),{code:"STOCK_RESERVED"});
    assert.throws(()=>first.saveProduct({...product,quantity:1},1),{code:"STOCK_RESERVED"});
    first.attachSession("first","cs_first");
    assert.throws(()=>first.settle("first","cs_other",{}),{code:"SESSION_MISMATCH"});
    assert.equal(first.settle("first","cs_first",{email:"customer@example.test"}),true);
    assert.equal(second.settle("first","cs_first",{}),false);
    assert.equal(first.listProducts(true)[0].quantity,1);
    assert.throws(()=>first.saveProduct({...product,quantity:2},1),{code:"CONFLICT"});
    assert.equal(first.listProducts()[0].quantity,0);
    assert.equal(first.pendingEmails().length,1);
    assert.equal(first.listAdminOrders(0).items[0].fulfillment,"new");
    assert.equal(first.setFulfillment("first","fulfilled"),true);
    assert.equal(first.listAdminOrders(0).items[0].fulfillment,"fulfilled");
    assert.equal(first.setFulfillment("second","fulfilled"),false);
    assert.equal(first.setFulfillment("first","paid"),false);
    assert.equal(first.getOrder("first").status,"paid");
    assert.equal(first.markShipped("first","TRACK-1","UPS").version,1);
    assert.equal(first.markShipped("second","TRACK-2","UPS"),null);
    assert.throws(()=>first.setFulfillment("first","new"),{code:"ALREADY_SHIPPED"});
    assert.equal(first.markEmailSent("first",Date.now()),true);
    assert.equal(second.markEmailSent("first",Date.now()),false);
    assert.equal(first.expire("second","cs_second"),true);
    assert.equal(first.expire("second","cs_second"),false);
    assert.equal(first.listProducts()[0].quantity,1);
    assert.throws(()=>first.settle("second","cs_second",{}),{code:"ORDER_EXPIRED"});
    first.close();first=null;
    second.close();second=null;
    first=new OrderStore(file,[]);
    assert.equal(first.listProducts()[0].quantity,1);
    assert.equal(first.getOrder("first").status,"paid");
    assert.equal(first.listAdminOrders(0).items[0].shipment.tracking,"TRACK-1");
    assert.deepEqual(first.pendingShipmentOrders(),["first"]);
    assert.equal(first.pendingEmails().length,0);
  }finally{
    if(first)first.close();
    if(second)second.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("concurrent processes cannot reserve the same last item",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-orders-race-"));
  const file=path.join(dir,"orders.sqlite");
  const store=new OrderStore(file,[{id:"piece",price:10,quantity:1,package:{weight:1,length:1,width:1,height:1}}]);
  store.close();
  const signal=new SharedArrayBuffer(4),gate=new Int32Array(signal);
  const source=`
    const {parentPort,workerData}=require("node:worker_threads");
    const {OrderStore}=require(workerData.module);
    const store=new OrderStore(workerData.file,[]);
    parentPort.postMessage("ready");
    Atomics.wait(new Int32Array(workerData.signal),0,0);
    try { store.reserve(workerData.id,[{id:"piece",quantity:1}],Date.now());parentPort.postMessage("reserved"); }
    catch(error) { parentPort.postMessage(error.code||error.message); }
    finally { store.close(); }
  `;
  const workers=["first","second"].map(id=>new Worker(source,{eval:true,workerData:{module:path.join(__dirname,"..","order-store.js"),file,signal,id}}));
  try{
    const outcomes=workers.map(worker=>new Promise((resolve,reject)=>{
      worker.on("message",message=>{if(message!=="ready")resolve(message);});
      worker.once("error",reject);
    }));
    await Promise.all(workers.map(worker=>new Promise((resolve,reject)=>{
      worker.on("message",message=>{if(message==="ready")resolve();});
      worker.once("error",reject);
    })));
    Atomics.store(gate,0,1);Atomics.notify(gate,0,2);
    assert.deepEqual((await Promise.all(outcomes)).sort(),["OUT_OF_STOCK","reserved"].sort());
  }finally{
    await Promise.all(workers.map(worker=>worker.terminate()));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("invalid carts or missing package details do not reserve any stock",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"thread-orders-"));
  const piece={id:"piece",name:"Piece",price:25,quantity:1};
  const store=new OrderStore(path.join(dir,"orders.sqlite"),[piece]);
  try{
    assert.throws(()=>store.reserve("one",[{id:"piece",quantity:1}],Date.now()),{code:"MISSING_PACKAGE"});
    assert.equal(store.getOrder("one"),null);
    assert.equal(store.listProducts()[0].quantity,1);
    assert.throws(()=>store.reserve("two",[{id:"piece",quantity:0}],Date.now()),{code:"INVALID_CART"});
  }finally{
    store.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
