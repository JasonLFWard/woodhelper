import { useState } from 'react';
import { boardsIn } from '../core/design/groups';
import { isUnfinished, resolveBuild } from '../core/design/generate';
import { toggle, type Selection } from '../core/design/selection';
import { buildProject } from '../core/joinery/build';
import { findStock, partSection, type Build, type Shape } from '../core/model/project';
import { formatLength } from '../core/units/units';
import { Icon, type IconName } from './Icon';
import { usePieces, type Shown } from './pieces';
import { nameOfAssembly, useStore } from './store';

export const BUILDS: Record<Exclude<Build, 'auto'>, string> = {
  single: 'Single board',
  panel: 'Flat panel or top',
  cabinet: 'Cabinet or box',
  table: 'Table or bench',
  cylinder: 'Cylinder or round top',
};

const ICONS: Record<Exclude<Build, 'auto'>, IconName> = {
  single: 'board',
  panel: 'panel',
  cabinet: 'box',
  table: 'table',
  cylinder: 'cylinder',
};

/** Everything in the project: assemblies, the pieces in them, and the boards of each piece. */
export function ModelTree({ selection }: { selection: Selection }) {
  const project = useStore((s) => s.project);
  const { pick } = useStore.getState();
  const pieces = usePieces();
  const [open, setOpen] = useState<string[]>([]);
  const { picked } = selection;
  const cuts = new Map(buildProject(project).pieces.map((piece) => [piece.part.id, piece.cut]));
  const show = (mm: number) => formatLength(mm, project.units);
  const choose = (ids: string[], e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
    pick(e.shiftKey || e.ctrlKey || e.metaKey ? toggle(pieces, picked, ids) : ids);
  const row = (id: string, name: string, detail: string, icon: IconName) => (
    <button className="node" title={`${name}, ${detail}`} aria-current={picked.includes(id)} onClick={(e) => choose([id], e)}>
      <Icon name={icon} />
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
        {row(part.id, name, `${show(cuts.get(part.id)?.length ?? part.length)}${across} · ${stock.name}`, stock.kind === 'sheet' ? 'panel' : stock.round ? 'cylinder' : 'board')}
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
              <Icon name="chevron" size={14} />
            </button>
          )}
          {row(shape.id, shape.name, isUnfinished(shape) ? 'Needs a size' : BUILDS[resolveBuild(shape)], ICONS[resolveBuild(shape)])}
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
      {!pieces.length && !project.shapes.length && <p className="hint">Nothing here yet. Draw a box, or add one from the bar above.</p>}
      {assemblies.map(({ assembly, boards }) => (
        <section key={assembly.id} data-assembly={nameOfAssembly(assembly)}>
          <button className="group" title="Select the whole assembly" aria-current={assembly.members.every((id) => picked.includes(id))} onClick={(e) => choose(assembly.members, e)}>
            <Icon name="assembly" />
            <strong>{nameOfAssembly(assembly)}</strong>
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
