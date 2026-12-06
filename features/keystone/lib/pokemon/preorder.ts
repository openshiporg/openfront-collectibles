// Pre-order state is read from the street date on every request: nothing flips a flag when
// the date arrives. Until that day a variant sells as a pre-order (with its per-customer
// limit); from that day on it is ordinary stock.

type Dated = string | Date | null | undefined;

function passed(date: Dated, now: number) {
  if (!date) return false;
  const time = new Date(date).getTime();
  return !Number.isNaN(time) && time <= now;
}

/** True while a variant flagged as a pre-order has not reached its street date. */
export function preorderOpen(variant: { preorder?: boolean | null; preorderReleaseDate?: Dated } | null | undefined, now = Date.now()) {
  return Boolean(variant?.preorder) && !passed(variant?.preorderReleaseDate, now);
}

/** A set marked pre-order or announced reads as released once its release date has passed. */
export function setReleaseStatus<T extends string | null | undefined>(status: T, releaseDate: Dated, now = Date.now()): T | 'released' {
  return status && status !== 'released' && passed(releaseDate, now) ? 'released' : status;
}
