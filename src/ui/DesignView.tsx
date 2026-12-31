import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { generateParts, resolveBuild } from '../core/design/generate';
import type { Stock } from '../core/lumber/catalog';
import { createShape, findStock, type Build, type Material, type Part, type Shape, type Vec3 } from '../core/model/project';
import { formatLength, inches } from '../core/units/units';
import { unionBoxes, type Box } from '../geometry/transform';
import { usePieces } from './AssemblyView';
import { Drawing, VIEWS, type Axis, type ViewName } from './Drawing';
import { LengthInput } from './LengthInput';
import { Lights, Solid, woodColor } from './Solid';
import { nextShapeName, useStore } from './store';
import { FitCamera } from './Viewport';

const AXIS_NAMES = ['Width', 'Depth', 'Height'];

function StockSelect({ label, value, kind, onChange }: { label: string; value: string; kind?: Stock['kind']; onChange: (id: string) => void }) {
  const stock = useStore((s) => s.project.stock);
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {stock
          .filter((s) => !kind || s.kind === kind)
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
      </select>
    </label>
  );
}

const BUILDS: Record<Exclude<Build, 'auto'>, string> = {
  single: 'Single board',
  panel: 'Flat panel or top',
  cabinet: 'Cabinet or box',
  table: 'Table or bench',
};

