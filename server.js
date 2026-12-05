const http=require("http");
const fs=require("fs");
const path=require("path");
const crypto=require("crypto");
const zlib=require("zlib");
const {INITIAL_PRODUCTS}=require("./config");
const {createCheckoutRuntime}=require("./checkout-runtime");
const {OrderStore}=require("./order-store");
const nodemailer=require("nodemailer");
const {createCustomRequestRuntime}=require("./custom-request");
const {CustomRequestStore}=require("./custom-request-store");
const {AdminCredentials,passwordProblem,codeMatches}=require("./admin-auth");

const root=__dirname;
const port=Number(process.env.PORT||4173);
const host=process.env.HOST||"127.0.0.1";
const catalogFile=path.resolve(process.env.CATALOG_FILE||path.join(root,"catalog.json"));
const imageDirectory=path.resolve(process.env.PRODUCT_IMAGE_DIR||path.join(path.dirname(catalogFile),"product-images"));
const videoDirectory=path.resolve(process.env.PRODUCT_VIDEO_DIR||path.join(path.dirname(catalogFile),"product-videos"));
const credentialsFile=path.resolve(process.env.ADMIN_CREDENTIALS_FILE||path.join(path.dirname(catalogFile),"admin-credentials.json"));
const adminOrigin=process.env.ADMIN_ORIGIN||`http://localhost:${port}`;
const originUrl=new URL(adminOrigin);
if(originUrl.origin!==adminOrigin||!["http:","https:"].includes(originUrl.protocol)||
   (originUrl.protocol==="http:"&&!["localhost","127.0.0.1","[::1]"].includes(originUrl.hostname))){
  throw new Error("ADMIN_ORIGIN must be an HTTPS origin, or an HTTP localhost origin for development.");
}
const isHttps=originUrl.protocol==="https:";
const loopbackHosts=["127.0.0.1","::1","localhost"];
const adminEnabled=process.env.ADMIN_ENABLED!=="false";
if(process.env.ADMIN_PASSWORD)console.warn("ADMIN_PASSWORD is no longer used: the admin password is created at /admin and stored hashed. Remove ADMIN_PASSWORD from the environment.");
if(adminEnabled&&!loopbackHosts.includes(host))throw new Error("Admin requires Node to bind to a loopback host behind an HTTPS proxy (or set ADMIN_ENABLED=false).");
// Only trust X-Forwarded-For when a reverse proxy you control sets it; otherwise visitors could fake their address.
const trustProxy=process.env.TRUST_PROXY==="true";
const credentials=adminEnabled?new AdminCredentials(credentialsFile):null;
// First-time setup needs a one-time code from the server console, so a stranger who finds
// /admin on a fresh server cannot claim it before the owner does.
let setupCode=null;
if(adminEnabled&&!credentials.configured){
  const configured=process.env.ADMIN_SETUP_CODE||"";
  if(configured&&configured.length<12)throw new Error("ADMIN_SETUP_CODE must be at least 12 characters.");
  setupCode=configured||crypto.randomBytes(9).toString("base64url");
  if(!configured)console.log(`\nAdmin setup code: ${setupCode}\nOpen /admin and enter this code to create the admin password. It stops working once the password is created.\n`);
}
const sessions=new Map();
const loginAttempts=new Map();
const sessionLifetime=8*60*60*1000;
const sessionIdle=30*60*1000; /* signed out after 30 minutes without activity; admin.js keeps an actively used tab alive */
const attemptWindow=10*60*1000;
const sessionCookie=isHttps?"__Host-admin_session":"admin_session";
const categories=["Handmade Crochet","Sewn African Fabrics","Unsewn African Fabrics"];
const fulfillmentOptions=["Ready-to-Ship","Custom-Made"];
const units=["piece","yard","meter","bolt"];
const maxImageBytes=5*1024*1024;
const maxProductBytes=8*Math.ceil(maxImageBytes/3)*4+65536;
const maxVideoBytes=50*1024*1024;
const videoUpload={"video/mp4":".mp4","video/quicktime":".mov","video/webm":".webm"};
// Browsers play H.264 QuickTime files when they are labelled as MP4, so .mov is served as video/mp4.
const videoTypes={".mp4":"video/mp4",".mov":"video/mp4",".webm":"video/webm"};
const videoPath=/^\/product-videos\/[a-f0-9]{36}\.(?:mp4|mov|webm)$/;

