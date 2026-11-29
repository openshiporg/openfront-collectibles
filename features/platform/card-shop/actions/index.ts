'use server';

import { revalidatePath } from 'next/cache';
import { keystoneClient } from '@/features/dashboard/lib/keystoneClient';

// Card shop desks: sets and checklists, market refresh and repricing, slabs, sealed and the buylist.

type Result<T = unknown> = { success: true; data: T } | { success: false; error: string };

async function run<T>(query: string, variables: Record<string, unknown> = {}): Promise<Result<T>> {
  const response = await keystoneClient<T>(query, variables, { cache: 'no-store' });
  return response.success ? { success: true, data: response.data } : { success: false, error: response.error };
}

export async function getStoreCurrency(): Promise<string> {
  const response = await run<{ stores: { defaultCurrencyCode: string | null }[] }>(`query { stores(take: 1) { defaultCurrencyCode } }`);
  return (response.success && response.data.stores[0]?.defaultCurrencyCode) || 'usd';
}

export async function getCardSets() {
  const currencyCode = await getStoreCurrency();
  const response = await run<{ publicCardSets: any[] }>(`query CardSets($c: String) { publicCardSets(currencyCode: $c) }`, { c: currencyCode });
  return response.success ? { success: true as const, data: { sets: response.data.publicCardSets ?? [], currencyCode } } : response;
}

export async function getSetChecklist(handle: string) {
  const currencyCode = await getStoreCurrency();
  const response = await run<{ publicSetChecklist: any }>(`query Checklist($h: String!, $c: String) { publicSetChecklist(handle: $h, currencyCode: $c) }`, { h: handle, c: currencyCode });
  if (!response.success) return response;
  const checklist = response.data.publicSetChecklist;
  if (!checklist) return { success: true as const, data: null };
  // Product ids for the edit links; the public projection only carries handles.
  const handles = (checklist.cards as any[]).flatMap((card) => (card.stock as any[]).map((s) => s.handle)).filter(Boolean);
  const ids = handles.length
    ? await run<{ products: { id: string; handle: string }[] }>(`query Ids($h: [String!]) { products(where: { handle: { in: $h } }, take: 1000) { id handle } }`, { h: handles })
    : null;
  const idByHandle = Object.fromEntries((ids?.success ? ids.data.products : []).map((p) => [p.handle, p.id]));
  return { success: true as const, data: { ...checklist, idByHandle } };
}

export async function getPricingRules() {
  return run<{ pricingRules: any[] }>(`query { pricingRules(orderBy: [{ appliesTo: asc }, { priority: desc }]) { id name active appliesTo condition basis percentBasisPoints minimumMinor maximumChangeBasisPoints rounding priority } }`);
}

export async function getMarketStatus() {
  return run<{ latest: { observedAt: string; source: string }[]; marketPricesCount: number }>(
    `query { latest: marketPrices(orderBy: { observedAt: desc }, take: 1) { observedAt source } marketPricesCount }`,
  );
}

export async function refreshMarketPricesAction(_prev: unknown, _form?: FormData): Promise<Result<{ observedAt: string; sets: { set: string; readings: number; error?: string }[]; buylistEntries: number }>> {
  const response = await run<{ refreshMarketPrices: any }>(`mutation { refreshMarketPrices(input: {}) }`);
  if (!response.success) return response;
  revalidatePath('/dashboard/platform/pricing');
  revalidatePath('/dashboard/platform/buylist');
  revalidatePath('/dashboard/platform/cards', 'layout');
  return { success: true, data: response.data.refreshMarketPrices };
}

export async function repriceAction(_prev: unknown, form: FormData): Promise<Result<any>> {
  const apply = form.get('apply') === 'true';
  const response = await run<{ repriceInventory: any }>(`mutation Reprice($input: JSON) { repriceInventory(input: $input) }`, { input: { apply } });
  if (!response.success) return response;
  if (apply) {
    revalidatePath('/dashboard/platform/pricing');
    revalidatePath('/dashboard/platform/cards', 'layout');
  }
  return { success: true, data: response.data.repriceInventory };
}

