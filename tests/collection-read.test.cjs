// node --test tests/collection-read.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fileName = 'features/storefront/screens/CollectionPage.tsx';
const { outputText, diagnostics } = ts.transpileModule(require('node:fs').readFileSync(fileName, 'utf8'), {
  fileName, reportDiagnostics: true,
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
assert.deepEqual(diagnostics.map(d => d.code), []);
const missing = new Error('404');
const collection = { id: 'series1', handle: 'base-set', title: 'Base Set' };
const filters = { page: '3', rarity: 'rare' };
const props = { params: Promise.resolve({ handle: collection.handle, countryCode: 'ca' }), searchParams: Promise.resolve(filters) };
function screen(response) {
  const modules = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/navigation': { notFound() { throw missing; } },
    '@/features/storefront/lib/data/collections': { getCollectionByHandle: async handle => {
      assert.equal(handle, collection.handle);
      if (response instanceof Error) throw response;
      return response;
    } },
    '@/features/storefront/modules/collections/templates': { default: 'shelf' },
  };
  const out = {};
  Function('exports', 'require', outputText)(out, key => modules[key] || {});
  return out;
}
for (const [name, response] of [
  ['request rejected', new Error('internal diagnostic')],
  ['missing envelope', null], ['absent field', {}],
  ['wrong collection', { productCollection: { ...collection, handle: 'another' } }],
  ['missing ID', { productCollection: { ...collection, id: '' } }],
]) {
  test(`${name} offers same-document retry instead of an incorrect shelf or 404`, async () => {
    const page = screen(response);
    assert.equal((await page.generateMetadata(props)).title, 'Collection unavailable');
    const body = JSON.stringify(await page.CollectionPage(props));
    assert.match(body, /Collection unavailable/);
    assert.match(body, /Try again/);
    assert.match(body, /"href":""/);
    assert.doesNotMatch(body, /internal diagnostic|Base Set|shelf/);
  });
}
test('explicit null retains missing behavior for metadata and page', async () => {
  const page = screen({ productCollection: null });
  for (const fn of [page.generateMetadata, page.CollectionPage]) await assert.rejects(fn(props), e => e === missing);
});
test('valid response preserves metadata, localized shelf and filters', async () => {
  const page = screen({ productCollection: collection });
  assert.deepEqual(await page.generateMetadata(props), { title: 'Base Set', description: 'Base Set collection' });
  const body = await page.CollectionPage(props);
  assert.equal(body.type, 'shelf');
  assert.equal(body.props.collection, collection);
  assert.equal(body.props.countryCode, 'ca');
  assert.equal(body.props.params, filters);
});
