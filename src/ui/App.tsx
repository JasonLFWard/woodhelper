import { useEffect, useRef } from 'react';
import { createProject } from '../core/model/project';
import { parseProject } from '../core/model/serialize';
import type { UnitSystem } from '../core/units/units';
import { downloadProject } from '../storage/storage';
import { DesignView } from './DesignView';
import { Icon } from './Icon';
import { PlansView } from './PlansView';
import { useStore, type Tab } from './store';

const TABS: Record<Tab, string> = {
  design: 'Design',
  plans: 'Plans',
};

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
      <strong className="brand">
        <Icon name="logo" size={20} /> Woodhelper
      </strong>
      <input className="project-name" aria-label="Project name" title="Rename the project" value={project.name} onChange={(e) => updateProject({ name: e.target.value })} />
      <button className="quiet" title="Start a new project" onClick={() => mayDiscard() && replaceProject(createProject())}>
        <Icon name="new" /> New
      </button>
      <button className="quiet" title="Open a saved project file" onClick={() => fileInput.current?.click()}>
        <Icon name="open" /> Open…
      </button>
      <button
        className="quiet"
        title="Save the project to a file"
        onClick={() => {
          downloadProject(project);
          markExported();
        }}
      >
        <Icon name="save" /> Save file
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
      <span className="divider" />
      <button className="quiet" aria-label="Undo" title="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo}>
        <Icon name="undo" />
      </button>
      <button className="quiet" aria-label="Redo" title="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo}>
        <Icon name="redo" />
      </button>
      <span className="status" title={unexported ? 'Changes not saved to a file' : undefined}>
        {unexported ? 'Changes not saved to a file' : ''}
      </span>
      <div className="segmented tabs" role="tablist">
        {(Object.keys(TABS) as Tab[]).map((name) => (
          <button key={name} role="tab" aria-selected={name === tab} onClick={() => setTab(name)}>
            {TABS[name]}
          </button>
        ))}
      </div>
      <label className="units">
        Units
        <select value={project.units} onChange={(e) => updateProject({ units: e.target.value as UnitSystem })}>
          <option value="imperial">Inches</option>
          <option value="metric">Millimetres</option>
        </select>
      </label>
    </header>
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
          <span>{notice}</span> <button onClick={() => useStore.getState().setNotice(null)}>Dismiss</button>
        </div>
      )}
      {tab === 'design' && <DesignView />}
      {tab === 'plans' && <PlansView />}
    </div>
  );
}
