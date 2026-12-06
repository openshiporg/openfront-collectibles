// What a Payment record keeps from the provider. The client secret exists so the shopper's
// browser can confirm the payment; once the order is placed nothing reads it again, and a
// stored copy would show to every staff member who can open a payment. Provider ids stay,
// because refunds and reconciliation look the payment up by them.

const SECRET_KEY = /^(client_?secret|clientSecret)$/i;

export function paymentRecordData<T extends Record<string, unknown> | null | undefined>(data: T): T {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  return Object.fromEntries(Object.entries(data).filter(([key]) => !SECRET_KEY.test(key))) as T;
}

/** The same record for display: secrets saved by earlier versions read as hidden. */
export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, inner]) => [
    key,
    SECRET_KEY.test(key) && inner ? 'Hidden' : redactSecrets(inner),
  ]));
}
