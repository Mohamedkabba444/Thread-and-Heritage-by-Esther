(function(){
const $=s=>document.querySelector(s);
const wa=t=>`https://wa.me/${SITE.whatsapp}${t?"?text="+encodeURIComponent(t):""}`;
const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
let PRODUCTS=[];
let selectedCategory="All",customProduct=null;
const readyToShip=product=>productHasFulfillment(product,"Ready-to-Ship");
const customMade=product=>productHasFulfillment(product,"Custom-Made");
const canRequestCustom=product=>["Handmade Crochet","Sewn African Fabrics"].includes(product.category);
function availabilityText(product){
  const statuses=[];
  if(readyToShip(product))statuses.push(product.quantity>0?`${product.quantity} available · Ready-to-Ship`:"Sold out · 0 available");
  if(customMade(product))statuses.push("Custom-Made available");
  return statuses.join(" · ")||"Availability not specified";
}

let revealObserver;
function observeReveals(){
  if(!revealObserver){
    revealObserver=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(entry.isIntersecting){
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    },{threshold:.12,rootMargin:"0px 0px -40px"});
  }
  document.querySelectorAll(".reveal:not(.is-visible)").forEach(el=>revealObserver.observe(el));
}

/* Optional fallback art for any product not yet supplied with a photo */
function art(p,i){
  const id="p"+i, a=p.a||"#f2f1ee", b=p.b||"#ff4f1f", pattern=p.pattern||"granny", pats={
    v:`<path d="M0 6l7 8 7-8M0 20l7 8 7-8" fill="none" stroke="${b}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
    granny:`<circle cx="10" cy="10" r="6" fill="none" stroke="${b}" stroke-width="3"/><circle cx="10" cy="10" r="1.5" fill="${b}"/>`,
    rib:`<path d="M5 0v20M15 0v20" stroke="${b}" stroke-width="4" stroke-linecap="round" opacity=".85"/>`,
    mesh:`<path d="M0 10h20M10 0v20" stroke="${b}" stroke-width="2.5"/><circle cx="10" cy="10" r="3" fill="${b}"/>`};
  const size=pattern==="v"?"14 28":"20 20";
  return `<svg class="art" viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Decorative yarn pattern for ${escapeHtml(p.name)}."><defs><pattern id="${id}" width="${size.split(" ")[0]}" height="${size.split(" ")[1]}" patternUnits="userSpaceOnUse">${pats[pattern]||pats.granny}</pattern></defs><rect width="320" height="240" fill="${a}"/><rect width="320" height="240" fill="url(#${id})"/></svg>`;
}
const photo=(p,i)=>`<img class="art" src="${escapeHtml(p.photo)}" alt="${escapeHtml(p.alt||p.name)}" data-product-index="${i}" width="600" height="600" loading="lazy" decoding="async">`;
function addImageFallback(image,index=-1){
  image.addEventListener("error",()=>{
    const product=PRODUCTS[index]||{name:"Handmade crochet"};
    image.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(art(product,index<0?0:index));
  },{once:true});
}
document.querySelectorAll("img[src^='assets/']").forEach(image=>{
  addImageFallback(image,image.hasAttribute("data-product-index")?Number(image.dataset.productIndex):-1);
});

/* shop */
function updateFilterOptions(){
  for(const [selector,field,label] of [["#filterSize","size","All sizes"],["#filterFabric","fabricType","All fabric types"]]){
    const select=$(selector),previous=select.value,values=new Map();
    PRODUCTS.forEach(product=>{
      const value=typeof product[field]==="string"?product[field].trim():"";
      if(value&&!(field==="size"&&/^size not specified$/i.test(value)))values.set(value.toLocaleLowerCase(),values.get(value.toLocaleLowerCase())||value);
    });
    const option=document.createElement("option");option.value="";option.textContent=label;
    select.replaceChildren(option,...[...values.values()].sort((a,b)=>a.localeCompare(b)).map(value=>{
      const item=document.createElement("option");item.value=value;item.textContent=value;return item;
    }));
    select.value=[...select.options].some(item=>item.value===previous)?previous:"";
  }
}
function show(cat){
  selectedCategory=cat;
  const canShip=product=>readyToShip(product)&&product.quantity>0;
  const filters={category:cat,size:$("#filterSize").value,availability:$("#filterAvailability").value,fabricType:$("#filterFabric").value};
  const query=$("#shopSearch").value.trim().toLocaleLowerCase(),sort=$("#shopSort").value;
  const matchesQuery=p=>!query||[p.name,p.cat,p.category,p.fabricType,p.desc].some(value=>String(value||"").toLocaleLowerCase().includes(query));
  const filtered=PRODUCTS.map((p,i)=>({p,i})).filter(({p})=>productMatchesFilters(p,filters)&&matchesQuery(p));
  const rank=p=>canShip(p)?0:customMade(p)?1:2;
  const sorters={available:(a,b)=>rank(a.p)-rank(b.p),"price-asc":(a,b)=>a.p.price-b.p.price,"price-desc":(a,b)=>b.p.price-a.p.price,name:(a,b)=>a.p.name.localeCompare(b.p.name)};
  if(sorters[sort])filtered.sort((a,b)=>sorters[sort](a,b)||a.i-b.i);
  const active=["#filterSize","#filterAvailability","#filterFabric"].filter(selector=>$(selector).value).length;
  $("#refineCount").hidden=!active;$("#refineCount").textContent=active?String(active):"";
  $("#filterResult").textContent=`${filtered.length} ${filtered.length===1?"piece":"pieces"}${query?` matching “${$("#shopSearch").value.trim()}”`:""}`;
  const money=p=>`${escapeHtml(SITE.currency)}${Number.isInteger(p.price)?p.price:p.price.toFixed(2)}`;
  const byUnit=p=>Boolean(p.unit&&p.unit!=="piece");
  const stockLabel=p=>canShip(p)?(byUnit(p)?`${p.quantity} ${p.unit}${p.quantity===1?"":"s"} left`:`${p.quantity} in stock`):customMade(p)?"Made to order":"Sold out";
  const stockTone=p=>canShip(p)?"badge--success":customMade(p)?"badge--info":"badge--critical";
  const subLabel=p=>byUnit(p)?`Unsewn fabric · sold by the ${p.unit}`:(p.cat||p.category);
  $("#products").innerHTML=filtered.map(({p,i})=>`
  <article class="prod reveal${canShip(p)||customMade(p)?"":" prod--soldout"}">
    <div class="prod-media"><button class="product-image-button" type="button" data-detail="${i}" aria-label="View ${escapeHtml(p.name)} details">${p.photo?photo(p,i):art(p,i)}</button><span class="badge ${stockTone(p)} prod-badge">${escapeHtml(stockLabel(p))}</span>${p.video?`<span class="prod-video-tag"><span class="play-icon" aria-hidden="true"></span>Video</span>`:""}
      ${canShip(p)?`<button class="quick-add add-to-cart" type="button" data-add="${i}">Add to cart</button>`:customMade(p)&&canRequestCustom(p)?`<button class="quick-add" type="button" data-request="${i}">Request this piece</button>`:""}</div>
    <div class="body">
      <div><h3><button class="product-title-button" type="button" data-detail="${i}">${escapeHtml(p.name)}</button></h3><p class="prod-cat">${escapeHtml(subLabel(p))}</p></div>
      <p class="prod-price">${money(p)}${byUnit(p)?`<small> / ${escapeHtml(p.unit)}</small>`:""}</p>
    </div>
  </article>`).join("")||`<div class="empty-state"><h3>No pieces match these filters</h3><p>Try another category or clear the filters to see the whole collection.</p><div class="empty-actions"><button class="btn btn--outline" type="button" data-clear-filters>Clear filters</button><button class="btn" type="button" data-open-custom>Request a custom piece</button></div></div>`;
  $("#products").removeAttribute("aria-busy");
  $("#products").querySelector("[data-clear-filters]")?.addEventListener("click",()=>$("#clearRefinements").click());
  $("#products").querySelector("[data-open-custom]")?.addEventListener("click",()=>openCustomRequest());
  $("#products").querySelectorAll("[data-request]").forEach(button=>{button.onclick=()=>openCustomRequest(PRODUCTS[Number(button.dataset.request)]);});
  $("#products").querySelectorAll("img[data-product-index]").forEach(image=>addImageFallback(image,Number(image.dataset.productIndex)));
  document.querySelectorAll("[data-detail]").forEach(button=>{button.onclick=()=>openProductDetails(Number(button.dataset.detail));});
  document.querySelectorAll("#filters .chip").forEach(c=>c.setAttribute("aria-pressed",c.textContent===cat));
  observeReveals();
}
/* Product details dialog; also opened from the chat's product suggestions. */
function openProductDetails(productIndex){
  const p=PRODUCTS[productIndex];
  if(!p)return;
  const images=p.images&&p.images.length?p.images:[p.photo];
  $("#productContent").innerHTML=`<div class="product-layout"><div class="product-gallery"><div class="product-stage"><img class="product-main-image" src="${escapeHtml(images[0])}" alt="${escapeHtml(p.alt||p.name)}" width="800" height="800">${p.video?`<video class="product-video" hidden controls playsinline preload="none" poster="${escapeHtml(images[0])}" aria-label="Video of ${escapeHtml(p.name)}"></video>`:""}</div>${images.length>1||p.video?`<div class="gallery-thumbnails" role="group" aria-label="Product photos and video">${images.map((url,index)=>`<button type="button" class="gallery-thumb" data-image="${index}" aria-label="View photo ${index+1} of ${images.length}" aria-pressed="${index===0}"><img src="${escapeHtml(url)}" alt="" loading="lazy"></button>`).join("")}${p.video?`<button type="button" class="gallery-thumb gallery-thumb--video" data-video aria-label="Play video" aria-pressed="false"><img src="${escapeHtml(images[0])}" alt="" loading="lazy"><span class="play-icon" aria-hidden="true"></span></button>`:""}</div>`:""}</div><div class="product-info"><p class="eyebrow">${escapeHtml(p.category)} · ${escapeHtml(p.cat)}</p><h2>${escapeHtml(p.name)}</h2><p>${escapeHtml(p.desc)}</p><dl><dt>Availability</dt><dd>${escapeHtml(availabilityText(p))}</dd>${p.unit&&p.unit!=="piece"?`<dt>Selling unit</dt><dd>${escapeHtml(p.unit)} · ${escapeHtml(SITE.currency)}${Number.isInteger(p.price)?p.price:p.price.toFixed(2)} per ${escapeHtml(p.unit)}</dd>`:""}<dt>Materials</dt><dd>${escapeHtml(p.fibre)}</dd><dt>Size</dt><dd>${escapeHtml(p.size)}</dd>${p.gender?`<dt>Gender / intended wearer</dt><dd>${escapeHtml(p.gender)}</dd>`:""}<dt>Care</dt><dd>${escapeHtml(p.care)}</dd><dt>Allergens</dt><dd>${escapeHtml(p.allergens)}</dd></dl></div></div>`;
  const mainImage=$("#productContent .product-main-image");
  if(p.fabricType){
    const details=$("#productContent .product-info dl"),sizeLabel=[...details.children].find(element=>element.tagName==="DT"&&element.textContent==="Size");
    const label=document.createElement("dt"),value=document.createElement("dd");
    label.textContent="Fabric type";value.textContent=p.fabricType;details.insertBefore(label,sizeLabel);details.insertBefore(value,sizeLabel);
  }
  const info=$("#productContent .product-info"),actions=document.createElement("div");actions.className="product-actions";
  const price=document.createElement("p");price.className="product-price";price.textContent=`${SITE.currency}${Number.isInteger(p.price)?p.price:p.price.toFixed(2)}${p.unit&&p.unit!=="piece"?` per ${p.unit}`:""}`;
  info.querySelector("h2").after(price);
  if(readyToShip(p)&&p.quantity>0){
    const addButton=document.createElement("button");
    addButton.type="button";addButton.className="btn btn--lg add-to-cart";addButton.dataset.add=String(productIndex);addButton.textContent="Add to cart";
    addButton.addEventListener("click",()=>$("#productDialog").close());
    actions.append(addButton);
  }
  if(canRequestCustom(p)){
    const requestButton=document.createElement("button");
    requestButton.type="button";requestButton.className="btn btn--lg btn--outline";requestButton.textContent="Request a different size or fit";
    requestButton.onclick=()=>{$("#productDialog").close();openCustomRequest(p);};
    actions.append(requestButton);
  }
  if(actions.children.length)info.querySelector("dl").before(actions);
  mainImage.onerror=()=>{mainImage.onerror=null;mainImage.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(art(p,productIndex));};
  const productVideo=$("#productContent .product-video");
  const showVideo=play=>{
    if(!productVideo)return;
    // The video is only downloaded once a shopper asks for it.
    if(!productVideo.getAttribute("src"))productVideo.src=p.video;
    mainImage.hidden=true;productVideo.hidden=false;
    $("#productContent").querySelectorAll(".gallery-thumb").forEach(item=>item.setAttribute("aria-pressed",String(item.hasAttribute("data-video"))));
    if(play)productVideo.play().catch(()=>{});
  };
  $("#productDialog").addEventListener("close",()=>productVideo?.pause(),{once:true});
  $("#productContent").querySelectorAll(".gallery-thumb").forEach(thumb=>{
    thumb.onclick=()=>{
      if(thumb.hasAttribute("data-video"))return showVideo(true);
      if(productVideo){productVideo.pause();productVideo.hidden=true;mainImage.hidden=false;}
      const index=Number(thumb.dataset.image);
      mainImage.onerror=()=>{mainImage.onerror=null;mainImage.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(art(p,productIndex));};
      mainImage.src=images[index];
      mainImage.alt=`${p.alt||p.name} (${index+1} of ${images.length})`;
      $("#productContent").querySelectorAll(".gallery-thumb").forEach(item=>item.setAttribute("aria-pressed",String(item===thumb)));
    };
  });
  $("#productDialog").showModal();
}
$("#filters").onclick=e=>{if(e.target.classList.contains("chip"))show(e.target.textContent)};
["#filterSize","#filterAvailability","#filterFabric"].forEach(selector=>{$(selector).onchange=()=>show(selectedCategory);});
let searchTimer=null;
$("#shopSearch").addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>show(selectedCategory),150);});
$("#shopSort").onchange=()=>show(selectedCategory);
$("#clearRefinements").onclick=()=>{
  ["#filterSize","#filterAvailability","#filterFabric"].forEach(selector=>{$(selector).value="";});
  $("#shopSearch").value="";
  show("All");
};
window.addEventListener("store-catalog-refreshed",event=>{
  PRODUCTS=event.detail;
  updateFilterOptions();
  show(selectedCategory);
});
fetch("/api/products",{headers:{"Accept":"application/json"}})
  .then(response=>{if(!response.ok)throw new Error("The collection could not be loaded.");return response.json();})
  .then(products=>{
    if(!Array.isArray(products))throw new Error("The collection data is invalid.");
    PRODUCTS=products;
    window.storeCatalog=products; /* lets cart.js pick up the catalog if it starts after this event */
    window.dispatchEvent(new CustomEvent("store-catalog-loaded",{detail:products}));
    updateFilterOptions();
    const cats=["All",...new Set(PRODUCTS.flatMap(p=>[p.category,p.cat]))];
    $("#filters").innerHTML=cats.map(c=>`<button class="chip" type="button">${escapeHtml(c)}</button>`).join("");
    show("All");
    fillHero();
  })
  .catch(error=>{console.error(error);heroFallback();$("#products").removeAttribute("aria-busy");$("#filterResult").textContent="";$("#products").innerHTML=`<div class="empty-state"><h3>The collection could not be loaded</h3><p>Please check your connection and try again.</p><button class="btn" type="button" data-reload>Try again</button></div>`;$("#products [data-reload]").onclick=()=>location.reload();});

