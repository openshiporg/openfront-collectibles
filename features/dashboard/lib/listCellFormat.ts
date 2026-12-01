/**
 * How record-list cells read for fields whose stored form isn't what a person
 * should see: money kept in minor units (cents), rates kept in basis points,
 * and JSON blobs that carry a plain name. Display only; values are unchanged.
 */

type Kind = 'money' | 'basisPoints' | 'jsonName';

const COLUMNS: Record<string, Record<string, Kind>> = {
  Payment: { amount: 'money', amountRefunded: 'money' },
  Capture: { amount: 'money' },
  Refund: { amount: 'money' },
  PaymentCollection: { amount: 'money' },
  OrderMoneyAmount: { amount: 'money', originalAmount: 'money' },
  MoneyAmount: { amount: 'money', compareAmount: 'money' },
  GiftCard: { value: 'money', balance: 'money' },
  GiftCardTransaction: { amount: 'money' },
  LineItemAdjustment: { amount: 'money' },
  CustomShippingOption: { price: 'money' },
  ShippingMethod: { price: 'money', data: 'jsonName' },
  ShippingOptionRequirement: { amount: 'money' },
  Listing: { priceMinor: 'money', reservePriceMinor: 'money' },
  MarketPrice: { marketMinor: 'money', lowMinor: 'money', midMinor: 'money', highMinor: 'money', directLowMinor: 'money' },
  ValuationObservation: { amountMinor: 'money' },
  PricingRule: { percentBasisPoints: 'basisPoints' },
};

export function cellFormatKind(listKey: string, fieldKey: string): Kind | undefined {
  return COLUMNS[listKey]?.[fieldKey];
}

/** Extra fields to fetch so money can show in the row's own currency. */
export function currencyFieldsFor(listKey: string, fieldKeys: string[], listFields: Record<string, unknown>): string[] {
  const money = fieldKeys.some((f) => COLUMNS[listKey]?.[f] === 'money');
  if (!money) return [];
  return ['currencyCode'].filter((f) => f in listFields);
}

/** "Price (minor units)" → "Price", "Market Minor" → "Market", "Percent Basis Points" → "Percent". */
export function cellHeaderLabel(listKey: string, fieldKey: string, label: string): string {
  const kind = cellFormatKind(listKey, fieldKey);
  if (kind === 'money') return label.replace(/\s*\(minor units\)\s*$/i, '').replace(/\s+Minor$/i, '') || label;
  if (kind === 'basisPoints') return label.replace(/\s+Basis Points$/i, '') || label;
  return label;
}

function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(value / 100);
  } catch {
    return `${(value / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/** The cell text, or undefined to fall back to the field's own cell. */
export function formatCell(listKey: string, fieldKey: string, item: Record<string, any>): string | undefined {
  const kind = cellFormatKind(listKey, fieldKey);
  if (!kind) return undefined;
  const value = item[fieldKey];
  if (value === null || value === undefined || value === '') return undefined;
  if (kind === 'money') {
    const n = Number(value);
    if (!Number.isFinite(n)) return undefined;
    const currency = typeof item.currencyCode === 'string' && /^[a-z]{3}$/i.test(item.currencyCode) ? item.currencyCode : 'USD';
    return money(n, currency);
  }
  if (kind === 'basisPoints') {
    const n = Number(value);
    if (!Number.isFinite(n)) return undefined;
    return `${Number((n / 100).toFixed(2))}%`;
  }
  if (kind === 'jsonName') {
    const obj = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return null; } })() : value;
    const name = obj && typeof obj === 'object' ? obj.name ?? obj.label ?? obj.title : undefined;
    return typeof name === 'string' && name.trim() ? name : undefined;
  }
  return undefined;
}
