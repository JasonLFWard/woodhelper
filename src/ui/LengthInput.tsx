import { useState } from 'react';
import { EPSILON, formatLength, parseLength } from '../core/units/units';
import { useStore } from './store';

interface Props {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  /** Allows clearing the field, showing this text while empty. */
  emptyText?: string;
  /** Allows zero and negative values, for positions. */
  signed?: boolean;
}

export function LengthInput({ label, value, onChange, emptyText, signed }: Props) {
  const units = useStore((s) => s.project.units);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const show = (mm: number) => `${mm < -EPSILON ? '-' : ''}${formatLength(Math.abs(mm), units)}`;
  const shown = value === undefined ? '' : show(value);

  const reset = () => {
    setDraft(null);
    setInvalid(false);
  };

  // Only typed text is committed, so a rounded display never alters the value.
  const commit = () => {
    if (draft === null || draft === shown) return reset();
    if (draft.trim() === '' && emptyText !== undefined) {
      onChange(undefined);
      return reset();
    }
    const negative = signed && draft.trim().startsWith('-');
    const parsed = parseLength(negative ? draft.trim().slice(1) : draft, units);
    if (parsed === null || (parsed <= 0 && !signed)) return setInvalid(true);
    onChange(negative ? -parsed : parsed);
    reset();
  };

  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={draft ?? shown}
        placeholder={emptyText}
        aria-invalid={invalid}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') reset();
        }}
      />
      {invalid && <small className="error">Try 24-1/2, 2' 6" or 600mm</small>}
    </label>
  );
}
