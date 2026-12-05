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
  const id="p"+i, a=p.a||"#f2eee4", b=p.b||"#b85f45", pattern=p.pattern||"granny", pats={
    v:`<path d="M0 6l7 8 7-8M0 20l7 8 7-8" fill="none" stroke="${b}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
    granny:`<circle cx="10" cy="10" r="6" fill="none" stroke="${b}" stroke-width="3"/><circle cx="10" cy="10" r="1.5" fill="${b}"/>`,
    rib:`<path d="M5 0v20M15 0v20" stroke="${b}" stroke-width="4" stroke-linecap="round" opacity=".85"/>`,
    mesh:`<path d="M0 10h20M10 0v20" stroke="${b}" stroke-width="2.5"/><circle cx="10" cy="10" r="3" fill="${b}"/>`};
  const size=pattern==="v"?"14 28":"20 20";
  return `<svg class="art" viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Decorative yarn pattern for ${escapeHtml(p.name)}."><defs><pattern id="${id}" width="${size.split(" ")[0]}" height="${size.split(" ")[1]}" patternUnits="userSpaceOnUse">${pats[pattern]||pats.granny}</pattern></defs><rect width="320" height="240" fill="${a}"/><rect width="320" height="240" fill="url(#${id})"/></svg>`;
}
const photo=(p,i)=>`<img class="art" src="${escapeHtml(p.photo)}" alt="${escapeHtml(p.alt||p.name)}" data-product-index="${i}" loading="lazy">`;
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
  const filtered=PRODUCTS.map((p,i)=>({p,i})).filter(({p})=>productMatchesFilters(p,filters));
  $("#filterResult").textContent=`${filtered.length} ${filtered.length===1?"product":"products"} found.`;
  const money=p=>`${escapeHtml(SITE.currency)}${Number.isInteger(p.price)?p.price:p.price.toFixed(2)}`;
  const stockLabel=p=>canShip(p)?`${p.quantity} in stock`:customMade(p)?"Made to order":"Sold out";
  const stockTone=p=>canShip(p)?"badge--success":customMade(p)?"badge--info":"badge--critical";
  $("#products").innerHTML=filtered.map(({p,i})=>`
  <article class="prod reveal${canShip(p)||customMade(p)?"":" prod--soldout"}">
    <div class="prod-media"><button class="product-image-button" type="button" data-detail="${i}" aria-label="View ${escapeHtml(p.name)} details">${p.photo?photo(p,i):art(p,i)}</button><span class="badge ${stockTone(p)} prod-badge">${escapeHtml(stockLabel(p))}</span></div>
    <div class="body">
      <p class="prod-cat">${escapeHtml(p.cat||p.category)}</p>
      <h3><button class="product-title-button" type="button" data-detail="${i}">${escapeHtml(p.name)}</button></h3>
      <p class="prod-price">${money(p)}${p.unit&&p.unit!=="piece"?`<small> per ${escapeHtml(p.unit)}</small>`:""}</p>
      ${canShip(p)?`<button class="btn btn--outline add-to-cart" type="button" data-add="${i}">Add to cart</button>`:customMade(p)&&canRequestCustom(p)?`<button class="btn btn--outline" type="button" data-request="${i}">Request this piece</button>`:""}
    </div>
  </article>`).join("")||`<div class="empty-state"><h3>No pieces match these filters</h3><p>Try another category or clear the filters to see the whole collection.</p><div class="empty-actions"><button class="btn btn--outline" type="button" data-clear-filters>Clear filters</button><button class="btn" type="button" data-open-custom>Request a custom piece</button></div></div>`;
  $("#products").removeAttribute("aria-busy");
  $("#products").querySelector("[data-clear-filters]")?.addEventListener("click",()=>$("#clearRefinements").click());
  $("#products").querySelector("[data-open-custom]")?.addEventListener("click",()=>openCustomRequest());
  $("#products").querySelectorAll("[data-request]").forEach(button=>{button.onclick=()=>openCustomRequest(PRODUCTS[Number(button.dataset.request)]);});
  $("#products").querySelectorAll("img[data-product-index]").forEach(image=>addImageFallback(image,Number(image.dataset.productIndex)));
  document.querySelectorAll("[data-detail]").forEach(button=>{
    button.onclick=()=>{
      const productIndex=Number(button.dataset.detail), p=PRODUCTS[productIndex];
      const images=p.images&&p.images.length?p.images:[p.photo];
      $("#productContent").innerHTML=`<div class="product-layout"><div class="product-gallery"><img class="product-main-image" src="${escapeHtml(images[0])}" alt="${escapeHtml(p.alt||p.name)}" width="800" height="800">${images.length>1?`<div class="gallery-thumbnails" role="group" aria-label="Product photos">${images.map((url,index)=>`<button type="button" class="gallery-thumb" data-image="${index}" aria-label="View photo ${index+1} of ${images.length}" aria-pressed="${index===0}"><img src="${escapeHtml(url)}" alt="" loading="lazy"></button>`).join("")}</div>`:""}</div><div class="product-info"><p class="eyebrow">${escapeHtml(p.category)} · ${escapeHtml(p.cat)}</p><h2>${escapeHtml(p.name)}</h2><p>${escapeHtml(p.desc)}</p><dl><dt>Availability</dt><dd>${escapeHtml(availabilityText(p))}</dd>${p.unit&&p.unit!=="piece"?`<dt>Selling unit</dt><dd>${escapeHtml(p.unit)} · ${escapeHtml(SITE.currency)}${Number.isInteger(p.price)?p.price:p.price.toFixed(2)} per ${escapeHtml(p.unit)}</dd>`:""}<dt>Materials</dt><dd>${escapeHtml(p.fibre)}</dd><dt>Size</dt><dd>${escapeHtml(p.size)}</dd>${p.gender?`<dt>Gender / intended wearer</dt><dd>${escapeHtml(p.gender)}</dd>`:""}<dt>Care</dt><dd>${escapeHtml(p.care)}</dd><dt>Allergens</dt><dd>${escapeHtml(p.allergens)}</dd></dl></div></div>`;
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
      $("#productContent").querySelectorAll(".gallery-thumb").forEach(thumb=>{
        thumb.onclick=()=>{
          const index=Number(thumb.dataset.image);
          mainImage.onerror=()=>{mainImage.onerror=null;mainImage.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(art(p,productIndex));};
          mainImage.src=images[index];
          mainImage.alt=`${p.alt||p.name} (${index+1} of ${images.length})`;
          $("#productContent").querySelectorAll(".gallery-thumb").forEach(item=>item.setAttribute("aria-pressed",String(item===thumb)));
        };
      });
      $("#productDialog").showModal();
    };
  });
  document.querySelectorAll("#filters .chip").forEach(c=>c.setAttribute("aria-pressed",c.textContent===cat));
  observeReveals();
}
$("#filters").onclick=e=>{if(e.target.classList.contains("chip"))show(e.target.textContent)};
["#filterSize","#filterAvailability","#filterFabric"].forEach(selector=>{$(selector).onchange=()=>show(selectedCategory);});
$("#clearRefinements").onclick=()=>{
  ["#filterSize","#filterAvailability","#filterFabric"].forEach(selector=>{$(selector).value="";});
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
  })
  .catch(error=>{console.error(error);$("#products").removeAttribute("aria-busy");$("#filterResult").textContent="";$("#products").innerHTML=`<div class="empty-state"><h3>The collection could not be loaded</h3><p>Please check your connection and try again.</p><button class="btn" type="button" data-reload>Try again</button></div>`;$("#products [data-reload]").onclick=()=>location.reload();});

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
$("#reviewLink").href=wa("Hi Esther, I'd love to leave a review about a piece I've purchased.\n\nMy review:\n");
$("#reviewLink").target="_blank";
$("#reviewLink").rel="noopener";
[$("#fIg"),$("#fFb")].forEach(a=>{a.target="_blank";a.rel="noopener"});

