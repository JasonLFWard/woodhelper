import { useEffect, useMemo, useRef, useState } from 'react';
import { assemblyParts } from '../core/design/assembly';
import { fitTogether, partBounds } from '../core/design/fit';
import { cylinderAxis, generateParts, isUnfinished, resolveBuild } from '../core/design/generate';
import { boardsIn } from '../core/design/groups';
import { isPiece, resolve, type Selection } from '../core/design/selection';
import { withPartSize, withSize } from '../core/design/size';
import { buildProject } from '../core/joinery/build';
import { junctions } from '../core/joinery/edit';
import type { Stock } from '../core/lumber/catalog';
import {
  findStock,
  partSection,
  type Build,
  type Material,
  type Part,
  type Shape,
  type Vec3,
} from '../core/model/project';
import { EPSILON, formatLength, inches } from '../core/units/units';
import { AddBack, AssemblyPanel, BoardPanel, PartPanel, Position, UnlockButton } from './BoardPanels';
import { Drawing, type Axis } from './Drawing';
import { InsetPanel } from './InsetPanel';
import { JointList, JointPanel, jointsOf } from './JointPanel';
import { LengthInput } from './LengthInput';
import { BUILDS, ModelTree } from './ModelTree';
import { usePieces } from './pieces';
import { Ribbon } from './Ribbon';
import { nextShapeName, useStore } from './store';

const AXIS_NAMES = ['Width', 'Depth', 'Height'];
const DIRECTIONS = ['Side to side', 'Front to back', 'Up and down'];
const AXES: Axis[] = [0, 1, 2];

function StockSelect({ label, value, kind, onChange }: { label: string; value: string; kind?: Stock['kind']; onChange: (id: string) => void }) {
  const stock = useStore((s) => s.project.stock);
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {stock
          .filter((s) => (!kind || s.kind === kind) && !(s.kind === 'board' && s.round))
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
      </select>
    </label>
  );
}

