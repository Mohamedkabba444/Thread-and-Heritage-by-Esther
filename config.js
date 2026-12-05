/* ============================================================
   THREAD & HERITAGE BY ESTHER - storefront settings and initial catalog
   Edit contact links here. Manage catalog items in the admin page.
   ============================================================ */
const SITE = {
  business: "Thread & Heritage by Esther",
  currency: "$",                       // change to £, €, R, etc.
  whatsapp: "12404246906",             // country code + number, digits only
  email: "esthermbita26@gmail.com",
  instagram: "https://instagram.com/", // PLACEHOLDER
  facebook: "https://facebook.com/"    // PLACEHOLDER
};

/* Initial catalog, used only when no saved catalog exists. */
const INITIAL_PRODUCTS = [
  {name:"Crochet Flower Crossbody",cat:"Bags",photo:"https://images.pexels.com/photos/30224898/pexels-photo-30224898.jpeg?auto=compress&w=800",desc:"A crochet crossbody bag with a floral accent.",price:18.61},
  {name:"Granny Square Tote",cat:"Bags",photo:"https://images.pexels.com/photos/33853684/pexels-photo-33853684.jpeg?auto=compress&w=800",desc:"A floral granny-square shoulder tote with a lining and zip.",price:39},
  {name:"Crochet Beach Handbag",cat:"Bags",photo:"https://images.pexels.com/photos/33207480/pexels-photo-33207480.jpeg?auto=compress&w=800",desc:"An open-weave beach bag with a wooden handle.",size:"Approximately 14.17 × 7.87 in",price:20.98},
  {name:"Crochet Mini Crossbody",cat:"Bags",photo:"https://images.pexels.com/photos/25469611/pexels-photo-25469611.jpeg?auto=compress&w=800",desc:"A small crochet shoulder bag for everyday essentials.",price:39.99},
  {name:"Crochet Shoulder Bag",cat:"Bags",photo:"https://images.pexels.com/photos/30859912/pexels-photo-30859912.jpeg?auto=compress&w=800",desc:"A crochet shoulder bag with a chain strap.",price:35.99},
  {name:"Slouchy Crochet Beanie Set",cat:"Hats",photo:"https://images.pexels.com/photos/39798660/pexels-photo-39798660.jpeg?auto=compress&w=800",desc:"A set of three slouchy crochet beanies.",materials:"Cotton",fibre:"Cotton; exact composition not specified",price:14.99},
  {name:"Ruffled Crochet Bucket Hat Set",cat:"Hats",photo:"https://images.pexels.com/photos/39798670/pexels-photo-39798670.jpeg?auto=compress&w=800",desc:"A pair of foldable crochet hats with ruffled brims.",size:"One size fits most",price:12.99},
  {name:"Floral Fringe Crochet Shawl",cat:"Scarves",photo:"https://images.pexels.com/photos/39207514/pexels-photo-39207514.jpeg?auto=compress&w=800",desc:"A crochet shawl with a floral motif and fringed edges.",price:29.07},
  {name:"Fringed Crochet Poncho",cat:"Scarves",photo:"https://images.pexels.com/photos/39207514/pexels-photo-39207514.jpeg?auto=compress&w=800",desc:"A fringed crochet poncho to layer over an outfit.",size:"One size",price:77.68},
  {name:"Crochet Fishnet Scarf",cat:"Scarves",photo:"https://images.pexels.com/photos/39207514/pexels-photo-39207514.jpeg?auto=compress&w=800",desc:"An openwork crochet scarf finished with pom-pom details.",price:11.95},
  {name:"Ruffle Sleeve Print Maxi Dress",cat:"African Wear",photo:"https://images.pexels.com/photos/39650792/pexels-photo-39650792.jpeg?auto=compress&w=800",images:["https://images.pexels.com/photos/39650792/pexels-photo-39650792.jpeg?auto=compress&w=800","https://images.pexels.com/photos/39650793/pexels-photo-39650793.jpeg?auto=compress&w=800"],desc:"An African-print maxi dress with a V-neck and ruffle sleeves.",price:59.82},
  {name:"Square Neck Wax Print Dress",cat:"African Wear",photo:"https://images.pexels.com/photos/30088728/pexels-photo-30088728.jpeg?auto=compress&w=800",desc:"A sleeveless African wax-print dress with a square neckline.",price:44.88},
  {name:"Kente Print Kaftan",cat:"African Wear",photo:"https://images.pexels.com/photos/32289598/pexels-photo-32289598.jpeg?auto=compress&w=800",desc:"A loose African-print maxi kaftan with a V-neck.",price:29.99},
  {name:"Ankara Mermaid Dress",cat:"African Wear",photo:"https://images.pexels.com/photos/7810124/pexels-photo-7810124.png?auto=compress&w=800",desc:"A long Ankara-print dress with a fitted bodice and matching headwrap.",materials:"Cotton",fibre:"Cotton; exact composition not specified",price:49},
  {name:"Lantern Sleeve Ankara Dress",cat:"African Wear",photo:"https://images.pexels.com/photos/18853893/pexels-photo-18853893.jpeg?auto=compress&w=800",desc:"An A-line Ankara-print dress with lantern sleeves, belt and pockets.",price:39.99},
  {name:"Ankara A-Line Maxi Skirt",cat:"African Wear",photo:"https://images.pexels.com/photos/14093493/pexels-photo-14093493.jpeg?auto=compress&w=800",desc:"A long, high-waisted African-print skirt with an A-line shape.",price:34.66},
  {name:"High-Waisted Ankara Skirt",cat:"African Wear",photo:"https://images.pexels.com/photos/7755668/pexels-photo-7755668.jpeg?auto=compress&w=800",desc:"A long Ankara-print skirt with a high waist.",price:32.99},
  {name:"Casual African Print Skirt",cat:"African Wear",photo:"https://images.pexels.com/photos/12024852/pexels-photo-12024852.jpeg?auto=compress&w=800",desc:"A long, high-waisted printed skirt for everyday styling.",price:42.89},
  {name:"Men's Wax Print Shirt",cat:"African Wear",gender:"Men",photo:"https://images.pexels.com/photos/36659832/pexels-photo-36659832.jpeg?auto=compress&w=800",desc:"A short-sleeve button-down shirt in an African wax print.",price:23.99},
  {name:"Men's Dashiki Tunic",cat:"African Wear",gender:"Men",photo:"https://images.pexels.com/photos/14440189/pexels-photo-14440189.jpeg?auto=compress&w=800",desc:"A loose, short-sleeve dashiki-style tunic.",size:"XXL",price:10.06}
].map(product=>({
  quantity:1, unit:"piece", fulfillment:["Ready-to-Ship"], gender:"Women", materials:product.cat==="African Wear"?"Printed fabric":"Yarn",
  fibre:"Exact material not specified", size:"Size not specified",
  care:"Care not specified; follow the item's care label.", allergens:"Not specified",
  ...product
}));