/* chat widget */
const fab=$("#chatFab"),panel=$("#chatPanel"),log=$("#chatLog");let started=false,chatLanguage=preferredChatLanguage(navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||"en"]);
function add(t,who){const d=document.createElement("div");d.className="msg "+who;d.lang=chatLanguage;d.textContent=t;log.appendChild(d);log.scrollTop=log.scrollHeight;}
function ask(q,topic){
  if(!q.trim())return;
  if(!topic){
    const detected=detectChatLanguage(q);
    if(detected&&detected!==chatLanguage){setChatLanguage(detected);$("#chatLanguageStatus").textContent=CHAT[detected].detected;}
  }
  const locale=CHAT[chatLanguage];add(q,"me");add(locale.answers[topic]||findChatAnswer(locale,q),"bot");
}
function setChatLanguage(language){
  chatLanguage=language;const locale=CHAT[language];panel.lang=language;
  $("#chatLanguage").value=language;$("#chatLanguageStatus").textContent="";
  panel.setAttribute("aria-label",locale.title);fab.setAttribute("aria-label",locale.title);
  $("#chatSubtitle").textContent=locale.subtitle;$("#chatLanguageLabel").textContent=locale.language;
  $("#chatClose").setAttribute("aria-label",locale.close);
  $("#chatInputLabel").textContent=locale.inputLabel;$("#chatIn").placeholder=locale.placeholder;
  $("#chatSend").textContent=locale.send;
  $("#chips").replaceChildren(...locale.chips.map(([topic,label])=>{
    const button=document.createElement("button");button.className="chip";button.type="button";button.dataset.topic=topic;button.textContent=label;return button;
  }));
}
function open(o){panel.hidden=!o;fab.setAttribute("aria-expanded",o);if(o){if(!started){started=true;add(CHAT[chatLanguage].greeting,"bot");}$("#chatIn").focus();}else fab.focus();}
fab.onclick=()=>open(panel.hidden);$("#chatClose").onclick=()=>open(false);
panel.addEventListener("keydown",e=>{if(e.key==="Escape")open(false)});
$("#chatLanguage").onchange=e=>setChatLanguage(e.target.value);
$("#chips").onclick=e=>{if(e.target.classList.contains("chip"))ask(e.target.textContent,e.target.dataset.topic)};
$("#chatForm").onsubmit=e=>{e.preventDefault();ask($("#chatIn").value);$("#chatIn").value="";};
setChatLanguage(chatLanguage);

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
