const test=require("node:test");
const assert=require("node:assert/strict");
const {createEmailRetry,describeError}=require("../email-retry");

test("failed emails wait longer each time, up to an hour, and reset on success",()=>{
  const retry=createEmailRetry(),minute=60000;
  let now=0;
  assert.equal(retry.due("order:a",now),true);
  const waits=[];
  for(let attempt=0;attempt<9;attempt++){
    retry.failed("order:a","Could not send",new Error("down"),now);
    let wait=0;while(!retry.due("order:a",now+wait))wait+=minute;
    waits.push(wait/minute);now+=wait;
  }
  assert.deepEqual(waits,[1,2,4,8,16,32,60,60,60]);
  assert.equal(retry.due("order:b",now),true,"other emails are not held back");
  retry.succeeded("order:a");
  assert.equal(retry.due("order:a",now),true);
});

test("connection errors with an empty message still explain what went wrong",()=>{
  const refused=Object.assign(new AggregateError([Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:587"),{code:"ECONNREFUSED"})],""),{code:"ECONNREFUSED"});
  assert.match(describeError(refused),/ECONNREFUSED 127\.0\.0\.1:587/);
  assert.equal(describeError(Object.assign(new Error(""),{code:"ETIMEDOUT"})),"ETIMEDOUT");
  const message=createEmailRetry().failed("order:a","Could not send order confirmation a",refused,0);
  assert.match(message,/^Could not send order confirmation a: connect ECONNREFUSED .*attempt 1; next try in 1 min/);
});
