import { create } from 'zustand';
import { apply, rotationMatrix } from '../geometry/transform';
import { assemblyParts } from '../core/design/assembly';
import { addBack } from '../core/design/back';
import { generateParts } from '../core/design/generate';
import { regroup } from '../core/design/groups';
import { applyChanges, type JointChange } from '../core/joinery/edit';
import { fitTogether } from '../core/design/fit';
import type { Orbit, ViewName } from '../geometry/projection';
import type { Stock } from '../core/lumber/catalog';
import { createPart, createProject, findStock, partSection, type Assembly, type Guide, type Inset, type Joint, type Part, type Project, type Shape, type Transform, type Vec3 } from '../core/model/project';
import { loadAutosave, writeAutosave } from '../storage/storage';

export type Tab = 'design' | 'plans';
export type Tool = 'select' | 'box' | 'cylinder' | 'joints';
/** How everything that is not selected is drawn. */
export type Rest = 'full' | 'faded' | 'hidden';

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
  tool: Tool;
  rest: Rest;
  /** How far the boards are pulled apart, as a share of their distance from the middle. */
  spread: number;
  /** Shapes, parts or single boards of a shape; the last one is being edited. See `resolve`. */
  picked: string[];
  /** The joint being edited, by the id of its first connection. */
  joint: string | null;
  view: ViewName;
  orbit: Orbit;
  unexported: boolean;
  notice: string | null;
  /** How each drawing view is zoomed; a view that is missing fits itself. */
  zooms: Partial<Record<string, Zoom>>;
  setZoom: (view: string, zoom: Zoom | null) => void;
  setTab: (tab: Tab) => void;
  setTool: (tool: Tool) => void;
  setRest: (rest: Rest) => void;
  setSpread: (spread: number) => void;
  setJoint: (id: string | null) => void;
  /** Puts boards in an assembly, a new one, or none. */
  groupBoards: (ids: string[], into: string | 'new' | null) => void;
  renameAssembly: (id: string, name: string) => void;
  ungroup: (id: string) => void;
  pick: (ids: string[]) => void;
  setView: (view: ViewName, orbit?: Orbit) => void;
  /** Moves drawn shapes and parts together, as one undo step. */
  shiftPieces: (ids: string[], offset: Vec3) => void;
  removePieces: (ids: string[]) => void;
  /** Lets a back panel into its neighbours; just an id takes it out again. */
  setInset: (inset: Inset | string) => void;
  /** Closes the back of the box that some boards form, and selects it. */
  addBack: (boards: Set<string>) => void;
  addPart: (stockId: string) => void;
  /** `merge` groups rapid edits, such as typing, into one undo step. */
  updatePart: (part: Part, merge?: string) => void;
  /** Puts a part somewhere in the assembly. */
  placePart: (id: string, transform: Transform) => void;
  duplicatePart: (id: string) => void;
  deletePart: (id: string) => void;
  /** `copyOf` names a shape whose joinery the new one should also get. */
  addShape: (shape: Shape, copyOf?: string) => void;
  updateShape: (shape: Shape, merge?: string) => void;
  /** Changes several pieces as one undo step. */
  updatePieces: (shapes: Shape[], parts: Part[]) => void;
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

export const nameOfAssembly = (assembly: Assembly) => assembly.name || 'Unnamed assembly';

const jointsWithout = (joints: Joint[], gone: (id: string) => boolean) => joints.filter((j) => !gone(j.a) && !gone(j.b));
const insetsWithout = (insets: Inset[], gone: (id: string) => boolean) => insets.filter((i) => !gone(i.part));
const assembliesWithout = (assemblies: Assembly[], gone: (id: string) => boolean) =>
  assemblies.flatMap((a) => {
    const members = a.members.filter((id) => !gone(id));
    return members.length === a.members.length ? [a] : members.length ? [{ ...a, members }] : [];
  });
const belongsTo = (shapeId: string) => (partId: string) => partId.startsWith(`${shapeId}:`);

/** A copy of a shape's joints for another shape built the same way. */
export function copiedJoints(joints: Joint[], from: string, to: string): Joint[] {
  const own = belongsTo(from);
  const move = (id: string) => `${to}${id.slice(from.length)}`;
  return joints.filter((j) => own(j.a) && own(j.b)).map((j) => ({ ...j, a: move(j.a), b: move(j.b) }));
}

