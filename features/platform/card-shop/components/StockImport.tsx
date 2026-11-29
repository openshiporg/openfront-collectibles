'use client';

import { useActionState, useState } from 'react';
import { importStockAction } from '../actions';
import { deskButton, deskPrimary } from './RuleEditor';

/** Stock import on Cards & sets: choose a CSV, check it, then stock every row. */
export function StockImport() {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [state, action, pending] = useActionState(importStockAction, null);
  const result = state?.success ? state.data : null;
  const bad = result ? result.rows.filter((row) => row.error) : [];
  const current = result && fileName ? result : null;

  if (!open) return <div><button type="button" className={deskButton} onClick={() => setOpen(true)}>Import stock (CSV)</button></div>;
  return (
    <div className="grid gap-4 border border-border bg-muted/30 p-4">
      <p className="max-w-[70ch] text-sm text-muted-foreground">
        One row per card and condition. Columns: <span className="font-mono text-foreground">set, number, condition, finish, quantity, cost, price</span>.
        The set is the set id from the export file, or its code or name. Leave price empty to price from the rules and the market. Up to 500 rows a file.
      </p>
      <div className="grid gap-1.5">
        <label htmlFor="stock-csv" className="text-sm font-medium text-foreground">CSV file</label>
        <input
          id="stock-csv" type="file" accept=".csv,text/csv"
          className="block min-h-10 w-full text-sm text-foreground file:mr-3 file:min-h-10 file:border file:border-border file:bg-background file:px-3 file:text-[13px] file:font-medium"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            setFileName(file?.name ?? '');
            setCsv(file ? await file.text() : '');
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <form action={action}>
          <input type="hidden" name="csv" value={csv} />
          <input type="hidden" name="apply" value="false" />
          <button type="submit" className={deskButton} disabled={pending || !csv}>{pending ? 'Working…' : 'Check file'}</button>
        </form>
        {current && !current.applied && bad.length === 0 ? (
          <form action={action}>
            <input type="hidden" name="csv" value={csv} />
            <input type="hidden" name="apply" value="true" />
            <button type="submit" className={deskPrimary} disabled={pending}>Import {current.rows.length} {current.rows.length === 1 ? 'row' : 'rows'}</button>
          </form>
        ) : null}
        <button type="button" className={deskButton} onClick={() => setOpen(false)}>Close</button>
      </div>
      {state && !state.success ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
      {current ? (
        <p role="status" className="text-sm text-foreground">
          {current.applied
            ? `${current.copies} ${current.copies === 1 ? 'copy' : 'copies'} stocked across ${current.stocked} of ${current.rows.length} rows.`
            : bad.length
              ? `${bad.length} of ${current.rows.length} rows need fixing. Nothing was stocked.`
              : `${current.rows.length} ${current.rows.length === 1 ? 'row is' : 'rows are'} ready to import.`}
        </p>
      ) : null}
      {current ? (
        <div className="overflow-x-auto border-y border-border">
          <table className="w-full min-w-[640px] text-left text-sm tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="py-2 pr-3 font-medium">Row</th>
                <th className="py-2 pr-3 font-medium">Card</th>
                <th className="py-2 pr-3 font-medium">Condition</th>
                <th className="py-2 pr-3 text-right font-medium">Qty</th>
                <th className="py-2 font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {(bad.length ? bad : current.rows).slice(0, 100).map((row) => (
                <tr key={row.line} className="border-b border-border last:border-0">
                  <td className="py-2 pr-3 text-muted-foreground">{row.line}</td>
                  <td className="py-2 pr-3 text-foreground">{row.card ?? `${row.set} ${row.number}`}</td>
                  <td className="py-2 pr-3 text-muted-foreground">{[row.condition, row.finish].filter(Boolean).join(' · ')}</td>
                  <td className="py-2 pr-3 text-right">{Number.isFinite(row.quantity) ? row.quantity : ''}</td>
                  <td className={`py-2 ${row.error ? 'text-destructive' : 'text-muted-foreground'}`}>{row.error ?? (row.sku ? `Stocked · ${row.sku}` : 'Ready')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