function productHasFulfillment(product,option){
  const fulfillment=Array.isArray(product.fulfillment)&&product.fulfillment.length?product.fulfillment:["Ready-to-Ship"];
  return fulfillment.includes(option);
}
function productMatchesFilters(product,{category,size,availability,fabricType}){
  const equal=(left,right)=>String(left||"").trim().toLocaleLowerCase()===right.trim().toLocaleLowerCase();
  return (category==="All"||product.category===category||product.cat===category)&&
    (!size||equal(product.size,size))&&(!fabricType||equal(product.fabricType,fabricType))&&
    (!availability||(availability==="ready"?productHasFulfillment(product,"Ready-to-Ship")&&product.quantity>0:
      availability==="custom"&&productHasFulfillment(product,"Custom-Made")));
}

/* Prepared chat answers and topic keywords, maintained independently in each language. */
const CHAT = {
  en:{
    ui:{typing:"Thread & Heritage is typing",restart:"Start a new chat",found:"Here's what I found in the shop:",inStock:"in stock",madeToOrder:"Made to order",soldOut:"Sold out",teaser:"Questions about sizes, fabrics or custom pieces? Ask here.",dismiss:"Dismiss",
      actions:{shop:"Browse the collection",custom:"Request a custom piece",cart:"View your cart",whatsapp:"Message Esther on WhatsApp",email:"Email Esther"}},
    subtitle:"Prepared answers about the shop",title:"Chat with Thread & Heritage by Esther",language:"Language",detected:"Language detected: English.",close:"Close chat",inputLabel:"Your message",placeholder:"Type a question...",send:"Send",
    greeting:"Hello! I can share prepared answers about Esther's shop. Choose a topic or ask a question.",
    fallback:"I don't have a prepared answer for that. Please contact Esther using the WhatsApp or email links in the footer.",
    chips:[["collection","Collection"],["stock","Availability"],["fabric","Fabric"],["custom","Custom pieces"],["price","Prices"],["care","Care"]],
    answers:{
      custom:"For a different size or fit, open a crochet or sewn product and select “Request a different size or fit.” For an inspiration design, use “Request a custom piece.” Add your measurements and optional photos or videos. Esther will discuss the details and price with you.",
      fabric:"Unsewn African fabrics may be listed by the yard, meter, or bolt. Check each listing for its selling unit, price, and available quantity.",
      stock:"Each listing shows whether it is ready to ship, custom-made, or both. Ready-to-ship listings show the available stock.",
      order:"Available ready-to-ship items can be added to the cart. Checkout availability and the final total are shown during checkout. Contact Esther if you need help.",
      price:"Each listing shows its price and, for unsewn fabric, its selling unit. Contact Esther about pricing for a custom request.",
      delivery:"Contact Esther using the WhatsApp or email links in the footer for delivery questions. Shipping options and costs, when available, are shown at checkout.",
      care:"Care varies by item. Open the product details and follow that piece's care instructions.",
      collection:"Esther's collection includes handmade crochet, sewn African-fabric pieces, and unsewn African fabrics. Browse the collection to see current items.",
      contact:"You can contact Esther using the WhatsApp or email links in the footer.",
      greeting:"Hello! What would you like to know about the shop?",
      thanks:"You're welcome!"
    },
    keys:{
      custom:["custom","bespoke","different size","different fit","size","measurement","inspiration","photo","picture","video","design"],
      fabric:["unsewn","fabric","yard","meter","metre","bolt","cloth"],
      stock:["stock","available","availability","sold out","quantity","ready to ship","in stock"],
      order:["buy","purchase","order","checkout","cart","payment","pay"],
      price:["price","cost","how much","pricing","expensive"],
      delivery:["deliver","shipping","ship","postage","pickup","collect"],
      care:["care","wash","clean","dry","shrink","iron"],
      collection:["product","collection","crochet","african","ankara","kente","dress","skirt","bag","hat","scarf","shop","business"],
      contact:["contact","whatsapp","email","reach","talk"],
      greeting:["hi","hello","hey"],thanks:["thank","thanks"]
    }
  },
  fr:{
    ui:{typing:"Thread & Heritage écrit",restart:"Nouvelle discussion",found:"Voici ce que j'ai trouvé dans la boutique :",inStock:"en stock",madeToOrder:"Sur commande",soldOut:"Épuisé",teaser:"Une question sur les tailles, les tissus ou le sur-mesure ? Posez-la ici.",dismiss:"Fermer",
      actions:{shop:"Voir la collection",custom:"Demander une pièce sur mesure",cart:"Voir votre panier",whatsapp:"Écrire à Esther sur WhatsApp",email:"Envoyer un e-mail à Esther"}},
    subtitle:"Réponses préparées sur la boutique",title:"Discuter avec Thread & Heritage by Esther",language:"Langue",detected:"Langue détectée : français.",close:"Fermer la discussion",inputLabel:"Votre message",placeholder:"Posez une question...",send:"Envoyer",
    greeting:"Bonjour ! Je peux partager des réponses préparées sur la boutique d'Esther. Choisissez un sujet ou posez une question.",
    fallback:"Je n'ai pas de réponse préparée à cette question. Contactez Esther avec les liens WhatsApp ou e-mail en bas de page.",
    chips:[["collection","Collection"],["stock","Disponibilité"],["fabric","Tissus"],["custom","Sur mesure"],["price","Prix"],["care","Entretien"]],
    answers:{
      custom:"Pour une autre taille ou coupe, ouvrez un article au crochet ou cousu et choisissez « Request a different size or fit ». Pour un modèle d'inspiration, utilisez « Request a custom piece ». Ajoutez vos mesures et, si vous le souhaitez, des photos ou vidéos. Esther discutera des détails et du prix avec vous.",
      fabric:"Les tissus africains non cousus peuvent être vendus au yard, au mètre ou au rouleau. Consultez chaque fiche pour l'unité de vente, le prix et la quantité disponible.",
      stock:"Chaque fiche indique si l'article est prêt à expédier, fait sur mesure, ou les deux. Le stock prêt à expédier est indiqué sur la fiche.",
      order:"Les articles disponibles prêts à expédier peuvent être ajoutés au panier. La disponibilité du paiement et le total final sont indiqués lors du paiement. Contactez Esther si vous avez besoin d'aide.",
      price:"Chaque fiche indique le prix et, pour les tissus non cousus, l'unité de vente. Contactez Esther pour le prix d'une demande sur mesure.",
      delivery:"Contactez Esther via les liens WhatsApp ou e-mail en bas de page pour les questions de livraison. Les options et frais de livraison disponibles sont indiqués au paiement.",
      care:"L'entretien varie selon l'article. Ouvrez la fiche du produit et suivez ses instructions d'entretien.",
      collection:"La collection d'Esther comprend du crochet fait main, des pièces cousues en tissu africain et des tissus africains non cousus. Parcourez la collection pour voir les articles actuels.",
      contact:"Vous pouvez contacter Esther via les liens WhatsApp ou e-mail en bas de page.",
      greeting:"Bonjour ! Que souhaitez-vous savoir sur la boutique ?",thanks:"Avec plaisir !"
    },
    keys:{
      custom:["sur mesure","personnalis","autre taille","taille","mesure","ajustement","inspiration","photo","image","video","modele"],
      fabric:["tissu","non cousu","yard","metre","rouleau","etoffe"],
      stock:["stock","disponib","epuise","quantite","pret a expedier"],
      order:["acheter","achat","commande","commander","panier","paiement","payer"],
      price:["prix","cout","combien","tarif"],
      delivery:["livraison","livrer","expedition","expedier","envoi","retrait"],
      care:["entretien","laver","lavage","nettoyer","secher","repasser"],
      collection:["collection","produit","crochet","africain","ankara","robe","jupe","sac","boutique","entreprise"],
      contact:["contact","whatsapp","email","courriel","joindre"],
      greeting:["bonjour","salut","bonsoir"],thanks:["merci"]
    }
  },
  es:{
    ui:{typing:"Thread & Heritage está escribiendo",restart:"Nueva conversación",found:"Esto es lo que encontré en la tienda:",inStock:"disponibles",madeToOrder:"Por encargo",soldOut:"Agotado",teaser:"¿Preguntas sobre tallas, telas o piezas a medida? Pregunta aquí.",dismiss:"Cerrar",
      actions:{shop:"Ver la colección",custom:"Pedir una pieza a medida",cart:"Ver tu carrito",whatsapp:"Escribir a Esther por WhatsApp",email:"Enviar un correo a Esther"}},
    subtitle:"Respuestas preparadas sobre la tienda",title:"Chat con Thread & Heritage by Esther",language:"Idioma",detected:"Idioma detectado: español.",close:"Cerrar chat",inputLabel:"Tu mensaje",placeholder:"Escribe una pregunta...",send:"Enviar",
    greeting:"¡Hola! Puedo compartir respuestas preparadas sobre la tienda de Esther. Elige un tema o haz una pregunta.",
    fallback:"No tengo una respuesta preparada para eso. Contacta con Esther mediante los enlaces de WhatsApp o correo al pie de página.",
    chips:[["collection","Colección"],["stock","Disponibilidad"],["fabric","Telas"],["custom","A medida"],["price","Precios"],["care","Cuidados"]],
    answers:{
      custom:"Para otra talla o ajuste, abre un producto de crochet o confección y selecciona «Request a different size or fit». Para un diseño de inspiración, usa «Request a custom piece». Añade tus medidas y, si quieres, fotos o vídeos. Esther hablará contigo sobre los detalles y el precio.",
      fabric:"Las telas africanas sin confeccionar pueden venderse por yarda, metro o rollo. Consulta cada ficha para ver la unidad de venta, el precio y la cantidad disponible.",
      stock:"Cada ficha indica si el artículo está listo para enviar, hecho a medida o ambas opciones. La ficha muestra las existencias listas para enviar.",
      order:"Puedes añadir al carrito los artículos disponibles listos para enviar. La disponibilidad del pago y el total final se muestran al finalizar la compra. Contacta con Esther si necesitas ayuda.",
      price:"Cada ficha muestra el precio y, para las telas sin confeccionar, la unidad de venta. Contacta con Esther para consultar el precio de una solicitud a medida.",
      delivery:"Contacta con Esther mediante los enlaces de WhatsApp o correo al pie de página para consultas sobre la entrega. Las opciones y costes de envío disponibles se muestran al finalizar la compra.",
      care:"Los cuidados varían según el artículo. Abre la ficha del producto y sigue sus instrucciones de cuidado.",
      collection:"La colección de Esther incluye crochet hecho a mano, prendas confeccionadas con telas africanas y telas africanas sin confeccionar. Explora la colección para ver los artículos actuales.",
      contact:"Puedes contactar con Esther mediante los enlaces de WhatsApp o correo al pie de página.",
      greeting:"¡Hola! ¿Qué te gustaría saber sobre la tienda?",thanks:"¡De nada!"
    },
    keys:{
      custom:["a medida","personaliz","otra talla","talla","medida","ajuste","inspiracion","foto","imagen","video","diseno"],
      fabric:["tela","tejido","sin confeccionar","yarda","metro","rollo"],
      stock:["existencia","disponib","agotado","cantidad","listo para enviar","stock"],
      order:["comprar","compra","pedido","pedir","carrito","pago","pagar"],
      price:["precio","coste","costo","cuanto","tarifa"],
      delivery:["entrega","entregar","envio","enviar","recogida"],
      care:["cuidado","lavar","lavado","limpiar","secar","planchar"],
      collection:["coleccion","producto","crochet","africano","ankara","vestido","falda","bolso","tienda","negocio"],
      contact:["contacto","contactar","whatsapp","correo","email"],
      greeting:["hola","buenos dias","buenas"],thanks:["gracias"]
    }
  },
  sw:{
    ui:{typing:"Thread & Heritage anaandika",restart:"Anza mazungumzo mapya",found:"Hiki ndicho nilichopata dukani:",inStock:"zipo",madeToOrder:"Hutengenezwa kwa oda",soldOut:"Zimeisha",teaser:"Maswali kuhusu saizi, vitambaa au kazi maalum? Uliza hapa.",dismiss:"Funga",
      actions:{shop:"Tazama bidhaa",custom:"Omba kazi maalum",cart:"Tazama kikapu chako",whatsapp:"Mwandikie Esther kwenye WhatsApp",email:"Mtumie Esther barua pepe"}},
    subtitle:"Majibu yaliyotayarishwa kuhusu duka",title:"Mazungumzo na Thread & Heritage by Esther",language:"Lugha",detected:"Lugha iliyotambuliwa: Kiswahili.",close:"Funga mazungumzo",inputLabel:"Ujumbe wako",placeholder:"Andika swali...",send:"Tuma",
    greeting:"Habari! Ninaweza kushiriki majibu yaliyotayarishwa kuhusu duka la Esther. Chagua mada au uliza swali.",
    fallback:"Sina jibu lililotayarishwa kwa swali hilo. Wasiliana na Esther kupitia viungo vya WhatsApp au barua pepe chini ya ukurasa.",
    chips:[["collection","Bidhaa"],["stock","Upatikanaji"],["fabric","Vitambaa"],["custom","Kazi maalum"],["price","Bei"],["care","Utunzaji"]],
    answers:{
      custom:"Kwa saizi au mkao tofauti, fungua bidhaa ya krosha au iliyoshonwa na uchague “Request a different size or fit.” Kwa muundo unaokupendeza, tumia “Request a custom piece.” Ongeza vipimo vyako na picha au video ukipenda. Esther atazungumza nawe kuhusu maelezo na bei.",
      fabric:"Vitambaa vya Kiafrika ambavyo havijashonwa vinaweza kuuzwa kwa yadi, mita au roli. Angalia kila bidhaa kuona kipimo cha mauzo, bei na kiasi kilichopo.",
      stock:"Kila bidhaa inaonyesha kama iko tayari kutumwa, inatengenezwa maalum, au vyote viwili. Idadi iliyo tayari kutumwa inaonyeshwa kwenye bidhaa.",
      order:"Bidhaa zilizopo tayari kutumwa zinaweza kuongezwa kwenye kikapu. Upatikanaji wa malipo na jumla ya mwisho huonyeshwa unapokamilisha ununuzi. Wasiliana na Esther ukihitaji msaada.",
      price:"Kila bidhaa inaonyesha bei yake na, kwa kitambaa ambacho hakijashonwa, kipimo cha mauzo. Wasiliana na Esther kuhusu bei ya ombi maalum.",
      delivery:"Wasiliana na Esther kupitia WhatsApp au barua pepe chini ya ukurasa kwa maswali ya usafirishaji. Chaguo na gharama za usafirishaji zinapopatikana huonyeshwa unapokamilisha ununuzi.",
      care:"Utunzaji hutofautiana kwa kila bidhaa. Fungua maelezo ya bidhaa na ufuate maagizo yake ya utunzaji.",
      collection:"Mkusanyiko wa Esther una krosha za kutengenezwa kwa mikono, bidhaa zilizoshonwa kwa vitambaa vya Kiafrika na vitambaa vya Kiafrika ambavyo havijashonwa. Angalia mkusanyiko kuona bidhaa zilizopo.",
      contact:"Unaweza kuwasiliana na Esther kupitia viungo vya WhatsApp au barua pepe chini ya ukurasa.",
      greeting:"Habari! Ungependa kujua nini kuhusu duka?",thanks:"Karibu!"
    },
    keys:{
      custom:["maalum","saizi","vipimo","kipimo cha mwili","picha","video","muundo","msukumo","shona"],
      fabric:["kitambaa","vitambaa","havijashonwa","yadi","mita","roli"],
      stock:["upatikanaji","inapatikana","kinapatikana","zinapatikana","imeisha","idadi","tayari kutumwa","stock"],
      order:["nunua","kununua","ununuzi","agiza","agizo","kikapu","malipo","lipa"],
      price:["bei","gharama","shilingi","pesa"],
      delivery:["usafirishaji","kusafirisha","utoaji","kutuma","dost"],
      care:["utunzaji","tunza","kufua","kuosha","safisha","kukausha","kupiga pasi"],
      collection:["bidhaa","mkusanyiko","krosha","crochet","kiafrika","ankara","gauni","sketi","begi","duka","biashara"],
      contact:["wasiliana","mawasiliano","whatsapp","barua pepe","email"],
      greeting:["habari","hujambo","mambo"],thanks:["asante","shukrani"]
    }
  }
};