const GRADED_SELECTION = `
  id title sku inventoryQuantity cardFinish
  prices(where: { priceList: null }) { amount currency { code } }
  collectibleInventoryUnit {
    id status ownershipBasis
    specimen {
      specimenCode
      gradeObservations(orderBy: { observedAt: desc }, take: 1) {
        reportedGrade reportedLabel certificateReference certificateLookupUrl
        gradingCompany { code name }
      }
      identifiers(where: { type: { equals: "certificate" } }) { value evidence }
    }
  }
  product {
    id title handle status
    catalogItem { id title cardNumber rarity imageUrl imageLargeUrl year collectibleSet { name code releaseDate } }
  }
`;

export async function getGradedSlabs() {
  return run<{ productVariants: any[] }>(`query { productVariants(where: { stockKind: { equals: "graded" } }, orderBy: { createdAt: desc }, take: 500) { ${GRADED_SELECTION} } }`);
}

export async function getSealedStock() {
  const response = await run<{ productVariants: any[] }>(`query {
    productVariants(where: { stockKind: { equals: "sealed" } }, orderBy: [{ preorder: desc }, { createdAt: asc }], take: 500) {
      id title sku inventoryQuantity preorder preorderReleaseDate preorderLimitPerCustomer
      prices(where: { priceList: null }) { amount currency { code } }
      product { id title handle status catalogItem { id title sealedFormat collectibleSet { name code logoUrl releaseDate releaseStatus } } }
    }
  }`);
  if (!response.success) return response;
  const ids = response.data.productVariants.map((v) => v.id);
  const sold = ids.length
    ? await run<{ orderLineItems: { quantity: number; productVariant: { id: string } | null; order: { status: string } | null }[] }>(
        `query Sold($ids: [ID!]) { orderLineItems(where: { productVariant: { id: { in: $ids } } }, take: 5000) { quantity productVariant { id } order { status } } }`,
        { ids },
      )
    : null;
  const soldByVariant: Record<string, number> = {};
  if (sold?.success) {
    for (const line of sold.data.orderLineItems) {
      if (!line.productVariant || line.order?.status === 'canceled') continue;
      soldByVariant[line.productVariant.id] = (soldByVariant[line.productVariant.id] ?? 0) + line.quantity;
    }
  }
  return { success: true as const, data: { variants: response.data.productVariants, soldByVariant, soldKnown: Boolean(sold?.success) } };
}

export async function getActiveBuylist() {
  return run<{ buylists: any[] }>(`query {
    buylists(orderBy: [{ status: asc }, { createdAt: asc }], take: 5) {
      id name status currencyCode cashPercentBasisPoints creditPercentBasisPoints conditionBasisPoints minimumOfferMinor publicNotes
      entries(orderBy: [{ hotlist: desc }, { offerAmountMinor: desc }], take: 500) {
        id cardFinish minimumCondition pricingMode offerAmountMinor creditOfferMinor hotlist maximumQuantity quantityBought active
        catalogItem {
          id title cardNumber rarity imageUrl kind
          collectibleSet { name code }
          marketPrices(orderBy: { observedAt: desc }, take: 6) { finish marketMinor lowMinor observedAt grade }
        }
      }
    }
  }`);
}

/** Per set, one boolean per single in number order: does the shop have a copy for sale? */
export async function getSetStrips(): Promise<Result<Record<string, boolean[]>>> {
  const [catalog, products] = await Promise.all([
    run<{ catalogItems: { id: string; collectibleSet: { handle: string } | null }[] }>(
      `query { catalogItems(where: { kind: { equals: "single" } }, orderBy: { numberSort: asc }, take: 20000) { id collectibleSet { handle } } }`,
    ),
    run<{ products: { catalogItem: { id: string } | null; productVariants: { inventoryQuantity: number }[] }[] }>(
      `query { products(where: { status: { equals: published }, catalogItem: { kind: { equals: "single" } } }, take: 5000) { catalogItem { id } productVariants { inventoryQuantity } } }`,
    ),
  ]);
  if (!catalog.success) return catalog;
  if (!products.success) return products;
  const stocked = new Set(
    products.data.products.filter((p) => p.catalogItem && p.productVariants.some((v) => v.inventoryQuantity > 0)).map((p) => p.catalogItem!.id),
  );
  const strips: Record<string, boolean[]> = {};
  for (const item of catalog.data.catalogItems) {
    const handle = item.collectibleSet?.handle;
    if (!handle) continue;
    (strips[handle] ??= []).push(stocked.has(item.id));
  }
  return { success: true, data: strips };
}

