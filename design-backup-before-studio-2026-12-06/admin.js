(function(){
"use strict";
/* Admin client. All text from the server is inserted with textContent (never innerHTML),
   so names, addresses and messages typed by customers cannot inject markup. */
const $=selector=>document.querySelector(selector);
const jsonHeaders={"Content-Type":"application/json","X-Admin-Request":"1"};
async function request(url,options={}){
  const response=await fetch(url,{credentials:"same-origin",...options});
  let data;
  try{data=await response.json();}catch{throw new Error("The server returned an invalid response.");}
  if(!response.ok){
    const error=new Error(data.error||"The request failed.");error.status=response.status;
    if(response.status===401&&document.body.classList.contains("admin")&&!url.endsWith("/password")){
      toast("Your session has ended. Please sign in again.",true);setTimeout(()=>location.replace("/admin"),1500);
    }
    throw error;
  }
  return data;
}
function el(tag,{className,text,attrs}={},...children){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined)node.textContent=text;
  if(attrs)for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  node.append(...children.filter(Boolean));
  return node;
}
function button(text,handler,className="btn btn--secondary btn--sm"){
  const element=el("button",{className,text,attrs:{type:"button"}});element.onclick=handler;return element;
}
let toastTimer;
function toast(message,isError=false){
  const box=$("#toast");if(!box)return;
  box.textContent=message;box.className="toast"+(isError?" toast--error":"");box.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{box.hidden=true;},isError?6000:3500);
}

/* ---------- Password fields (shared by setup, sign-in and change password) ---------- */
document.querySelectorAll("[data-toggle-password]").forEach(toggle=>{
  const input=document.getElementById(toggle.dataset.togglePassword);
  toggle.setAttribute("aria-label","Show password");
  toggle.onclick=()=>{
    const show=input.type==="password";input.type=show?"text":"password";
    toggle.textContent=show?"Hide":"Show";toggle.setAttribute("aria-pressed",String(show));
    toggle.setAttribute("aria-label",(show?"Hide":"Show")+" password");input.focus();
  };
});
// Guidance only; the server enforces the real rules.
function passwordStrength(password){
  const length=[...password].length;
  if(!length)return {score:0,label:""};
  if(length<12)return {score:1,label:`Too short: add ${12-length} more character${12-length===1?"":"s"}.`};
  if(new Set(password.toLowerCase()).size<5)return {score:1,label:"Too repetitive."};
  const variety=[/[a-z]/,/[A-Z]/,/\d/,/[^A-Za-z0-9]/].filter(pattern=>pattern.test(password)).length;
  const words=password.trim().split(/[\s\-_.]+/).length;
  if(length>=20||(length>=16&&(variety>=3||words>=4)))return {score:4,label:"Very strong."};
  if(length>=14||variety>=3||words>=3)return {score:3,label:"Strong."};
  return {score:2,label:"Okay. A longer phrase would be stronger."};
}
function bindStrength(id){
  const input=document.getElementById(id),meter=document.querySelector(`[data-strength-for="${id}"]`),label=document.getElementById(id+"Strength");
  if(!input||!meter)return;
  input.addEventListener("input",()=>{const result=passwordStrength(input.value);meter.dataset.score=String(result.score);label.textContent=result.label;});
}
function newPasswordProblem(password,confirm){
  if([...password].length<12)return "Use at least 12 characters for your new password.";
  if(password!==confirm)return "The two new passwords don't match.";
  return "";
}
function busy(form,isBusy){form.querySelectorAll("input,button").forEach(control=>{control.disabled=isBusy;});form.setAttribute("aria-busy",String(isBusy));}

/* ---------- First-time setup ---------- */
const setupForm=$("#setupForm");
if(setupForm){
  bindStrength("newPassword");
  $("#setupCode").focus();
  setupForm.onsubmit=async event=>{
    event.preventDefault();
    const message=$("#setupMessage"),code=$("#setupCode").value.trim(),password=$("#newPassword").value;
    message.textContent="";
    if(!code){message.textContent="Enter the setup code from the server console.";$("#setupCode").focus();return;}
    const problem=newPasswordProblem(password,$("#confirmPassword").value);
    if(problem){message.textContent=problem;$("#newPassword").focus();return;}
    busy(setupForm,true);
    try{
      await request("/api/admin/setup",{method:"POST",headers:jsonHeaders,body:JSON.stringify({setupCode:code,password})});
      setupForm.reset();location.replace("/admin");
    }catch(error){message.textContent=error.message;if(error.status===409)setTimeout(()=>location.replace("/admin"),1500);}
    finally{busy(setupForm,false);}
  };
  return;
}