/* Hero: the "Just added" tile shows the newest in-stock piece, and a count of the collection. */
function fillHero(){
  const count=$("#pieceCount"),tile=$("#featureTile");
  const target=PRODUCTS.length,start=performance.now();
  const tick=now=>{const k=reduceMotion?1:Math.min(1,(now-start)/1100);count.textContent=String(Math.round(target*(1-(1-k)**3)));if(k<1)requestAnimationFrame(tick);};
  requestAnimationFrame(tick);
  const withPhoto=PRODUCTS.map((p,i)=>({p,i})).filter(({p})=>p.photo);
  const pick=[...withPhoto].reverse().find(({p})=>readyToShip(p)&&p.quantity>0)||withPhoto[withPhoto.length-1];
  if(!pick){tile.hidden=true;return;}
  const {p,i}=pick,price=`${SITE.currency}${Number.isInteger(p.price)?p.price:p.price.toFixed(2)}${p.unit&&p.unit!=="piece"?` / ${p.unit}`:""}`;
  $("#featureImg").src=p.photo;$("#featureImg").alt="";$("#featureImg").hidden=false;
  addImageFallback($("#featureImg"),i);
  $("#featureName").textContent=p.name;
  $("#featureMeta").textContent=`${price} · ${readyToShip(p)&&p.quantity>0?"Ready to ship":customMade(p)?"Made to order":"Sold out"}`;
  $("#featurePill").hidden=false;
  tile.disabled=false;tile.setAttribute("aria-label",`Just added: ${p.name}, ${price}. View details`);
  tile.onclick=()=>openProductDetails(i);
}
/* If the collection cannot load, the feature tile points to custom orders instead of loading forever. */
function heroFallback(){
  const tile=$("#featureTile");
  $("#featureImg").src="assets/custom-yarn-basket.webp";$("#featureImg").hidden=false;
  tile.querySelector(".tag").textContent="Made for you";
  $("#featureName").textContent="Request a custom piece";
  $("#featureMeta").textContent="Your size, colours and fabric";
  $("#featurePill").hidden=false;
  tile.disabled=false;tile.setAttribute("aria-label","Request a custom piece");
  tile.onclick=()=>openCustomRequest();
  $("#pieceCount").textContent="∞";
  $("#pieceCount").nextElementSibling.textContent="custom pieces, made to order";
}
$("#navSearch").onclick=()=>{
  $("#shop").scrollIntoView({behavior:reduceMotion?"auto":"smooth"});
  setTimeout(()=>$("#shopSearch").focus({preventScroll:true}),reduceMotion?0:450);
};
const headerBar=document.querySelector(".top");
const markScrolled=()=>headerBar.classList.toggle("is-scrolled",window.scrollY>8);
window.addEventListener("scroll",markScrolled,{passive:true});markScrolled();