function initializeCatalog(){
  const seed=INITIAL_PRODUCTS.map(product=>({...product,id:crypto.randomUUID(),category:product.cat==="African Wear"?categories[1]:categories[0]}));
  try{fs.writeFileSync(catalogFile,JSON.stringify(seed,null,2),{flag:"wx",mode:0o600});}
  catch(error){if(error.code!=="EEXIST")throw error;}
}
function readCatalog(){
  if(catalogStore)return catalogStore.listProducts(false);
  return readFileCatalog();
}
function readFileCatalog(){
  const data=JSON.parse(fs.readFileSync(catalogFile,"utf8"));
  if(!Array.isArray(data))throw new Error("Catalog must be an array.");
  return data.map(product=>({...product,unit:product.unit||"piece",fulfillment:product.fulfillment||["Ready-to-Ship"],images:Array.isArray(product.images)?product.images:product.photo?[product.photo]:[]}));
}
function writeCatalog(products){
  const temp=catalogFile+"."+crypto.randomBytes(12).toString("hex")+".tmp";
  try{
    fs.writeFileSync(temp,JSON.stringify(products,null,2),{flag:"wx",mode:0o600});
    fs.renameSync(temp,catalogFile);
  }finally{
    if(fs.existsSync(temp))fs.unlinkSync(temp);
  }
}
initializeCatalog();
if(process.env.CHECKOUT_ENABLED==="true"&&!["127.0.0.1","::1","localhost"].includes(host))throw new Error("Checkout requires Node to bind to a loopback host behind an HTTPS proxy.");
const checkoutRuntime=createCheckoutRuntime({catalogFile,initialProducts:readFileCatalog(),origin:adminOrigin});
const requestDatabase=path.resolve(process.env.CUSTOM_REQUEST_DB||catalogFile+".requests.sqlite");
let customRequestStore=fs.existsSync(requestDatabase)?new CustomRequestStore(requestDatabase):null;
let customRequestRuntime=null;
if(process.env.CUSTOM_REQUEST_TO){
  const required=["SMTP_HOST","SMTP_PORT","SMTP_SECURE","SMTP_USER","SMTP_PASSWORD","SMTP_FROM"];
  const missing=required.filter(key=>!process.env[key]);
  if(missing.length)throw new Error("Custom request configuration missing: "+missing.join(", "));
  const smtpPort=Number(process.env.SMTP_PORT);
  if(!Number.isInteger(smtpPort)||smtpPort<1||smtpPort>65535||!["true","false"].includes(process.env.SMTP_SECURE))throw new Error("Custom requests require a valid SMTP_PORT and SMTP_SECURE.");
  if(!["127.0.0.1","::1","localhost"].includes(host))throw new Error("Custom requests require Node to bind to a loopback host behind an HTTPS proxy.");
  const transport=nodemailer.createTransport({host:process.env.SMTP_HOST,port:smtpPort,secure:process.env.SMTP_SECURE==="true",requireTLS:process.env.SMTP_SECURE!=="true",auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000});
  if(!customRequestStore)customRequestStore=new CustomRequestStore(requestDatabase);
  customRequestRuntime=createCustomRequestRuntime({origin:adminOrigin,transport,from:process.env.SMTP_FROM,to:process.env.CUSTOM_REQUEST_TO,store:customRequestStore});
}
const databaseFile=path.resolve(process.env.ORDER_DB||catalogFile+".sqlite");
const catalogStore=checkoutRuntime?checkoutRuntime.store:fs.existsSync(databaseFile)?new OrderStore(databaseFile,readFileCatalog()):null;

/* Security headers sent with every response. The Content-Security-Policy only lets pages
   run scripts from this site (and Stripe's checkout on the storefront), which blocks most
   cross-site scripting even if a bug ever let untrusted HTML through. */
const baseHeaders={
  "X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin","X-Frame-Options":"DENY",
  "Permissions-Policy":"camera=(), microphone=(), geolocation=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy":"same-origin-allow-popups",
  ...(isHttps?{"Strict-Transport-Security":"max-age=31536000"}:{})
};
const cspCommon=["base-uri 'none'","object-src 'none'","frame-ancestors 'none'","form-action 'self'",...(isHttps?["upgrade-insecure-requests"]:[])];
const storeCsp=["default-src 'self'","script-src 'self' https://js.stripe.com https://*.js.stripe.com","style-src 'self' 'unsafe-inline' https://fonts.googleapis.com","font-src 'self' https://fonts.gstatic.com","img-src 'self' data: blob: https:","media-src 'self'","connect-src 'self' https://api.stripe.com https://*.stripe.com","frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com",...cspCommon].join("; ");
const adminCsp=["default-src 'self'","script-src 'self'","style-src 'self' https://fonts.googleapis.com","font-src 'self' https://fonts.gstatic.com","img-src 'self' data: blob: https:","media-src 'self' blob:","connect-src 'self'",...cspCommon].join("; ");
const lockedCsp="default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
function send(res,status,data,headers={}){
  res.writeHead(status,{...baseHeaders,"Content-Type":"application/json","Cache-Control":"no-store","Content-Security-Policy":lockedCsp,...headers});
  res.end(res.req?.method==="HEAD"?undefined:JSON.stringify(data));
}
function clientIp(req){
  if(trustProxy){
    const forwarded=String(req.headers["x-forwarded-for"]||"").split(",").map(value=>value.trim()).filter(Boolean);
    if(forwarded.length)return forwarded[forwarded.length-1].slice(0,64);
  }
  return req.socket.remoteAddress||"unknown";
}
function securityLog(req,event){console.log(`[security] ${new Date().toISOString()} ${event} from ${req.clientIp}`);}
function sameOrigin(req){return req.headers.origin===adminOrigin;}
/* During local development the same server answers at localhost, 127.0.0.1 and [::1]. Browsers treat
   those as different sites, so a page opened at http://127.0.0.1:4173 would fail every form check
   that expects http://localhost:4173. Requests from a loopback twin of a loopback ADMIN_ORIGIN are
   treated as that origin; HTTPS (production) origins must still match exactly. */