const toMinor = (value: FormDataEntryValue | null) => {
  const text = String(value ?? '').trim().replace(/[$,\s]/g, '');
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN;
  return Math.round(Number(text) * 100);
};

/** Stock raw copies of a card from the set checklist. */
export async function stockCardAction(_prev: unknown, form: FormData): Promise<Result<{ sku: string; quantity: number; created: boolean; productId: string }>> {
  const cost = toMinor(form.get('cost'));
  const price = toMinor(form.get('price'));
  if (Number.isNaN(cost) || Number.isNaN(price)) return { success: false, error: 'Enter amounts like 12.50' };
  const response = await run<{ stockCardSingle: any }>(`mutation Stock($input: JSON!) { stockCardSingle(input: $input) }`, {
    input: {
      catalogItemId: String(form.get('catalogItemId') || ''),
      condition: String(form.get('condition') || ''),
      finish: String(form.get('finish') || '') || null,
      quantity: Number(form.get('quantity') || 0),
      unitCostMinor: cost,
      priceMinor: price,
    },
  });
  if (!response.success) return response;
  revalidatePath('/dashboard/platform/cards', 'layout');
  return { success: true, data: response.data.stockCardSingle };
}

// ---- Pricing rules and buylist: edited on their own desks ----

const str = (form: FormData, key: string, max = 300) => String(form.get(key) ?? '').trim().slice(0, max);
/** "12.5" percent to 1250 basis points; null when empty or not a number. */
const basisPoints = (value: string) => (value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.round(Number(value) * 100) : null);
/** "4.99" to 499 minor units; null when empty or not a number. */
const minorUnits = (value: string) => (value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.round(Number(value) * 100) : null);
const wholeNumber = (value: string) => (/^\d{1,9}$/.test(value) ? Number(value) : null);

export async function savePricingRuleAction(_prev: unknown, form: FormData): Promise<Result<{ id: string }>> {
  const id = str(form, 'id', 64);
  const name = str(form, 'name', 120);
  const percent = basisPoints(str(form, 'percent', 8));
  const minimum = minorUnits(str(form, 'minimum', 12));
  const review = basisPoints(str(form, 'review', 8));
  if (!name) return { success: false, error: 'Name the rule' };
  if (percent == null || percent > 100000) return { success: false, error: 'Percent of the basis price must be 0 to 1000' };
  if (minimum == null) return { success: false, error: 'Enter a price floor, 0 or more' };
  if (review == null) return { success: false, error: 'Enter the review limit as a percent, 0 for none' };
  const data = {
    name,
    active: form.get('active') === 'on',
    appliesTo: str(form, 'appliesTo', 20) || 'raw',
    condition: str(form, 'condition', 10) || null,
    basis: str(form, 'basis', 20) || 'market',
    percentBasisPoints: percent,
    minimumMinor: minimum,
    maximumChangeBasisPoints: review,
    rounding: str(form, 'rounding', 20) || 'ninety_nine',
    priority: wholeNumber(str(form, 'priority', 9)) ?? 0,
  };
  const response = id
    ? await run<{ rule: { id: string } }>(`mutation($id: ID!, $data: PricingRuleUpdateInput!) { rule: updatePricingRule(where: { id: $id }, data: $data) { id } }`, { id, data })
    : await run<{ rule: { id: string } }>(`mutation($data: PricingRuleCreateInput!) { rule: createPricingRule(data: $data) { id } }`, { data });
  if (!response.success) return { success: false, error: 'Rule not saved. Check the values and your permissions.' };
  revalidatePath('/dashboard/platform/pricing');
  return { success: true, data: { id: response.data.rule.id } };
}

