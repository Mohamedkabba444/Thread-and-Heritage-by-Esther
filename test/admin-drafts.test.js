const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

/* A minimal fake DOM, just enough to run admin.js and inspect what it renders. */
function element(tag="div"){
  const attributes=new Map();
  return {tagName:tag.toUpperCase(),children:[],value:"",textContent:"",className:"",disabled:false,hidden:false,dataset:{},
    get childNodes(){return this.children;},
    get href(){return attributes.get("href");},
    classList:{add(){},remove(){},toggle(){},contains(){return false;}},
    setAttribute(name,value){attributes.set(name,String(value));},getAttribute(name){return attributes.get(name)??null;},removeAttribute(name){attributes.delete(name);},
    addEventListener(){},focus(){},select(){},reset(){},
    append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;},
    querySelectorAll(){return [];},querySelector(){return null;}};
}

test("custom-request updates create addressed drafts without changing status",async()=>{
  const elements=new Map(),calls=[];
  const form=element("form");form.elements={unit:element("select"),category:element("select"),name:element("input"),
    packageWeight:element("input"),packageLength:element("input"),packageWidth:element("input"),packageHeight:element("input")};
  form.elements.unit.value="piece";form.elements.category.value="Handmade Crochet";
  elements.set("#productForm",form);
  const get=selector=>{if(!elements.has(selector))elements.set(selector,element());return elements.get(selector);};
  const document={
    body:{classList:{contains:name=>name==="admin"}},
    title:"",
    querySelector(selector){
      if(selector==="#loginForm"||selector==="#setupForm")return null;
      return get(selector);
    },
    querySelectorAll(){return [];},
    getElementById(id){return get("#"+id);},
    createElement:element
  };
  const record={id:"a".repeat(32),createdAt:Date.now(),email:"buyer+test@example.test",text:"Sample request",emailSent:true,attachments:[],status:"new"};
  const fetch=async(url)=>{
    calls.push(url);
    const data=url==="/api/admin/catalog"?[]:url==="/api/catalog-capabilities"?{shippingPackage:true,fabricType:true}:
      url==="/api/admin/custom-requests"?{available:true,items:[record],hasMore:false}:{available:false,items:[],hasMore:false};
    return {ok:true,status:200,json:async()=>data};
  };
  const window={addEventListener(){},scrollTo(){}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","admin.js"),"utf8"),
    {document,fetch,URL,console,window,location:{hash:"#requests"},setTimeout,clearTimeout,Image:function(){},FileReader:function(){}});
  await new Promise(resolve=>setImmediate(resolve));
  const article=elements.get("#requestList").children[0];
  assert.match(article.className,/record/);
  const links=article.children.find(child=>child.className==="record__links").children.filter(child=>child.tagName==="A");
  assert.equal(links.length,2);
  for(const [index,draft] of links.entries()){
    const url=new URL(draft.href);
    assert.equal(url.protocol,"mailto:");
    assert.equal(decodeURIComponent(url.pathname),record.email);
    assert.match(url.searchParams.get("body"),new RegExp(record.id));
    assert.match(url.searchParams.get("subject"),index===0?/accepted/:/ready/);
  }
  assert.equal(calls.some(url=>url.includes("/status")),false);
});