const loopbackTwins=originUrl.protocol==="http:"?new Set(["localhost","127.0.0.1","[::1]"].map(name=>`http://${name}${originUrl.port?":"+originUrl.port:""}`)):new Set();
function normalizeOrigin(req){if(req.headers.origin&&req.headers.origin!==adminOrigin&&loopbackTwins.has(req.headers.origin))req.headers.origin=adminOrigin;}
function readJson(req,res,done,maxBytes=16384){
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers["content-type"]||"")){
    req.resume(); return send(res,415,{error:"Content-Type must be application/json."});
  }
  const chunks=[];let bytes=0,tooLarge=false;
  req.on("data",chunk=>{bytes+=chunk.length;if(bytes>maxBytes)tooLarge=true;else chunks.push(chunk);});
  req.on("end",()=>{
    if(tooLarge)return send(res,413,{error:"Request is too large."});
    let data;
    try{data=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{return send(res,400,{error:"Invalid JSON."});}
    if(!data||typeof data!=="object"||Array.isArray(data))return send(res,400,{error:"JSON body must be an object."});
    Promise.resolve().then(()=>done(data)).catch(error=>{
      console.error("Request failed:",error.message);
      if(!res.headersSent)send(res,500,{error:"Something went wrong. Please try again."});
    });
  });
  req.on("error",()=>{if(!res.headersSent)send(res,400,{error:"Request failed."});});
}
function cookie(req){
  const prefix=sessionCookie+"=";
  const entry=(req.headers.cookie||"").split(";").map(value=>value.trim()).find(value=>value.startsWith(prefix));
  const token=entry?entry.slice(prefix.length):"";
  return /^[a-f0-9]{64}$/.test(token)?token:"";
}
function session(req){
  const token=cookie(req),entry=token&&sessions.get(token),now=Date.now();
  if(!entry)return null;
  if(entry.expires<=now||entry.lastSeen+sessionIdle<=now){sessions.delete(token);return null;}
  entry.lastSeen=now;
  return entry;
}
/* With no maxAge the cookie lasts only until the browser closes; the server still enforces the idle and absolute limits. */
function cookieHeader(token,maxAge){
  return `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/${maxAge===undefined?"":`; Max-Age=${maxAge}`}${isHttps?"; Secure":""}`;
}
function startSession(req){
  if(sessions.size>=1000)return null;
  sessions.delete(cookie(req));
  const token=crypto.randomBytes(32).toString("hex"),now=Date.now();
  sessions.set(token,{expires:now+sessionLifetime,lastSeen:now});
  return cookieHeader(token);
}
/* Shared limit for anything that checks the admin password or setup code: 10 tries per
   address per 10 minutes. Returns false (and responds) when the limit is reached. */
function allowAuthAttempt(req,res){
  const key=req.clientIp,entry=loginAttempts.get(key);
  if(entry&&entry.count>=10){securityLog(req,"admin sign-in blocked (too many attempts)");send(res,429,{error:"Too many attempts. Try again in 10 minutes."});return false;}
  if(!entry&&loginAttempts.size>=50000){send(res,503,{error:"The server is busy. Please try again later."});return false;}
  const current=entry||{count:0,until:Date.now()+attemptWindow};
  current.count++;loginAttempts.set(key,current);
  return true;
}
function authError(res,error){
  if(error.code==="BUSY")return send(res,503,{error:error.message});
  console.error("Admin password check failed:",error.message);
  return send(res,500,{error:"The password could not be checked. Please try again."});
}
function validPhoto(value){
  if(/^assets\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.(?:jpg|jpeg|png|webp)$/i.test(value))return true;
  if(/^\/product-images\/[a-f0-9]{36}\.(?:jpg|png|webp)$/.test(value)){
    return fs.existsSync(path.join(imageDirectory,path.basename(value)));
  }
  try{const url=new URL(value);return url.protocol==="https:"&&!url.username&&!url.password;}
  catch{return false;}
}
function parseUpload(value){
  const match=value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!match||match[2].length>Math.ceil(maxImageBytes/3)*4)return null;
  const data=Buffer.from(match[2],"base64");
  if(!data.length||data.length>maxImageBytes||data.toString("base64")!==match[2])return null;
  const mime=match[1];
  const jpeg=data.length>=4&&data[0]===0xff&&data[1]===0xd8&&data[2]===0xff;
  const png=data.length>=8&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp=data.length>=12&&data.toString("ascii",0,4)==="RIFF"&&data.toString("ascii",8,12)==="WEBP";
  if((mime==="image/jpeg"&&!jpeg)||(mime==="image/png"&&!png)||(mime==="image/webp"&&!webp))return null;
  return {data,extension:{"image/jpeg":".jpg","image/png":".png","image/webp":".webp"}[mime]};
}
function validateProduct(body){
  const fields={name:100,category:40,cat:60,alt:160,gender:100,fabricType:100,desc:500,materials:200,fibre:200,size:200,care:300,allergens:200};
  const result={};
  for(const [key,max] of Object.entries(fields)){
    const optional=["alt","gender","fabricType"].includes(key);
    const value=optional&&body[key]===undefined?"":body[key];
    if(typeof value!=="string"||value.trim().length>max||(!value.trim()&&!optional))return {error:`Provide a valid ${key} (maximum ${max} characters).`};
    result[key]=value.trim();
  }
  if(!categories.includes(result.category))return {error:"Choose a valid category."};
  const unit=body.unit===undefined?"piece":body.unit;
  if(!units.includes(unit)||(result.category==="Unsewn African Fabrics"?unit==="piece":unit!=="piece"))return {error:"Choose a valid selling unit for this category."};
  result.unit=unit;
  const fulfillment=body.fulfillment===undefined?["Ready-to-Ship"]:body.fulfillment;
  if(!Array.isArray(fulfillment)||!fulfillment.length||fulfillment.some(option=>!fulfillmentOptions.includes(option))||new Set(fulfillment).size!==fulfillment.length)return {error:"Choose Ready-to-Ship, Custom-Made, or both fulfillment options."};
  result.fulfillment=fulfillment;
  const images=body.images===undefined?[body.photo]:body.images;
  if(!Array.isArray(images)||images.length<1||images.length>8)return {error:"Choose between 1 and 8 photos."};
  const uploads=[];
  for(const image of images){
    if(typeof image!=="string")return {error:"Invalid photo."};
    if(image.startsWith("data:")){
      const upload=parseUpload(image);
      if(!upload)return {error:"Photos must be valid JPG, PNG or WebP files no larger than 5 MB."};
      uploads.push(upload);
    }else{
      if(image.length>500||!validPhoto(image))return {error:"Invalid photo path or HTTPS URL."};
      uploads.push(image);
    }
  }
  if(body.video!==undefined){
    if(body.video===null)result.video=null;
    else if(typeof body.video!=="string"||!videoPath.test(body.video)||!fs.existsSync(path.join(videoDirectory,path.basename(body.video))))return {error:"The product video could not be found. Upload it again."};
    else result.video=body.video;
  }
  if(typeof body.price!=="number"||!Number.isFinite(body.price)||body.price<0||body.price>1000000||Math.abs(body.price*100-Math.round(body.price*100))>1e-7)return {error:"Price must be a non-negative amount with at most two decimal places."};
  if(!Number.isSafeInteger(body.quantity)||body.quantity<0||body.quantity>1000000)return {error:"Stock must be a whole number between 0 and 1,000,000."};
  result.price=body.price;result.quantity=body.quantity;
  if(body.package!==undefined){
    if(body.package===null)result.package=null;
    else{
      if(typeof body.package!=="object"||Array.isArray(body.package))return {error:"Provide all four shipping package measurements."};
      const limits={weight:150,length:108,width:108,height:108};
      const parcel={};
      for(const [key,max] of Object.entries(limits)){
        const value=body.package[key];
        if(typeof value!=="number"||!Number.isFinite(value)||value<0.01||value>max||Math.abs(value*100-Math.round(value*100))>1e-7)return {error:`Provide a valid package ${key} (up to ${max}, with at most two decimal places).`};
        parcel[key]=value;
      }
      result.package=parcel;
    }
  }
  return {product:result,uploads};
}
function saveProductImages(uploads,created){
  return uploads.map(upload=>{
    if(typeof upload==="string")return upload;
    fs.mkdirSync(imageDirectory,{recursive:true});
    const filename=crypto.randomBytes(18).toString("hex")+upload.extension;
    const destination=path.join(imageDirectory,filename);
    const fd=fs.openSync(destination,"wx",0o600);
    created.push(destination);
    try{fs.writeFileSync(fd,upload.data);}finally{fs.closeSync(fd);}
    return "/product-images/"+filename;
  });
}
/* Product videos are streamed straight to disk (never held in memory or sent as JSON) and checked
   by their file signature, not just the declared type. */
