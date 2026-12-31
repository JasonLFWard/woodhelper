import { useEffect, useMemo, useRef, useState } from 'react';
import { allParts } from '../core/design/assembly';
import { buildProject } from '../core/joinery/build';
import { createProject, findStock, partSection, type Part } from '../core/model/project';
import { parseProject } from '../core/model/serialize';
import { formatLength, type UnitSystem } from '../core/units/units';
import { downloadProject } from '../storage/storage';
import { AssemblyView } from './AssemblyView';
import { DesignView } from './DesignView';
import { JoineryView } from './JoineryView';
import { PartEditor } from './PartEditor';
import { PlansView } from './PlansView';
import { useStore, type Tab } from './store';
import { Viewport } from './Viewport';

const TABS: Record<Tab, string> = {
  design: 'Design',
  parts: 'Parts',
  assembly: 'Assembly',
  joinery: 'Joinery',
  plans: 'Plans',
};

/** The cuts that joinery makes in one board. */
function JointNotes({ part }: { part: Part }) {
  const project = useStore((s) => s.project);
  const setTab = useStore((s) => s.setTab);
  const piece = buildProject(project).pieces.find((p) => p.part.id === part.id);
  if (!piece?.notes.length) return null;
  return (
    <>
      <h3>Joinery</h3>
      <p>Cut length {formatLength(piece.cut.length, project.units)}</p>
      <ul className="boards">
        {piece.notes.map((note, i) => (
          <li key={i}>{note}</li>
        ))}
      </ul>
      <button onClick={() => setTab('joinery')}>Edit joinery</button>
    </>
  );
}

function Toolbar() {
  const project = useStore((s) => s.project);
  const unexported = useStore((s) => s.unexported);
  const tab = useStore((s) => s.tab);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { updateProject, replaceProject, markExported, setNotice, setTab, undo, redo } = useStore.getState();
  const fileInput = useRef<HTMLInputElement>(null);
  const mayDiscard = () =>
    !useStore.getState().unexported || window.confirm('Discard changes that are not saved to a file?');

  const open = async (file: File) => {
    try {
      const loaded = parseProject(await file.text());
      if (mayDiscard()) replaceProject(loaded);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <header>
      <strong>Woodhelper</strong>
      <input aria-label="Project name" value={project.name} onChange={(e) => updateProject({ name: e.target.value })} />
      <button onClick={() => mayDiscard() && replaceProject(createProject())}>New</button>
      <button onClick={() => fileInput.current?.click()}>Open…</button>
      <button
        onClick={() => {
          downloadProject(project);
          markExported();
        }}
      >
        Save file
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".json"
        hidden
        data-testid="open-file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void open(file);
        }}
      />
      <button onClick={undo} disabled={!canUndo}>
        Undo
      </button>
      <button onClick={redo} disabled={!canRedo}>
        Redo
      </button>
      <div className="segmented" role="tablist">
        {(Object.keys(TABS) as Tab[]).map((name) => (
          <button key={name} role="tab" aria-selected={name === tab} onClick={() => setTab(name)}>
            {TABS[name]}
          </button>
        ))}
      </div>
      <span className="status">{unexported ? 'Changes not saved to a file' : ''}</span>
      <label>
        Units{' '}
        <select value={project.units} onChange={(e) => updateProject({ units: e.target.value as UnitSystem })}>
          <option value="imperial">Inches</option>
          <option value="metric">Millimetres</option>
        </select>
      </label>
    </header>
  );
}

function PartList() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const { addPart, select } = useStore.getState();
  const [stockId, setStockId] = useState('2x4');
  const show = (mm: number) => formatLength(mm, project.units);
  const parts = useMemo(() => allParts(project), [project]);
  const cuts = new Map(buildProject(project).pieces.map((piece) => [piece.part.id, piece.cut]));
  const item = (part: Part) => {
    const stock = findStock(project, part);
    return (
      <li key={part.id}>
        <button aria-current={part.id === selectedId} onClick={() => select(part.id)}>
          <strong>{part.label}</strong>
          <span>
            {stock.name} · {show(cuts.get(part.id)?.length ?? part.length)}
            {stock.kind === 'sheet' && ` × ${show(partSection(part, stock).width)}`}
          </span>
        </button>
      </li>
    );
  };
  const drawn = parts.filter((part) => !project.parts.includes(part));
  const options = (kind: 'board' | 'sheet') =>
    project.stock
      .filter((s) => s.kind === kind)
      .map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ));

  return (
    <nav>
      <div className="row">
        <select aria-label="Stock" value={stockId} onChange={(e) => setStockId(e.target.value)}>
          <optgroup label="Lumber">{options('board')}</optgroup>
          <optgroup label="Plywood">{options('sheet')}</optgroup>
        </select>
        <button onClick={() => addPart(stockId)}>Add part</button>
      </div>
      <ul>{project.parts.map(item)}</ul>
      {drawn.length > 0 && (
        <>
          <h3>From drawings</h3>
          <ul>{drawn.map(item)}</ul>
        </>
      )}
    </nav>
  );
}

function DrawnPart({ part }: { part: Part }) {
  const shape = useStore((s) => s.project.shapes.find((item) => part.id.startsWith(`${item.id}:`)))!;
  const { setTab, selectShape, unlockShape } = useStore.getState();
  return (
    <>
      <h3>{part.label}</h3>
      <p>This board comes from the drawing of {shape.name} and updates when the drawing changes.</p>
      <button
        onClick={() => {
          selectShape(shape.id);
          setTab('design');
        }}
      >
        Edit drawing
      </button>
      <p>To add cuts, unlock the boards. The drawing is removed and they become ordinary parts.</p>
      <button onClick={() => window.confirm(`Remove the drawing of ${shape.name} and edit its boards one by one?`) && unlockShape(shape.id)}>
        Unlock boards
      </button>
    </>
  );
}

function PartsView() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const selected = useMemo(() => allParts(project).find((p) => p.id === selectedId), [project, selectedId]);
  const manual = selected && project.parts.includes(selected);

  return (
    <main>
      <PartList />
      <section className="viewport">
        {selected ? <Viewport part={selected} /> : <p>Choose a stock size and add a part.</p>}
      </section>
      <aside>
        {selected && (
          <>
            <JointNotes part={selected} />
            {manual ? <PartEditor key={selected.id} part={selected} /> : <DrawnPart part={selected} />}
          </>
        )}
      </aside>
    </main>
  );
}

export function App() {
  const ready = useStore((s) => s.ready);
  const notice = useStore((s) => s.notice);
  const tab = useStore((s) => s.tab);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Text fields keep their own undo.
      if (event.target instanceof Element && event.target.closest('input, textarea')) return;
      const key = event.key.toLowerCase();
      if (!(event.ctrlKey || event.metaKey) || (key !== 'z' && key !== 'y')) return;
      event.preventDefault();
      const { undo, redo } = useStore.getState();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!ready) return <p>Loading…</p>;

  return (
    <div className="app">
      <Toolbar />
      {notice && (
        <div className="notice" role="alert">
          {notice} <button onClick={() => useStore.getState().setNotice(null)}>Dismiss</button>
        </div>
      )}
      {tab === 'design' && <DesignView />}
      {tab === 'parts' && <PartsView />}
      {tab === 'assembly' && <AssemblyView />}
      {tab === 'joinery' && <JoineryView />}
      {tab === 'plans' && <PlansView />}
    </div>
  );
}