const normalizeChatText=value=>value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const chatLanguageCues={
  en:["the","what","how","does","please","would","this","is","can"],
  fr:["je","est","quel","quelle","comment","puis","voudrais","avez","que"],
  es:["que","como","cual","puedo","tengo","quiero","cuesta","una","por"],
  sw:["naweza","ninaweza","ningependa","gani","tafadhali","nataka"]
};
const chatLanguageTerms=Object.fromEntries(Object.entries(CHAT).map(([language,locale])=>[
  language,[...new Set(Object.values(locale.keys).flat().map(normalizeChatText).filter(term=>!term.includes(" ")))]
]));

function preferredChatLanguage(languages){
  for(const language of languages){
    const base=language.toLowerCase().split("-")[0];
    if(Object.hasOwn(CHAT,base))return base;
  }
  return "en";
}

function detectChatLanguage(question){
  const scores=Object.fromEntries(Object.keys(CHAT).map(language=>[language,0]));
  for(const word of new Set(normalizeChatText(question).split(" ").filter(Boolean))){
    const candidates=Object.keys(CHAT).filter(language=>
      chatLanguageCues[language].includes(word)||chatLanguageTerms[language].some(term=>word===term||(term.length>=4&&word.startsWith(term)))
    );
    if(candidates.length===1)scores[candidates[0]]++;
  }
  const ranked=Object.entries(scores).sort((a,b)=>b[1]-a[1]);
  return ranked[0][1]>0&&ranked[0][1]>ranked[1][1]?ranked[0][0]:null;
}

