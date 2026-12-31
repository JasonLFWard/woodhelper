import { create } from 'zustand';
import { generateParts } from '../core/design/generate';
import { applyChanges, type JointChange } from '../core/joinery/edit';
import type { Stock } from '../core/lumber/catalog';
import { createPart, createProject, type Guide, type Joint, type Part, type Project, type Shape } from '../core/model/project';
import { loadAutosave, writeAutosave } from '../storage/storage';

export type Tab = 'design' | 'parts' | 'assembly' | 'joinery' | 'plans';

const HISTORY = 100;

/** The drawing point at the middle of the screen and millimetres per pixel. */
export interface Zoom {
  x: number;
  y: number;
  scale: number;
}

interface State {
  ready: boolean;
  project: Project;
  past: Project[];
  future: Project[];
  lastEdit: string | null;
  tab: Tab;
  selectedId: string | null;
  selectedShapeId: string | null;
  unexported: boolean;
  notice: string | null;
  /** How each drawing view is zoomed; a view that is missing fits itself. */
  zooms: Partial<Record<string, Zoom>>;
  setZoom: (view: string, zoom: Zoom | null) => void;
  setTab: (tab: Tab) => void;
  select: (id: string | null) => void;
  selectShape: (id: string | null) => void;
  addPart: (stockId: string) => void;
  /** `merge` groups rapid edits, such as typing, into one undo step. */
  updatePart: (part: Part, merge?: string) => void;
  duplicatePart: (id: string) => void;
  deletePart: (id: string) => void;
  /** `copyOf` names a shape whose joinery the new one should also get. */
  addShape: (shape: Shape, copyOf?: string) => void;
  updateShape: (shape: Shape, merge?: string) => void;
  /** Changes several drawn shapes as one undo step. */
  updateShapes: (shapes: Shape[]) => void;
  deleteShape: (id: string) => void;
  /** Replaces a drawn shape with its boards so they can be edited one by one. */
  unlockShape: (id: string) => void;
  updateStock: (stock: Stock) => void;
  changeJoints: (changes: JointChange[], merge?: string) => void;
  setGuides: (guides: Guide[]) => void;
  updateProject: (changes: Partial<Pick<Project, 'name' | 'units' | 'settings'>>) => void;
  replaceProject: (project: Project) => void;
  undo: () => void;
  redo: () => void;
  markExported: () => void;
  setNotice: (notice: string | null) => void;
}

function nextLabel(prefix: string, taken: string[]): string {
  let n = 1;
  while (taken.includes(`${prefix} ${n}`)) n++;
  return `${prefix} ${n}`;
}

export const nextPartLabel = (parts: Part[]) => nextLabel('Part', parts.map((p) => p.label));
export const nextShapeName = (shapes: Shape[]) => nextLabel('Piece', shapes.map((s) => s.name));

const jointsWithout = (joints: Joint[], gone: (id: string) => boolean) => joints.filter((j) => !gone(j.a) && !gone(j.b));
const belongsTo = (shapeId: string) => (partId: string) => partId.startsWith(`${shapeId}:`);

/** A copy of a shape's joints for another shape built the same way. */
export function copiedJoints(joints: Joint[], from: string, to: string): Joint[] {
  const own = belongsTo(from);
  const move = (id: string) => `${to}${id.slice(from.length)}`;
  return joints.filter((j) => own(j.a) && own(j.b)).map((j) => ({ ...j, a: move(j.a), b: move(j.b) }));
}