/* ---------- Sign in ---------- */
const loginForm=$("#loginForm");
if(loginForm){
  $("#password").focus();
  loginForm.onsubmit=async event=>{
    event.preventDefault();
    const message=$("#loginMessage");message.textContent="";
    if(!loginForm.elements.password.value){message.textContent="Enter your password.";return;}
    busy(loginForm,true);
    try{
      await request("/api/admin/login",{method:"POST",headers:jsonHeaders,body:JSON.stringify({password:loginForm.elements.password.value})});
      loginForm.reset();location.replace("/admin");
    }catch(error){
      message.textContent=error.message;
      if(error.status===409)setTimeout(()=>location.replace("/admin"),1200);
      loginForm.elements.password.select();
    }finally{busy(loginForm,false);loginForm.elements.password.focus();}
  };
  return;
}

/* ---------- Admin app: navigation ---------- */
const views=["products","orders","requests","security"],loaded=new Set();
function showView(name,moveFocus=false){
  if(!views.includes(name))name="products";
  document.querySelectorAll("[data-view]").forEach(section=>{section.hidden=section.dataset.view!==name;});
  document.querySelectorAll("[data-nav]").forEach(link=>{if(link.dataset.nav===name)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");});
  const heading=document.querySelector(`[data-view="${name}"] h1:not([hidden])`);
  document.title=`${heading?heading.textContent:"Admin"} | Thread & Heritage by Esther`;
  if(!loaded.has(name)){
    loaded.add(name);
    if(name==="orders")loadRecords("orders");
    if(name==="requests")loadRecords("requests");
    if(name==="security")loadAccount();
  }
  if(moveFocus)$("#main").focus({preventScroll:false});
}
window.addEventListener("hashchange",()=>showView(location.hash.slice(1),true));

function confirmAction(title,body,okLabel){
  const dialog=$("#confirmDialog");
  $("#confirmTitle").textContent=title;$("#confirmBody").textContent=body;$("#confirmOk").textContent=okLabel;
  dialog.returnValue="";dialog.showModal();
  return new Promise(resolve=>dialog.addEventListener("close",()=>resolve(dialog.returnValue==="confirm"),{once:true}));
}

$("#logout").onclick=async()=>{
  try{await request("/api/admin/logout",{method:"POST",headers:jsonHeaders});location.replace("/admin");}
  catch(error){toast(error.message,true);}
};

/* ---------- Products ---------- */
const form=$("#productForm"),listMessage=$("#adminMessage"),formMessage=$("#formMessage");
const fields=["name","category","cat","unit","alt","desc","materials","fibre","fabricType","size","gender","care","allergens","price","quantity"];
const packageFields={weight:"packageWeight",length:"packageLength",width:"packageWidth",height:"packageHeight"};
let products=[],editing=null,editingVersion=null,photos=[],packageSupport=false,dirty=false;
const unitSelect=form.elements.unit,categorySelect=form.elements.category;
const money=value=>`$${Number(value).toFixed(2)}`;

function updateUnitOptions(selected=unitSelect.value){
  const isFabric=categorySelect.value==="Unsewn African Fabrics";
  const options=isFabric?[["","Choose a selling unit"],["yard","Yard"],["meter","Meter"],["bolt","Bolt"]]:[["piece","Piece"]];
  unitSelect.replaceChildren(...options.map(([value,label])=>el("option",{text:label,attrs:{value}})));
  unitSelect.value=options.some(([value])=>value===selected)?selected:(isFabric?"":"piece");
  $("#unitHelp").textContent=isFabric?"Price and stock are counted per yard, meter or bolt.":"Price and stock are counted per piece.";
}
categorySelect.addEventListener("change",()=>updateUnitOptions());
updateUnitOptions("piece");
form.addEventListener("input",()=>{dirty=true;});

function clearPhotos(){
  photos.forEach(photo=>{if(photo.file)URL.revokeObjectURL(photo.preview);});
  photos=[];$("#photos").value="";renderPhotos();
}
function renderPhotos(){
  const list=$("#photoList");list.replaceChildren();
  photos.forEach((photo,index)=>{
    const image=el("img",{attrs:{src:photo.preview,alt:`Product photo ${index+1}`}});
    const actions=el("div",{className:"admin-photo__actions"});
    if(index>0)actions.append(button("Make cover",()=>{photos.unshift(photos.splice(index,1)[0]);dirty=true;renderPhotos();}));
    actions.append(button("Remove",()=>{const removed=photos.splice(index,1)[0];if(removed.file)URL.revokeObjectURL(removed.preview);dirty=true;renderPhotos();},"btn btn--critical-outline btn--sm"));
    list.append(el("div",{className:"admin-photo",attrs:{role:"listitem"}},image,index===0?el("span",{className:"badge badge--success",text:"Cover"}):null,actions));
  });
}
function addPhotoFiles(selected){
  if(photos.length+selected.length>8){formMessage.textContent="A product can have at most 8 photos.";return;}
  if(selected.some(file=>!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size===0||file.size>5*1024*1024)){
    formMessage.textContent="Choose JPG, PNG or WebP photos no larger than 5 MB each.";return;
  }
  selected.forEach(file=>photos.push({file,preview:URL.createObjectURL(file)}));
  formMessage.textContent="";dirty=true;renderPhotos();
}
$("#photos").onchange=event=>{const selected=Array.from(event.target.files);event.target.value="";addPhotoFiles(selected);};
const dropzone=$(".dropzone");
["dragenter","dragover"].forEach(type=>dropzone.addEventListener(type,event=>{event.preventDefault();dropzone.classList.add("is-dragging");}));
["dragleave","drop"].forEach(type=>dropzone.addEventListener(type,()=>dropzone.classList.remove("is-dragging")));
dropzone.addEventListener("drop",event=>{event.preventDefault();addPhotoFiles(Array.from(event.dataTransfer.files));});

/* ---------- Optional product video ----------
   The video is uploaded on its own (streamed, with a progress bar) when the product is saved,
   and the product then stores only its address. */
const maxVideoBytes=50*1024*1024;
const videoTypeFor=file=>file.type&&["video/mp4","video/quicktime","video/webm"].includes(file.type)?file.type:({mp4:"video/mp4",m4v:"video/mp4",mov:"video/quicktime",webm:"video/webm"})[(file.name.split(".").pop()||"").toLowerCase()]||"";
let video=null;
function formatBytes(bytes){return bytes>=1048576?`${(bytes/1048576).toFixed(1)} MB`:`${Math.max(1,Math.round(bytes/1024))} KB`;}
function renderVideo(){
  const preview=$("#videoPreview"),player=$("#videoPlayer");
  $("#videoDropzone").hidden=Boolean(video);preview.hidden=!video;
  if(!video){player.removeAttribute("src");player.load();return;}
  if(player.getAttribute("src")!==video.preview)player.src=video.preview;
  $("#videoName").textContent=video.file?video.file.name:"Current video";
  $("#videoMeta").textContent=video.file?`${formatBytes(video.file.size)} · uploads when you save`:"Shown with the product photos in the shop.";
  player.onloadedmetadata=()=>{
    if(!Number.isFinite(player.duration))return;
    const seconds=Math.round(player.duration),length=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`;
    $("#videoMeta").textContent=video?.file?`${length} · ${formatBytes(video.file.size)} · uploads when you save`:`${length} · shown with the product photos in the shop`;
  };
  player.onerror=()=>{if(video?.file)$("#videoMeta").textContent=`${formatBytes(video.file.size)} · this browser can't preview it, but it will still upload`;};
}
function clearVideo(){if(video?.file)URL.revokeObjectURL(video.preview);video=null;$("#videoFile").value="";renderVideo();}
function chooseVideo(file){
  if(!file)return;
  if(!videoTypeFor(file)){formMessage.textContent="Choose an MP4, MOV or WebM video.";return;}
  if(file.size===0||file.size>maxVideoBytes){formMessage.textContent=`Videos can be at most 50 MB. This one is ${formatBytes(file.size)}; trim it or record a shorter clip.`;return;}
  if(video?.file)URL.revokeObjectURL(video.preview);
  video={file,preview:URL.createObjectURL(file)};formMessage.textContent="";dirty=true;renderVideo();
}
$("#videoFile").onchange=event=>{const file=event.target.files[0];event.target.value="";chooseVideo(file);};
$("#replaceVideo").onclick=()=>$("#videoFile").click();
$("#removeVideo").onclick=()=>{clearVideo();dirty=true;$("#videoFile").focus();};
{
  const zone=$("#videoDropzone");
  ["dragenter","dragover"].forEach(type=>zone.addEventListener(type,event=>{event.preventDefault();zone.classList.add("is-dragging");}));
  ["dragleave","drop"].forEach(type=>zone.addEventListener(type,()=>zone.classList.remove("is-dragging")));
  zone.addEventListener("drop",event=>{event.preventDefault();chooseVideo(event.dataTransfer.files[0]);});
}
function uploadVideo(file){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest(),progress=$("#videoProgress"),bar=$("#videoProgressBar");
    progress.hidden=false;bar.style.width="0%";
    xhr.open("POST","/api/admin/videos");
    xhr.setRequestHeader("Content-Type",videoTypeFor(file));xhr.setRequestHeader("X-Admin-Request","1");
    xhr.upload.onprogress=event=>{if(event.lengthComputable){const percent=Math.round(event.loaded/event.total*100);bar.style.width=percent+"%";$("#saveProduct").textContent=`Uploading video… ${percent}%`;}};
    xhr.onload=()=>{
      progress.hidden=true;
      let data={};try{data=JSON.parse(xhr.responseText);}catch{}
      if(xhr.status===201&&data.url)resolve(data.url);else reject(new Error(data.error||"The video could not be uploaded."));
    };
    xhr.onerror=()=>{progress.hidden=true;reject(new Error("The video upload failed. Check your connection and try again."));};
    xhr.send(file);
  });
}

function openForm(product=null){
  editing=product?product.id:null;editingVersion=product?product._version:null;
  form.reset();clearPhotos();clearVideo();formMessage.textContent="";
  if(product){
    fields.forEach(key=>{form.elements[key].value=key==="unit"?(product.unit||"piece"):product[key]===undefined?"":product[key];});
    updateUnitOptions(product.unit||"piece");
    const fulfillment=product.fulfillment||["Ready-to-Ship"];
    form.querySelectorAll('input[name="fulfillment"]').forEach(input=>{input.checked=fulfillment.includes(input.value);});
    Object.entries(packageFields).forEach(([key,field])=>{form.elements[field].value=product.package?.[key]??"";});
    photos=(product.images||[product.photo]).filter(Boolean).map(url=>({url,preview:url}));renderPhotos();
    if(product.video){video={url:product.video,preview:product.video};renderVideo();}
  }else updateUnitOptions("piece");
  $("#formTitle").textContent=product?`Edit ${product.name}`:"Add a product";
  $("#saveProduct").textContent=product?"Save changes":"Add product";
  $("#productListPanel").hidden=true;$("#productFormPanel").hidden=false;dirty=false;
  window.scrollTo(0,0);form.elements.name.focus();
}
async function closeForm(){
  if(dirty&&!(await confirmAction("Discard unsaved changes?","Your changes to this product have not been saved.","Discard")))return;
  editing=null;editingVersion=null;dirty=false;clearPhotos();clearVideo();form.reset();
  $("#productFormPanel").hidden=true;$("#productListPanel").hidden=false;$("#newProduct").focus();
}
$("#newProduct").onclick=()=>openForm();
$("#backToProducts").onclick=closeForm;
$("#cancelEdit").onclick=closeForm;

/* Shipping package boxes. Units are shown inside each box, but typed units ("1.5 lb", "10in")
   and decimal commas are accepted. A phrase such as "1 lb, 10 x 8 x 3 in" typed or pasted
   into any box fills in all four. */
const packageLimits={weight:150,length:108,width:108,height:108};
const packageNames={weight:"Packed weight",length:"Length",width:"Width",height:"Height"};
const NUMBER=String.raw`(\d+(?:[.,]\d+)?)`;
function parseMeasure(raw){
  const text=String(raw).trim().toLowerCase().replace(/\s*(?:lbs?|pounds?|inch(?:es)?|in|"|”)\.?$/,"").replace(",",".");
  if(!text)return "";
  return /^\d+(?:\.\d+)?$/.test(text)?Number(text):NaN;
}
function fillPackageFrom(input){
  const value=input.value;
  const dims=value.match(new RegExp(`${NUMBER}\\s*(?:in|")?\\s*[x×*]\\s*${NUMBER}\\s*(?:in|")?\\s*[x×*]\\s*${NUMBER}`,"i"));
  const weight=value.match(new RegExp(`${NUMBER}\\s*(?:lbs?|pounds?)\\b`,"i"));
  const weightBox=form.elements.packageWeight;
  // A plain "1.5 lb" in the weight box needs no rearranging; parseMeasure reads it.
  if(!dims&&(!weight||input===weightBox))return;
  input.value="";
  if(weight)weightBox.value=weight[1].replace(",",".");
  if(dims)["packageLength","packageWidth","packageHeight"].forEach((field,index)=>{form.elements[field].value=dims[index+1].replace(",",".");});
  toast(dims&&weight?"Filled in the weight and all three dimensions.":dims?"Filled in length, width and height.":"Filled in the weight.");
  dirty=true;
}
Object.values(packageFields).forEach(field=>{
  const input=form.elements[field];
  input.addEventListener("change",()=>fillPackageFrom(input));
  input.addEventListener("paste",()=>setTimeout(()=>fillPackageFrom(input)));
});
function readPackage(){
  const entries=Object.entries(packageFields).map(([key,field])=>({key,input:form.elements[field],value:parseMeasure(form.elements[field].value)}));
  const filled=entries.filter(entry=>entry.value!=="");
  if(!filled.length)return {package:null};
  const bad=entries.find(entry=>Number.isNaN(entry.value));
  if(bad)return {error:`"${packageNames[bad.key]}" should be a single number, like 1.5 or 10.`,input:bad.input};
  const missing=entries.filter(entry=>entry.value==="");
  if(missing.length)return {error:`Also fill in ${missing.map(entry=>packageNames[entry.key]).join(", ")}, or clear all four shipping boxes.`,input:missing[0].input};
  for(const entry of entries){
    if(entry.value<0.01||entry.value>packageLimits[entry.key])return {error:`"${packageNames[entry.key]}" must be between 0.01 and ${packageLimits[entry.key]}.`,input:entry.input};
    entry.value=Math.round(entry.value*100)/100;
  }
  return {package:Object.fromEntries(entries.map(entry=>[entry.key,entry.value]))};
}

function stockBadge(product){
  const fulfillment=product.fulfillment||["Ready-to-Ship"],badges=[];
  if(fulfillment.includes("Ready-to-Ship")){
    const unit=product.unit||"piece",count=product.quantity;
    badges.push(count>0?el("span",{className:count<=2?"badge badge--warning":"badge badge--success",text:`${count} ${unit}${count===1?"":"s"} in stock`}):el("span",{className:"badge badge--critical",text:"Sold out"}));
  }
  if(fulfillment.includes("Custom-Made"))badges.push(el("span",{className:"badge badge--info",text:"Custom-made"}));
  // Checkout cannot quote shipping without all four package measurements.
  if(fulfillment.includes("Ready-to-Ship")&&!product.package)badges.push(el("span",{className:"badge badge--warning",text:"Needs shipping size for checkout",attrs:{title:"Edit this product and fill in Shipping package so customers can buy it online."}}));
  return badges;
}
/* Stock groups used by the summary cards and the filter tabs above the product list. */
let stockFilter="all";
const sellsReady=product=>(product.fulfillment||["Ready-to-Ship"]).includes("Ready-to-Ship");
const stockGroups={
  all:()=>true,
  ready:product=>sellsReady(product)&&product.quantity>0,
  low:product=>sellsReady(product)&&product.quantity>0&&product.quantity<=2,
  soldout:product=>sellsReady(product)&&!(product.quantity>0),
  custom:product=>(product.fulfillment||[]).includes("Custom-Made"),
  shipping:product=>sellsReady(product)&&!product.package
};
function setStockFilter(name){
  stockFilter=stockGroups[name]?name:"all";
  document.querySelectorAll(".tab[data-stock-filter]").forEach(tab=>tab.setAttribute("aria-pressed",String(tab.dataset.stockFilter===stockFilter)));
  document.querySelectorAll(".stat[data-stock-filter]").forEach(stat=>stat.setAttribute("aria-pressed",String(stat.dataset.stockFilter===stockFilter)));
  renderProducts();
}
document.querySelectorAll("[data-stock-filter]").forEach(control=>{
  control.addEventListener("click",()=>setStockFilter(control.classList.contains("stat")&&stockFilter===control.dataset.stockFilter?"all":control.dataset.stockFilter));
});
function renderStats(){
  const count=name=>products.filter(stockGroups[name]).length;
  for(const [id,name] of [["#statReady","ready"],["#statLow","low"],["#statSoldout","soldout"],["#statShipping","shipping"]]){const node=$(id);if(node)node.textContent=String(count(name));}
  const nav=$("#navProductCount");if(nav)nav.textContent=products.length?String(products.length):"";
}
function renderProducts(){
  const container=$("#adminProducts"),query=$("#productSearch").value.trim().toLowerCase();
  $("#catalogCount").textContent=`${products.length} ${products.length===1?"product":"products"} in your shop`;
  renderStats();
  const shown=products.filter(product=>stockGroups[stockFilter](product)&&(!query||[product.name,product.cat,product.category,product.fabricType].some(value=>String(value||"").toLowerCase().includes(query))));
  container.replaceChildren();
  if(!products.length){container.append(el("div",{className:"list-empty"},el("strong",{text:"No products yet"}),el("span",{text:"Add your first piece to start selling."})));return;}
  if(!shown.length){container.append(el("div",{className:"list-empty"},el("strong",{text:"Nothing here"}),el("span",{text:query?"Try a different search.":"No products match this filter."})));return;}
  shown.forEach(product=>{
    const cover=(product.images&&product.images[0])||product.photo;
    const thumb=cover?el("img",{attrs:{src:cover,alt:"",loading:"lazy",width:"64",height:"64"}}):el("div",{className:"thumb-placeholder"});
    if(cover)thumb.addEventListener("error",()=>thumb.replaceWith(el("div",{className:"thumb-placeholder"})),{once:true});
    const unit=product.unit&&product.unit!=="piece"?` / ${product.unit}`:"";
    const actions=el("div",{className:"product-row__actions"},
      button("Edit",()=>openForm(product)),
      button("Remove",async()=>{
        if(!(await confirmAction("Remove product?",`"${product.name}" will be removed from your shop. This can't be undone.`,"Remove product")))return;
        try{
          await request("/api/admin/products/"+encodeURIComponent(product.id),{method:"DELETE",headers:jsonHeaders});
          await loadProducts();toast("Product removed.");
        }catch(error){toast(error.message,true);}
      },"btn btn--critical-outline btn--sm"));
    container.append(el("article",{className:"product-row"},thumb,
      el("div",{className:"product-row__main"},el("h3",{},button(product.name,()=>openForm(product),"product-row__name")),el("p",{className:"product-row__meta",text:`${product.category} · ${product.cat}`}),el("div",{className:"product-row__badges"},...stockBadge(product))),
      el("div",{className:"product-row__side"},el("span",{className:"product-row__price",text:money(product.price)+unit}),actions)));
  });
}
$("#productSearch").addEventListener("input",renderProducts);
async function loadProducts(){products=await request("/api/admin/catalog",{method:"POST",headers:jsonHeaders,body:"{}"});renderProducts();}
/* Phone photos are often 3–5 MB. Before upload, scale them to at most 1600 px on the long side and
   re-encode as WebP (JPEG where WebP is unavailable). Shoppers then download about a tenth as much,
   and the original is kept whenever it is already smaller. */
function shrinkPhoto(image,original){
  try{
    const longest=Math.max(image.naturalWidth,image.naturalHeight),scale=Math.min(1,1600/longest);
    if(!longest)return original;
    const canvas=document.createElement("canvas");
    canvas.width=Math.round(image.naturalWidth*scale);canvas.height=Math.round(image.naturalHeight*scale);
    const context=canvas.getContext("2d");
    context.imageSmoothingQuality="high";context.drawImage(image,0,0,canvas.width,canvas.height);
    let result=canvas.toDataURL("image/webp",0.86);
    if(!result.startsWith("data:image/webp"))result=canvas.toDataURL("image/jpeg",0.86);
    return result.length<original.length?result:original;
  }catch{return original;}
}
function readPhoto(photo){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onerror=()=>reject(new Error(`Could not open "${photo.file.name}" as an image.`));
    image.onload=()=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(shrinkPhoto(image,reader.result));
      reader.onerror=()=>reject(new Error(`Could not read "${photo.file.name}".`));
      reader.readAsDataURL(photo.file);
    };
    image.src=photo.preview;
  });
}
form.onsubmit=async event=>{
  event.preventDefault();formMessage.textContent="";
  if(!packageSupport){formMessage.textContent="The server must be restarted before saving products with this version of the admin page.";return;}
  const firstInvalid=[...form.querySelectorAll("[required]")].find(control=>!control.value.trim());
  if(firstInvalid){formMessage.textContent=`Fill in "${form.querySelector(`label[for="${firstInvalid.id}"]`)?.textContent.replace(/\s*\(optional\)/,"")||"all required fields"}".`;firstInvalid.focus();return;}
  // Number boxes report text such as "1 lb" as empty; catch it instead of silently saving a blank.
  const badNumber=[...form.querySelectorAll('input[type="number"]')].find(input=>input.validity.badInput||(input.value!==""&&!input.checkValidity()));
  if(badNumber){
    const label=form.querySelector(`label[for="${badNumber.id}"]`)?.textContent||"this box";
    formMessage.textContent=badNumber.validity.badInput?`Enter a single number in "${label}", without units (for example 1 or 2.5).`:`Check "${label}": ${badNumber.validationMessage}`;
    badNumber.focus();return;
  }
  if(!photos.length){formMessage.textContent="Add at least one product photo.";$("#photos").focus();return;}
  const product={};
  fields.forEach(key=>{product[key]=form.elements[key].value.trim();});
  product.fulfillment=[...form.querySelectorAll('input[name="fulfillment"]:checked')].map(input=>input.value);
  if(!product.fulfillment.length){formMessage.textContent="Choose ready to ship, custom-made, or both.";return;}
  product.price=Number(product.price);product.quantity=Number(product.quantity);
  if(editingVersion!==null&&editingVersion!==undefined)product._version=editingVersion;
  const packageResult=readPackage();
  if(packageResult.error){formMessage.textContent=packageResult.error;packageResult.input?.focus();return;}
  product.package=packageResult.package;
  const id=editing,controls=[...form.querySelectorAll("input,textarea,select,button")];
  controls.forEach(control=>{control.disabled=true;});
  $("#saveProduct").textContent="Saving…";
  try{
    product.images=[];
    for(const photo of photos)product.images.push(photo.file?await readPhoto(photo):photo.url);
    if(video?.file&&!video.url)video.url=await uploadVideo(video.file);
    product.video=video?video.url:null;
    $("#saveProduct").textContent="Saving…";
    await request("/api/admin/products"+(id?"/"+encodeURIComponent(id):""),{method:id?"PUT":"POST",headers:jsonHeaders,body:JSON.stringify(product)});
    dirty=false;await closeForm();await loadProducts();toast(id?"Changes saved.":"Product added.");
  }catch(error){formMessage.textContent=error.message;}
  finally{controls.forEach(control=>{control.disabled=false;});$("#saveProduct").textContent=editing?"Save changes":"Add product";}
};

