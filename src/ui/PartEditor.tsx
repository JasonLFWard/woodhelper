import { useState } from 'react';
import { checkPart } from '../core/model/checks';
import {
  endCut,
  findStock,
  MAX_ANGLE,
  partSection,
  ripWidth,
  withEndCut,
  withRip,
  type End,
  type EndCut,
  type Part,
} from '../core/model/project';
import { formatLength } from '../core/units/units';
import { edgeLengths, partCorners } from '../geometry/partShape';
import { LengthInput } from './LengthInput';
import { StockEditor } from './StockEditor';
import { useStore } from './store';

interface AngleProps {
  label: string;
  value: number;
  sides: [string, string];
  onChange: (value: number) => void;
}

/** A signed angle shown as a positive number plus a choice of long side. */
function AngleInput({ label, value, sides, onChange }: AngleProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [negative, setNegative] = useState(value < 0);
  const flipped = value === 0 ? negative : value < 0;

  const commit = () => {
    const degrees = Number(draft);
    if (draft !== null && draft.trim() !== '' && Number.isFinite(degrees)) {
      const limited = Math.min(Math.abs(degrees), MAX_ANGLE);
      onChange(flipped && limited ? -limited : limited);
    }
    setDraft(null);
  };

  return (
    <div className="row">
      <label className="field">
        <span>{label} °</span>
        <input
          type="number"
          min={0}
          max={MAX_ANGLE}
          step="any"
          value={draft ?? Math.abs(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
      </label>
      <label className="field">
        <span>{label} long side</span>
        <select
          value={flipped ? 1 : 0}
          onChange={(e) => {
            const next = e.target.value === '1';
            setNegative(next);
            if (value !== 0) onChange(next ? -Math.abs(value) : Math.abs(value));
          }}
        >
          <option value={0}>{sides[0]}</option>
          <option value={1}>{sides[1]}</option>
        </select>
      </label>
    </div>
  );
}

function EndEditor({ part, end }: { part: Part; end: End }) {
  const updatePart = useStore((s) => s.updatePart);
  const cut = endCut(part, end);
  const change = (changes: Partial<EndCut>) => updatePart(withEndCut(part, { ...cut, ...changes }));

  return (
    <fieldset>
      <legend>End {end}</legend>
      <AngleInput label="Miter" value={cut.miter} sides={['Near edge', 'Far edge']} onChange={(miter) => change({ miter })} />
      <AngleInput label="Bevel" value={cut.bevel} sides={['Bottom face', 'Top face']} onChange={(bevel) => change({ bevel })} />
    </fieldset>
  );
}

export function PartEditor({ part }: { part: Part }) {
  const project = useStore((s) => s.project);
  const { updatePart, duplicatePart, deletePart } = useStore.getState();
  const stock = findStock(project, part);
  const { width, thickness } = partSection(part, stock);
  const lengths = edgeLengths(partCorners(part, width, thickness));
  const issues = checkPart(part, stock, project.units);
  const show = (mm: number) => formatLength(mm, project.units);
  const change = (changes: Partial<Part>) => updatePart({ ...part, ...changes });

  return (
    <>
      <label className="field">
        <span>Label</span>
        <input value={part.label} onChange={(e) => updatePart({ ...part, label: e.target.value }, `label ${part.id}`)} />
      </label>

      <LengthInput label="Length (long point)" value={part.length} onChange={(length) => length && change({ length })} />

      {stock.kind === 'sheet' ? (
        <>
          <LengthInput label="Width" value={part.width} onChange={(w) => w && change({ width: w })} />
          <label className="check">
            <input
              type="checkbox"
              checked={part.grainLocked ?? false}
              onChange={(e) => change({ grainLocked: e.target.checked })}
            />{' '}
            Grain must run along the length
          </label>
        </>
      ) : (
        <LengthInput
          label="Rip width"
          value={ripWidth(part)}
          emptyText="Full width"
          onChange={(w) => updatePart(withRip(part, w))}
        />
      )}

      <EndEditor part={part} end="A" />
      <EndEditor part={part} end="B" />

      {issues.map((issue) => (
        <p key={issue.message} className={issue.severity} role="alert">
          {issue.message}
        </p>
      ))}

      <dl data-testid="summary">
        <dt>Finished section</dt>
        <dd>
          {show(thickness)} × {show(width)}
        </dd>
        <dt>Longest edge</dt>
        <dd>{show(Math.max(...lengths))}</dd>
        <dt>Shortest edge</dt>
        <dd>{show(Math.max(0, Math.min(...lengths)))}</dd>
      </dl>

      <fieldset>
        <legend>Measured size (optional)</legend>
        <LengthInput
          label="Thickness"
          value={part.measuredThickness}
          emptyText={show(stock.thickness)}
          onChange={(measuredThickness) => change({ measuredThickness })}
        />
        {stock.kind === 'board' && (
          <LengthInput
            label="Board width"
            value={part.measuredWidth}
            emptyText={show(stock.width)}
            onChange={(measuredWidth) => change({ measuredWidth })}
          />
        )}
      </fieldset>

      <StockEditor key={stock.id} stock={stock} />

      <div className="row actions">
        <button onClick={() => duplicatePart(part.id)}>Duplicate</button>
        <button className="danger" onClick={() => window.confirm(`Delete ${part.label}?`) && deletePart(part.id)}>Delete</button>
      </div>
    </>
  );
}
