import { useMemo, useState } from 'react';
import { canAddBack } from '../core/design/back';
import type { Selection } from '../core/design/selection';
import { boardsIn } from '../core/design/groups';
import { buildProject } from '../core/joinery/build';
import { findStock, partSection, type Part, type Shape, type Vec3 } from '../core/model/project';
import { formatLength } from '../core/units/units';
import { quarterTurn, unionBoxes } from '../geometry/transform';
import { InsetPanel } from './InsetPanel';
import { LengthInput } from './LengthInput';
import { PartEditor } from './PartEditor';
import { usePieces, type Shown } from './pieces';
import { nameOfAssembly, useStore } from './store';

/** The cuts that joinery makes in one board. */
function JointNotes({ part }: { part: Part }) {
  const project = useStore((s) => s.project);
  const piece = buildProject(project).pieces.find((p) => p.part.id === part.id);
  if (!piece?.notes.length) return null;
  return (
    <>
      <h3>Cuts for joints</h3>
      <p>Cut length {formatLength(piece.cut.length, project.units)}</p>
      <ul className="boards">
        {piece.notes.map((note, i) => (
          <li key={i}>{note}</li>
        ))}
      </ul>
    </>
  );
}

/** Where the selected things are, moved all together. */
export function Position({ selection }: { selection: Selection }) {
  const placePart = useStore((s) => s.placePart);
  const shiftPieces = useStore((s) => s.shiftPieces);
  const pieces = usePieces();
  const movers = pieces.filter((p) => selection.pieces.includes(p.shapeId ?? p.part.id));
  if (!movers.length) return null;
  const box = unionBoxes(movers.map((p) => p.box));
  const moveTo = (axis: number, value: number) => shiftPieces(selection.pieces, [0, 1, 2].map((i) => (i === axis ? value - box.min[i] : 0)) as Vec3);
  const loose = movers.length === 1 && !movers[0].shapeId ? movers[0] : undefined;
  const turn = (axis: 0 | 1 | 2) => placePart(loose!.part.id, quarterTurn(loose!.transform, axis));
  return (
    <details>
      <summary>Position</summary>
      {movers.length > selection.boards.size && <p className="hint">Drawn pieces move as a whole, so {movers.length} boards move together.</p>}
      {['From left', 'From front', 'Above floor'].map((label, axis) => (
        <LengthInput key={label} label={label} value={box.min[axis]} signed onChange={(v) => v !== undefined && moveTo(axis, v)} />
      ))}
      <button onClick={() => moveTo(2, 0)}>Drop to floor</button>
      {loose && (
        <div role="group" aria-label="Quarter turn">
          <p>Quarter turn</p>
          <button onClick={() => turn(2)}>Spin</button> <button onClick={() => turn(0)}>Tip forward</button>{' '}
          <button onClick={() => turn(1)}>Tip sideways</button>
        </div>
      )}
    </details>
  );
}

export function UnlockButton({ shape }: { shape: Shape }) {
  const unlockShape = useStore((s) => s.unlockShape);
  return (
    <button
      title="Turns the drawing into ordinary parts that can be cut and moved one at a time"
      onClick={() => window.confirm(`Remove the drawing of ${shape.name} and edit its boards one by one?`) && unlockShape(shape.id)}
    >
      Unlock boards
    </button>
  );
}

/** A part that was added by hand. */
export function PartPanel({ part, selection }: { part: Part; selection: Selection }) {
  return (
    <>
      <h3>{part.label}</h3>
      <InsetPanel partId={part.id} />
      <JointNotes part={part} />
      <PartEditor part={part} />
      <Position selection={selection} />
    </>
  );
}

/** One board of a drawn piece. */
export function BoardPanel({ board, shape, selection }: { board: Shown; shape: Shape; selection: Selection }) {
  const project = useStore((s) => s.project);
  const pick = useStore((s) => s.pick);
  const stock = findStock(project, board.part);
  const { width, thickness } = partSection(board.part, stock);
  const show = (mm: number) => formatLength(mm, project.units);
  return (
    <>
      <h3>{board.part.label}</h3>
      <p>
        {stock.name}, {show(board.part.length)} × {show(width)} × {show(thickness)}
      </p>
      <InsetPanel partId={board.part.id} />
      <JointNotes part={board.part} />
      <p>This board is worked out from {shape.name}, so its size follows the drawing. Unlock the boards to cut or move them one at a time.</p>
      <div className="row actions">
        <button onClick={() => pick([shape.id])}>Edit {shape.name}</button>
        <UnlockButton shape={shape} />
      </div>
      <Position selection={selection} />
    </>
  );
}

/** Offered while the selected boards form a box that is open at the back. */
export function AddBack({ selection }: { selection: Selection }) {
  const project = useStore((s) => s.project);
  const addBack = useStore((s) => s.addBack);
  const offered = useMemo(() => canAddBack(project, selection.boards), [project, selection]);
  if (!offered) return null;
  return (
    <p>
      <button title="Adds a 1/4&quot; plywood back, which can then be inset in a groove" onClick={() => addBack(selection.boards)}>
        Add back
      </button>
    </p>
  );
}

/** The assembly that is selected, or what the selected things can be put in. */
export function AssemblyPanel({ selection, joints }: { selection: Selection; /** Whether the joints are listed already. */ joints: boolean }) {
  const pieces = usePieces();
  const assemblies = useStore((s) => s.project.assemblies);
  const { groupBoards, renameAssembly, ungroup, setTool } = useStore.getState();
  const [justMade, setJustMade] = useState(false);
  const ids = [...selection.boards];
  if (!ids.length) return null;
  const held = assemblies.map((a) => ({ a, boards: new Set(boardsIn(pieces, a.members)) }));
  const whole = held.find(({ boards }) => boards.size === ids.length && ids.every((id) => boards.has(id)))?.a;

  if (whole) {
    return (
      <fieldset data-testid="assembly">
        <legend>Assembly</legend>
        <label className="field">
          <span>Assembly name</span>
          <input
            key={whole.id}
            value={whole.name}
            autoFocus={justMade}
            onFocus={(e) => justMade && e.target.select()}
            onBlur={() => setJustMade(false)}
            onChange={(e) => renameAssembly(whole.id, e.target.value)}
          />
        </label>
        {!joints && <button onClick={() => setTool('joints')}>Show its joints</button>}{' '}
        <button onClick={() => ungroup(whole.id)}>Ungroup</button>
      </fieldset>
    );
  }
  const several = selection.picked.length > 1;
  if (!several && !assemblies.length) return null;
  const owners = new Set(ids.map((id) => held.find(({ boards }) => boards.has(id))?.a.id ?? ''));
  return (
    <fieldset data-testid="assembly">
      <legend>Assembly</legend>
      {assemblies.length > 0 && (
        <label className="field">
          <span>In assembly</span>
          <select value={owners.size === 1 ? [...owners][0] : 'several'} onChange={(e) => groupBoards(ids, e.target.value || null)}>
            {owners.size > 1 && (
              <option value="several" disabled>
                Several
              </option>
            )}
            <option value="">None</option>
            {assemblies.map((a) => (
              <option key={a.id} value={a.id}>
                {nameOfAssembly(a)}
              </option>
            ))}
          </select>
        </label>
      )}
      {several && (
        <button
          onClick={() => {
            groupBoards(ids, 'new');
            setJustMade(true);
          }}
        >
          Group into an assembly
        </button>
      )}
    </fieldset>
  );
}
