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

// Collectibles money fields all end in "Minor"; rates in "BasisPoints".
const CENTS_FIELDS: Record<string, string[]> = {
  AccountLineItem: ['amount'],
  Account: ['totalAmount', 'paidAmount', 'availableCredit', 'creditLimit'],
  Invoice: ['totalAmount', 'paidAmount'],
  BusinessAccountRequest: ['requestedCreditLimit', 'approvedCreditLimit'],
  PaymentSession: ['amount'],
  ShippingOption: ['amount'],
};

export function cellFormatKind(listKey: string, fieldKey: string): Kind | undefined {
  const listed = COLUMNS[listKey]?.[fieldKey];
  if (listed) return listed;
  if (/BasisPoints$/.test(fieldKey)) return 'basisPoints';
  if (/Minor$/.test(fieldKey)) return 'money';
  if (CENTS_FIELDS[listKey]?.includes(fieldKey)) return 'money';
  return undefined;
}

/** For record forms: an integer field shown and typed as money or a percent. */
export function integerDisplayKind(listKey: string, fieldKey: string): 'money' | 'basisPoints' | undefined {
  const kind = cellFormatKind(listKey, fieldKey);
  return kind === 'money' || kind === 'basisPoints' ? kind : undefined;
}

/** Field label without storage words: "Price (minor units)" → "Price", "Percent Basis Points" → "Percent". */
export function fieldLabelFor(listKey: string, fieldKey: string, label: string): string {
  const kind = integerDisplayKind(listKey, fieldKey);
  if (!kind) return label;
  const cleaned = label
    .replace(/\s*\((minor units|in cents)\)\s*$/i, '')
    .replace(/\s+Minor$/i, '')
    .replace(/\s+Basis Points$/i, '')
    .trim();
  if (!cleaned) return label;
  return kind === 'basisPoints' && !/percent|%/i.test(cleaned) ? `${cleaned} (%)` : cleaned;
}

/** Extra fields to fetch so money can show in the row's own currency. */
export function currencyFieldsFor(listKey: string, fieldKeys: string[], listFields: Record<string, unknown>): string[] {
  const money = fieldKeys.some((f) => COLUMNS[listKey]?.[f] === 'money');
  if (!money) return [];
  return ['currencyCode'].filter((f) => f in listFields);
}

/** "Price (minor units)" → "Price", "Market Minor" → "Market", "Percent Basis Points" → "Percent". */
export function cellHeaderLabel(listKey: string, fieldKey: string, label: string): string {
  return fieldLabelFor(listKey, fieldKey, label);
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

/** Help text written for the stored form ("minor units", "10000 is 100%") is replaced. */
export function fieldDescriptionFor(listKey: string, fieldKey: string, description?: string | null): string | undefined {
  const kind = integerDisplayKind(listKey, fieldKey);
  if (!description) return description ?? undefined;
  if (!kind) return description;
  if (/minor units|in cents|basis points|\b10000\b/i.test(description)) {
    if (/floor/i.test(description)) return 'Lowest price this rule will set';
    if (/basis price/i.test(description)) return '100% is the basis price';
    return undefined;
  }
  return description;
}

/** Stored integer → what a person types and reads (cents → dollars, basis points → percent). */
export function toDisplayNumber(stored: number | null | undefined): string {
  if (stored === null || stored === undefined) return '';
  return String(Number((stored / 100).toFixed(2)));
}

/** What a person typed → stored integer. */
export function fromDisplayNumber(typed: string): number | null {
  if (typed.trim() === '') return null;
  const n = Number(typed);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
