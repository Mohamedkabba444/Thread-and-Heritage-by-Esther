"use strict";
/* Admin password storage.
   Passwords are hashed with scrypt (memory-hard, built into Node) using a random 32-byte salt
   and OWASP-recommended cost (N=2^17, r=8, p=1). Only the salt and hash are stored, in a
   file readable by the server user alone. Hashing is limited to a few at a time so that
   floods of sign-in attempts cannot exhaust the server's memory. */
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");

const PARAMS={N:2**17,r:8,p:1,keylen:64};
const MAX_MEMORY=256*1024*1024;
const MIN_LENGTH=12,MAX_LENGTH=256;
const MAX_ACTIVE_HASHES=2,MAX_QUEUED_HASHES=8;
const COMMON=["password","passw0rd","123456","12345678","123456789","1234567890","qwerty","qwertyuiop","letmein","welcome","iloveyou","admin","administrator","abc123","111111","000000","changeme","threadandheritage","threadheritage","hookedbyesther"];

let active=0;const queue=[];
function runLimited(task){
  return new Promise((resolve,reject)=>{
    const start=()=>{active++;task().then(resolve,reject).finally(()=>{active--;const next=queue.shift();if(next)next();});};
    if(active<MAX_ACTIVE_HASHES)start();
    else if(queue.length<MAX_QUEUED_HASHES)queue.push(start);
    else{const error=new Error("The server is busy. Please try again in a moment.");error.code="BUSY";reject(error);}
  });
}
function derive(password,salt,{N,r,p,keylen}){
  return runLimited(()=>new Promise((resolve,reject)=>{
    crypto.scrypt(password.normalize("NFKC"),salt,keylen,{N,r,p,maxmem:MAX_MEMORY},(error,key)=>error?reject(error):resolve(key));
  }));
}

/* Returns a message describing why a new password is not acceptable, or "" if it is. */
function passwordProblem(password){
  if(typeof password!=="string")return "Enter a password.";
  const length=[...password].length;
  if(length<MIN_LENGTH)return `Use at least ${MIN_LENGTH} characters.`;
  if(length>MAX_LENGTH)return `Use at most ${MAX_LENGTH} characters.`;
  if(new Set(password.toLowerCase()).size<5)return "Use a less repetitive password.";
  const simplified=password.toLowerCase().replace(/[^a-z0-9]/g,"");
  if(COMMON.some(word=>simplified===word||simplified.replace(/\d+$/,"")===word||simplified.replace(/^\d+/,"")===word))return "This password is too common. Try a short phrase of unrelated words.";
  if(/^(?:0123456789|1234567890|abcdefghijkl|qwertyuiop)/.test(simplified))return "Avoid keyboard and number sequences.";
  return "";
}

class AdminCredentials{
  constructor(file){this.file=file;this.record=this.load();}
  load(){
    let text;
    try{text=fs.readFileSync(this.file,"utf8");}
    catch(error){if(error.code==="ENOENT")return null;throw error;}
    const record=JSON.parse(text);
    // Refuse tampered or unexpected cost settings rather than running an unbounded hash.
    if(record.algorithm!=="scrypt"||![2**14,2**15,2**16,2**17,2**18].includes(record.N)||record.r!==8||record.p!==1||record.keylen!==64||
       typeof record.salt!=="string"||typeof record.hash!=="string")throw new Error("Admin credentials file is invalid.");
    return record;
  }
  get configured(){return Boolean(this.record);}
  get changedAt(){return this.record?.changedAt||null;}
  async verify(password){
    if(!this.record||typeof password!=="string"||password.length>MAX_LENGTH*4)return false;
    const expected=Buffer.from(this.record.hash,"base64");
    const actual=await derive(password,Buffer.from(this.record.salt,"base64"),this.record);
    return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);
  }
  async build(password){
    const salt=crypto.randomBytes(32);
    const hash=await derive(password,salt,PARAMS);
    return {version:1,algorithm:"scrypt",...PARAMS,salt:salt.toString("base64"),hash:hash.toString("base64"),changedAt:new Date().toISOString()};
  }
  /* First-time setup: fails if a password already exists, even if two requests race. */
  async create(password){
    const record=await this.build(password);
    fs.mkdirSync(path.dirname(this.file),{recursive:true});
    try{fs.writeFileSync(this.file,JSON.stringify(record,null,2),{flag:"wx",mode:0o600});}
    catch(error){if(error.code==="EEXIST"){const exists=new Error("An admin password already exists.");exists.code="EXISTS";throw exists;}throw error;}
    this.record=record;
  }
  async replace(password){
    const record=await this.build(password);
    const temp=this.file+"."+crypto.randomBytes(8).toString("hex")+".tmp";
    try{
      fs.writeFileSync(temp,JSON.stringify(record,null,2),{flag:"wx",mode:0o600});
      fs.renameSync(temp,this.file);
    }finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    this.record=record;
  }
}

/* Compares a submitted setup code with the expected one without leaking timing. */
function codeMatches(submitted,expected){
  if(typeof submitted!=="string"||!expected)return false;
  const a=crypto.createHash("sha256").update(submitted.trim()).digest(),b=crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a,b);
}

module.exports={AdminCredentials,passwordProblem,codeMatches,MIN_LENGTH,MAX_LENGTH};

/* Command line: `npm run admin:reset` removes the stored password so the next server start
   asks for a new one (with a fresh setup code). Only someone with access to the server can run it. */
if(require.main===module&&process.argv[2]==="reset"){
  const catalogFile=path.resolve(process.env.CATALOG_FILE||path.join(__dirname,"catalog.json"));
  const file=path.resolve(process.env.ADMIN_CREDENTIALS_FILE||path.join(path.dirname(catalogFile),"admin-credentials.json"));
  try{fs.unlinkSync(file);console.log("Admin password removed. Restart the server; it will print a new setup code.");}
  catch(error){if(error.code==="ENOENT")console.log("No admin password is stored yet.");else throw error;}
}
