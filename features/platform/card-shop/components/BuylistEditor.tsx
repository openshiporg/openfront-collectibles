'use client';

import { useActionState, useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { OptionSelect } from '@/features/platform/components/OptionSelect';
import { CARD_CONDITIONS, CARD_FINISHES } from '@/features/keystone/lib/pokemon/card-enums';
import { money } from '@/features/storefront/components/cards';
import { removeBuylistEntryAction, saveBuylistEntryAction, saveBuylistTermsAction, searchBuylistCards } from '../actions';
import { deskButton, deskPrimary, deskSelect } from './RuleEditor';

const share = (bp: number | null | undefined, fallback: number) => String((bp ?? fallback) / 100);
const dollars = (minor: number | null | undefined) => (minor == null ? '' : (minor / 100).toFixed(2));
const SHARE_DEFAULTS: Record<string, number> = { LP: 8500, MP: 7000, HP: 5000, DMG: 3000 };

/** Buylist terms: what share of market the shop pays, and how played copies scale. */
export function BuylistTerms({ buylist }: { buylist?: any }) {
  const [open, setOpen] = useState(!buylist);
  const [state, action, pending] = useActionState(saveBuylistTermsAction, null);
  useEffect(() => { if (state?.success) setOpen(false); }, [state]);
  if (!open) return <div><button type="button" className={deskButton} onClick={() => setOpen(true)}>Edit terms</button></div>;
  return (
    <form action={action} className="grid gap-4 border border-border bg-muted/30 p-4">
      {buylist ? <input type="hidden" name="id" value={buylist.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="bl-name">Name</Label>
          <Input id="bl-name" name="name" required maxLength={120} defaultValue={buylist?.name ?? 'Buylist'} className="min-h-10" />
        </div>
        <div className="grid gap-1.5">
          <Label>Status</Label>
          <OptionSelect name="status" aria-label="Status" className={deskSelect} defaultValue={buylist?.status ?? 'active'}>
            <option value="active">Open: customers can sell to the shop</option>
            <option value="paused">Paused</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </OptionSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bl-cash">Cash, % of market</Label>
          <Input id="bl-cash" name="cash" required inputMode="decimal" maxLength={8} defaultValue={share(buylist?.cashPercentBasisPoints, 6000)} className="min-h-10 font-mono" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bl-credit">Store credit, % of market</Label>
          <Input id="bl-credit" name="credit" required inputMode="decimal" maxLength={8} defaultValue={share(buylist?.creditPercentBasisPoints, 8000)} className="min-h-10 font-mono" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bl-min">Minimum offer ({buylist?.currencyCode ?? 'store currency'})</Label>
          <Input id="bl-min" name="minimum" required inputMode="decimal" maxLength={12} defaultValue={dollars(buylist?.minimumOfferMinor ?? 25)} className="min-h-10 font-mono" />
        </div>
      </div>
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium text-foreground">Played copies, % of the Near Mint offer</legend>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {CARD_CONDITIONS.filter((c) => c.value !== 'NM').map((c) => (
            <div key={c.value} className="grid gap-1.5">
              <Label htmlFor={`bl-share-${c.value}`}>{c.label}</Label>
              <Input id={`bl-share-${c.value}`} name={`share${c.value}`} required inputMode="decimal" maxLength={8} defaultValue={share((buylist?.conditionBasisPoints ?? {})[c.value], SHARE_DEFAULTS[c.value])} className="min-h-10 font-mono" />
            </div>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-1.5">
        <Label htmlFor="bl-notes">Note shown to sellers</Label>
        <Textarea id="bl-notes" name="publicNotes" maxLength={2000} rows={3} defaultValue={buylist?.publicNotes ?? ''} />
      </div>
      {state && !state.success ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={deskPrimary} disabled={pending}>{pending ? 'Saving…' : 'Save terms'}</button>
        {buylist ? <button type="button" className={deskButton} onClick={() => setOpen(false)}>Cancel</button> : null}
      </div>
    </form>
  );
}

function EntryFields({ entry, idPrefix }: { entry?: any; idPrefix: string }) {
  const [mode, setMode] = useState<string>(entry?.pricingMode ?? 'market');
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label>Finish</Label>
          <OptionSelect name="cardFinish" aria-label="Finish" className={deskSelect} defaultValue={entry?.cardFinish ?? ''}>
            <option value="">Any finish</option>
            {CARD_FINISHES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </OptionSelect>
        </div>
        <div className="grid gap-1.5">
          <Label>Worst condition bought</Label>
          <OptionSelect name="minimumCondition" aria-label="Worst condition bought" className={deskSelect} defaultValue={entry?.minimumCondition ?? 'MP'}>
            {CARD_CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </OptionSelect>
        </div>
        <div className="grid gap-1.5">
          <Label>Offer</Label>
          <OptionSelect name="pricingMode" aria-label="Offer" className={deskSelect} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="market">Follows market</option>
            <option value="fixed">Fixed offer</option>
          </OptionSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-cap`}>Stock cap (empty for none)</Label>
          <Input id={`${idPrefix}-cap`} name="maximumQuantity" inputMode="numeric" maxLength={9} defaultValue={entry?.maximumQuantity ?? ''} className="min-h-10 font-mono" />
        </div>
        {mode === 'fixed' ? (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor={`${idPrefix}-cash`}>Near Mint cash offer</Label>
              <Input id={`${idPrefix}-cash`} name="cashOffer" required inputMode="decimal" maxLength={12} defaultValue={dollars(entry?.offerAmountMinor)} className="min-h-10 font-mono" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${idPrefix}-credit`}>Near Mint store credit offer</Label>
              <Input id={`${idPrefix}-credit`} name="creditOffer" inputMode="decimal" maxLength={12} defaultValue={dollars(entry?.creditOfferMinor)} className="min-h-10 font-mono" />
            </div>
          </>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex min-h-10 items-center gap-3 text-sm text-foreground">
          <input type="checkbox" name="hotlist" defaultChecked={Boolean(entry?.hotlist)} className="size-4" /> On the hotlist
        </label>
        {entry ? (
          <label className="flex min-h-10 items-center gap-3 text-sm text-foreground">
            <input type="checkbox" name="active" value="paused" defaultChecked={entry.active !== 'active'} className="size-4" /> Paused
          </label>
        ) : null}
      </div>
    </>
  );
}

/** Edit or remove one card on the buylist. */
export function BuylistEntryEditor({ entry }: { entry: any }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveBuylistEntryAction, null);
  const [removed, remove, removing] = useActionState(removeBuylistEntryAction, null);
  useEffect(() => { if (state?.success) setOpen(false); }, [state]);
  if (!open) return <div><button type="button" className={deskButton} onClick={() => setOpen(true)}>Edit</button></div>;
  return (
    <div className="col-span-full grid gap-4 border border-border bg-muted/30 p-4">
      <form action={action} className="grid gap-4">
        <input type="hidden" name="id" value={entry.id} />
        <EntryFields entry={entry} idPrefix={`be-${entry.id}`} />
        {state && !state.success ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
        {removed && !removed.success ? <p role="alert" className="text-sm text-destructive">{removed.error}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={deskPrimary} disabled={pending || removing}>{pending ? 'Saving…' : 'Save card'}</button>
          <button type="button" className={deskButton} onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </form>
      <form action={remove}>
        <input type="hidden" name="id" value={entry.id} />
        <button type="submit" className="min-h-10 text-[13px] font-medium text-destructive underline-offset-4 hover:underline disabled:opacity-50" disabled={pending || removing}>
          {removing ? 'Removing…' : 'Remove from the buylist'}
        </button>
      </form>
    </div>
  );
}

/** Add a card to the buylist: find the printing, then set how the shop buys it. */
export function AddBuylistCard({ buylistId }: { buylistId: string }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [cards, setCards] = useState<any[]>([]);
  const [card, setCard] = useState<any | null>(null);
  const [state, action, pending] = useActionState(saveBuylistEntryAction, null);

  useEffect(() => {
    if (!open || card) return;
    let live = true;
    const timer = setTimeout(async () => {
      const result = await searchBuylistCards(term);
      if (live && result.success) setCards(result.data.catalogItems);
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [term, open, card]);
  useEffect(() => { if (state?.success) { setOpen(false); setCard(null); setTerm(''); setCards([]); } }, [state]);

  if (!open) return <div><button type="button" className={deskPrimary} onClick={() => setOpen(true)}>Add a card</button></div>;
  const reading = (card?.marketPrices ?? []).find((m: any) => !m.grade);
  return (
    <form action={action} className="grid gap-4 border border-border bg-muted/30 p-4">
      <input type="hidden" name="buylistId" value={buylistId} />
      <input type="hidden" name="catalogItemId" value={card?.id ?? ''} />
      {card ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-foreground">
            <span className="font-medium">{card.title}</span>
            <span className="text-muted-foreground">{` · ${[card.collectibleSet?.name, card.cardNumber].filter(Boolean).join(' · ')}`}</span>
            <span className="tabular-nums text-muted-foreground">{reading?.marketMinor ? ` · Market ${money(reading.marketMinor)}` : ' · No market reading'}</span>
          </span>
          <button type="button" className={deskButton} onClick={() => setCard(null)}>Change card</button>
        </div>
      ) : (
        <div className="grid gap-2">
          <Label htmlFor="bl-search">Card</Label>
          <Input id="bl-search" type="search" placeholder="Search card name or number" value={term} onChange={(e) => setTerm(e.target.value)} className="min-h-10" autoFocus />
          {term.trim().length >= 2 && cards.length === 0 ? <p className="text-sm text-muted-foreground">No card found</p> : null}
          {cards.length ? (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto border-y border-border">
              {cards.map((c) => (
                <li key={c.id}>
                  <button type="button" className="flex min-h-12 w-full flex-wrap items-baseline gap-x-2 px-1 py-2 text-left text-sm hover:bg-muted" onClick={() => setCard(c)}>
                    <span className="font-medium text-foreground">{c.title}</span>
                    <span className="text-muted-foreground">{[c.collectibleSet?.name, c.cardNumber, c.rarity].filter(Boolean).join(' · ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {card ? <EntryFields idPrefix="be-new" /> : null}
      {state && !state.success ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        {card ? <button type="submit" className={deskPrimary} disabled={pending}>{pending ? 'Adding…' : 'Add to the buylist'}</button> : null}
        <button type="button" className={deskButton} onClick={() => { setOpen(false); setCard(null); }}>Cancel</button>
      </div>
    </form>
  );
}
