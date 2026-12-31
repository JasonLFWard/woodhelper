import { useState } from 'react';
import { boardsIn } from '../core/design/groups';
import { isUnfinished, resolveBuild } from '../core/design/generate';
import { toggle, type Selection } from '../core/design/selection';
import { buildProject } from '../core/joinery/build';
import { createShape, findStock, partSection, type Build, type Shape } from '../core/model/project';
import { formatLength, inches } from '../core/units/units';
import { usePieces, type Shown } from './pieces';
import { nameOfAssembly, nextShapeName, useStore } from './store';

export const BUILDS: Record<Exclude<Build, 'auto'>, string> = {
  single: 'Single board',
  panel: 'Flat panel or top',
  cabinet: 'Cabinet or box',
  table: 'Table or bench',
  cylinder: 'Cylinder or round top',
};

function AddPart() {
  const stock = useStore((s) => s.project.stock);
  const addPart = useStore((s) => s.addPart);
  const [stockId, setStockId] = useState('2x4');
  const options = (kind: 'board' | 'sheet', round = false) =>
    stock
      .filter((s) => s.kind === kind && (s.kind === 'board' && s.round === true) === round)
      .map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ));
  return (
    <div className="row">
      <select aria-label="Stock" value={stockId} onChange={(e) => setStockId(e.target.value)}>
        <optgroup label="Lumber">{options('board')}</optgroup>
        <optgroup label="Dowel rods">{options('board', true)}</optgroup>
        <optgroup label="Plywood">{options('sheet')}</optgroup>
      </select>
      <button onClick={() => addPart(stockId)}>Add part</button>
    </div>
  );
}

/** Everything in the project: assemblies, the pieces in them, and the boards of each piece. */
export function ModelTree({ selection }: { selection: Selection }) {
  const project = useStore((s) => s.project);
  const { pick, addShape } = useStore.getState();
  const pieces = usePieces();
  const [open, setOpen] = useState<string[]>([]);
  const { picked } = selection;
  const cuts = new Map(buildProject(project).pieces.map((piece) => [piece.part.id, piece.cut]));
  const show = (mm: number) => formatLength(mm, project.units);
  const choose = (ids: string[], e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
    pick(e.shiftKey || e.ctrlKey || e.metaKey ? toggle(pieces, picked, ids) : ids);
  const row = (id: string, name: string, detail: string) => (
    <button aria-current={picked.includes(id)} onClick={(e) => choose([id], e)}>
      <strong>{name}</strong>
      <span>{detail}</span>
    </button>
  );
  const board = ({ part }: Shown, within?: Shape) => {
    const stock = findStock(project, part);
    const name = within && part.label.startsWith(`${within.name} `) ? part.label.slice(within.name.length + 1) : part.label;
    const across = stock.kind === 'sheet' ? ` × ${show(partSection(part, stock).width)}` : '';
    return (
      <li key={part.id} data-board={part.label}>
        {row(part.id, name, `${stock.name} · ${show(cuts.get(part.id)?.length ?? part.length)}${across}`)}
      </li>
    );
  };
  const piece = (shape: Shape, boards: Shown[]) => {
    const expandable = boards.length > 1;
    // The boards of a piece that is being worked on are always listed.
    const expanded = expandable && (open.includes(shape.id) || selection.pieces.includes(shape.id));
    return (
      <li key={shape.id} data-piece={shape.name}>
        <div className="piece-row">
          {expandable && (
            <button
              className="expand"
              aria-expanded={expanded}
              aria-label={`Boards of ${shape.name}`}
              onClick={() => setOpen(open.includes(shape.id) ? open.filter((id) => id !== shape.id) : [...open, shape.id])}
            >
              {expanded ? '▾' : '▸'}
            </button>
          )}
          {row(shape.id, shape.name, isUnfinished(shape) ? 'Needs a size' : BUILDS[resolveBuild(shape)])}
        </div>
        {expanded && <ul>{boards.map((p) => board(p, shape))}</ul>}
      </li>
    );
  };

  const assemblies = project.assemblies.map((assembly) => {
    const ids = new Set(boardsIn(pieces, assembly.members));
    return { assembly, boards: pieces.filter((p) => ids.has(p.part.id)) };
  });
  const grouped = new Set(assemblies.flatMap(({ boards }) => boards.map((p) => p.part.id)));
  const free = pieces.filter((p) => !grouped.has(p.part.id));
  const of = (list: Shown[], shape: Shape) => list.filter((p) => p.shapeId === shape.id);
  const loose = (list: Shown[]) => list.filter((p) => !p.shapeId).map((p) => board(p));

  return (
    <>
      <button
        onClick={() => {
          const right = Math.max(0, ...pieces.map((p) => p.box.max[0] + inches(6)));
          addShape(createShape([right, 0, 0], [inches(36), inches(12), inches(30)], nextShapeName(project.shapes)));
        }}
      >
        Add a box
      </button>
      <AddPart />
      {assemblies.map(({ assembly, boards }) => (
        <section key={assembly.id} data-assembly={nameOfAssembly(assembly)}>
          <button className="group" title="Select the whole assembly" aria-current={assembly.members.every((id) => picked.includes(id))} onClick={(e) => choose(assembly.members, e)}>
            {nameOfAssembly(assembly)}
            <span>{boards.length === 1 ? '1 board' : `${boards.length} boards`}</span>
          </button>
          <ul>
            {project.shapes.map((shape) => {
              const own = of(boards, shape);
              // Only some of its boards may be in this assembly.
              return own.length && own.length === of(pieces, shape).length ? piece(shape, own) : own.map((p) => board(p));
            })}
            {loose(boards)}
          </ul>
        </section>
      ))}
      {assemblies.length > 0 && free.length > 0 && <h3>Not in an assembly</h3>}
      <ul>
        {project.shapes.map((shape) => (of(free, shape).length || !of(pieces, shape).length ? piece(shape, of(free, shape)) : null))}
        {loose(free)}
      </ul>
    </>
  );
}
