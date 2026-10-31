// Uses only the labeled staging browser fixture. No production access.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const url='https://etkbcgbhseyivfzjbdwu.supabase.co';
const key='sb_publishable_pyRbD_rCgK7g2p_iLISyoQ_mCGrAx2z';
const publicToken='fd60deed519dc4b9ca2d1f594516f066c274e8df6142ca33';
const planId='32eaf877-debb-4748-bb7b-b354ed81a954';
const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const plan=await client.rpc('get_public_plan',{p_public_token:publicToken});assert.equal(plan.error,null);assert.equal(plan.data.title,'Disposable audit closure — five options');
const options=plan.data.options;
const saved=[];
for(const [index,choices,budget] of [[2,['no','yes','yes','yes','maybe'],3500],[3,['yes','maybe','no','no','yes'],0]]){
 const payload={action:'submit',p_public_token:publicToken,p_edit_token:randomBytes(32).toString('hex'),p_submission_key:randomBytes(32).toString('hex'),p_guest_name:`Disposable backend guest ${index}`,p_budget_max_minor:budget,p_availability:Object.fromEntries(options.map((option,i)=>[option.id,choices[i]]))};
 const send=async()=>{const r=await fetch(`${url}/functions/v1/guest-response`,{method:'POST',headers:{apikey:key,'content-type':'application/json'},body:JSON.stringify(payload)});const data=await r.json();assert.equal(r.status,200,data.error);return data;};
 const first=await send();const retry=await send();assert.equal(retry.response_id,first.response_id);assert.equal(retry.duplicate,true);
 saved.push({payload,responseId:first.response_id});
}
for(const name of ['get_host_plan_summary','finalize_plan','reopen_plan_v2','override_plan_option']){
 const args=name==='override_plan_option'?{p_plan_id:planId,p_option_id:options[0].id,p_confirmed:true}:name==='reopen_plan_v2'?{p_plan_id:planId,p_confirmed:true}:{p_plan_id:planId};
 const r=await client.rpc(name,args);assert.ok(r.error,`unauthorized ${name} rejected`);
}
const after=await client.rpc('get_public_plan',{p_public_token:publicToken});assert.equal(after.data.status,'OPEN');
await writeFile('.tmp/group-audit-credentials.json',JSON.stringify(saved));
console.log(JSON.stringify({guestResponses:2,idempotentRetries:2,unauthorizedOrganizerActionsRejected:4,expectedWinner:options[0].id}));
