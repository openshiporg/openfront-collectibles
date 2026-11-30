import { SetSummary } from '@/features/storefront/components/cards';
import { getCardSets, getSetStrips } from '../actions';
import { DeskEmpty, DeskError, DeskFrame, DeskLink } from '../components/frame';
import { StockImport } from '../components/StockImport';
import { plural } from '@/features/platform/lib/plural'
import { keystoneClient } from '@/features/dashboard/lib/keystoneClient';

export async function CardSetsPage() {
  const [sets, strips, who] = await Promise.all([
    getCardSets(),
    getSetStrips(),
    keystoneClient<{ authenticatedItem: { role?: { canManageInventory?: boolean } | null } | null }>(
      `query { authenticatedItem { ... on User { role { canManageInventory } } } }`),
  ]);
  // Export and import read and write stock, so they need the same permission as the export route.
  const canStock = who.success && who.data.authenticatedItem?.role?.canManageInventory === true;
  if (!sets.success) {
    return <DeskFrame title="Cards & sets"><DeskError message={sets.error} /></DeskFrame>;
  }
  const list = sets.data.sets as any[];
  const stripBySet = strips.success ? strips.data : {};
  const stocked = list.reduce((sum, set) => sum + (set.cardsStocked ?? 0), 0);

  return (
    <DeskFrame
      title="Cards & sets"
      meta={`${plural(list.length, 'set')} · ${plural(stocked, 'card')} in stock`}
      actions={<><DeskLink href="/dashboard/platform/pricing">Market & repricing</DeskLink>{canStock && <a href="/dashboard/platform/cards/export" download className="inline-flex min-h-9 items-center border border-border px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-muted max-sm:min-h-10">Export stock (CSV)</a>}<DeskLink href="/dashboard/collectible-sets">Edit sets</DeskLink></>}
    >
      {canStock && <StockImport />}
      {list.length === 0 ? (
        <DeskEmpty>No card sets yet. Onboarding imports the set checklists; sets can also be added under Edit sets.</DeskEmpty>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {list.map((set) => (
            <li key={set.handle}>
              <SetSummary
                set={set}
                have={set.cardsStocked ?? 0}
                haveLabel="in stock"
                cells={stripBySet[set.handle]}
                href={`/dashboard/platform/cards/${set.handle}`}
                aside={set.sealedStocked ? <span className="text-xs text-muted-foreground">{set.sealedStocked} sealed</span> : undefined}
              />
            </li>
          ))}
        </ul>
      )}
    </DeskFrame>
  );
}

export default CardSetsPage;