export const useStore = create<State>()((set) => {
  const commit = (state: State, changes: Partial<Project>, merge?: string): Partial<State> => ({
    project: { ...state.project, ...changes },
    past: merge && merge === state.lastEdit ? state.past : [...state.past.slice(1 - HISTORY), state.project],
    future: [],
    lastEdit: merge ?? null,
    unexported: true,
  });

  const append = (state: State, part: Part): Partial<State> => ({
    ...commit(state, { parts: [...state.project.parts, part] }),
    selectedId: part.id,
  });

  return {
    ready: false,
    project: createProject(),
    past: [],
    future: [],
    lastEdit: null,
    tab: 'design',
    selectedId: null,
    selectedShapeId: null,
    unexported: false,
    notice: null,
    zooms: {},
    setZoom: (view, zoom) => set((s) => ({ zooms: { ...s.zooms, [view]: zoom ?? undefined } })),
    setTab: (tab) => set({ tab, lastEdit: null }),
    select: (selectedId) => set({ selectedId, lastEdit: null }),
    selectShape: (selectedShapeId) => set({ selectedShapeId, lastEdit: null }),
    addPart: (stockId) =>
      set((s) => {
        const stock = s.project.stock.find((item) => item.id === stockId);
        return stock ? append(s, createPart(stock, nextPartLabel(s.project.parts))) : s;
      }),
    updatePart: (part, merge) =>
      set((s) => commit(s, { parts: s.project.parts.map((old) => (old.id === part.id ? part : old)) }, merge)),
    duplicatePart: (id) =>
      set((s) => {
        const source = s.project.parts.find((p) => p.id === id);
        if (!source) return s;
        const { transform: _, panel: __, ...copy } = structuredClone(source);
        return append(s, { ...copy, id: crypto.randomUUID(), label: nextPartLabel(s.project.parts) });
      }),
    deletePart: (id) =>
      set((s) =>
        commit(s, {
          parts: s.project.parts.filter((p) => p.id !== id),
          joints: jointsWithout(s.project.joints, (part) => part === id),
        }),
      ),
    addShape: (shape, copyOf) =>
      set((s) => ({
        ...commit(s, {
          shapes: [...s.project.shapes, shape],
          joints: copyOf ? [...s.project.joints, ...copiedJoints(s.project.joints, copyOf, shape.id)] : s.project.joints,
        }),
        selectedShapeId: shape.id,
      })),
    updateShape: (shape, merge) =>
      set((s) => commit(s, { shapes: s.project.shapes.map((old) => (old.id === shape.id ? shape : old)) }, merge)),
    updateShapes: (shapes) =>
      set((s) => commit(s, { shapes: s.project.shapes.map((old) => shapes.find((n) => n.id === old.id) ?? old) })),
    deleteShape: (id) =>
      set((s) => ({
        ...commit(s, {
          shapes: s.project.shapes.filter((shape) => shape.id !== id),
          joints: jointsWithout(s.project.joints, belongsTo(id)),
        }),
        selectedShapeId: null,
      })),
    unlockShape: (id) =>
      set((s) => {
        const shape = s.project.shapes.find((item) => item.id === id);
        if (!shape) return s;
        const parts = generateParts(shape, s.project.stock, s.project.units).parts;
        const unlocked = parts.map((part) => ({ ...part, id: crypto.randomUUID() }));
        const selected = parts.findIndex((part) => part.id === s.selectedId);
        const renamed = new Map(parts.map((part, i) => [part.id, unlocked[i].id]));
        const rename = (partId: string) => renamed.get(partId) ?? partId;
        return {
          ...commit(s, {
            shapes: s.project.shapes.filter((item) => item.id !== id),
            parts: [...s.project.parts, ...unlocked],
            joints: s.project.joints.map((j) => ({ ...j, a: rename(j.a), b: rename(j.b) })),
          }),
          selectedId: unlocked[Math.max(selected, 0)]?.id ?? null,
          selectedShapeId: null,
        };
      }),
    updateStock: (stock) =>
      set((s) => commit(s, { stock: s.project.stock.map((old) => (old.id === stock.id ? stock : old)) })),
    changeJoints: (changes, merge) => set((s) => commit(s, { joints: applyChanges(s.project.joints, changes) }, merge)),
    setGuides: (guides) => set((s) => commit(s, { guides })),
    updateProject: (changes) => set((s) => commit(s, changes, Object.keys(changes).join())),
    replaceProject: (project) =>
      set({
        project,
        past: [],
        future: [],
        lastEdit: null,
        selectedId: project.parts[0]?.id ?? null,
        selectedShapeId: null,
        unexported: false,
        notice: null,
        zooms: {},
      }),
    undo: () =>
      set((s) => {
        const previous = s.past.at(-1);
        if (!previous) return s;
        return {
          project: previous,
          past: s.past.slice(0, -1),
          future: [s.project, ...s.future],
          lastEdit: null,
          unexported: true,
        };
      }),
    redo: () =>
      set((s) => {
        const [next, ...rest] = s.future;
        if (!next) return s;
        return { project: next, past: [...s.past, s.project], future: rest, lastEdit: null, unexported: true };
      }),
    markExported: () => set({ unexported: false }),
    setNotice: (notice) => set({ notice }),
  };
});

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Restores the autosaved project, then saves every later change. */
export async function startPersistence(): Promise<void> {
  try {
    const saved = await loadAutosave();
    if (saved) {
      useStore.setState({ ...saved, selectedId: saved.project.parts[0]?.id ?? null });
    }
  } catch (error) {
    useStore.setState({
      notice: `Your autosaved project could not be opened. A backup was kept in browser storage. ${message(error)}`,
    });
  }
  useStore.setState({ ready: true });

  useStore.subscribe((state, previous) => {
    if (state.project === previous.project && state.unexported === previous.unexported) return;
    writeAutosave(state).catch((error) =>
      useStore.setState({ notice: `Autosave failed: ${message(error)} Save a project file.` }),
    );
  });
}
