"use strict";
/* Failed emails are retried with a growing wait (1, 2, 4 ... minutes, at most 1 hour) so a mail
   outage doesn't fill the log every minute. The wait resets on success or when the server restarts. */
const FIRST_WAIT=60000,MAX_WAIT=3600000;

function describeError(error){
  const inner=Array.isArray(error?.errors)?error.errors.map(item=>item?.message||item?.code).filter(Boolean).join("; "):"";
  return error?.message||inner||error?.code||String(error);
}

function createEmailRetry(){
  const retries=new Map();
  return {
    due:(key,now)=>(retries.get(key)?.nextAt||0)<=now,
    succeeded:key=>{retries.delete(key);},
    failed(key,label,error,now){
      const failures=(retries.get(key)?.failures||0)+1,wait=Math.min(FIRST_WAIT*2**(failures-1),MAX_WAIT);
      retries.set(key,{failures,nextAt:now+wait});
      return `${label}: ${describeError(error)} (attempt ${failures}; next try in ${Math.round(wait/60000)} min. Check the SMTP_* settings.)`;
    }
  };
}

module.exports={createEmailRetry,describeError};