/* ---------- Orders and custom requests ---------- */
const recordViews={
  orders:{offset:0,list:$("#orderList"),message:$("#ordersMessage"),previous:$("#ordersPrevious"),next:$("#ordersNext"),statuses:[["new","New"],["in_progress","In progress"],["fulfilled","Fulfilled"],["shipped","Shipped"]]},
  requests:{offset:0,list:$("#requestList"),message:$("#requestsMessage"),previous:$("#requestsPrevious"),next:$("#requestsNext"),statuses:[["new","New"],["in_progress","In progress"],["completed","Completed"]]}
};
const statusBadge={new:"badge--info",in_progress:"badge--warning",fulfilled:"badge--success",shipped:"badge--success",completed:"badge--success"};
function block(title,text){return el("div",{className:"record__block"},el("h4",{text:title}),el("p",{text}));}
async function downloadAttachment(record,file,view){
  try{
    const response=await fetch(`/api/admin/custom-requests/${encodeURIComponent(record.id)}/attachments/${file.position}`,{method:"POST",headers:jsonHeaders});
    if(!response.ok){const data=await response.json();throw new Error(data.error||"Attachment could not be downloaded.");}
    const url=URL.createObjectURL(await response.blob()),link=document.createElement("a");
    link.href=url;link.download=file.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch(error){view.message.textContent=error.message;}
}
function renderRecord(type,record,view){
  const current=type==="orders"?record.fulfillment:record.status;
  const statusText=(view.statuses.find(([value])=>value===current)||[current,current])[1];
  const item=el("article",{className:"card record"});
  item.append(el("div",{className:"record__head"},
    el("div",{},el("h2",{className:"record__title",text:`${type==="orders"?"Order":"Request"} ${record.id.slice(0,8).toUpperCase()}`,attrs:{title:record.id}}),el("p",{className:"record__date",text:new Date(record.createdAt).toLocaleString()})),
    el("span",{className:`badge ${statusBadge[current]||""}`,text:statusText})));
  const grid=el("div",{className:"record__grid"});
  if(type==="orders"){
    const details=record.details||{},shipping=details.shipping||{},address=shipping.address||{};
    grid.append(block("Items",record.items.map(line=>`${line.quantity} ${line.unit==="piece"?"×":line.unit} ${line.name} · $${(line.price*line.quantity).toFixed(2)}`).join("\n")+(Number.isSafeInteger(details.total)?`\nTotal: $${(details.total/100).toFixed(2)} ${String(details.currency||"").toUpperCase()}`:"")));
    grid.append(block("Ship to",[details.email,shipping.name,address.line1,address.line2,[address.city,address.state,address.postal_code].filter(Boolean).join(", "),address.country].filter(Boolean).join("\n")||"Shipping details unavailable."));
    if(record.shipment)grid.append(block("Shipping email",record.shipment.emailStatus==="sent"?"Accepted for delivery":view.emailServiceAvailable?"Pending":"Pending (checkout email is disabled)"));
    item.append(grid);
  }else{
    grid.append(block("Request",record.text),block("Notification",record.emailSent?"Email accepted for delivery":"Email notification pending"));
    item.append(grid);
    const links=el("div",{className:"record__links"});
    record.attachments.forEach(file=>links.append(button(`Download ${file.filename}`,()=>downloadAttachment(record,file,view))));
    if(typeof record.email==="string"&&record.email){
      for(const [label,subject,text] of [
        ["Draft acceptance email","Your custom request has been accepted","Your custom request has been accepted. I will be in touch to confirm the details and next steps."],
        ["Draft ready email","Your custom piece is ready","Your custom piece is ready. Please contact me so we can arrange the next steps."]
      ]){
        const body=`Hello,\n\n${text}\n\nRequest reference: ${record.id}\n\nThank you,\nEsther`;
        links.append(el("a",{className:"btn btn--secondary btn--sm",text:label,attrs:{href:`mailto:${encodeURIComponent(record.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}}));
      }
    }else links.append(el("p",{className:"help",text:"Customer email is unavailable; an email draft cannot be created."}));
    if(links.childNodes.length)item.append(links);
  }
  const uid=`${type}-${record.id}`;
  const select=el("select",{className:"select",attrs:{id:`${uid}-status`}});
  view.statuses.filter(([value])=>type!=="orders"||record.fulfillment!=="shipped"||value==="shipped").forEach(([value,text])=>select.append(el("option",{text,attrs:{value}})));
  select.value=current;
  const tracking=el("input",{className:"input",attrs:{id:`${uid}-tracking`,maxlength:"100"}});tracking.value=record.shipment?.tracking||"";
  const carrier=el("input",{className:"input",attrs:{id:`${uid}-carrier`,maxlength:"80"}});carrier.value=record.shipment?.carrier||"";
  const trackingField=el("div",{className:"field"},el("label",{text:"Tracking number",attrs:{for:tracking.id}}),tracking);
  const carrierField=el("div",{className:"field"},el("label",{text:"Carrier (optional)",attrs:{for:carrier.id}}),carrier);
  const save=button("Save status",async()=>{
    const isShipment=type==="orders"&&select.value==="shipped";
    if(isShipment&&!tracking.value.trim()){view.message.textContent="Enter a tracking number.";tracking.focus();return;}
    [save,select,tracking,carrier].forEach(control=>{control.disabled=true;});
    try{
      const path=`/api/admin/${type==="orders"?"orders":"custom-requests"}/${encodeURIComponent(record.id)}/${isShipment?"ship":"status"}`;
      const result=await request(path,{method:"POST",headers:jsonHeaders,body:JSON.stringify(isShipment?{tracking:tracking.value,carrier:carrier.value}:{status:select.value})});
      if(await loadRecords(type))toast(isShipment?(result.emailServiceAvailable?"Shipment saved. The customer will be emailed.":"Shipment saved. Email is unavailable until checkout is configured."):"Status saved.");
      else [save,select,tracking,carrier].forEach(control=>{control.disabled=false;});
    }catch(error){toast(error.message,true);[save,select,tracking,carrier].forEach(control=>{control.disabled=false;});}
  },"btn btn--sm");
  const actions=el("div",{className:"record__actions"},el("div",{className:"field"},el("label",{text:"Status",attrs:{for:select.id}}),select));
  if(type==="orders"){
    actions.append(trackingField,carrierField);
    const update=()=>{trackingField.hidden=carrierField.hidden=select.value!=="shipped";};
    select.addEventListener("change",update);update();
  }
  actions.append(save);item.append(actions);
  return item;
}
async function loadRecords(type){
  const view=recordViews[type];
  view.message.textContent="Loading…";view.previous.disabled=true;view.next.disabled=true;
  try{
    const result=await request(`/api/admin/${type==="orders"?"orders":"custom-requests"}`,{method:"POST",headers:jsonHeaders,body:JSON.stringify({offset:view.offset})});
    if(type==="orders")view.emailServiceAvailable=result.emailServiceAvailable===true;
    view.list.replaceChildren();
    const empty=text=>view.list.append(el("div",{className:"card records-empty",text}));
    if(!result.available)empty(type==="orders"?"Online checkout isn't set up yet, so there are no orders to show.":"Custom requests aren't set up yet.");
    else if(!result.items.length)empty(type==="orders"?"No paid orders yet. They'll appear here as soon as someone buys.":"No custom requests yet.");
    else result.items.forEach(record=>view.list.append(renderRecord(type,record,view)));
    view.previous.disabled=view.offset===0;view.next.disabled=!result.hasMore;
    view.message.textContent="";
    return true;
  }catch(error){view.message.textContent=`Could not load: ${error.message}`;view.previous.disabled=view.offset===0;return false;}
}
Object.entries(recordViews).forEach(([type,view])=>{
  view.previous.onclick=()=>{view.offset=Math.max(0,view.offset-20);loadRecords(type);};
  view.next.onclick=()=>{view.offset+=20;loadRecords(type);};
});
$("#ordersRefresh").onclick=()=>loadRecords("orders");

/* ---------- Password & security ---------- */
bindStrength("newPassword");
async function loadAccount(){
  try{
    const account=await request("/api/admin/account",{method:"POST",headers:jsonHeaders,body:"{}"});
    $("#passwordChanged").textContent=account.passwordChangedAt?`Password last changed ${new Date(account.passwordChangedAt).toLocaleString(undefined,{dateStyle:"long",timeStyle:"short"})}.`:"";
  }catch(error){$("#passwordChanged").textContent="";}
}
/* The server signs the admin out after 30 minutes without requests. Typing or clicking in a long
   edit makes no requests, so while the page is actually being used, check in every few minutes. */
if(typeof setInterval==="function"&&$("#passwordForm")){
  let lastActivity=0,lastCheckIn=Date.now();
  for(const name of ["keydown","pointerdown","input","wheel"])document.addEventListener(name,()=>{lastActivity=Date.now();},{passive:true,capture:true});
  setInterval(()=>{
    const now=Date.now();
    if(lastActivity>lastCheckIn&&now-lastCheckIn>=4*60*1000){
      lastCheckIn=now;
      request("/api/admin/account",{method:"POST",headers:jsonHeaders,body:"{}"}).catch(()=>{});
    }
  },60*1000);
}
const passwordForm=$("#passwordForm");
passwordForm.onsubmit=async event=>{
  event.preventDefault();
  const message=$("#passwordMessage"),current=$("#currentPassword").value,next=$("#newPassword").value;
  message.textContent="";
  if(!current){message.textContent="Enter your current password.";$("#currentPassword").focus();return;}
  const problem=newPasswordProblem(next,$("#confirmPassword").value);
  if(problem){message.textContent=problem;$("#newPassword").focus();return;}
  if(next===current){message.textContent="Choose a password different from your current one.";return;}
  busy(passwordForm,true);
  try{
    await request("/api/admin/password",{method:"POST",headers:jsonHeaders,body:JSON.stringify({currentPassword:current,newPassword:next})});
    passwordForm.reset();document.querySelector('[data-strength-for="newPassword"]').dataset.score="0";$("#newPasswordStrength").textContent="";
    toast("Password updated. Other devices have been signed out.");loadAccount();
  }catch(error){message.textContent=error.message;}
  finally{busy(passwordForm,false);}
};

/* ---------- Start ---------- */
{
  const hour=new Date().getHours(),greeting=$("#greeting");
  if(greeting)greeting.textContent=`${hour<12?"Good morning":hour<18?"Good afternoon":"Good evening"}, Esther`;
}
showView(location.hash.slice(1));
Promise.all([loadProducts(),request("/api/catalog-capabilities")])
  .then(([,capabilities])=>{
    if(capabilities.shippingPackage!==true||capabilities.fabricType!==true)throw new Error("The server must be restarted before saving products with this version of the admin page.");
    packageSupport=true;
  })
  .catch(error=>{listMessage.textContent=`Could not load products: ${error.message}`;$("#catalogCount").textContent="";});
})();
