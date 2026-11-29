'use client';

import { useActionState, useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { OptionSelect } from '@/features/platform/components/OptionSelect';
import { CARD_CONDITIONS, PRICE_BASES, ROUNDING_MODES } from '@/features/keystone/lib/pokemon/card-enums';
import { conditionLabel, money } from '@/features/storefront/components/cards';
import { deletePricingRuleAction, savePricingRuleAction } from '../actions';

export const deskButton = 'inline-flex min-h-10 items-center justify-center border border-border bg-background px-4 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
export const deskPrimary = 'inline-flex min-h-10 items-center justify-center bg-foreground px-4 text-[13px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
export const deskSelect = 'min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

const APPLIES = [{ value: 'raw', label: 'Singles' }, { value: 'sealed', label: 'Sealed' }, { value: 'graded', label: 'Graded slabs' }];
const appliesLabel = (value: string) => APPLIES.find((a) => a.value === value)?.label ?? value;
const basisLabel = (value: string) => ({ market: 'market', low: 'low', mid: 'mid' } as Record<string, string>)[value] ?? value;
const roundingLabel = (value: string) => ROUNDING_MODES.find((r) => r.value === value)?.label.toLowerCase() ?? value;
const percent = (bp: number | null | undefined) => (bp == null ? '' : String(bp / 100));

function RuleForm({ rule, onDone }: { rule?: any; onDone: () => void }) {
  const [state, action, pending] = useActionState(savePricingRuleAction, null);
  const [removed, remove, removing] = useActionState(deletePricingRuleAction, null);
  useEffect(() => { if (state?.success || removed?.success) onDone(); }, [state, removed, onDone]);
  const key = rule?.id ?? 'new';
  return (
    <div className="grid gap-4 border border-border bg-muted/30 p-4">
      <form action={action} className="grid gap-4">
        {rule ? <input type="hidden" name="id" value={rule.id} /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor={`pr-name-${key}`}>Name</Label>
            <Input id={`pr-name-${key}`} name="name" required maxLength={120} defaultValue={rule?.name ?? ''} className="min-h-10" />
          </div>
          <div className="grid gap-1.5">
            <Label>Applies to</Label>
            <OptionSelect name="appliesTo" aria-label="Applies to" className={deskSelect} defaultValue={rule?.appliesTo ?? 'raw'}>
              {APPLIES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </OptionSelect>
          </div>
          <div className="grid gap-1.5">
            <Label>Condition</Label>
            <OptionSelect name="condition" aria-label="Condition" className={deskSelect} defaultValue={rule?.condition ?? ''}>
              <option value="">Every condition</option>
              {CARD_CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </OptionSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`pr-percent-${key}`}>Percent of the basis price</Label>
            <Input id={`pr-percent-${key}`} name="percent" required inputMode="decimal" maxLength={8} defaultValue={percent(rule?.percentBasisPoints ?? 10000)} className="min-h-10 font-mono" />
          </div>
          <div className="grid gap-1.5">
            <Label>Basis price</Label>
            <OptionSelect name="basis" aria-label="Basis price" className={deskSelect} defaultValue={rule?.basis ?? 'market'}>
              {PRICE_BASES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </OptionSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`pr-floor-${key}`}>Price floor</Label>
            <Input id={`pr-floor-${key}`} name="minimum" required inputMode="decimal" maxLength={12} defaultValue={percent(rule?.minimumMinor ?? 25)} className="min-h-10 font-mono" />
          </div>
          <div className="grid gap-1.5">
            <Label>Rounding</Label>
            <OptionSelect name="rounding" aria-label="Rounding" className={deskSelect} defaultValue={rule?.rounding ?? 'ninety_nine'}>
              {ROUNDING_MODES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </OptionSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`pr-review-${key}`}>Review price swings past (%)</Label>
            <Input id={`pr-review-${key}`} name="review" required inputMode="decimal" maxLength={8} defaultValue={percent(rule?.maximumChangeBasisPoints ?? 3000)} className="min-h-10 font-mono" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`pr-priority-${key}`}>Priority (higher wins)</Label>
            <Input id={`pr-priority-${key}`} name="priority" inputMode="numeric" maxLength={9} defaultValue={String(rule?.priority ?? 0)} className="min-h-10 font-mono" />
          </div>
        </div>
        <label className="flex min-h-10 items-center gap-3 text-sm text-foreground">
          <input type="checkbox" name="active" defaultChecked={rule ? Boolean(rule.active) : true} className="size-4" />
          Rule is on
        </label>
        {state && !state.success ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
        {removed && !removed.success ? <p role="alert" className="text-sm text-destructive">{removed.error}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={deskPrimary} disabled={pending || removing}>{pending ? 'Saving…' : rule ? 'Save rule' : 'Add rule'}</button>
          <button type="button" className={deskButton} onClick={onDone}>Cancel</button>
        </div>
      </form>
      {rule ? (
        <form action={remove}>
          <input type="hidden" name="id" value={rule.id} />
          <button type="submit" className="min-h-10 text-[13px] font-medium text-destructive underline-offset-4 hover:underline disabled:opacity-50" disabled={pending || removing}>
            {removing ? 'Removing…' : 'Remove this rule'}
          </button>
        </form>
      ) : null}
    </div>
  );
}

/** Pricing rules, edited in place: each rule opens its own form; a new one is added at the foot. */
export function PricingRules({ rules }: { rules: any[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const close = () => setOpen(null);
  return (
    <div className="grid gap-3">
      {rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">No rules. Market-priced stock is skipped until a rule covers it.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border text-sm">
          {rules.map((rule) => (
            <li key={rule.id} className="grid gap-3 py-2">
              <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="grid min-w-0 gap-0.5">
                  <span className="font-medium text-foreground">
                    {rule.name}
                    {!rule.active ? <span className="ml-2 text-xs font-normal text-muted-foreground">Off</span> : null}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {appliesLabel(rule.appliesTo)}
                    {rule.condition ? ` · ${conditionLabel(rule.condition)}` : ''}
                    {` · ${percent(rule.percentBasisPoints)}% of ${basisLabel(rule.basis)}`}
                    {` · floor ${money(rule.minimumMinor)} · ${roundingLabel(rule.rounding)}`}
                    {rule.maximumChangeBasisPoints ? ` · review past ±${rule.maximumChangeBasisPoints / 100}%` : ''}
                  </span>
                </div>
                <button type="button" className={deskButton} aria-expanded={open === rule.id} onClick={() => setOpen(open === rule.id ? null : rule.id)}>
                  {open === rule.id ? 'Close' : 'Edit'}
                </button>
              </div>
              {open === rule.id ? <RuleForm rule={rule} onDone={close} /> : null}
            </li>
          ))}
        </ul>
      )}
      {open === 'new' ? <RuleForm onDone={close} /> : (
        <div><button type="button" className={deskButton} onClick={() => setOpen('new')}>Add a rule</button></div>
      )}
    </div>
  );
}