/** Width, depth and height, each with a button to give it to everything selected. */
function SizeFields({ picked, size, names, onChange }: { /** The pieces selected as a whole. */ picked: string[]; size: Vec3; names: [Axis, string][]; onChange: (axis: Axis, value: number) => void }) {
  const { updatePieces, setNotice } = useStore.getState();

  const applyToAll = (axis: Axis, name: string) => {
    const { project } = useStore.getState();
    const shapes = project.shapes.filter((s) => picked.includes(s.id)).map((s) => withSize(s, axis, size[axis]));
    const own = project.parts.filter((p) => picked.includes(p.id));
    const parts = own.flatMap((p) => withPartSize(project, p, axis, size[axis]) ?? []);
    updatePieces(shapes, parts);
    const kept = own.filter((p) => !parts.some((q) => q.id === p.id) && Math.abs(extentOf(p)[axis] - size[axis]) > EPSILON);
    if (kept.length) {
      setNotice(`${kept.map((p) => p.label).join(', ')} kept its ${name.toLowerCase()}, because that comes from the lumber it is cut from.`);
    }
  };
  const extentOf = (part: Part): Vec3 => {
    const { project } = useStore.getState();
    const box = partBounds(project, { ...part, transform: part.transform ?? { position: [0, 0, 0], rotation: [0, 0, 0] } });
    return box.max.map((v, i) => v - box.min[i]) as Vec3;
  };

  return (
    <>
      {names.map(([axis, name]) => {
        const value = size[axis] > EPSILON ? size[axis] : undefined;
        return (
          <div key={name} data-size={axis} className="size">
            <LengthInput label={name} value={value} emptyText="Not set" onChange={(v) => v !== undefined && onChange(axis, v)} />
            {picked.length > 1 && value !== undefined && (
              <button
                title={`Give all ${picked.length} selected pieces this ${name.toLowerCase()}`}
                aria-label={`Apply ${name.toLowerCase()} to all ${picked.length}`}
                onClick={() => applyToAll(axis, name)}
              >
                Apply to all
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

function ShapePanel({ shape, picked }: { shape: Shape; picked: string[] }) {
  const project = useStore((s) => s.project);
  const { updateShape, removePieces, addShape } = useStore.getState();
  const change = (changes: Partial<Shape>, merge?: string) => updateShape({ ...shape, ...changes }, merge);
  const setPosition = (axis: number, value: number) =>
    change({ position: shape.position.map((old, i) => (i === axis ? value : old)) as Vec3 });
  const build = resolveBuild(shape);
  const parts = assemblyParts(project).filter((p) => p.shapeId === shape.id).map((p) => p.part);
  // What was drawn, then what was done to fit it to its neighbours.
  const notes = [...generateParts(shape, project.stock, project.units).notes, ...(fitTogether(project).notes.get(shape.id) ?? [])];
  const around = AXES.filter((axis) => axis !== cylinderAxis(shape));
  const names: [Axis, string][] =
    build === 'cylinder' ? [[around[0], 'Diameter'], [cylinderAxis(shape), 'Length']] : AXES.map((axis) => [axis, AXIS_NAMES[axis]]);
  const thin = AXES.reduce((best, axis) => (shape.size[axis] < shape.size[best] ? axis : best));
  const setBuild = (next: Build) => {
    // A cylinder is as deep as it is wide.
    const changed = { ...shape, build: next, ...(next === 'cylinder' && { grain: 2 as const }) };
    updateShape(next === 'cylinder' ? withSize(changed, 0, shape.size[0] || shape.size[1]) : { ...changed, grain: undefined });
  };
  const show = (mm: number) => formatLength(mm, project.units);
  const boards = new Map<string, number>();
  for (const part of parts) {
    const stock = findStock(project, part);
    const { width } = partSection(part, stock);
    const key = `${stock.name}, ${show(part.length)} × ${show(width)}`;
    boards.set(key, (boards.get(key) ?? 0) + 1);
  }

  return (
    <>
      <label className="field">
        <span>Name</span>
        <input value={shape.name} onChange={(e) => change({ name: e.target.value }, `name ${shape.id}`)} />
      </label>
      <SizeFields picked={picked} size={shape.size} names={names} onChange={(axis, value) => updateShape(withSize(shape, axis, value))} />
      <label className="field">
        <span>Build as</span>
        <select value={shape.build} onChange={(e) => setBuild(e.target.value as Build)}>
          <option value="auto">Automatic{shape.build === 'auto' && !isUnfinished(shape) ? ` (${BUILDS[build].toLowerCase()})` : ''}</option>
          {Object.entries(BUILDS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {(build === 'cylinder' || ((build === 'panel' || build === 'single') && !isUnfinished(shape))) && (
        <label className="field">
          <span>{build === 'cylinder' ? 'Runs' : 'Grain runs'}</span>
          <select
            value={build === 'cylinder' ? cylinderAxis(shape) : (shape.grain ?? '')}
            onChange={(e) => {
              const grain = e.target.value === '' ? undefined : (Number(e.target.value) as Axis);
              if (build !== 'cylinder') return change({ grain });
              // Lay the cylinder down, keeping its length and diameter.
              const size = AXES.map((axis) => (axis === grain ? shape.size[cylinderAxis(shape)] : shape.size[around[0]])) as Vec3;
              change({ grain, size });
            }}
          >
            {build !== 'cylinder' && <option value="">Automatic</option>}
            {AXES.filter((axis) => build === 'cylinder' || axis !== thin).map((axis) => (
              <option key={axis} value={axis}>
                {DIRECTIONS[axis]}
              </option>
            ))}
          </select>
        </label>
      )}

      {build !== 'table' && (
        <label className="field">
          <span>Material</span>
          <select value={shape.material} onChange={(e) => change({ material: e.target.value as Material })}>
            <option value="auto">Automatic</option>
            <option value="plywood">Plywood</option>
            <option value="lumber">Solid lumber</option>
          </select>
        </label>
      )}

      {build === 'cabinet' && (
        <>
          <label className="field">
            <span>Shelves</span>
            <input
              type="number"
              min={0}
              max={20}
              value={shape.shelves}
              onChange={(e) => change({ shelves: Math.min(20, Math.max(0, Math.round(Number(e.target.value)) || 0)) })}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={shape.back} onChange={(e) => change({ back: e.target.checked })} /> 1/4″ plywood back
          </label>
        </>
      )}

      {build === 'table' && (
        <>
          <StockSelect label="Top" value={shape.topStockId} onChange={(topStockId) => change({ topStockId })} />
          <StockSelect label="Legs" kind="board" value={shape.legStockId} onChange={(legStockId) => change({ legStockId })} />
          <StockSelect label="Aprons" kind="board" value={shape.apronStockId} onChange={(apronStockId) => change({ apronStockId })} />
          <LengthInput label="Top overhang" value={shape.overhang} signed onChange={(v) => v !== undefined && change({ overhang: Math.max(0, v) })} />
        </>
      )}

      {build === 'cabinet' && shape.back && <InsetPanel partId={`${shape.id}:back`} />}
      {parts.length === 1 && <InsetPanel partId={parts[0].id} />}

      <h3>Boards ({parts.length})</h3>
      <ul className="boards" data-testid="boards">
        {[...boards].map(([text, count]) => (
          <li key={text}>
            {count} × {text}
          </li>
        ))}
      </ul>
      {parts.length > 1 && <p className="hint">Double-click a board to work on it alone.</p>}
      {notes.map((note) => (
        <p key={note} className="warning">
          {note}
        </p>
      ))}

      <details>
        <summary>Position</summary>
        {['From left', 'From front', 'Above floor'].map((label, axis) => (
          <LengthInput key={label} label={label} value={shape.position[axis]} signed onChange={(v) => v !== undefined && setPosition(axis, v)} />
        ))}
      </details>

      <div className="row actions">
        <button
          onClick={() =>
            addShape(
              {
                ...structuredClone(shape),
                id: crypto.randomUUID(),
                name: nextShapeName(project.shapes),
                position: [shape.position[0] + shape.size[0] + inches(6), shape.position[1], shape.position[2]],
              },
              shape.id,
            )
          }
        >
          Duplicate
        </button>
        <button className="danger" onClick={() => removePieces([shape.id])}>Delete</button>
        {parts.length > 0 && <UnlockButton shape={shape} />}
      </div>
    </>
  );
}

/** The size of a part among several selected things, to give to the others. */
function PartSize({ part, picked }: { part: Part; picked: string[] }) {
  const project = useStore((s) => s.project);
  const { updatePart, setNotice } = useStore.getState();
  const box = usePieces().find((p) => p.part.id === part.id)!.box;
  const size = box.max.map((v, i) => v - box.min[i]) as Vec3;
  const resize = (axis: Axis, value: number) => {
    const next = withPartSize(project, part, axis, value);
    if (next) updatePart(next);
    else setNotice(`${part.label} is ${findStock(project, part).name}, which cannot be that size in that direction. Change its stock or turn it.`);
  };
  return <SizeFields picked={picked} size={size} names={AXES.map((axis) => [axis, AXIS_NAMES[axis]])} onChange={resize} />;
}

function SelectionBar({ selection }: { selection: Selection }) {
  const project = useStore((s) => s.project);
  const { pick, removePieces } = useStore.getState();
  const { picked } = selection;
  const labels = new Map([...project.shapes.map((s): [string, string] => [s.id, s.name]), ...usePieces().map((p): [string, string] => [p.part.id, p.part.label])]);
  const whole = picked.every((id) => isPiece(project, id));
  return (
    <div className="selection" data-testid="selection">
      <strong>
        {picked.length} {whole ? 'pieces' : 'boards and pieces'} selected
      </strong>
      <label className="field">
        <span>Showing the sizes of</span>
        <select value={picked[picked.length - 1]} onChange={(e) => pick([...picked.filter((id) => id !== e.target.value), e.target.value])}>
          {[...labels]
            .filter(([id]) => picked.includes(id))
            .map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
        </select>
      </label>
      {whole && <button className="danger" onClick={() => removePieces(picked)}>Delete all {picked.length}</button>}
    </div>
  );
}

/** Everything about what is selected, except while a joint is being edited. */
function SelectionPanel({ selection }: { selection: Selection }) {
  const project = useStore((s) => s.project);
  const pieces = usePieces();
  const last = selection.picked[selection.picked.length - 1];
  const shape = project.shapes.find((s) => s.id === last);
  const part = project.parts.find((p) => p.id === last);
  const board = pieces.find((p) => p.part.id === last);
  const owner = project.shapes.find((s) => s.id === board?.shapeId);
  // One board of a piece being selected is no reason to resize the piece.
  const whole = selection.picked.filter((id) => isPiece(project, id));
  if (shape) return <ShapePanel key={shape.id} shape={shape} picked={whole} />;
  if (selection.picked.length > 1) {
    return (
      <>
        {part && <PartSize key={part.id} part={part} picked={whole} />}
        <Position selection={selection} />
      </>
    );
  }
  if (part) return <PartPanel key={part.id} part={part} selection={selection} />;
  return board && owner ? <BoardPanel key={last} board={board} shape={owner} selection={selection} /> : null;
}

/** Shown while nothing is selected. */
function Help() {
  return (
    <div className="help">
      <p>Nothing is selected.</p>
      <h3>Build</h3>
      <dl>
        <dt>
          <kbd>B</kbd> <kbd>C</kbd>
        </dt>
        <dd>Draw a box or a cylinder, then type its sizes here</dd>
        <dt>
          <kbd>J</kbd>
        </dt>
        <dd>Join boards where they meet</dd>
      </dl>
      <h3>Select</h3>
      <dl>
        <dt>Click</dt>
        <dd>Select a piece</dd>
        <dt>Double-click</dt>
        <dd>Work on one of its boards</dd>
        <dt>
          <kbd>Shift</kbd> click
        </dt>
        <dd>Add more, or drag a box round them. Several can be grouped into an assembly</dd>
        <dt>
          <kbd>Esc</kbd>
        </dt>
        <dd>Step back out</dd>
      </dl>
      <h3>Look around</h3>
      <dl>
        <dt>Right-drag</dt>
        <dd>Turn the view, also with the middle button</dd>
        <dt>
          <kbd>Space</kbd> drag
        </dt>
        <dd>Move the view</dd>
        <dt>Scroll</dt>
        <dd>
          Zoom. <kbd>0</kbd> fits everything
        </dd>
      </dl>
      <p className="hint">The square-on views have rulers; drag a guide out of one.</p>
    </div>
  );
}

/** The whole workspace: draw pieces, work on their boards, group them and join them. */
export function DesignView() {
  const project = useStore((s) => s.project);
  const { settings } = project;
  const ids = useStore((s) => s.picked);
  const tool = useStore((s) => s.tool);
  const jointId = useStore((s) => s.joint);
  const { removePieces, updateProject, setJoint, setNotice } = useStore.getState();
  const pieces = usePieces();
  const build = buildProject(project);
  const panel = useRef<HTMLElement>(null);
  const [faces, setFaces] = useState(false);
  const selection = useMemo(() => resolve(project, pieces, ids), [project, pieces, ids]);
  const all = useMemo(() => junctions(build.connections), [build]);
  const joints = jointsOf(project, all, selection, faces);
  const joint = all.find((members) => members[0].id === jointId);
  /** Copying a joint stays inside the assembly it is in. */
  const copyable = () => {
    const [{ a, b }] = joint!;
    const within = project.assemblies.map((x) => new Set(boardsIn(pieces, x.members))).find((boards) => boards.has(a.part.id) && boards.has(b.part.id));
    return within ? all.filter(([c]) => within.has(c.a.part.id) && within.has(c.b.part.id)) : all;
  };
  const focusSize = (axis: Axis) => panel.current?.querySelector<HTMLInputElement>(`[data-size="${axis}"] input`)?.select();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('input, select, textarea')) return;
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const { picked } = selection;
      if (!picked.length) return;
      // Boards of a drawn piece come and go with the drawing.
      if (picked.every((id) => isPiece(project, id))) removePieces(picked);
      else setNotice('A single board of a drawn piece cannot be deleted. Change the piece, or unlock its boards first.');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project, selection, removePieces, setNotice]);

  const only = selection.boards.size === 1 ? [...selection.boards][0] : undefined;
  const jointList = (
    <>
      <JointList build={build} joints={joints} />
      <label className="check">
        <input type="checkbox" checked={faces} onChange={(e) => setFaces(e.target.checked)} /> Show every contact inside a piece
      </label>
    </>
  );

  return (
    <>
      <Ribbon selection={selection} joining={!!joint} />
      <main>
        <nav aria-label="Model">
          <div className="panel-head">
            <h2>Model</h2>
            <span>{pieces.length === 1 ? '1 board' : `${pieces.length} boards`}</span>
          </div>
          <div className="panel-body tree">
            <ModelTree selection={selection} />
          </div>
          <div className="panel-foot">
            <LengthInput
              label="Join pieces this close"
              value={settings.touch}
              signed
              onChange={(touch) => touch !== undefined && updateProject({ settings: { ...settings, touch: Math.max(0, touch) } })}
            />
            <p className="hint">Gaps up to this size are closed when boards are worked out. Use 0 to build exactly as drawn.</p>
          </div>
        </nav>
        <section className="viewport design">
          <Drawing selection={selection} joints={joints} joint={joint} focusSize={focusSize} />
        </section>
        <aside ref={panel} aria-label="Properties">
          <div className="panel-head">
            <h2>{joint ? 'Joint' : tool === 'joints' ? 'Joinery' : 'Properties'}</h2>
            {joint && (
              <button className="quiet" onClick={() => setJoint(null)}>
                ← All joints
              </button>
            )}
          </div>
          <div className="panel-body">
            {joint ? (
              <JointPanel key={jointId} build={build} joints={copyable()} members={joint} />
            ) : tool === 'joints' ? (
              <>
                {only && <InsetPanel partId={only} />}
                <AssemblyPanel selection={selection} joints />
                <AddBack selection={selection} />
                <h3>{selection.picked.length ? 'Joints of what is selected' : 'All joints'}</h3>
                {jointList}
              </>
            ) : selection.picked.length ? (
              <>
                {selection.picked.length > 1 && <SelectionBar selection={selection} />}
                <AssemblyPanel selection={selection} joints={false} />
                <AddBack selection={selection} />
                <SelectionPanel selection={selection} />
                {selection.boards.size > 0 && (
                  <details>
                    <summary>Joints ({joints.length})</summary>
                    {jointList}
                  </details>
                )}
              </>
            ) : (
              <Help />
            )}
            {build.warnings.map((warning) => (
              <p key={warning} className="warning">
                {warning}
              </p>
            ))}
          </div>
        </aside>
      </main>
    </>
  );
}