function ShapePanel({ shape }: { shape: Shape }) {
  const project = useStore((s) => s.project);
  const { updateShape, deleteShape, addShape } = useStore.getState();
  const change = (changes: Partial<Shape>, merge?: string) => updateShape({ ...shape, ...changes }, merge);
  const setAxis = (key: 'size' | 'position', axis: number, value: number) =>
    change({ [key]: shape[key].map((old, i) => (i === axis ? value : old)) as Vec3 });
  const build = resolveBuild(shape);
  const { parts, notes } = generateParts(shape, project.stock, project.units);
  const show = (mm: number) => formatLength(mm, project.units);
  const boards = new Map<string, number>();
  for (const part of parts) {
    const stock = findStock(project, part);
    const across = part.width ?? part.operations.find((op) => op.type === 'rip')?.width ?? (stock.kind === 'board' ? stock.width : 0);
    const key = `${stock.name}, ${show(part.length)} × ${show(across)}`;
    boards.set(key, (boards.get(key) ?? 0) + 1);
  }

  return (
    <>
      <label className="field">
        <span>Name</span>
        <input value={shape.name} onChange={(e) => change({ name: e.target.value }, `name ${shape.id}`)} />
      </label>
      {AXIS_NAMES.map((name, axis) => (
        <div key={name} data-size={axis}>
          <LengthInput label={name} value={shape.size[axis]} onChange={(value) => value && setAxis('size', axis, value)} />
        </div>
      ))}
      <label className="field">
        <span>Build as</span>
        <select value={shape.build} onChange={(e) => change({ build: e.target.value as Build })}>
          <option value="auto">Automatic ({BUILDS[build].toLowerCase()})</option>
          {Object.entries(BUILDS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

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

      <h3>Boards ({parts.length})</h3>
      <ul className="boards" data-testid="boards">
        {[...boards].map(([text, count]) => (
          <li key={text}>
            {count} × {text}
          </li>
        ))}
      </ul>
      {notes.map((note) => (
        <p key={note} className="warning">
          {note}
        </p>
      ))}

      <details>
        <summary>Position</summary>
        {['From left', 'From front', 'Above floor'].map((label, axis) => (
          <LengthInput key={label} label={label} value={shape.position[axis]} signed onChange={(v) => v !== undefined && setAxis('position', axis, v)} />
        ))}
      </details>

      <div className="row">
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
        <button onClick={() => deleteShape(shape.id)}>Delete</button>
      </div>
    </>
  );
}

/** A part that was added by hand, shown in the drawing alongside the drawn shapes. */
function LoosePanel({ part }: { part: Part }) {
  const project = useStore((s) => s.project);
  const { updatePart, setTab } = useStore.getState();
  return (
    <>
      <h3>{part.label}</h3>
      <p>{findStock(project, part).name}. This part was added on the Parts tab. Drag it to move it.</p>
      <LengthInput label="Length (long point)" value={part.length} onChange={(length) => length && updatePart({ ...part, length })} />
      <button onClick={() => setTab('parts')}>Edit cuts</button>
    </>
  );
}

function Preview({ shapeCount }: { shapeCount: number }) {
  const project = useStore((s) => s.project);
  const pieces = usePieces();
  if (!pieces.length) return null;
  const box: Box = unionBoxes(pieces.map((p) => p.box));
  const centre = [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2) as Vec3;
  const radius = Math.hypot(...box.max.map((v, i) => v - box.min[i])) / 2;

  return (
    <div className="preview" data-testid="preview">
      <Canvas camera={{ fov: 40 }}>
        <Lights />
        {pieces.map((piece) => (
          <Solid key={piece.part.id} triangles={piece.triangles} color={woodColor(findStock(project, piece.part).kind)} />
        ))}
        <FitCamera radius={radius} centre={centre} trigger={`${shapeCount} ${centre.join()} ${radius}`} />
        <OrbitControls makeDefault />
      </Canvas>
    </div>
  );
}

export function DesignView() {
  const project = useStore((s) => s.project);
  const { shapes, parts } = project;
  const selectedShapeId = useStore((s) => s.selectedShapeId);
  const selectedId = useStore((s) => s.selectedId);
  const { selectShape, select, deleteShape, addShape } = useStore.getState();
  const [view, setView] = useState<ViewName>('front');
  const panel = useRef<HTMLElement>(null);
  const selected = shapes.find((s) => s.id === selectedShapeId);
  const loose = selected ? undefined : parts.find((p) => p.id === selectedId);
  const pieces = usePieces();
  const focusSize = (axis: Axis) => panel.current?.querySelector<HTMLInputElement>(`[data-size="${axis}"] input`)?.select();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof Element && event.target.closest('input, select, textarea');
      const id = useStore.getState().selectedShapeId;
      if (!typing && id && (event.key === 'Delete' || event.key === 'Backspace')) deleteShape(id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteShape]);

  const addBox = () => {
    const right = Math.max(0, ...pieces.map((p) => p.box.max[0] + inches(6)));
    addShape(createShape([right, 0, 0], [inches(36), inches(12), inches(30)], nextShapeName(shapes)));
  };

  return (
    <main>
      <nav>
        <button onClick={addBox}>Add a box</button>
        <ul>
          {shapes.map((shape) => (
            <li key={shape.id}>
              <button aria-current={shape.id === selectedShapeId} onClick={() => selectShape(shape.id)}>
                <strong>{shape.name}</strong>
                <span>{BUILDS[resolveBuild(shape)]}</span>
              </button>
            </li>
          ))}
        </ul>
        {parts.length > 0 && (
          <>
            <h3>Other parts</h3>
            <ul>
              {parts.map((part) => (
                <li key={part.id}>
                  <button
                    aria-current={part.id === loose?.id}
                    onClick={() => {
                      selectShape(null);
                      select(part.id);
                    }}
                  >
                    <strong>{part.label}</strong>
                    <span>{findStock(project, part).name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </nav>
      <section className="viewport design">
        <div className="overlay segmented" role="group" aria-label="View">
          {(Object.keys(VIEWS) as ViewName[]).map((name) => (
            <button key={name} aria-pressed={name === view} onClick={() => setView(name)}>
              {VIEWS[name].label}
            </button>
          ))}
        </div>
        <Drawing key={view} view={view} focusSize={focusSize} />
        <Preview shapeCount={shapes.length} />
      </section>
      <aside ref={panel}>
        {selected ? (
          <ShapePanel key={selected.id} shape={selected} />
        ) : loose ? (
          <LoosePanel key={loose.id} part={loose} />
        ) : (
          <>
            <p>Drag on the drawing to sketch a box or a panel, then type its exact size here.</p>
            <p>Draw in the front view for cabinets and tables, or the top view for flat pieces.</p>
            <p>Scroll to zoom, and hold Space to drag the drawing around. Drag out of a ruler to make a guide.</p>
          </>
        )}
      </aside>
    </main>
  );
}
