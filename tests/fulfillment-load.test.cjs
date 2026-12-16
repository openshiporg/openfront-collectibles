// From repository root: node --test tests/fulfillment-load.test.cjs
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')
const { renderToStaticMarkup } = require('react-dom/server')
const source = readFileSync('features/platform/high-value-fulfillment/screens/OrderFulfillmentPage.tsx', 'utf8')
const js = ts.transpileModule(source, {
  fileName: 'OrderFulfillmentPage.tsx',
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText

async function page(answer, orderId = 'order-1') {
  const exports = {}
  const modules = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/navigation': { notFound() { throw new Error('NOT_FOUND') } },
    '../actions': { getOrderFulfillment: async id => { assert.equal(id, orderId); return answer } },
    './OrderFulfillmentPageClient': { OrderFulfillmentPageClient: ({ order }) => 'details:' + order.id },
  }
  runInNewContext(js, { exports, require(name) { assert.ok(Object.hasOwn(modules, name)); return modules[name] } })
  const element = await exports.OrderFulfillmentPage({ params: Promise.resolve({ orderId }) })
  return renderToStaticMarkup(element)
}

test('an unsuccessful lookup offers a retry rather than a false missing-order page', async () => {
  const html = await page({ success: false, error: 'internal diagnostic' })
  assert.match(html, /role="alert"/)
  assert.ok(html.includes('>Retry</a>'))
  assert.doesNotMatch(html, /internal diagnostic|details:/)
})

test('retry stays on the order route and encodes the identifier', async () => {
  const html = await page({ success: false }, 'a/b?c#d')
  assert.ok(html.includes('href="/dashboard/platform/high-value-fulfillment/a%2Fb%3Fc%23d"'))
})

test('a successful lookup with no order still returns not found', async () => {
  await assert.rejects(page({ success: true, data: null }), /NOT_FOUND/)
})

test('a loaded order still renders the detail client', async () => {
  assert.equal(await page({ success: true, data: { order: { id: 'order-1' } } }), 'details:order-1')
})