let customSending=false;
function openCustomRequest(product=null){
  customProduct=product;
  const form=$("#customForm");form.reset();
  form.elements.customCategory.value=product?product.category:"";
  form.elements.customDesign.required=!product;
  $("#customDesignHint").textContent=product?"Optional for a piece from the collection.":"";
  $("#customProduct").hidden=!product;
  $("#customProduct").textContent=product?`Inspired by: ${product.name}`:"";
  form.hidden=false;$("#customNext").hidden=true;$("#customSubmit").disabled=true;
  $("#customMessage").textContent="Checking request availability...";
  $("#customDialog").showModal();
  fetch("/api/custom-requests/status").then(response=>{
    if(!response.ok)throw new Error("Custom request availability could not be checked.");
    return response.json();
  }).then(status=>{
    $("#customSubmit").disabled=!status.enabled;
    $("#customMessage").textContent=status.enabled?"":"Custom requests are not configured yet. Please contact the shop.";
  }).catch(error=>{console.error(error);$("#customMessage").textContent="Custom request availability could not be checked. Please try again later.";});
}
$("#openCustomRequest").onclick=()=>openCustomRequest();
document.querySelectorAll("[data-open-custom-request]").forEach(button=>{button.onclick=()=>openCustomRequest();});
document.querySelectorAll("[data-shop-category]").forEach(link=>{
  link.addEventListener("click",()=>{
    ["#filterSize","#filterAvailability","#filterFabric"].forEach(selector=>{$(selector).value="";});
    if(PRODUCTS.length)show(link.dataset.shopCategory);
  });
});
$("#customClose").onclick=()=>{if(!customSending)$("#customDialog").close();};
$("#customDialog").addEventListener("cancel",event=>{if(customSending)event.preventDefault();});
$("#customDialog").addEventListener("click",event=>{if(!customSending&&event.target===event.currentTarget)event.currentTarget.close();});
const readCustomFile=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve({type:file.type,data:reader.result.split(",")[1]});
  reader.onerror=()=>reject(new Error("A file could not be read. Please choose it again."));
  reader.readAsDataURL(file);
});
$("#customForm").onsubmit=async event=>{
  event.preventDefault();
  if(customSending)return;
  const form=event.currentTarget,files=[...form.elements.customMedia.files];
  if(!form.elements.customName.value.trim()||!form.elements.customMeasurements.value.trim()||(!customProduct&&!form.elements.customDesign.value.trim())){
    $("#customMessage").textContent="Please provide the requested details.";
    return;
  }
  if(files.length>4||files.reduce((sum,file)=>sum+file.size,0)>15*1024*1024){
    $("#customMessage").textContent="Choose up to 4 files totaling 15 MB or less.";
    return;
  }
  const request={
    name:form.elements.customName.value.trim(),email:form.elements.customEmail.value.trim(),
    category:form.elements.customCategory.value,product:customProduct?`${customProduct.name} (product ID: ${customProduct.id})`:"",
    design:form.elements.customDesign.value.trim(),measurements:form.elements.customMeasurements.value.trim(),media:[]
  };
  customSending=true;$("#customFields").disabled=true;$("#customClose").disabled=true;
  $("#customMessage").textContent="Sending your request...";
  try{
    for(const file of files)request.media.push(await readCustomFile(file));
    const response=await fetch("/api/custom-requests",{method:"POST",headers:{"Content-Type":"application/json","X-Custom-Request":"1"},body:JSON.stringify(request)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Email delivery could not be confirmed. Please try again or contact Esther.");
    if(result.saved!==true||typeof result.emailSent!=="boolean")throw new Error("The request response was invalid. Please contact Esther before resubmitting.");
    $("#customDelivery").textContent=result.emailSent?"Your request was saved and the email was accepted for delivery.":"Your request was saved, but email delivery could not be confirmed. The shop will retry the notification; please do not resubmit.";
    const lines=["Hi Esther, I'd like to request a custom piece.",`Name: ${request.name}`,`Email: ${request.email}`,`Category: ${request.category}`];
    if(request.product)lines.push(`Inspired by: ${request.product}`);
    if(request.design)lines.push(`Design details: ${request.design}`);
    lines.push(`Size, fit or measurements: ${request.measurements}`);
    const number=String(SITE.whatsapp),validNumber=/^[1-9]\d{6,14}$/.test(number)&&number!=="15555550123";
    $("#customWhatsApp").hidden=!validNumber;
    $("#customWhatsAppUnavailable").hidden=validNumber;
    if(validNumber)$("#customWhatsApp").href=wa(lines.join("\n\n"));
    form.hidden=true;$("#customNext").hidden=false;
  }catch(error){
    console.error(error);
    $("#customMessage").textContent=error instanceof TypeError||error instanceof SyntaxError?"We could not confirm whether your request was saved. Please contact Esther before resubmitting.":error.message;
  }
  finally{customSending=false;$("#customFields").disabled=false;$("#customClose").disabled=false;}
};

/* contact links */
$("#fWa").href=wa(); $("#fMail").href="mailto:"+SITE.email;
$("#fIg").href=SITE.instagram; $("#fFb").href=SITE.facebook; $("#yr").textContent=new Date().getFullYear();
/* Hide a social link until config.js has a real profile URL (not just the site's home page). */
[[$("#fIg"),SITE.instagram],[$("#fFb"),SITE.facebook]].forEach(([link,url])=>{
  let profile="";try{profile=new URL(url).pathname.replace(/\/+$/,"");}catch{}
  link.hidden=!profile;
});
$("#reviewLink").href=wa("Hi Esther, I'd love to leave a review about a piece I've purchased.\n\nMy review:\n");
$("#reviewLink").target="_blank";
$("#reviewLink").rel="noopener";
[$("#fIg"),$("#fFb")].forEach(a=>{a.target="_blank";a.rel="noopener"});

/* chat widget
   Prepared answers in four languages, with matching shop products and next-step buttons.
   Nothing typed here leaves the browser; the conversation is kept only for this tab (sessionStorage). */
const fab=$("#chatFab"),panel=$("#chatPanel"),log=$("#chatLog");
let chatLanguage=preferredChatLanguage(navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||"en"]);
const reduceMotion=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const chatStore={
  read(key){try{return JSON.parse(sessionStorage.getItem(key));}catch{return null;}},
  write(key,value){try{sessionStorage.setItem(key,JSON.stringify(value));}catch{}}
};
let chatHistory=Array.isArray(chatStore.read("th-chat"))?chatStore.read("th-chat").slice(-40):[];
const whatsappReady=()=>/^[1-9]\d{6,14}$/.test(String(SITE.whatsapp))&&String(SITE.whatsapp)!=="15555550123";
const emailReady=()=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(SITE.email)&&!/@example\.(com|org|net)$/i.test(SITE.email);
function actionsFor(topic){
  const contact=[whatsappReady()&&"whatsapp",emailReady()&&"email"].filter(Boolean);
  return ({custom:["custom"],collection:["shop"],stock:["shop"],price:["shop"],fabric:["shop"],
    order:[document.body.classList.contains("checkout-available")?"cart":"shop",...contact],
    delivery:contact,contact,fallback:contact})[topic]||[];
}
function runAction(action){
  if(action==="shop"){open(false);document.querySelector("#shop").scrollIntoView({behavior:reduceMotion?"auto":"smooth"});}
  else if(action==="custom"){open(false);openCustomRequest();}
  else if(action==="cart"){open(false);$("#openCart").click();}
}
function productCard(index){
  const p=PRODUCTS[index],ui=CHAT[chatLanguage].ui;if(!p)return null;
  const card=document.createElement("button");card.type="button";card.className="chat-product";
  const image=document.createElement("img");image.src=(p.images&&p.images[0])||p.photo||"";image.alt="";image.width=56;image.height=56;image.loading="lazy";
  const text=document.createElement("span");text.className="chat-product__text";
  const name=document.createElement("strong");name.textContent=p.name;
  const meta=document.createElement("span");
  const stock=readyToShip(p)&&p.quantity>0?`${p.quantity} ${ui.inStock}`:customMade(p)?ui.madeToOrder:ui.soldOut;
  meta.textContent=`${SITE.currency}${Number.isInteger(p.price)?p.price:p.price.toFixed(2)} · ${stock}`;
  text.append(name,meta);card.append(image,text);
  card.onclick=()=>{open(false,false);openProductDetails(index);};
  return card;
}
function render(entry,animate){
  const ui=CHAT[entry.lang]?.ui||CHAT.en.ui;
  const row=document.createElement("div");row.className="msg-row "+entry.who+(animate&&!reduceMotion?" is-new":"");
  if(entry.text){const bubble=document.createElement("div");bubble.className="msg "+entry.who;bubble.lang=entry.lang;bubble.textContent=entry.text;row.append(bubble);}
  if(entry.products?.length){
    const list=document.createElement("div");list.className="chat-products";
    const intro=document.createElement("p");intro.className="chat-products__intro";intro.lang=entry.lang;intro.textContent=ui.found;list.append(intro);
    entry.products.map(id=>PRODUCTS.findIndex(product=>product.id===id)).filter(index=>index>=0).forEach(index=>{const card=productCard(index);if(card)list.append(card);});
    if(list.children.length>1)row.append(list);
  }
  if(entry.actions?.length){
    const bar=document.createElement("div");bar.className="chat-actions";
    for(const action of entry.actions){
      let control;
      if(action==="whatsapp"||action==="email"){
        control=document.createElement("a");control.href=action==="whatsapp"?wa("Hi Esther, I have a question about your shop."):"mailto:"+SITE.email;
        if(action==="whatsapp"){control.target="_blank";control.rel="noopener";}
      }else{control=document.createElement("button");control.type="button";control.onclick=()=>runAction(action);}
      control.className="chat-action chat-action--"+action;control.lang=entry.lang;control.textContent=ui.actions[action];bar.append(control);
    }
    row.append(bar);
  }
  log.append(row);log.scrollTop=log.scrollHeight;
}
function add(entry){chatHistory.push(entry);chatHistory=chatHistory.slice(-40);chatStore.write("th-chat",chatHistory);render(entry,true);}
function showTyping(){
  const row=document.createElement("div");row.className="msg-row bot typing-row";
  row.innerHTML='<div class="msg bot typing" role="img"><span></span><span></span><span></span></div>';
  row.firstChild.setAttribute("aria-label",CHAT[chatLanguage].ui.typing);
  log.append(row);log.scrollTop=log.scrollHeight;return row;
}
function ask(q,topic){
  q=q.trim();if(!q)return;
  if(!topic){
    const detected=detectChatLanguage(q);
    if(detected&&detected!==chatLanguage){setChatLanguage(detected);$("#chatLanguageStatus").textContent=CHAT[detected].detected;}
  }
  const locale=CHAT[chatLanguage],language=chatLanguage;
  add({who:"me",text:q,lang:language});
  const found=topic||findChatTopic(locale,q);
  const products=!topic&&[null,"collection","stock","price","fabric","order"].includes(found)?findChatProducts(PRODUCTS,q).map(index=>PRODUCTS[index].id):[];
  const reply={who:"bot",lang:language,text:found?locale.answers[found]:products.length?"":locale.fallback,products,actions:actionsFor(found||(products.length?"collection":"fallback"))};
  if(reduceMotion)return add(reply);
  const typing=showTyping();
  setTimeout(()=>{typing.remove();add(reply);},Math.min(1100,450+reply.text.length*4));
}
function setChatLanguage(language){
  chatLanguage=language;const locale=CHAT[language];panel.lang=language;
  $("#chatLanguage").value=language;$("#chatLanguageStatus").textContent="";
  panel.setAttribute("aria-label",locale.title);fab.setAttribute("aria-label",locale.title);
  $("#chatSubtitle").textContent=locale.subtitle;$("#chatLanguageLabel").textContent=locale.language;
  $("#chatRestart").setAttribute("aria-label",locale.ui.restart);
  $("#chatInputLabel").textContent=locale.inputLabel;$("#chatIn").placeholder=locale.placeholder;
  $("#chatSend").setAttribute("aria-label",locale.send);
  $("#chatTeaserOpen").textContent=locale.ui.teaser;$("#chatTeaserClose").setAttribute("aria-label",locale.ui.dismiss);
  $("#chips").replaceChildren(...locale.chips.map(([topic,label])=>{
    const button=document.createElement("button");button.className="chip";button.type="button";button.dataset.topic=topic;button.textContent=label;return button;
  }));
  chatStore.write("th-chat-language",language);
}
function greet(){if(!chatHistory.length)add({who:"bot",lang:chatLanguage,text:CHAT[chatLanguage].greeting});}
function open(o,returnFocus=true){
  panel.hidden=!o;fab.setAttribute("aria-expanded",String(o));fab.setAttribute("aria-label",o?CHAT[chatLanguage].close:CHAT[chatLanguage].title);document.body.classList.toggle("chat-open",o);
  hideTeaser(true);
  if(o){greet();log.scrollTop=log.scrollHeight;if(!window.matchMedia("(pointer: coarse)").matches)$("#chatIn").focus();}
  else if(returnFocus)fab.focus();
}
fab.onclick=()=>open(panel.hidden);
$("#chatRestart").onclick=()=>{chatHistory=[];chatStore.write("th-chat",chatHistory);log.replaceChildren();greet();$("#chatIn").focus();};
panel.addEventListener("keydown",e=>{if(e.key==="Escape")open(false)});
$("#chatLanguage").onchange=e=>setChatLanguage(e.target.value);
$("#chips").onclick=e=>{if(e.target.classList.contains("chip"))ask(e.target.textContent,e.target.dataset.topic)};
$("#chatForm").onsubmit=e=>{e.preventDefault();ask($("#chatIn").value);$("#chatIn").value="";};

/* A one-time hint beside the chat button, shown once per visit after a short pause. */
function hideTeaser(remember){$("#chatTeaser").hidden=true;if(remember)chatStore.write("th-chat-teased",true);}
$("#chatTeaserOpen").onclick=()=>open(true);
$("#chatTeaserClose").onclick=()=>hideTeaser(true);
if(!chatStore.read("th-chat-teased")&&!chatHistory.length&&typeof setTimeout==="function"){
  setTimeout(()=>{if(panel.hidden&&!chatStore.read("th-chat-teased")){$("#chatTeaser").hidden=false;chatStore.write("th-chat-teased",true);}},9000);
}
const savedLanguage=chatStore.read("th-chat-language");
setChatLanguage(Object.hasOwn(CHAT,savedLanguage)?savedLanguage:chatLanguage);
// Product suggestions need the catalog, so the saved conversation is drawn once it has loaded.
const drawHistory=()=>{log.replaceChildren();chatHistory.forEach(entry=>render(entry,false));};
drawHistory();
window.addEventListener("store-catalog-loaded",drawHistory);

const menuToggle=$("#menuToggle"),topHeader=document.querySelector(".top");
function setMenuOpen(isOpen,restoreFocus=false){
  menuToggle.setAttribute("aria-expanded",String(isOpen));
  menuToggle.setAttribute("aria-label",isOpen?"Close menu":"Open menu");
  $(".menu-label").textContent=isOpen?"Close":"Menu";
  topHeader.classList.toggle("menu-open",isOpen);
  if(isOpen)$("#mainNav").querySelector("a").focus();
  else if(restoreFocus)menuToggle.focus();
}
menuToggle.onclick=()=>setMenuOpen(menuToggle.getAttribute("aria-expanded")!=="true");
$("#mainNav").addEventListener("click",e=>{
  if(e.target.closest("a"))setMenuOpen(false);
});
document.addEventListener("click",e=>{
  if(menuToggle.getAttribute("aria-expanded")==="true"&&!topHeader.contains(e.target))setMenuOpen(false);
});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&menuToggle.getAttribute("aria-expanded")==="true")setMenuOpen(false,true);
});

