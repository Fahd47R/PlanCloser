// Staging only. Creates labeled disposable fixtures; never targets production.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const project='etkbcgbhseyivfzjbdwu';
const url=`https://${project}.supabase.co`;
const key='sb_publishable_pyRbD_rCgK7g2p_iLISyoQ_mCGrAx2z';
const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const token=()=>randomBytes(32).toString('hex');
const auth=await client.auth.signInAnonymously(); assert.equal(auth.error,null);
const manifest={project,owner:auth.data.user.id,plans:[],checks:[]};
await mkdir('.tmp',{recursive:true});
const save=()=>writeFile('.tmp/deadline-audit.json',JSON.stringify(manifest,null,2));
await save();
const rpc=async(name,args)=>{const r=await client.rpc(name,args);assert.equal(r.error,null,`${name}: ${r.error?.message}`);return r.data;};
const options=Array.from({length:2},(_,i)=>({starts_at:new Date(Date.now()+(7+i)*86400000).toISOString(),location:null,estimated_cost_minor:i*3500}));
for(const count of [1,6]){const r=await client.rpc('create_plan_with_options_idempotent',{p_request_key:token(),p_title:'Disposable invalid-boundary test',p_description:null,p_location:null,p_currency:'SAR',p_expected_participants:8,p_timezone:'Asia/Riyadh',p_closes_at:new Date(Date.now()+86400000).toISOString(),p_options:Array.from({length:count},()=>options[0])});assert.ok(r.error,'invalid option count rejected');}
manifest.checks.push('Database rejects one and six options');
for(const mode of ['empty','voted']){
 const plan=await rpc('create_plan_with_options_idempotent',{p_request_key:token(),p_title:`Disposable scheduled deadline — ${mode}`,p_description:'Staging-only scheduler verification. Delete after testing.',p_location:null,p_currency:'SAR',p_expected_participants:8,p_timezone:'Asia/Riyadh',p_closes_at:new Date(Date.now()+120000).toISOString(),p_options:options});
 const publicPlan=await rpc('get_public_plan',{p_public_token:plan.public_token});
 manifest.plans.push({id:plan.id,mode,deadline:publicPlan.closes_at,expectedWinner:mode==='voted'?publicPlan.options[0].id:null,publicToken:plan.public_token});await save();
 if(mode==='voted')for(let i=0;i<3;i++){
  const response=await fetch(`${url}/functions/v1/guest-response`,{method:'POST',headers:{apikey:key,'content-type':'application/json'},body:JSON.stringify({action:'submit',p_public_token:plan.public_token,p_edit_token:token(),p_submission_key:token(),p_guest_name:`Disposable scheduler guest ${i+1}`,p_budget_max_minor:3500,p_availability:{[publicPlan.options[0].id]:'yes',[publicPlan.options[1].id]:'maybe'}})});
  assert.equal(response.status,200,await response.text());
 }
}
manifest.checks.push('Three actual Edge submissions accepted on the voted scheduler fixture');await save();
console.log(JSON.stringify({project,owner:manifest.owner,plans:manifest.plans.map(({id,mode,deadline,expectedWinner})=>({id,mode,deadline,expectedWinner})),checks:manifest.checks}));
// Deliberately do not read plans again: verification uses direct SQL after cron runs.
await client.auth.signOut();
