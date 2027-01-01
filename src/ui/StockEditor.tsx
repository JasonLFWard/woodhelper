import { useState } from 'react';
import type { SheetSize, Stock } from '../core/lumber/catalog';
import { formatLength, inches } from '../core/units/units';
import { Icon } from './Icon';
import { LengthInput } from './LengthInput';
import { useStore } from './store';

function PriceInput({ value, onChange }: { value?: number; onChange: (value?: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) {
      const price = Number(draft);
      if (draft.trim() === '') onChange(undefined);
      else if (Number.isFinite(price) && price >= 0) onChange(price);
    }
    setDraft(null);
  };
  return (
    <label className="field">
      <span>Price $</span>
      <input
        type="number"
        min={0}
        step="0.01"
        value={draft ?? value ?? ''}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}

/** Sizes and prices for one stock type, shared by every part that uses it. */
export function StockEditor({ stock }: { stock: Stock }) {
  const units = useStore((s) => s.project.units);
  const updateStock = useStore((s) => s.updateStock);
  const offers = stock.kind === 'board' ? stock.lengths : stock.sizes;

  const setOffers = (next: typeof offers) =>
    updateStock(stock.kind === 'board' ? { ...stock, lengths: next } : { ...stock, sizes: next as SheetSize[] });
  const setOffer = (index: number, changes: Partial<SheetSize>) =>
    setOffers(offers.map((offer, i) => (i === index ? { ...offer, ...changes } : offer)));
  const addOffer = () => {
    const last = offers.at(-1);
    const fallback = stock.kind === 'sheet' ? { length: inches(96), width: inches(48) } : { length: inches(96) };
    setOffers([...offers, last ? { ...last } : fallback] as typeof offers);
  };

  return (
    <details>
      <summary>{stock.name} stock sizes and prices</summary>
      <LengthInput
        label="Actual thickness"
        value={stock.thickness}
        onChange={(thickness) => thickness && updateStock({ ...stock, thickness })}
      />
      {stock.kind === 'board' && (
        <LengthInput
          label="Actual width"
          value={stock.width}
          onChange={(width) => width && updateStock({ ...stock, width })}
        />
      )}
      {offers.map((offer, i) => (
        // The row count is in the key so removing a row discards draft text.
        <div className="row" key={`${offers.length}-${i}`}>
          <LengthInput label="Length" value={offer.length} onChange={(length) => length && setOffer(i, { length })} />
          {stock.kind === 'sheet' && (
            <LengthInput
              label="Sheet width"
              value={(offer as SheetSize).width}
              onChange={(width) => width && setOffer(i, { width })}
            />
          )}
          <PriceInput value={offer.price} onChange={(price) => setOffer(i, { price })} />
          <button
            className="quiet"
            aria-label={`Remove ${formatLength(offer.length, units)}`}
            onClick={() => setOffers(offers.filter((_, j) => j !== i))}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
      <button onClick={addOffer}>Add size</button>
    </details>
  );
}
