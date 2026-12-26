const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

const source = readFileSync('features/platform/consignments/screens/ConsignmentListPage.tsx', 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
})

// Invoke the page with a fixed filtered result set, without a database or a Next server.
async function render(params, count, error) {
  const list = { key: 'ConsignmentIntake' }
  const calls = []
  const ports = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    '../../../dashboard/actions/getListByPath': { getListByPath: async () => list },
    '../../../dashboard/actions': { getAdminMetaAction: async () => ({ success: true, data: { list } }) },
    '../../../dashboard/lib/buildWhereClause': { buildWhereClause: (_, p) => p.search ? { reference: p.search } : {} },
    '../../../dashboard/lib/buildOrderByClause': { buildOrderByClause: () => [{ createdAt: 'desc' }] },
    '../lib/transitions': { INTAKE_STATUSES: [], INTAKE_TONES: {} },
    '../../collectibles/lib/format': { day: String },
    '../actions': {
      getIntakeStatusCounts: async () => ({ success: true, data: { all: 300 } }),
      getConsignmentOptions: async () => ({ success: true, data: { consignors: [] } }),
      getIntakes: async (_, take, skip) => {
        calls.push({ take, skip })
        const items = skip < count ? [{ id: 'intake', status: 'returned' }] : []
        return error ? { success: false, error } : { success: true, data: { count, items } }
      },
    },
  }
  const page = {}
  const components = {
    PageContainer: 'PageContainer', PlatformFilterBar: 'PlatformFilterBar', CreateIntakeButton: 'CreateIntakeButton',
    PageTitle: 'PageTitle', StatusFilter: 'StatusFilter', ListBand: 'ListBand', BandRow: 'BandRow',
    PillLink: 'PillLink', Pagination: 'Pagination', PlatformEmptyState: 'PlatformEmptyState', humanize: String,
  }
  Function('exports', 'require', outputText)(page, id => ports[id] ?? components)
  const tree = await page.ConsignmentListPage({ searchParams: Promise.resolve(params) })
  const nodes = []
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node?.props) return
    nodes.push(node)
    visit(node.props.children)
  }
  visit(tree)
  assert.equal(calls.length, 1)
  return type => nodes.find(node => node.type === type)?.props
}

test('page two after the last row leaves the filter links back to the remaining page', async () => {
  const find = await render({ page: '2', search: 'A & B', '!status_matches': '["returned"]', sortBy: '-createdAt' }, 25)
  assert.equal(find('PlatformEmptyState'), undefined)
  const url = new URL(find('PillLink').href, 'https://example.invalid')
  assert.equal(url.pathname, '/dashboard/platform/consignments')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    page: '1', search: 'A & B', '!status_matches': '["returned"]', sortBy: '-createdAt',
  })
})

test('use the filtered count and effective page size, preserving repeated parameters', async () => {
  const find = await render({ page: '9', pageSize: '10', tag: ['a', 'b'] }, 21)
  const query = new URL(find('PillLink').href, 'https://example.invalid').searchParams
  assert.equal(query.get('page'), '3')
  assert.equal(query.get('pageSize'), '10')
  assert.deepEqual(query.getAll('tag'), ['a', 'b'])
  assert.equal(find('Pagination'), undefined)
})

test('valid pages, truly empty results and lookup errors retain their distinct states', async () => {
  const params = { page: '2', search: 'cards' }
  const valid = await render(params, 26)
  assert.equal(valid('Pagination').currentPage, 2)
  assert.ok(valid('BandRow'))
  const empty = await render(params, 0)
  assert.equal(empty('PlatformEmptyState').title, 'No matching consignments')
  const failed = await render(params, 25, 'Lookup failed')
  assert.equal(failed('p').children, 'Lookup failed')
  for (const find of [valid, empty, failed]) assert.equal(find('PillLink'), undefined)
})
