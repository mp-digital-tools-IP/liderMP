import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectBitrixFields,inspectIdentityConfig} from '../server/check-integrations.mjs';
const mapping=Object.fromEntries(['member','application','opportunity'].map((type,i)=>[type,{entityTypeId:100+i,externalKeyField:'ufCrmKEY',fields:{title:'title',status:'ufCrmSTATUS'}}]));
test('integration preflight reads field schemas without mutating CRM',async()=>{
  const methods=[];const report=await inspectBitrixFields(mapping,async(method,params)=>{methods.push(method);assert.ok(params.entityTypeId>=100);return {fields:{title:{},ufCrmKEY:{},ufCrmSTATUS:{}}};});
  assert.equal(report.length,3);assert.deepEqual([...new Set(methods)],['crm.item.fields']);
  await assert.rejects(inspectBitrixFields(mapping,async()=>({fields:{title:{},ufCrmKEY:{}}})),/Missing REST fields/);
});
test('identity preflight fails closed; configured does not mean connected',()=>{
  assert.throws(()=>inspectIdentityConfig({},{}),/Production requires/);
  const result=inspectIdentityConfig({APP_ORIGIN:'https://lk.example.test',SSO_ISSUER:'https://identity.example.test',SSO_AUDIENCE:'club',SSO_JWKS_URL:'https://identity.example.test/jwks'},{'synthetic-sub':{role:'student',personId:'synthetic-person',scope:[]}});
  assert.equal(result.status,'CONFIGURED_NOT_CONNECTED');
});
