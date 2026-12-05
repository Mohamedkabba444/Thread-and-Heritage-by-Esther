"use strict";
const crypto=require("node:crypto");
const fs=require("node:fs");
const {DatabaseSync}=require("node:sqlite");

class CustomRequestStore{
  constructor(filename){
    if(filename!==":memory:"){
      try{const fd=fs.openSync(filename,"wx",0o600);fs.closeSync(fd);}
      catch(error){if(error.code!=="EEXIST")throw error;}
    }
    this.db=new DatabaseSync(filename);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS custom_requests (
        id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, data TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','in_progress','completed')),
        email_sent_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS custom_attachments (
        request_id TEXT NOT NULL REFERENCES custom_requests(id), position INTEGER NOT NULL,
        filename TEXT NOT NULL, content_type TEXT NOT NULL, content BLOB NOT NULL,
        PRIMARY KEY(request_id,position)
      );`);
  }
  create(request){
    const id=crypto.randomBytes(16).toString("hex");
    const {attachments,...data}=request;
    this.db.exec("BEGIN IMMEDIATE");
    try{
      this.db.prepare("INSERT INTO custom_requests(id,created_at,data) VALUES(?,?,?)").run(id,Date.now(),JSON.stringify(data));
      const insert=this.db.prepare("INSERT INTO custom_attachments(request_id,position,filename,content_type,content) VALUES(?,?,?,?,?)");
      attachments.forEach((file,index)=>insert.run(id,index,file.filename,file.contentType,file.content));
      this.db.exec("COMMIT");
    }catch(error){this.db.exec("ROLLBACK");throw error;}
    return id;
  }
  get(id){
    const row=this.db.prepare("SELECT id,created_at,data,status,email_sent_at FROM custom_requests WHERE id=?").get(id);
    if(!row)return null;
    return {id:row.id,createdAt:row.created_at,status:row.status,emailSent:Boolean(row.email_sent_at),...JSON.parse(row.data),
      attachments:this.db.prepare("SELECT position,filename,content_type FROM custom_attachments WHERE request_id=? ORDER BY position").all(id).map(file=>({position:file.position,filename:file.filename,contentType:file.content_type}))};
  }
  list(offset){
    const rows=this.db.prepare("SELECT id FROM custom_requests ORDER BY created_at DESC, rowid DESC LIMIT 21 OFFSET ?").all(offset);
    return {items:rows.slice(0,20).map(row=>this.get(row.id)),hasMore:rows.length>20};
  }
  attachment(id,position){
    return this.db.prepare("SELECT filename,content_type,content FROM custom_attachments WHERE request_id=? AND position=?").get(id,position);
  }
  setStatus(id,status){
    if(!["new","in_progress","completed"].includes(status))return false;
    return this.db.prepare("UPDATE custom_requests SET status=? WHERE id=?").run(status,id).changes===1;
  }
  pending(){
    return this.db.prepare("SELECT id FROM custom_requests WHERE email_sent_at IS NULL ORDER BY created_at LIMIT 10").all().map(row=>row.id);
  }
  markSent(id){this.db.prepare("UPDATE custom_requests SET email_sent_at=? WHERE id=?").run(Date.now(),id);}
  close(){this.db.close();}
}
module.exports={CustomRequestStore};