export async function deletePricingRuleAction(_prev: unknown, form: FormData): Promise<Result<{ id: string }>> {
  const id = str(form, 'id', 64);
  const response = await run(`mutation($id: ID!) { deletePricingRule(where: { id: $id }) { id } }`, { id });
  if (!response.success) return { success: false, error: 'Rule not removed. Check your permissions.' };
  revalidatePath('/dashboard/platform/pricing');
  return { success: true, data: { id } };
}

export async function saveBuylistTermsAction(_prev: unknown, form: FormData): Promise<Result<{ id: string }>> {
  const id = str(form, 'id', 64);
  const name = str(form, 'name', 120);
  const cash = basisPoints(str(form, 'cash', 8));
  const credit = basisPoints(str(form, 'credit', 8));
  const minimum = minorUnits(str(form, 'minimum', 12));
  if (!name) return { success: false, error: 'Name the buylist' };
  if (cash == null || cash > 10000) return { success: false, error: 'Cash share must be 0 to 100 percent of market' };
  if (credit == null || credit > 15000) return { success: false, error: 'Store credit share must be 0 to 150 percent of market' };
  if (minimum == null) return { success: false, error: 'Enter a minimum offer, 0 or more' };
  const conditionBasisPoints: Record<string, number> = { NM: 10000 };
  for (const code of ['LP', 'MP', 'HP', 'DMG']) {
    const share = basisPoints(str(form, `share${code}`, 8));
    if (share == null || share > 10000) return { success: false, error: `${code} share must be 0 to 100 percent of the Near Mint offer` };
    conditionBasisPoints[code] = share;
  }
  const data: Record<string, unknown> = {
    name,
    status: str(form, 'status', 20) || 'draft',
    cashPercentBasisPoints: cash,
    creditPercentBasisPoints: credit,
    minimumOfferMinor: minimum,
    conditionBasisPoints,
    publicNotes: str(form, 'publicNotes', 2000),
  };
  let response;
  if (id) {
    response = await run<{ buylist: { id: string } }>(`mutation($id: ID!, $data: BuylistUpdateInput!) { buylist: updateBuylist(where: { id: $id }, data: $data) { id } }`, { id, data });
  } else {
    const store = await run<{ stores: { id: string; defaultCurrencyCode: string }[] }>(`query { stores(take: 1) { id defaultCurrencyCode } }`);
    if (!store.success || !store.data.stores[0]) return { success: false, error: 'Set up the store before opening a buylist' };
    data.store = { connect: { id: store.data.stores[0].id } };
    data.currencyCode = (store.data.stores[0].defaultCurrencyCode || 'USD').toUpperCase();
    response = await run<{ buylist: { id: string } }>(`mutation($data: BuylistCreateInput!) { buylist: createBuylist(data: $data) { id } }`, { data });
  }
  if (!response.success) return { success: false, error: 'Terms not saved. Check the values and your permissions.' };
  revalidatePath('/dashboard/platform/buylist');
  return { success: true, data: { id: response.data.buylist.id } };
}

/** Card printings by name or number, for adding a card to the buylist. */
export async function searchBuylistCards(term: string) {
  const search = term.trim().slice(0, 80);
  if (search.length < 2) return { success: true as const, data: { catalogItems: [] as any[] } };
  return run<{ catalogItems: any[] }>(
    `query($where: CatalogItemWhereInput!) {
      catalogItems(where: $where, orderBy: [{ title: asc }], take: 12) {
        id title cardNumber rarity collectibleSet { name }
        marketPrices(orderBy: { observedAt: desc }, take: 6) { finish marketMinor midMinor grade }
      }
    }`,
    { where: { kind: { equals: 'single' }, OR: [{ title: { contains: search, mode: 'insensitive' } }, { cardNumber: { contains: search, mode: 'insensitive' } }] } },
  );
}

