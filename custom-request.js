"use strict";

const maxMediaBytes=15*1024*1024;
const maxBodyBytes=4*Math.ceil(maxMediaBytes/3)+65536;
const mediaTypes={
  "image/jpeg":{extension:"jpg",valid:data=>data.length>=4&&data[0]===0xff&&data[1]===0xd8&&data[2]===0xff},
  "image/png":{extension:"png",valid:data=>data.length>=8&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))},
  "image/webp":{extension:"webp",valid:data=>data.length>=12&&data.toString("ascii",0,4)==="RIFF"&&data.toString("ascii",8,12)==="WEBP"},
  "video/mp4":{extension:"mp4",valid:data=>data.length>=12&&data.toString("ascii",4,8)==="ftyp"},
  "video/quicktime":{extension:"mov",valid:data=>data.length>=12&&data.toString("ascii",4,8)==="ftyp"},
  "video/webm":{extension:"webm",valid:data=>data.length>=4&&data.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))}
};

function validateRequest(body){
  const field=(key,max,required=true)=>typeof body[key]==="string"&&body[key].trim().length<=max&&(!required||body[key].trim().length>0);
  if(!field("name",100)||!field("email",254)||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(body.email.trim()))return {error:"Provide your name and a valid email address."};
  if(!["Handmade Crochet","Sewn African Fabrics"].includes(body.category))return {error:"Choose crochet or a sewn African fabric piece."};
  if(!field("product",200,false)||!field("design",600,false)||!field("measurements",600)||(!body.product.trim()&&!body.design.trim()))return {error:"Provide the requested design and measurement details."};
  if(!Array.isArray(body.media)||body.media.length>4)return {error:"Choose up to 4 photos or videos."};
  const attachments=[];let total=0;
  for(const item of body.media){
    if(!item||typeof item.type!=="string"||typeof item.data!=="string")return {error:"Invalid photo or video."};
    const type=Object.hasOwn(mediaTypes,item.type)?mediaTypes[item.type]:null;
    if(!type||!item.data||item.data.length>4*Math.ceil(maxMediaBytes/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(item.data))return {error:"Use JPG, PNG, WebP, MP4, MOV or WebM files."};
    const data=Buffer.from(item.data,"base64");
    total+=data.length;
    if(total>maxMediaBytes)return {error:"Photos and videos must total 15 MB or less."};
    if(data.toString("base64")!==item.data||!type.valid(data))return {error:"A photo or video is invalid."};
    attachments.push({filename:`inspiration-${attachments.length+1}.${type.extension}`,content:data,contentType:item.type,contentDisposition:"attachment"});
  }
  const lines=[
    "New custom request",`Name: ${body.name.trim()}`,`Email: ${body.email.trim()}`,`Category: ${body.category}`,
    ...(body.product.trim()?[`Inspired by: ${body.product.trim()}`]:[]),
    ...(body.design.trim()?[`Design details: ${body.design.trim()}`]:[]),
    `Size, fit or measurements: ${body.measurements.trim()}`
  ];
  return {text:lines.join("\n\n"),email:body.email.trim(),attachments};
}

function createCustomRequestRuntime({origin,transport,from,to,store}){
  const attempts=new Map();
  const sending=new Set();
  // Each upload can be ~21 MB in memory; cap how many are processed at once so a flood
  // of large requests from many addresses cannot exhaust the server's memory.
  let uploadsInFlight=0;const maxUploadsInFlight=4;
  async function deliver(id){
    if(sending.has(id))return false;
    sending.add(id);
    try{
      const request=store.get(id);
      if(!request||request.emailSent)return Boolean(request);
      const attachments=request.attachments.map(file=>{
        const saved=store.attachment(id,file.position);
        if(!saved)throw new Error("Stored attachment is missing.");
        return {filename:saved.filename,content:Buffer.from(saved.content),contentType:saved.content_type,contentDisposition:"attachment"};
      });
      await transport.sendMail({from,to,replyTo:request.email,subject:"New custom request",text:request.text,attachments});
      store.markSent(id);
      return true;
    }catch(error){console.error("Custom request email failed:",error.code||"SMTP_ERROR");return false;}
    finally{sending.delete(id);}
  }
  let maintenanceRunning=false;
  async function maintenance(){
    if(maintenanceRunning)return;
    maintenanceRunning=true;
    try{for(const id of store.pending())await deliver(id);}
    finally{maintenanceRunning=false;}
  }
  const timer=setInterval(()=>{maintenance().catch(error=>console.error("Custom request maintenance failed:",error.message));},60000);
  timer.unref();
  function handle(req,res,pathname,send,readJson){
    if(pathname==="/api/custom-requests/status"&&req.method==="GET"){send(res,200,{enabled:true});return true;}
    if(pathname!=="/api/custom-requests"||req.method!=="POST")return false;
    if(req.headers.origin!==origin||req.headers["x-custom-request"]!=="1"){send(res,403,{error:`This form must be sent from ${origin}. Open the shop at that address and try again.`});return true;}
    const now=Date.now();
    for(const [key,entry] of attempts)if(entry.until<=now)attempts.delete(key);
    const key=req.clientIp||req.socket.remoteAddress,entry=attempts.get(key)||{count:0,until:now+600000};
    if(entry.count>=5){send(res,429,{error:"Too many requests. Please try again later."});return true;}
    if(uploadsInFlight>=maxUploadsInFlight||(!attempts.has(key)&&attempts.size>=50000)){req.resume();send(res,503,{error:"The shop is busy. Please try again in a minute."});return true;}
    entry.count++;attempts.set(key,entry);
    uploadsInFlight++;
    let released=false;const release=()=>{if(!released){released=true;uploadsInFlight--;}};
    res.once("close",release);res.once("finish",release);
    readJson(req,res,body=>{
      const request=validateRequest(body);
      if(request.error)return send(res,400,{error:request.error});
      let id;
      try{id=store.create(request);}
      catch(error){console.error("Could not save custom request:",error.code||error.message);return send(res,503,{error:"Your request could not be saved. Please try again or contact Esther."});}
      deliver(id).then(emailSent=>send(res,200,{saved:true,emailSent}))
        .catch(error=>{console.error("Custom request delivery failed:",error.message);send(res,200,{saved:true,emailSent:false});});
    },maxBodyBytes);
    return true;
  }
  return {handle,retryPending:maintenance,close:()=>clearInterval(timer)};
}

module.exports={createCustomRequestRuntime,validateRequest,maxBodyBytes};