function receiveVideo(req,res){
  const extension=videoUpload[(req.headers["content-type"]||"").split(";")[0].trim().toLowerCase()];
  const declared=Number(req.headers["content-length"]);
  if(!extension){req.resume();return send(res,415,{error:"Videos must be MP4, MOV or WebM files."});}
  if(!Number.isSafeInteger(declared)||declared<16){req.resume();return send(res,411,{error:"The video upload was incomplete."});}
  if(declared>maxVideoBytes){req.resume();return send(res,413,{error:"Videos can be at most 50 MB. Trim it or record a shorter clip."});}
  fs.mkdirSync(videoDirectory,{recursive:true});
  const filename=crypto.randomBytes(18).toString("hex")+extension,destination=path.join(videoDirectory,filename);
  const out=fs.createWriteStream(destination,{flags:"wx",mode:0o600});
  let bytes=0,head=Buffer.alloc(0),failed=false;
  const fail=(status,message)=>{
    if(failed)return;failed=true;req.unpipe(out);req.resume();
    // Close the file before deleting it (Windows cannot delete an open file), then reply.
    out.once("close",()=>fs.unlink(destination,()=>{if(!res.headersSent)send(res,status,{error:message});}));
    out.destroy();
  };
  req.on("data",chunk=>{
    bytes+=chunk.length;
    if(bytes>maxVideoBytes||bytes>declared)return fail(413,"Videos can be at most 50 MB.");
    if(head.length<12){
      head=Buffer.concat([head,chunk]).subarray(0,12);
      if(head.length>=12){
        const mp4=head.toString("ascii",4,8)==="ftyp",webm=head.readUInt32BE(0)===0x1a45dfa3;
        if(extension===".webm"?!webm:!mp4)fail(415,"That file is not a valid MP4, MOV or WebM video.");
      }
    }
  });
  req.on("aborted",()=>fail(400,"The upload was interrupted."));
  out.on("error",error=>{console.error("Could not save video:",error.message);fail(500,"Could not save the video.");});
  out.on("finish",()=>{
    if(failed)return;
    if(bytes!==declared||head.length<12){fs.unlink(destination,()=>{});return send(res,400,{error:"The video upload was incomplete."});}
    send(res,201,{url:"/product-videos/"+filename});
  });
  req.pipe(out);
}
/* Streams a video with HTTP range support, which browsers need to seek and which iOS needs to play at all. */
function serveVideo(req,res,file,type){
  fs.stat(file,(error,stat)=>{
    if(error||!stat.isFile())return send(res,404,{error:"File unavailable."});
    const headers={...baseHeaders,"Content-Type":type,"Content-Security-Policy":lockedCsp,"Accept-Ranges":"bytes",
      // Video file names are random and never reused, so they can be cached for a year.
      "Cache-Control":"public, max-age=31536000, immutable"};
    let start=0,end=stat.size-1,status=200;
    const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||"");
    if(req.headers.range){
      if(!range||(range[1]===""&&range[2]===""))return res.writeHead(416,{...headers,"Content-Range":`bytes */${stat.size}`}).end();
      if(range[1]===""){start=Math.max(0,stat.size-Number(range[2]));}
      else{start=Number(range[1]);if(range[2]!=="")end=Math.min(end,Number(range[2]));}
      if(start>end||start>=stat.size)return res.writeHead(416,{...headers,"Content-Range":`bytes */${stat.size}`}).end();
      status=206;headers["Content-Range"]=`bytes ${start}-${end}/${stat.size}`;
    }
    headers["Content-Length"]=end-start+1;
    res.writeHead(status,headers);
    if(req.method==="HEAD")return res.end();
    const stream=fs.createReadStream(file,{start,end});
    stream.on("error",()=>res.destroy());
    res.on("close",()=>stream.destroy());
    stream.pipe(res);
  });
}
/* Remove videos no product uses (replaced, deleted, or uploaded but never saved) once they are a day old. */
function pruneVideos(){
  let files;
  try{files=fs.readdirSync(videoDirectory);}catch{return;}
  let used;
  try{used=new Set(readCatalog().map(product=>product.video).filter(Boolean).map(url=>path.basename(url)));}
  catch(error){console.error("Could not check product videos:",error.message);return;}
  const cutoff=Date.now()-24*60*60*1000;
  for(const name of files){
    if(!/^[a-f0-9]{36}\.(?:mp4|mov|webm)$/.test(name)||used.has(name))continue;
    const file=path.join(videoDirectory,name);
    try{if(fs.statSync(file).mtimeMs<cutoff)fs.unlinkSync(file);}catch(error){console.error("Could not remove unused video:",error.message);}
  }
}
setTimeout(pruneVideos,5000).unref();
setInterval(pruneVideos,6*60*60*1000).unref();
function cleanupAuth(){
  const now=Date.now();
  for(const [token,entry] of sessions)if(entry.expires<=now||entry.lastSeen+sessionIdle<=now)sessions.delete(token);
  for(const [key,entry] of loginAttempts)if(entry.until<=now)loginAttempts.delete(key);
}
setInterval(cleanupAuth,60000).unref();
/* revalidate: public files are cached by the browser but checked with an ETag on each use,
   so edits show up immediately while unchanged files cost only a 304. */
