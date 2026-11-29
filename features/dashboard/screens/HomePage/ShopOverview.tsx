import Link from 'next/link'
import { keystoneClient } from '../../lib/keystoneClient'
import { Dot } from '@/features/platform/components/vault-primitives'

// The shop at a glance: what is waiting on staff, then what is on the shelf.
// Each figure is its own query, so a role without access to one simply does not see that row.

type Row = { label: string; hint: string; href: string; query: string; waiting?: boolean }

const WORK: Row[] = [
  { label: 'Orders to ship', hint: 'Paid or awaiting payment, not yet fulfilled', href: '/dashboard/platform/orders', waiting: true,
    query: `ordersCount(where: { status: { in: [pending, requires_action] } })` },
  { label: 'Open orders with a graded slab', hint: 'Set signature, insurance and packing before they ship', href: '/dashboard/platform/high-value-fulfillment', waiting: true,
    query: `ordersCount(where: { status: { in: [pending, requires_action] }, lineItems: { some: { productVariant: { stockKind: { equals: "graded" } } } } })` },
  { label: 'Trade-ins to inspect', hint: 'Submitted, received or being inspected', href: '/dashboard/platform/trade-ins', waiting: true,
    query: `tradeInSubmissionsCount(where: { status: { in: ["submitted", "received", "inspecting"] } })` },
  { label: 'Consignments in intake', hint: 'Submitted, received or being inspected', href: '/dashboard/platform/consignments', waiting: true,
    query: `consignmentIntakesCount(where: { status: { in: ["submitted", "received", "inspecting"] } })` },
  { label: 'Open disputes', hint: 'Claims and chargebacks awaiting a decision', href: '/dashboard/platform/disputes', waiting: true,
    query: `disputeCasesCount(where: { status: { in: ["open", "evidence_requested", "review"] } })` },
]

const SHELF: Row[] = [
  { label: 'Singles in stock', hint: 'Card and condition combinations with copies on hand', href: '/dashboard/platform/cards',
    query: `productVariantsCount(where: { stockKind: { equals: "raw" }, inventoryQuantity: { gt: 0 } })` },
  { label: 'Graded slabs in stock', hint: 'Individually tracked slabs', href: '/dashboard/platform/graded',
    query: `productVariantsCount(where: { stockKind: { equals: "graded" }, inventoryQuantity: { gt: 0 } })` },
  { label: 'Sealed products in stock', hint: 'Packs, boxes and pre-orders', href: '/dashboard/platform/sealed',
    query: `productVariantsCount(where: { stockKind: { equals: "sealed" }, inventoryQuantity: { gt: 0 } })` },
  { label: 'Cards on the buylist', hint: 'What the shop is buying now', href: '/dashboard/platform/buylist',
    query: `buylistEntriesCount(where: { active: { equals: "active" } })` },
]

async function count(row: Row): Promise<(Row & { value: number }) | null> {
  const response = await keystoneClient<{ value: number }>(`query { value: ${row.query} }`, {}, { cache: 'no-store' })
  return response.success && typeof response.data.value === 'number' ? { ...row, value: response.data.value } : null
}

function Section({ title, rows }: { title: string; rows: (Row & { value: number })[] }) {
  if (rows.length === 0) return null
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">{title}</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-xl bg-muted/40 ring-1 ring-inset ring-border/60">
        {rows.map((row) => (
          <li key={row.label}>
            <Link href={row.href} className="flex min-h-14 items-center justify-between gap-4 px-4 py-2.5 transition-colors hover:bg-muted">
              <span className="grid min-w-0 gap-0.5">
                <span className="flex items-baseline gap-2 text-sm font-medium text-foreground">
                  {row.waiting ? <Dot tone={row.value > 0 ? 'warn' : 'muted'} /> : null}
                  {row.label}
                </span>
                <span className="text-xs text-muted-foreground">{row.hint}</span>
              </span>
              <span className="shrink-0 font-mono text-lg tabular-nums text-foreground">{row.value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export async function ShopOverview({ hiddenPaths }: { hiddenPaths: Set<string> }) {
  // A page the role cannot open is not offered as a row.
  const allowed = (row: Row) => !hiddenPaths.has(row.href)
  const [work, shelf] = await Promise.all([
    Promise.all(WORK.filter(allowed).map(count)),
    Promise.all(SHELF.filter(allowed).map(count)),
  ])
  const present = <T,>(value: T | null): value is T => value !== null
  return (
    <div className="grid gap-6">
      <Section title="Waiting on you" rows={work.filter(present)} />
      <Section title="On the shelf" rows={shelf.filter(present)} />
    </div>
  )
}