/**
 * A placed part that changes size keeps its end A, near edge and bottom face
 * where they are, rather than growing in every direction from its centre.
 */
export function keepCorner(project: Project, old: Part, part: Part): Part {
  if (!old.transform || part.transform !== old.transform) return part;
  const size = (p: Part): Vec3 => {
    const { width, thickness } = partSection(p, findStock(project, p));
    return [p.length, width, thickness];
  };
  const [before, after] = [size(old), size(part)];
  const growth = after.map((v, i) => (v - before[i]) / 2) as Vec3;
  if (!growth.some(Boolean)) return part;
  const shift = apply(rotationMatrix(old.transform.rotation), growth);
  const position = old.transform.position.map((v, i) => v + shift[i]) as Vec3;
  return { ...part, transform: { ...old.transform, position } };
}

/**
 * Moves one part. Parts that were never placed are laid out in a row, so they
 * are fixed where they are now, or the rest of the row would shuffle along.
 */
export function placed(project: Project, id: string, transform: Transform): Part[] {
  const now = new Map(assemblyParts(project).map((p) => [p.part.id, p.transform]));
  return project.parts.map((p) => ({ ...p, transform: p.id === id ? transform : (p.transform ?? now.get(p.id)) }));
}

export function shifted(project: Project, ids: string[], offset: Vec3): Pick<Project, 'shapes' | 'parts'> {
  const add = (p: Vec3) => p.map((v, i) => v + offset[i]) as Vec3;
  const shapes = project.shapes.map((s) => (ids.includes(s.id) ? { ...s, position: add(s.position) } : s));
  if (!project.parts.some((p) => ids.includes(p.id))) return { shapes, parts: project.parts };
  const now = new Map(assemblyParts(project).map((p) => [p.part.id, p.transform]));
  const parts = project.parts.map((p) => {
    const transform = p.transform ?? now.get(p.id)!;
    return { ...p, transform: ids.includes(p.id) ? { ...transform, position: add(transform.position) } : transform };
  });
  return { shapes, parts };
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
    picked: [part.id],
    joint: null,
  });

  return {
    ready: false,
    project: createProject(),
    past: [],
    future: [],
    lastEdit: null,
    tab: 'design',
    tool: 'select',
    rest: 'faded',
    spread: 0,
    picked: [],
    joint: null,
    view: '3d',
    orbit: [30, 28],
    unexported: false,
    notice: null,
    zooms: {},
    setView: (view, orbit) => set((s) => ({ view, orbit: orbit ?? s.orbit })),
    setZoom: (view, zoom) => set((s) => ({ zooms: { ...s.zooms, [view]: zoom ?? undefined } })),
    setTab: (tab) => set({ tab, lastEdit: null }),
    // New pieces are drawn among the others where they really are.
    setTool: (tool) => set((s) => ({ tool, joint: null, lastEdit: null, spread: tool === 'box' || tool === 'cylinder' ? 0 : s.spread })),
    // Showing more or less of the model fits the view to it again.
    setRest: (rest) => set({ rest, zooms: {} }),
    setSpread: (spread) => set({ spread, zooms: {} }),
    setJoint: (joint) => set((s) => ({ joint, tool: joint ? 'joints' : s.tool, zooms: s.rest === 'hidden' ? {} : s.zooms, lastEdit: null })),
    groupBoards: (ids, into) =>
      set((s) => {
        const { assemblies } = s.project;
        const target =
          into === 'new'
            ? { id: crypto.randomUUID(), name: nextLabel('Assembly', assemblies.map((a) => a.name)), members: [] }
            : assemblies.find((a) => a.id === into);
        return commit(s, { assemblies: regroup(assemblies, assemblyParts(s.project), ids, target) });
      }),
    renameAssembly: (id, name) =>
      set((s) => commit(s, { assemblies: s.project.assemblies.map((a) => (a.id === id ? { ...a, name } : a)) }, `assembly ${id}`)),
    ungroup: (id) => set((s) => commit(s, { assemblies: s.project.assemblies.filter((a) => a.id !== id) })),
    pick: (picked) =>
      set((s) => ({ picked, joint: null, zooms: s.rest === 'hidden' ? {} : s.zooms, lastEdit: null })),
    shiftPieces: (ids, offset) => set((s) => commit(s, shifted(s.project, ids, offset))),
    removePieces: (ids) =>
      set((s) => {
        const gone = (id: string) => ids.some((picked) => id === picked || belongsTo(picked)(id));
        return {
          ...commit(s, {
            shapes: s.project.shapes.filter((shape) => !ids.includes(shape.id)),
            parts: s.project.parts.filter((part) => !ids.includes(part.id)),
            joints: jointsWithout(s.project.joints, gone),
            insets: insetsWithout(s.project.insets, gone),
            assemblies: assembliesWithout(s.project.assemblies, gone),
          }),
          picked: [],
        };
      }),
    setInset: (inset) =>
      set((s) => {
        const id = typeof inset === 'string' ? inset : inset.part;
        const rest = s.project.insets.filter((i) => i.part !== id);
        return commit(s, {
          insets: typeof inset === 'string' ? rest : [...rest, inset],
          // The groove takes the place of whatever held the panel on.
          joints: rest.length < s.project.insets.length ? s.project.joints : jointsWithout(s.project.joints, (part) => part === id),
        });
      }),
    addBack: (boards) =>
      set((s) => {
        const added = addBack(s.project, boards, crypto.randomUUID());
        return added ? { ...commit(s, added.changes), picked: [added.picked], joint: null } : s;
      }),
    addPart: (stockId) =>
      set((s) => {
        const stock = s.project.stock.find((item) => item.id === stockId);
        return stock ? append(s, createPart(stock, nextPartLabel(s.project.parts))) : s;
      }),
    updatePart: (part, merge) =>
      set((s) => commit(s, { parts: s.project.parts.map((old) => (old.id === part.id ? keepCorner(s.project, old, part) : old)) }, merge)),
    placePart: (id, transform) => set((s) => commit(s, { parts: placed(s.project, id, transform) })),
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
          insets: insetsWithout(s.project.insets, (part) => part === id),
          assemblies: assembliesWithout(s.project.assemblies, (part) => part === id),
        }),
      ),
    addShape: (shape, copyOf) =>
      set((s) => ({
        ...commit(s, {
          shapes: [...s.project.shapes, shape],
          joints: copyOf ? [...s.project.joints, ...copiedJoints(s.project.joints, copyOf, shape.id)] : s.project.joints,
          insets: [
            ...s.project.insets,
            ...s.project.insets
              .filter((i) => copyOf && belongsTo(copyOf)(i.part))
              .map((i) => ({ ...i, part: `${shape.id}${i.part.slice(copyOf!.length)}` })),
          ],
        }),
        picked: [shape.id],
      })),
    updateShape: (shape, merge) =>
      set((s) => commit(s, { shapes: s.project.shapes.map((old) => (old.id === shape.id ? shape : old)) }, merge)),
    updatePieces: (shapes, parts) =>
      set((s) =>
        commit(s, {
          shapes: s.project.shapes.map((old) => shapes.find((n) => n.id === old.id) ?? old),
          parts: s.project.parts.map((old) => {
            const part = parts.find((n) => n.id === old.id);
            return part ? keepCorner(s.project, old, part) : old;
          }),
        }),
      ),
    unlockShape: (id) =>
      set((s) => {
        // As fitted to its neighbours, so that nothing moves when it is unlocked.
        const shape = fitTogether(s.project).shapes.find((item) => item.id === id);
        if (!shape) return s;
        const parts = generateParts(shape, s.project.stock, s.project.units, s.project.insets.some((i) => i.part === `${id}:back`)).parts;
        const unlocked = parts.map((part) => ({ ...part, id: crypto.randomUUID() }));
        const renamed = new Map(parts.map((part, i) => [part.id, unlocked[i].id]));
        const rename = (partId: string) => renamed.get(partId) ?? partId;
        return {
          ...commit(s, {
            shapes: s.project.shapes.filter((item) => item.id !== id),
            parts: [...s.project.parts, ...unlocked],
            joints: s.project.joints.map((j) => ({ ...j, a: rename(j.a), b: rename(j.b) })),
            insets: s.project.insets.map((i) => ({ ...i, part: rename(i.part) })),
            assemblies: s.project.assemblies.map((a) => ({
              ...a,
              members: a.members.flatMap((m) => (m === id ? unlocked.map((part) => part.id) : [rename(m)])),
            })),
          }),
          picked: s.picked.flatMap((p) => (p === id ? unlocked.map((part) => part.id) : [rename(p)])),
          joint: null,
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
        picked: [],
        joint: null,
        spread: 0,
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
      useStore.setState(saved);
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