/* Text files (HTML, CSS, JS, SVG, JSON) are sent Brotli- or gzip-compressed, roughly a quarter of
   their size. Only public, unchanging content is compressed, never responses that mix secrets with
   visitor input. Files are kept in memory until they change on disk, so the hash and compression
   are not redone on every request. */
const compressible=/^(?:text\/|application\/json|image\/svg\+xml)/;
function pickEncoding(req){
  const accepted=String(req.headers["accept-encoding"]||"");
  return /\bbr\b/.test(accepted)?"br":/\bgzip\b/.test(accepted)?"gzip":null;
}
function encodeBody(entry,encoding){
  if(!encoding||entry.data.length<1024)return null;
  if(!entry[encoding])entry[encoding]=encoding==="br"
    ?zlib.brotliCompressSync(entry.data,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:9,[zlib.constants.BROTLI_PARAM_SIZE_HINT]:entry.data.length}})
    :zlib.gzipSync(entry.data,{level:9});
  return entry[encoding];
}
function sendCompressed(req,res,status,data,headers){
  const entry={data:Buffer.isBuffer(data)?data:Buffer.from(data,"utf8")},encoding=pickEncoding(req),body=encodeBody(entry,encoding)||entry.data;
  if(body!==entry.data){headers["Content-Encoding"]=encoding;}
  headers.Vary="Accept-Encoding";headers["Content-Length"]=body.length;
  res.writeHead(status,headers);
  res.end(req.method==="HEAD"?undefined:body);
}
const fileCache=new Map();
function serveFile(req,res,file,{type,revalidate=false,transform=null,csp=lockedCsp}){
  fs.stat(file,(statError,stat)=>{
    if(statError){if(statError.code!=="ENOENT")console.error("Could not read file:",statError.message);return send(res,statError.code==="ENOENT"?404:500,{error:"File unavailable."});}
    const cached=fileCache.get(file);
    const respond=entry=>{
      const headers={...baseHeaders,"Content-Type":type,"Content-Security-Policy":csp,"Cache-Control":"no-store"};
      if(revalidate){
        headers["Cache-Control"]="public, max-age=0, must-revalidate";
        headers.ETag=entry.etag;
        const matches=(req.headers["if-none-match"]||"").split(",").some(value=>value.trim()==="*"||value.trim().replace(/^W\//,"")===entry.etag);
        if(matches){if(compressible.test(type))headers.Vary="Accept-Encoding";res.writeHead(304,headers);return res.end();}
      }
      if(!compressible.test(type)){headers["Content-Length"]=entry.data.length;res.writeHead(200,headers);return res.end(req.method==="HEAD"?undefined:entry.data);}
      const encoding=pickEncoding(req),body=encodeBody(entry,encoding)||entry.data;
      if(body!==entry.data)headers["Content-Encoding"]=encoding;
      headers.Vary="Accept-Encoding";headers["Content-Length"]=body.length;
      res.writeHead(200,headers);
      res.end(req.method==="HEAD"?undefined:body);
    };
    if(cached&&cached.mtimeMs===stat.mtimeMs&&cached.size===stat.size&&cached.transform===transform)return respond(cached);
    fs.readFile(file,(error,data)=>{
      if(error){if(error.code!=="ENOENT")console.error("Could not read file:",error.message);return send(res,error.code==="ENOENT"?404:500,{error:"File unavailable."});}
      if(transform)data=Buffer.from(transform(data.toString("utf8")),"utf8");
      const entry={data,etag:`"${crypto.createHash("sha256").update(data).digest("hex")}"`,mtimeMs:stat.mtimeMs,size:stat.size,transform};
      // Product photos are many and large; keep only the site's own small files in memory.
      if(data.length<=512*1024)fileCache.set(file,entry);
      respond(entry);
    });
  });
}
// Link previews and search engines need absolute URLs, so index.html uses {{ORIGIN}}.
const withOrigin=html=>html.replaceAll("{{ORIGIN}}",originUrl.origin);
const html="text/html; charset=utf-8",css="text/css; charset=utf-8",js="text/javascript; charset=utf-8",svg="image/svg+xml";
const staticFiles={
  "/":{file:"index.html",type:html,revalidate:true,transform:withOrigin,csp:storeCsp},
  "/index.html":{file:"index.html",type:html,revalidate:true,transform:withOrigin,csp:storeCsp},
  "/confirmation":{file:"confirmation.html",type:html,csp:storeCsp},
  "/tokens.css":{file:"tokens.css",type:css,revalidate:true},
  "/styles.css":{file:"styles.css",type:css,revalidate:true},
  "/config.js":{file:"config.js",type:js,revalidate:true},
  "/main.js":{file:"main.js",type:js,revalidate:true},
  "/cart.js":{file:"cart.js",type:js,revalidate:true},
  "/confirmation.js":{file:"confirmation.js",type:js,revalidate:true},
  "/favicon.svg":{file:"favicon.svg",type:svg,revalidate:true},
  "/logo.svg":{file:"logo.svg",type:svg,revalidate:true},
  "/admin.js":{file:"admin.js",type:js},
  "/admin.css":{file:"admin.css",type:css}
};
const imageTypes={".webp":"image/webp",".jpg":"image/jpeg",".jpeg":"image/jpeg",".png":"image/png"};
const adminPage=name=>({file:name,type:html,csp:adminCsp});

const server=http.createServer((req,res)=>{
  let pathname;
  try{pathname=new URL(req.url,"http://localhost").pathname;}catch{return send(res,400,{error:"Invalid URL."});}
  req.clientIp=clientIp(req);
  normalizeOrigin(req);
  if(customRequestRuntime&&customRequestRuntime.handle(req,res,pathname,send,readJson))return;
  if(pathname==="/api/custom-requests/status"&&req.method==="GET")return send(res,200,{enabled:false});
  if(pathname==="/api/custom-requests"&&req.method==="POST")return send(res,503,{error:"Custom requests are not configured."});
  if(checkoutRuntime&&checkoutRuntime.handle(req,res,pathname,send,readJson))return;
  if(pathname==="/api/checkout/status"&&req.method==="GET")return send(res,200,{enabled:false});
  if(!checkoutRuntime&&(pathname==="/api/checkout"||pathname==="/api/checkout/order"||pathname==="/api/checkout/cancel"||pathname==="/api/stripe/webhook"))return send(res,503,{error:"Checkout is not configured."});
  if(pathname==="/api/catalog-capabilities"&&req.method==="GET")return send(res,200,{shippingPackage:true,fabricType:true});
  if(pathname==="/api/products"&&req.method==="GET"){
    let catalog;
    try{catalog=JSON.stringify(readCatalog());}catch(error){console.error("Could not read catalog:",error.message);return send(res,500,{error:"Catalog is temporarily unavailable."});}
    // The public catalog holds no secrets or visitor input, so it is safe to compress.
    return sendCompressed(req,res,200,catalog,{...baseHeaders,"Content-Type":"application/json","Cache-Control":"no-store","Content-Security-Policy":lockedCsp});
  }
  if(pathname==="/admin"&&(req.method==="GET"||req.method==="HEAD")){
    if(!adminEnabled)return send(res,503,{error:"Admin is not configured."});
    if(!isHttps&&!["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress))return send(res,403,{error:"Admin requires HTTPS."});
    const page=!credentials.configured?"setup.html":session(req)?"admin.html":"login.html";
    return serveFile(req,res,path.join(root,page),adminPage(page));
  }
  if(pathname.startsWith("/api/admin/")){
    if(!adminEnabled)return send(res,503,{error:"Admin is not configured."});
    if(!isHttps&&!["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress))return send(res,403,{error:"Admin requires HTTPS."});
    if(!sameOrigin(req))return send(res,403,{error:`This page must be opened at ${adminOrigin}/admin. Open that address and try again.`});
    if(pathname==="/api/admin/setup"&&req.method==="POST"){
      if(credentials.configured)return send(res,409,{error:"An admin password already exists. Sign in instead."});
      if(!allowAuthAttempt(req,res))return;
      return readJson(req,res,async body=>{
        if(!codeMatches(body.setupCode,setupCode)){securityLog(req,"admin setup failed (wrong setup code)");return send(res,401,{error:"That setup code is not correct. Check the server console."});}
        const problem=passwordProblem(body.password);
        if(problem)return send(res,400,{error:problem});
        try{await credentials.create(body.password);}
        catch(error){if(error.code==="EXISTS")return send(res,409,{error:error.message});return authError(res,error);}
        setupCode=null;loginAttempts.delete(req.clientIp);
        securityLog(req,"admin password created");
        const cookieValue=startSession(req);
        return send(res,201,{ok:true},cookieValue?{"Set-Cookie":cookieValue}:{});
      });
    }
    if(pathname==="/api/admin/login"&&req.method==="POST"){
      if(!credentials.configured)return send(res,409,{error:"Create the admin password first.",setupRequired:true});
      if(!allowAuthAttempt(req,res))return;
      return readJson(req,res,async body=>{
        let valid;
        try{valid=await credentials.verify(body.password);}catch(error){return authError(res,error);}
        if(!valid){securityLog(req,"admin sign-in failed");return send(res,401,{error:"Incorrect password."});}
        loginAttempts.delete(req.clientIp);
        const cookieValue=startSession(req);
        if(!cookieValue)return send(res,503,{error:"Too many active sessions."});
        securityLog(req,"admin signed in");
        return send(res,200,{ok:true},{"Set-Cookie":cookieValue});
      });
    }
    if(!session(req))return send(res,401,{error:"Session expired. Reload the page and sign in again."});
    if(req.headers["x-admin-request"]!=="1")return send(res,403,{error:"Invalid admin request."});
    if(pathname==="/api/admin/logout"&&req.method==="POST"){
      sessions.delete(cookie(req));return send(res,200,{ok:true},{"Set-Cookie":cookieHeader("",0)});
    }
    if(pathname==="/api/admin/account"&&req.method==="POST"){
      return send(res,200,{passwordChangedAt:credentials.changedAt,activeSessions:sessions.size});
    }
    if(pathname==="/api/admin/password"&&req.method==="POST"){
      if(!allowAuthAttempt(req,res))return;
      return readJson(req,res,async body=>{
        let valid;
        try{valid=await credentials.verify(body.currentPassword);}catch(error){return authError(res,error);}
        if(!valid){securityLog(req,"admin password change failed (wrong current password)");return send(res,401,{error:"Your current password is incorrect."});}
        const problem=passwordProblem(body.newPassword);
        if(problem)return send(res,400,{error:problem});
        if(body.newPassword===body.currentPassword)return send(res,400,{error:"Choose a password different from your current one."});
        try{await credentials.replace(body.newPassword);}catch(error){return authError(res,error);}
        loginAttempts.delete(req.clientIp);
        // Every other signed-in browser is signed out; this one gets a fresh session.
        sessions.clear();
        securityLog(req,"admin password changed; all other sessions signed out");
        return send(res,200,{ok:true,passwordChangedAt:credentials.changedAt},{"Set-Cookie":startSession(req)});
      });
    }
    if(pathname==="/api/admin/catalog"&&req.method==="POST"){
      try{return send(res,200,catalogStore?catalogStore.listProducts(true):readFileCatalog());}
      catch(error){console.error("Could not read catalog:",error.message);return send(res,500,{error:"Catalog is temporarily unavailable."});}
    }
    if((pathname==="/api/admin/orders"||pathname==="/api/admin/custom-requests")&&req.method==="POST"){
      const store=pathname.endsWith("/orders")?catalogStore:customRequestStore;
      return readJson(req,res,body=>{
        if(!Number.isSafeInteger(body.offset)||body.offset<0||body.offset>1000000)return send(res,400,{error:"Invalid page."});
        if(!store)return send(res,200,{available:false,items:[],hasMore:false});
        try{return send(res,200,{available:true,...(pathname.endsWith("/orders")?{...store.listAdminOrders(body.offset),emailServiceAvailable:Boolean(checkoutRuntime)}:store.list(body.offset))});}
        catch(error){console.error("Could not read admin records:",error.message);return send(res,500,{error:"Records are temporarily unavailable."});}
      });
    }
    const recordMatch=pathname.match(/^\/api\/admin\/(orders|custom-requests)\/([a-f0-9]{32})\/status$/);
    if(recordMatch&&req.method==="POST"){
      const isOrder=recordMatch[1]==="orders",store=isOrder?catalogStore:customRequestStore;
      return readJson(req,res,body=>{
        if(!(isOrder?["new","in_progress","fulfilled"]:["new","in_progress","completed"]).includes(body.status))return send(res,400,{error:"Choose a valid status."});
        if(!store)return send(res,404,{error:"Record not found."});
        try{
          const updated=isOrder?store.setFulfillment(recordMatch[2],body.status):store.setStatus(recordMatch[2],body.status);
          return updated?send(res,200,{ok:true}):send(res,404,{error:"Record not found."});
        }catch(error){
          if(error.code==="ALREADY_SHIPPED")return send(res,409,{error:error.message});
          console.error("Could not update admin record:",error.message);return send(res,500,{error:"Could not update the status."});
        }
      });
    }
    const shipmentMatch=pathname.match(/^\/api\/admin\/orders\/([a-f0-9]{32})\/ship$/);
    if(shipmentMatch&&req.method==="POST"){
      return readJson(req,res,body=>{
        if(!catalogStore)return send(res,404,{error:"Order not found."});
        try{
          const result=catalogStore.markShipped(shipmentMatch[1],body.tracking,body.carrier===undefined?"":body.carrier);
          if(!result)return send(res,404,{error:"Paid order not found."});
          if(checkoutRuntime)checkoutRuntime.sendShipmentEmails(shipmentMatch[1]).catch(error=>console.error("Shipping email processing failed:",error.message));
          return send(res,200,{changed:result.changed,emailServiceAvailable:Boolean(checkoutRuntime)});
        }catch(error){
          if(["INVALID_TRACKING","MISSING_EMAIL"].includes(error.code))return send(res,400,{error:error.message});
          console.error("Could not save shipment:",error.message);return send(res,500,{error:"Could not save shipment."});
        }
      });
    }
    const attachmentMatch=pathname.match(/^\/api\/admin\/custom-requests\/([a-f0-9]{32})\/attachments\/([0-3])$/);
    if(attachmentMatch&&req.method==="POST"){
      req.resume();
      try{
        const file=customRequestStore&&customRequestStore.attachment(attachmentMatch[1],Number(attachmentMatch[2]));
        if(!file)return send(res,404,{error:"Attachment not found."});
        const filename=String(file.filename).replace(/[^A-Za-z0-9._-]/g,"_");
        res.writeHead(200,{...baseHeaders,"Content-Type":"application/octet-stream","Content-Disposition":`attachment; filename="${filename}"`,"Cache-Control":"no-store","Content-Security-Policy":lockedCsp});
        return res.end(file.content);
      }catch(error){console.error("Could not read attachment:",error.message);return send(res,500,{error:"Attachment is unavailable."});}
    }
    if(pathname==="/api/admin/videos"&&req.method==="POST")return receiveVideo(req,res);
    const match=pathname.match(/^\/api\/admin\/products(?:\/([0-9a-f-]{36}))?$/i);
    if(!match)return send(res,404,{error:"Not found."});
    if((req.method==="POST"&&!match[1])||(req.method==="PUT"&&match[1])){
      return readJson(req,res,body=>{
        const checked=validateProduct(body);
        if(checked.error)return send(res,400,{error:checked.error});
        const created=[];
        try{
          const products=catalogStore?catalogStore.listProducts(true):readFileCatalog();
          if(req.method==="POST"){
            const images=saveProductImages(checked.uploads,created);
            const product={...checked.product,images,photo:images[0],id:crypto.randomUUID()};
            if(catalogStore)return send(res,201,catalogStore.saveProduct(product));
            products.push(product);writeCatalog(products);return send(res,201,product);
          }
          const index=products.findIndex(product=>product.id===match[1]);
          if(index<0)return send(res,404,{error:"Product not found."});
          const images=saveProductImages(checked.uploads,created);
          const previousPackage=products[index].package,previousVideo=products[index].video;
          if(body.fabricType===undefined&&products[index].fabricType!==undefined)checked.product.fabricType=products[index].fabricType;
          products[index]={...checked.product,images,photo:images[0],id:match[1]};
          if(body.package===undefined&&previousPackage!==undefined)products[index].package=previousPackage;
          if(body.video===undefined&&previousVideo!==undefined)products[index].video=previousVideo;
          if(catalogStore)return send(res,200,catalogStore.saveProduct(products[index],body._version));
          writeCatalog(products);return send(res,200,products[index]);
        }catch(error){
          for(const file of created){try{fs.unlinkSync(file);}catch(cleanupError){console.error("Could not remove incomplete upload:",cleanupError.message);}}
          if(["STOCK_RESERVED","CONFLICT"].includes(error.code))return send(res,409,{error:error.message});
          console.error("Could not save catalog:",error.message);return send(res,500,{error:"Could not save the catalog or photos."});
        }
      },maxProductBytes);
    }
    if(req.method==="DELETE"&&match[1]){
      try{
        if(catalogStore){
          if(!catalogStore.deleteProduct(match[1]))return send(res,404,{error:"Product not found."});
          return send(res,200,{ok:true});
        }
        const products=readCatalog(),index=products.findIndex(product=>product.id===match[1]);
        if(index<0)return send(res,404,{error:"Product not found."});
        products.splice(index,1);writeCatalog(products);return send(res,200,{ok:true});
      }catch(error){if(error.code==="STOCK_RESERVED")return send(res,409,{error:error.message});console.error("Could not save catalog:",error.message);return send(res,500,{error:"Could not save the catalog."});}
    }
    return send(res,405,{error:"Method not allowed."});
  }
  if(req.method!=="GET"&&req.method!=="HEAD")return send(res,405,{error:"Method not allowed."});
  const file=staticFiles[pathname];
  if(file)return serveFile(req,res,path.join(root,file.file),file);
  const image=pathname.match(/^\/assets\/([a-zA-Z0-9][a-zA-Z0-9._-]*\.(webp|jpe?g|png))$/i);
  if(image)return serveFile(req,res,path.join(root,"assets",image[1]),{type:imageTypes[path.extname(image[1]).toLowerCase()],revalidate:true});
  const uploaded=pathname.match(/^\/product-images\/([a-f0-9]{36}\.(?:jpg|png|webp))$/);
  if(uploaded)return serveFile(req,res,path.join(imageDirectory,uploaded[1]),{type:imageTypes[path.extname(uploaded[1])],revalidate:true});
  const video=pathname.match(/^\/product-videos\/([a-f0-9]{36}\.(?:mp4|mov|webm))$/);
  if(video)return serveVideo(req,res,path.join(videoDirectory,video[1]),videoTypes[path.extname(video[1])]);
  return send(res,404,{error:"Not found."});
});
// Drop connections that send headers or bodies too slowly (slowloris-style attacks).
server.headersTimeout=20000;
server.requestTimeout=600000; /* long enough for a 50 MB product video on a slow home connection */
server.maxHeadersCount=100;
server.listen(port,host,()=>console.log("Thread & Heritage by Esther listening on "+host+":"+server.address().port+"\nOpen the shop at "+adminOrigin+" (admin: "+adminOrigin+"/admin)"));
