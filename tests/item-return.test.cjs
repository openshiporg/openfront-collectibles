const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const cards = { sealedFormatLabel: () => '', SlabView: 'slab' };
function load(file, deps = {}) {
  const fileName = `features/storefront/${file}.tsx`;
  const { outputText, diagnostics } = ts.transpileModule(require('node:fs').readFileSync(fileName, 'utf8'), {
    fileName, reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.deepEqual(diagnostics, []);
  const out = {};
  Function('exports', 'require', outputText)(out, key => {
    if (key === 'react/jsx-runtime') return require(key);
    if (key === 'next/link') return { default: 'link' };
    if (key.endsWith('/components/cards')) return cards;
    return deps[key.split('/').pop()] || {};
  });
  return out;
}
const detail = load('modules/cards/card-detail');
const tile = load('modules/cards/product-card-tile');
function find(node, type) {
  if (Array.isArray(node)) return node.flatMap(child => find(child, type));
  if (!node?.props) return [];
  if (node.type === type) return [node.props];
  return find(node.props.children, type);
}
async function check(kinds, expected, label, subtitle = '', hasGrade = false) {
  const product = { handle: 'one', title: 'Card', subtitle, productVariants: kinds.map((stockKind, i) => ({ id: String(i), stockKind })) };
  const catalogItem = { id: 'card', title: 'Card', kind: kinds.includes('sealed') ? 'sealed' : 'single', collectibleSet: { handle: 'base', name: 'Base' } };
  const { ProductPage } = load('screens/ProductPage', {
    regions: { getRegion: async () => ({ id: 'region' }) }, products: { getProductByHandle: async () => ({ product }) },
    collectibles: { getPublicCollectibleListingForVariant: async () => null },
    cards: { getProductCard: async () => ({ ...product, catalogItem }), getCardMarket: async () => null, getCardProducts: async () => ({ products: [] }) },
    'collectible-evidence-presentation': { slabFromGrading: () => null }, 'card-enums': { GRADERS: [] },
    'card-detail': detail, 'product-card-tile': tile,
  });
  const page = await ProductPage({ params: Promise.resolve({ countryCode: 'ca', handle: 'one' }) });
  const [props] = find(page, detail.CardDetail);
  const view = detail.CardDetail(props);
  const [nav] = find(view, 'nav');
  const [shelf, set] = find(nav.children, 'link');
  assert.equal(set.href, '/ca/sets/base');
  assert.equal(find(view, 'slab').length, Number(hasGrade));
  assert.equal(shelf.href, `/ca/store?kind=${expected}`);
  assert.equal(shelf.children, label);
}
test('graded listing without a parseable label returns to Graded, without inventing a slab', () => check(['graded'], 'graded', 'Graded'));
test('multiple graded variants still belong on Graded without grade metadata', () => check(['graded', 'graded'], 'graded', 'Graded', 'Base edition'));
test('recognized grade keeps its presentation and navigation', () => check(['graded'], 'graded', 'Graded', 'PSA 9', true));
test('raw listing stays on Singles even with grade-like text', () => check(['raw'], 'raw', 'Singles', 'PSA 9'));
test('sealed item keeps its shelf', () => check(['sealed'], 'sealed', 'Sealed'));
test('mixed variants with no grade keep the existing Singles destination', () => check(['raw', 'graded'], 'raw', 'Singles'));
test('no variants do not imply graded', () => check([], 'raw', 'Singles'));
