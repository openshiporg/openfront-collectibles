import { keystoneClient } from '@/features/dashboard/lib/keystoneClient';

// Stock export: every variant the shop holds a SKU for, as a CSV the import on Cards & sets reads back.

const cell = (value: unknown) => {
  const text = value == null ? '' : String(value);
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const amount = (minor: unknown) => (typeof minor === 'number' ? (minor / 100).toFixed(2) : '');

export async function GET() {
  // Staff with inventory access only; the dashboard layout does not guard route handlers.
  const who = await keystoneClient<{ authenticatedItem: { role?: { canManageInventory?: boolean } | null } | null }>(
    `query { authenticatedItem { ... on User { role { canManageInventory } } } }`, {}, { cache: 'no-store' });
  if (!who.success || !who.data.authenticatedItem?.role?.canManageInventory) return new Response('Not found', { status: 404 });
  const store = await keystoneClient<{ stores: { defaultCurrencyCode: string }[] }>(`query { stores(take: 1) { defaultCurrencyCode } }`, {}, { cache: 'no-store' });
  const currency = (store.success ? store.data.stores[0]?.defaultCurrencyCode : '') || 'usd';
  const rows: any[] = [];
  for (let skip = 0; skip < 50000; skip += 500) {
    const page = await keystoneClient<{ productVariants: any[] }>(
      `query StockExport($skip: Int!) {
        productVariants(where: { sku: { not: { equals: "" } } }, orderBy: [{ sku: asc }], take: 500, skip: $skip) {
          sku title stockKind cardCondition cardFinish inventoryQuantity metadata
          prices(where: { priceList: null }) { amount currency { code } }
          product { title status catalogItem { title cardNumber collectibleSet { name handle } } }
        }
      }`,
      { skip },
      { cache: 'no-store' },
    );
    if (!page.success) return new Response('Not found', { status: 404 });
    rows.push(...page.data.productVariants);
    if (page.data.productVariants.length < 500) break;
  }
  const header = ['set', 'number', 'condition', 'finish', 'quantity', 'cost', 'price', 'sku', 'kind', 'card', 'set_name', 'product', 'status'];
  const lines = rows.map((v) => {
    const card = v.product?.catalogItem;
    const price = (v.prices ?? []).find((p: any) => p.currency?.code?.toLowerCase() === currency.toLowerCase());
    return [
      card?.collectibleSet?.handle, card?.cardNumber, v.cardCondition, v.cardFinish, v.inventoryQuantity,
      amount(v.metadata?.costBasisMinor), amount(price?.amount), v.sku, v.stockKind, card?.title, card?.collectibleSet?.name, v.product?.title, v.product?.status,
    ].map(cell).join(',');
  });
  const day = new Date().toISOString().slice(0, 10);
  return new Response([header.join(','), ...lines].join('\r\n') + '\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="stock-${day}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
