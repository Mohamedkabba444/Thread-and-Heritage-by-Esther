const test=require("node:test");
const assert=require("node:assert/strict");
const {CHAT,INITIAL_PRODUCTS,findChatAnswer,findChatTopic,findChatProducts,preferredChatLanguage,detectChatLanguage}=require("../config.js");

test("browser preferences select the first supported language, including regional variants",()=>{
  assert.equal(preferredChatLanguage(["de-DE","fr-CA","en-US"]),"fr");
  assert.equal(preferredChatLanguage(["sw-TZ"]),"sw");
  assert.equal(preferredChatLanguage(["ja-JP"]),"en");
  assert.equal(preferredChatLanguage([]),"en");
});

test("message detection recognizes supported languages without guessing ambiguous messages",()=>{
  const examples={
    en:["Hello!","How much is the fabric?","Can I request a different size?"],
    fr:["Bonjour !","Quel est le prix du tissu ?","Comment laver cette pièce ?"],
    es:["¡Hola!","¿Cuál es el precio de la tela?","¿Puedo enviar una foto para otra talla?"],
    sw:["Habari!","Bei ya kitambaa ni gani?","Naweza kutuma picha na vipimo?"]
  };
  for(const [language,questions] of Object.entries(examples)){
    for(const question of questions)assert.equal(detectChatLanguage(question),language,question);
  }
  for(const question of ["crochet","photo","hello hola","🧶",""]){
    assert.equal(detectChatLanguage(question),null,question);
  }
});

test("prepared answers recognize representative questions in each language",()=>{
  const examples={
    en:{custom:"Can I send a photo for a different size?",fabric:"Is fabric sold by the yard?",stock:"Is the fabric available?",price:"How much is the fabric?",care:"How do I wash this?",order:"How can I buy this?",delivery:"What is the shipping cost?"},
    fr:{custom:"Puis-je envoyer une photo pour une autre taille ?",fabric:"Vendez-vous du tissu au mètre ?",stock:"Le tissu est-il disponible ?",price:"Quel est le prix du tissu ?",care:"Comment laver cette pièce ?",order:"Comment acheter ?",delivery:"Quel est le coût de livraison ?"},
    es:{custom:"¿Puedo enviar una foto para otra talla?",fabric:"¿Venden tela por metro?",stock:"¿Está disponible la tela?",price:"¿Cuál es el precio de la tela?",care:"¿Cómo lavar esta pieza?",order:"¿Cómo comprar?",delivery:"¿Cuál es el coste de envío?"},
    sw:{custom:"Naweza kutuma picha na vipimo?",fabric:"Je, kitambaa kinauzwa kwa mita?",stock:"Je, kitambaa kinapatikana?",price:"Bei ya kitambaa ni gani?",care:"Nawezaje kufua bidhaa?",order:"Ninawezaje kununua?",delivery:"Gharama ya usafirishaji ni ngapi?"}
  };
  for(const [language,cases] of Object.entries(examples)){
    for(const [topic,question] of Object.entries(cases)){
      assert.equal(findChatAnswer(CHAT[language],question),CHAT[language].answers[topic],`${language}: ${question}`);
    }
  }
});

test("unrecognized questions fall back and short greetings do not match inside words",()=>{
  assert.equal(findChatAnswer(CHAT.en,"Where is the moon?"),CHAT.en.fallback);
  assert.equal(findChatAnswer(CHAT.en,"something"),CHAT.en.fallback);
  assert.equal(findChatAnswer(CHAT.en,"Hi!"),CHAT.en.answers.greeting);
});

test("every quick topic has an answer in its language",()=>{
  for(const locale of Object.values(CHAT)){
    for(const [topic] of locale.chips)assert.ok(locale.answers[topic]);
  }
});

test("every language has the chat interface text and action labels",()=>{
  const keys=Object.keys(CHAT.en.ui).sort(),actions=Object.keys(CHAT.en.ui.actions).sort();
  for(const [language,locale] of Object.entries(CHAT)){
    assert.deepEqual(Object.keys(locale.ui).sort(),keys,language);
    assert.deepEqual(Object.keys(locale.ui.actions).sort(),actions,language);
    for(const value of [...Object.values(locale.ui).filter(v=>typeof v==="string"),...Object.values(locale.ui.actions)])assert.ok(value.trim(),language);
  }
});

test("chat suggests matching products, best and available first",()=>{
  const names=question=>findChatProducts(INITIAL_PRODUCTS,question).map(index=>INITIAL_PRODUCTS[index].name);
  const bags=names("Do you have crochet bags?");
  assert.equal(bags.length,3);
  assert.ok(bags.every(name=>/bag|crossbody|tote|handbag/i.test(name)),bags.join(", "));
  assert.ok(names("Avez-vous des robes ankara ?").every(name=>/ankara/i.test(name)));
  assert.deepEqual(names("How do I wash this?"),[]);
  assert.deepEqual(names("hi"),[]);
  const products=[{name:"Kente Wrap",quantity:0,fulfillment:["Ready-to-Ship"]},{name:"Kente Wrap",quantity:2,fulfillment:["Ready-to-Ship"]}];
  assert.deepEqual(findChatProducts(products,"kente wrap"),[1,0],"in-stock pieces come before sold-out ones");
  assert.equal(findChatTopic(CHAT.en,"Where is the moon?"),null);
  assert.equal(findChatTopic(CHAT.en,"How do I wash this?"),"care");
});