const policyText={
  content:`<h2>Content policy</h2><p>Images, branding and written content on this website belong to Thread &amp; Heritage by Esther unless otherwise credited. Product photos are used to show the current collection.</p><p>Each finished piece is subject to its individual care and safety labels.</p>`,
  refund:`<h2>Refund policy</h2><p>Please contact Esther within 7 days of delivery if an item is damaged or incorrect, and include photographs. Refunds or replacements are considered when a fault is confirmed. Please review the product description and availability before contacting Esther about a purchase.</p>`,
  privacy:`<h2>Privacy policy</h2><p>This site stores your privacy preference in your browser and uses an essential session cookie for administrator sign-in. When checkout is enabled, order and shipping details are used to process and fulfil purchases. Stripe processes payment information, UPS provides shipping rates, and the shop's email provider sends order confirmations and shipping emails.</p><p>Custom request details and uploaded photos or videos are stored privately for Esther and sent through the shop's email provider. If you choose to open WhatsApp, the request details are passed to WhatsApp; files must be attached there separately.</p><p>Contact Esther for questions about your personal information.</p>`
};
document.querySelectorAll("[data-policy]").forEach(button=>{
  button.onclick=()=>{
    $("#policyContent").innerHTML=policyText[button.dataset.policy];
    $("#policyDialog").showModal();
  };
});
$("#policyClose").onclick=()=>$("#policyDialog").close();
$("#policyDialog").addEventListener("click",e=>{
  if(e.target===e.currentTarget)e.currentTarget.close();
});
$("#productClose").onclick=()=>$("#productDialog").close();
$("#productDialog").addEventListener("click",e=>{
  if(e.target===e.currentTarget)e.currentTarget.close();
});
if(!localStorage.getItem("threadHeritagePrivacyChoice")){
  $("#cookieBanner").hidden=false;
}
$("#cookieAccept").onclick=()=>{
  localStorage.setItem("threadHeritagePrivacyChoice","essential");
  $("#cookieBanner").hidden=true;
};
$("#cookieDetails").onclick=()=>{
  $("#policyContent").innerHTML=policyText.privacy;
  $("#policyDialog").showModal();
};

if(!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
  document.documentElement.classList.add("reveal-ready");
  observeReveals();
}
})();
