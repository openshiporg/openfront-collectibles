// Consignments when only some of the page's reads succeed. The real page, status filter and read actions;
// the GraphQL transport, router, filter bar and page shell are stand-ins. No network or database.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const ROOT = path.resolve(__dirname, '..')
const h = React.createElement
const COUNTS = { all: 12, s0: 5, s1: 4, s2: 3, s3: 0, s4: 0, s5: 0, s6: 0 }

async function open({ failed = [], counts = COUNTS, rows = 1, query = {} } = {}) {
  const loaded = new Map(), moves = []
  const keystoneClient = async source => {
    const name = /query (\w+)/.exec(source)[1]
    if (failed.includes(name)) return { success: false, error: 'offline' }
    if (name === 'IntakeCounts') return { success: true, data: counts }
    if (name === 'ConsignmentOptions') return { success: true, data: {} }
    assert.equal(name, 'ConsignmentIntakes')
    const items = Array.from({ length: rows }, (_, i) => ({ id: `intake-${i}`, reference: `BOX-${i}`, status: 'received', itemsCount: 2, createdAt: '2026-06-10T12:00:00Z' }))
    return { success: true, data: { items, count: rows } }
  }
  const ports = {
    'next/link': { __esModule: true, default: ({ href, children }) => h('a', { href }, children) },
    'next/cache': {},
    'next/navigation': { notFound: () => assert.fail('404'), usePathname: () => '/dashboard/platform/consignments', useRouter: () => ({ push: url => moves.push(url) }), useSearchParams: () => new URLSearchParams(query) },
    'lib/utils': { cn: () => '' },
    'features/dashboard/lib/keystoneClient': { keystoneClient },
    'features/dashboard/actions/getListByPath': { getListByPath: async () => ({ key: 'ConsignmentIntake' }) },
    'features/dashboard/actions': { getAdminMetaAction: async () => ({ success: false }) },
    'features/dashboard/lib/buildOrderByClause': { buildOrderByClause: () => [] },
    'features/dashboard/lib/buildWhereClause': { buildWhereClause: () => ({}) },
    'features/dashboard/components/PageContainer': { PageContainer: ({ header, children }) => h('main', null, header, children) },
    'features/dashboard/components/Pagination': {},
    'features/platform/components/PlatformFilterBar': { PlatformFilterBar: () => null },
    'features/platform/components/PlatformEmptyState': { PlatformEmptyState: ({ title }) => h('p', null, title) },
    'features/platform/consignments/components/ConsignmentActions': { CreateIntakeButton: () => null },
    'features/platform/consignments/lib/transitions': { INTAKE_STATUSES: ['submitted', 'received', 'inspecting', 'offered', 'accepted', 'declined', 'returned'], INTAKE_TONES: {} },
    'features/platform/collectibles/lib/format': { day: String },
    'features/lib/minor-units': {},
  }
  function load(name) {
    if (Object.hasOwn(ports, name)) return ports[name]
    if (loaded.has(name)) return loaded.get(name)
    const file = ['.ts', '.tsx', '/index.ts'].map(end => path.join(ROOT, name + end)).find(fs.existsSync)
    if (!file) return require(name)
    const out = {}
    loaded.set(name, out)
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } })
    const folder = path.dirname(path.relative(ROOT, file))
    Function('exports', 'require', outputText)(out, id => load(id.startsWith('@/') ? id.slice(2) : id.startsWith('.') ? path.join(folder, id) : id))
    return out
  }
  const { ConsignmentListPage } = load('features/platform/consignments/screens/ConsignmentListPage')
  const html = renderToStaticMarkup(await ConsignmentListPage({ searchParams: Promise.resolve(query) }))
  const { StatusFilter } = load('features/platform/components/vault-status-filter')
  return {
    html, StatusFilter,
    text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '),
    filter: [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(match => match[1].replace(/<[^>]+>/g, '').trim()),
    links: [...html.matchAll(/consignments\/(intake-\d+)"/g)].map(match => match[1]),
  }
}
const quiet = ['All –', 'Submitted –', 'Received –', 'Inspecting –', 'Offered –', 'Accepted –', 'Declined –', 'Returned –']

test('when only the counts fail, no count is invented and the consignments stay usable', async () => {
  const page = await open({ failed: ['IntakeCounts'], rows: 2 })
  assert.deepEqual(page.filter.map(label => label.replace(/\s+/g, ' ')), quiet)
  assert.match(page.text, /Intake counts could not be loaded\. Reload the page\./)
  assert.doesNotMatch(page.text, /\b0 intakes/)
  assert.deepEqual(page.links, ['intake-0', 'intake-1'])
})

test('after a reload succeeds, the real counts are back, including real zeros', async () => {
  const page = await open()
  assert.deepEqual(page.filter.map(label => label.replace(/\s+/g, ' ')), ['All 12', 'Submitted 5', 'Received 4', 'Inspecting 3', 'Offered 0', 'Accepted 0', 'Declined 0', 'Returned 0'])
  assert.match(page.text, /12 intakes/)
  assert.doesNotMatch(page.text, /could not be loaded/)
})

test('a shop with no consignments still reads 0', async () => {
  const page = await open({ counts: Object.fromEntries(Object.keys(COUNTS).map(key => [key, 0])), rows: 0 })
  assert.equal(page.filter[0], 'All 0')
  assert.match(page.text, /0 intakes/)
  assert.match(page.text, /No consignments/)
})

test('when only the consignments fail, the counts that loaded are kept', async () => {
  const page = await open({ failed: ['ConsignmentIntakes'] })
  assert.equal(page.filter[0], 'All 12')
  assert.match(page.html, /role="alert"[^>]*>Consignments unavailable/)
})

test('other lists that leave a count out still show 0', async () => {
  const { StatusFilter } = await open()
  assert.match(renderToStaticMarkup(h(StatusFilter, { statuses: [{ value: 'open', label: 'Open' }] })), /All <span[^>]*>0<.*Open <span[^>]*>0</)
})