export async function saveBuylistEntryAction(_prev: unknown, form: FormData): Promise<Result<{ id: string }>> {
  const id = str(form, 'id', 64);
  const buylistId = str(form, 'buylistId', 64);
  const catalogItemId = str(form, 'catalogItemId', 64);
  const pricingMode = str(form, 'pricingMode', 10) === 'fixed' ? 'fixed' : 'market';
  const cardFinish = str(form, 'cardFinish', 40) || null;
  const cap = str(form, 'maximumQuantity', 9);
  if (!id && !catalogItemId) return { success: false, error: 'Choose a card' };
  if (cap !== '' && wholeNumber(cap) == null) return { success: false, error: 'Stock cap must be a whole number, or empty for no cap' };

  const data: Record<string, unknown> = {
    pricingMode,
    cardFinish,
    minimumCondition: str(form, 'minimumCondition', 10) || 'MP',
    hotlist: form.get('hotlist') === 'on',
    maximumQuantity: cap === '' ? null : wholeNumber(cap),
    active: str(form, 'active', 10) === 'paused' ? 'paused' : 'active',
  };

  if (pricingMode === 'fixed') {
    const cash = minorUnits(str(form, 'cashOffer', 12));
    const credit = minorUnits(str(form, 'creditOffer', 12));
    if (cash == null) return { success: false, error: 'Enter the Near Mint cash offer' };
    data.offerAmountMinor = cash;
    data.creditOfferMinor = credit ?? cash;
  } else {
    // A market offer is the buylist's share of the card's latest market reading.
    const lookup = await run<{ buylist: any; catalogItem: any; buylistEntry: any }>(
      `query($buylist: ID!, $card: ID!, $entry: ID!) {
        buylist(where: { id: $buylist }) { cashPercentBasisPoints creditPercentBasisPoints minimumOfferMinor }
        catalogItem(where: { id: $card }) { marketPrices(orderBy: { observedAt: desc }, take: 12) { finish marketMinor midMinor grade } }
        buylistEntry(where: { id: $entry }) { buylist { cashPercentBasisPoints creditPercentBasisPoints minimumOfferMinor } catalogItem { marketPrices(orderBy: { observedAt: desc }, take: 12) { finish marketMinor midMinor grade } } }
      }`,
      { buylist: buylistId || 'none', card: catalogItemId || 'none', entry: id || 'none' },
    );
    if (!lookup.success) return { success: false, error: 'Card not saved. Check your permissions.' };
    const terms = lookup.data.buylistEntry?.buylist ?? lookup.data.buylist;
    const readings: any[] = (lookup.data.buylistEntry?.catalogItem ?? lookup.data.catalogItem)?.marketPrices ?? [];
    const reading = readings.find((m) => !m.grade && (!cardFinish || m.finish === cardFinish));
    const market = reading?.marketMinor ?? reading?.midMinor;
    if (!terms) return { success: false, error: 'Save the buylist terms first' };
    if (!market) return { success: false, error: 'No market reading for this card and finish. Use a fixed offer, or refresh market prices first.' };
    const floor = terms.minimumOfferMinor ?? 0;
    data.offerAmountMinor = Math.max(Math.floor((market * terms.cashPercentBasisPoints) / 10000), floor);
    data.creditOfferMinor = Math.max(Math.floor((market * terms.creditPercentBasisPoints) / 10000), floor);
  }

  let response;
  if (id) {
    response = await run<{ entry: { id: string } }>(`mutation($id: ID!, $data: BuylistEntryUpdateInput!) { entry: updateBuylistEntry(where: { id: $id }, data: $data) { id } }`, { id, data });
  } else {
    if (!buylistId) return { success: false, error: 'Save the buylist terms first' };
    data.buylist = { connect: { id: buylistId } };
    data.catalogItem = { connect: { id: catalogItemId } };
    response = await run<{ entry: { id: string } }>(`mutation($data: BuylistEntryCreateInput!) { entry: createBuylistEntry(data: $data) { id } }`, { data });
  }
  if (!response.success) return { success: false, error: 'Card not saved. Check the values and your permissions.' };
  revalidatePath('/dashboard/platform/buylist');
  return { success: true, data: { id: response.data.entry.id } };
}

export async function removeBuylistEntryAction(_prev: unknown, form: FormData): Promise<Result<{ id: string }>> {
  const id = str(form, 'id', 64);
  const response = await run(`mutation($id: ID!) { deleteBuylistEntry(where: { id: $id }) { id } }`, { id });
  if (!response.success) return { success: false, error: 'Card not removed. Check your permissions.' };
  revalidatePath('/dashboard/platform/buylist');
  return { success: true, data: { id } };
}
