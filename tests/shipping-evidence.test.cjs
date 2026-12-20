const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const root = 'features/platform/high-value-fulfillment/'
const src = fs.readFileSync(root+'actions/index.ts','utf8')
const js = ts.transpile(src.slice(src.indexOf('export async function getOrderFulfillment'),src.indexOf('function refresh(')),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
function setup() {
  const order = {id:'o',lineItems:[{id:'l'}],fulfillments:[{id:'f'}]}
  const req = {id:'r',orderLineItem:{id:'l'}}
  const row = {id:'ev',fulfillment:{id:'f'},requirement:{id:'r'}}
  const first = {success:true,data:{order,requirements:[req],requirementCount:1}}
  const second = {success:true,data:{shipmentEvidences:[row],evidenceCount:1}}
  const calls = [], out = {}
  Function('exports','keystoneClient',js)(out,async (doc,vars)=>{calls.push({doc,vars});return calls.length===1?first:second})
  return {order,req,row,first,second,calls,read:()=>out.getOrderFulfillment('o')}
}
for (const [label,change] of Object.entries({
  'lookup denied': f=>{f.first.success=false},
  'unexpected order': f=>{f.order.id='elsewhere'},
  'partial order': f=>{f.order.fulfillments=null},
  'missing requirements': f=>{f.first.data.requirements=null},
  'short requirements': f=>{f.first.data.requirementCount=2},
  'duplicate requirements': f=>{f.first.data.requirementCount=2;f.first.data.requirements.push(f.req)},
  'unrelated order line': f=>{f.req.orderLineItem.id='other'},
  'evidence denied': f=>{f.second.success=false;f.second.error='internal'},
  'missing evidence': f=>{f.second.data.shipmentEvidences=null},
  'short evidence': f=>{f.second.data.evidenceCount=2},
  'duplicate evidence': f=>{f.second.data.evidenceCount=2;f.second.data.shipmentEvidences.push(f.row)},
  'unrelated shipment': f=>{f.row.fulfillment.id='other'},
  'unrelated requirement': f=>{f.row.requirement.id='other'},
})) test(label+' does not return packing details',async()=>{
  const f=setup();change(f);const result=await f.read();assert.equal(result.success,false);assert.equal(result.data,undefined)
})
test('missing order remains distinct from failed lookup',async()=>{
  const f=setup();f.first.data.order=null;assert.deepEqual(await f.read(),{success:true,data:null});assert.equal(f.calls.length,1)
})
test('verified empty requirements skip evidence query',async()=>{
  const f=setup();Object.assign(f.first.data,{requirements:[],requirementCount:0});const result=await f.read()
  assert.equal(f.calls.length,1);assert.equal(result.data.evidenceCount,0);assert.deepEqual(result.data.evidence,[])
})
test('order-wide requirement and evidence before shipping stay visible',async()=>{
  const f=setup();f.req.orderLineItem=null;f.row.fulfillment=null;const result=await f.read()
  assert.equal(result.data.evidence[0],f.row);assert.equal(result.data.evidenceCount,1)
  assert.deepEqual(f.calls[1].vars,{where:{requirement:{id:{in:['r']}}}})
  assert.match(f.calls[0].doc,/fulfillmentRequirementsCount/);assert.match(f.calls[1].doc,/shipmentEvidencesCount/)
})
test('latest 200 of 201 cannot be presented as the complete history',async()=>{
  const f=setup();f.second.data.evidenceCount=201;f.second.data.shipmentEvidences=Array.from({length:200},(_,i)=>({...f.row,id:String(i)}))
  const {data}=await f.read();assert.equal(data.evidence.length,200);assert.equal(data.evidenceCount,201)
  const client=fs.readFileSync(root+'screens/OrderFulfillmentPageClient.tsx','utf8')
  assert.ok(client.includes('Latest {evidence.length} of {evidenceCount} records shown'))
})
