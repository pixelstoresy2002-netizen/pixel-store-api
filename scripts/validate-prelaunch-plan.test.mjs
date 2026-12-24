import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { validatePrelaunchPlan } from './validate-prelaunch-plan.mjs';
const plan=JSON.parse((await readFile(new URL('../data/prelaunch-planned-manifest.json',import.meta.url),'utf8')).replace(/^\uFEFF/,''));
test('pre-launch plan validates product contracts and rejects duplicate or unknown references',()=>{
 assert.equal(validatePrelaunchPlan(plan).databaseWrites,0);
 assert.throws(()=>validatePrelaunchPlan({...plan,products:[...plan.products,plan.products[0]]}),/Duplicate product/);
 assert.throws(()=>validatePrelaunchPlan({...plan,products:[{...plan.products[0],brandSlug:'unknown-brand'}]}),/Unresolved taxonomy/);
 assert.throws(()=>validatePrelaunchPlan({...plan,customerRequests:[{name:'not allowed'}]}));
});
test('pre-launch validator rejects apply mode',()=>{
 const result=spawnSync(process.execPath,['--experimental-strip-types','scripts/validate-prelaunch-plan.mjs','--apply'],{encoding:'utf8'});
 assert.notEqual(result.status,0);assert.match(result.stderr,/Only --dry-run/);
});
