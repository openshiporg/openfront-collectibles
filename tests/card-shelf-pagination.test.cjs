// node --test tests/card-shelf-pagination.test.cjs
const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const source = require('node:fs').readFileSync('features/storefront/modules/cards/card-shelf.tsx','utf8')
const js = ts.transpileModule(source, { fileName:'card-shelf.tsx', reportDiagnostics:true,
  compilerOptions:{ target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX } })
assert.deepEqual(js.diagnostics,[])
const jsx = (type,props)=>({type,props})
const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n?.props ? [n,...nodes(n.props.children)] : []
const text = n => Array.isArray(n) ? n.map(text).join('') : n?.props ? text(n.props.children) : String(n ?? '')
async function shelf(count, params, route={}) {
  const calls=[], out={}
  const ports={
    'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'}, 'next/link':{default:'link'},
    '@/features/storefront/lib/data/cards':{
      getCardFacets:async()=>({sets:[],rarities:[],languages:[]}),
      getCardProducts:async query=>{
        calls.push(query)
        const products=Array.from({length:count},(_,id)=>({id})).slice(query.offset,query.offset+query.limit)
        return {products,count}
      },
    },
    '@/features/storefront/components/cards':{conditionLabel:v=>v,languageLabel:v=>v},
    './product-sheet-row':{ProductSheetRow:'row'}, './product-card-tile':{ProductCardTile:'tile'},
  }
  Function('exports','require',js.outputText)(out,name=>{assert.ok(Object.hasOwn(ports,name),name);return ports[name]})
  const tree=await out.CardShelf({countryCode:'us',label:'Cards',params,...route})
  const all=nodes(tree), links=all.filter(n=>n.type==='link').map(n=>n.props)
  assert.equal(calls.length,1)
  return {copy:text(tree), query:calls[0], rows:all.filter(n=>['row','tile'].includes(n.type)).map(n=>n.props.product.id),
    recovery:links.find(n=>text(n.children).startsWith('Go to page ')), links}
}
for (const [count,page,last] of [[1,2,1],[30,3,1],[31,3,2],[60,4,2],[61,20,3]]) {
  test('page '+page+' with '+count+' matches offers the last available page',async()=>{
    const params={page:String(page),set:'A & B',rarity:'Double Rare',sortBy:'set'}
    const result=await shelf(count,params)
    assert.doesNotMatch(result.copy,/Nothing matches|Nothing on this shelf/)
    assert.equal(text(result.recovery.children),'Go to page '+last)
    const next=new URLSearchParams(result.recovery.href)
    assert.equal(next.get('set'),params.set);assert.equal(next.get('rarity'),params.rarity);assert.equal(next.get('sortBy'),'set')
    assert.equal(next.get('page') ?? '1',String(last))
    const recovered=await shelf(count,Object.fromEntries(next))
    assert.equal(recovered.rows.at(-1),count-1);assert.equal(recovered.recovery,undefined)
  })
}
test('unfiltered shelf reduced to one page has an explicit working page target',async()=>{
  const result=await shelf(4,{page:'2'})
  assert.equal(result.recovery?.href,'?page=1');assert.doesNotMatch(result.copy,/Nothing on this shelf/)
})
test('recovery changes only page, including repeated and blank parameters',async()=>{
  const result=await shelf(10,{set:'S',page:'9',tag:['a','b'],extra:''})
  const q=new URLSearchParams(result.recovery.href)
  assert.deepEqual(q.getAll('tag'),['a','b']);assert.equal(q.get('extra'),'');assert.equal(q.get('set'),'S')
})
test('verified zero retains filtered and unfiltered empty states',async()=>{
  assert.match((await shelf(0,{page:'3',set:'S'})).copy,/Nothing matches/)
  assert.match((await shelf(0,{page:'3'})).copy,/Nothing on this shelf/)
})
test('valid last page keeps rows, current indicator and category scope',async()=>{
  const result=await shelf(31,{page:'2'},{category:'graded-slabs'})
  assert.deepEqual(result.rows,[30]);assert.equal(result.query.category,'graded-slabs')
  assert.equal(result.recovery,undefined);assert.equal(result.links.find(l=>l['aria-current']==='page').children,2)
})
test('pagination retains the collection route and encoded filter values',async()=>{
  const result=await shelf(60,{set:'A+B'},{collection:'summer'})
  assert.equal(result.query.collection,'summer');assert.equal(result.rows.length,30)
  assert.equal(result.links.find(l=>l.children===2).href,'?set=A%2BB&page=2')
})