function findChatTopic(locale,question){
  const text=normalizeChatText(question),words=text.split(" ");let topic=null,score=0;
  for(const name of ["custom","delivery","care","stock","price","order","fabric","contact","collection","greeting","thanks"]){
    const keys=locale.keys[name];
    const matches=keys.filter(key=>{
      const term=normalizeChatText(key);
      if(term.includes(" "))return ` ${text} `.includes(` ${term} `);
      return words.some(word=>word===term||(term.length>=4&&word.startsWith(term)));
    }).length;
    if(matches>score){topic=name;score=matches;}
  }
  return topic;
}
function findChatAnswer(locale,question){
  const topic=findChatTopic(locale,question);
  return topic?locale.answers[topic]:locale.fallback;
}

/* Products whose name (or type, category or fabric) shares a meaningful word with the question,
   best matches first and available pieces ahead of sold-out ones. Words are compared without
   accents or a plural "s", so "bags" finds "Bag". */
const chatStopWords=new Set(["the","and","for","you","your","have","has","with","what","which","how","much","does","this","that","are","any","can","get","about","there","some","want","need","looking","show","see","sell","shop","please","les","des","une","pour","avec","vous","est","que","los","las","una","con","por","para","tiene","hay","je","kwa","ya","na","je"]);
function chatWords(value){return normalizeChatText(value).split(" ").filter(word=>word.length>=3&&!chatStopWords.has(word)).map(word=>word.length>3?word.replace(/s$/,""):word);}
function findChatProducts(products,question,limit=3){
  const asked=new Set(chatWords(question));
  if(!asked.size)return [];
  return products.map((product,index)=>{
    const name=new Set(chatWords(product.name)),other=new Set(chatWords([product.cat,product.category,product.fabricType].filter(Boolean).join(" ")));
    let score=0;for(const word of asked){if(name.has(word))score+=2;else if(other.has(word))score+=1;}
    const available=(product.fulfillment||["Ready-to-Ship"]).includes("Custom-Made")||product.quantity>0;
    return {index,score,available};
  }).filter(match=>match.score>=2).sort((a,b)=>b.score-a.score||Number(b.available)-Number(a.available)||a.index-b.index).slice(0,limit).map(match=>match.index);
}

if(typeof module!=="undefined"&&module.exports)module.exports={INITIAL_PRODUCTS,CHAT,findChatAnswer,findChatTopic,findChatProducts,preferredChatLanguage,detectChatLanguage,productMatchesFilters};
