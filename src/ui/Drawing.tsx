import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { OrthographicCamera } from 'three';
import { cylinderAxis, isUnfinished, resolveBuild } from '../core/design/generate';
import { pickFor, toggle, type Selection } from '../core/design/selection';
import { withSize } from '../core/design/size';
import { jointOn } from '../core/joinery/build';
import type { Connection } from '../core/joinery/connections';
import { createShape, findStock, partSection, type Guide, type Point, type Shape, type Vec3 } from '../core/model/project';
import { EPSILON, formatLength, inches, type UnitSystem } from '../core/units/units';
import { pickAt } from '../geometry/pick';
import { hull, PLANES, project as flatten, projection, unproject, type Orbit, type Projection } from '../geometry/projection';
import { toWorld, unionBoxes, type Box } from '../geometry/transform';
import { usePieces, type Shown } from './pieces';
import { Lights, MM_PER_UNIT, Solid, toScene, woodColor } from './Solid';
import { nextShapeName, useStore, type Rest, type Tool } from './store';
import { ViewButtons } from './view';
import { AXIS_COLORS, LOWEST, ViewCube, type LookFrom } from './ViewCube';

export type Axis = 0 | 1 | 2;

const TOOLS: Record<Tool, { label: string; title: string }> = {
  select: { label: 'Select', title: 'Click or drag round pieces to select them (V)' },
  box: { label: 'Draw box', title: 'Drag out a board, panel or box (B)' },
  cylinder: { label: 'Draw cylinder', title: 'Drag out a rod, leg or round top (C)' },
  joints: { label: 'Joints', title: 'Click where two boards meet to join them (J)' },
};

const RESTS: Record<Rest, { label: string; title: string }> = {
  full: { label: 'Everything', title: 'Draw everything in full color' },
  faded: { label: 'Others faded', title: 'Fade everything that is not selected' },
  hidden: { label: 'One at a time', title: 'Show only the board, piece or assembly that is selected' },
};

/** Screen pixels. */
const RULER = 20;
const SNAP = 8;
/** Millimetres per pixel. */
const [CLOSEST, FARTHEST] = [0.05, 40];

const grid = (units: UnitSystem) => (units === 'metric' ? 5 : inches(0.25));
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

interface Box2 {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Drag {
  mode: 'draw' | 'move' | 'axis' | 'face' | 'resize' | 'guide' | 'pan' | 'orbit' | 'marquee';
  /** In drawing coordinates, y down; screen pixels when panning or turning. */
  start: Point;
  now: Point;
  /** Model units per screen pixel, fixed for the length of the drag. */
  scale: number;
  view: Box2;
  /** The piece that was pressed, for a click that turns out not to be a drag. */
  id?: string;
  original?: Shape;
  /** For resizing: whether the far side of each screen axis is being dragged. */
  far?: [boolean, boolean];
  /** For arrows and face handles. */
  axis?: Axis;
  side?: 'min' | 'max';
  guide?: Guide;
  orbit?: Orbit;
  /** What a press does that turns out not to be a drag. */
  click?: () => void;
  adding?: boolean;
  moved: boolean;
}

/** Something that can be picked on the drawing. */
interface Thing {
  id: string;
  name: string;
  box: Box;
  shape?: Shape;
}

const shapeBox = (s: Shape): Box => ({
  min: s.position,
  max: s.position.map((value, i) => value + s.size[i]) as Vec3,
});

const marks = (box: Box, axis: Axis) => [box.min[axis], (box.min[axis] + box.max[axis]) / 2, box.max[axis]];
const middle = (box: Box) => box.min.map((v, i) => (v + box.max[i]) / 2) as Vec3;

const shifted = (box: Box, offset: Vec3): Box => ({
  min: box.min.map((v, i) => v + offset[i]) as Vec3,
  max: box.max.map((v, i) => v + offset[i]) as Vec3,
});

const boxCorners = ({ min, max }: Box): Vec3[] =>
  [min[0], max[0]].flatMap((x) => [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z): Vec3 => [x, y, z])));

const pathOf = (points: Point[]) => `M${points.map((p) => p.join(' ')).join('L')}Z`;

/** How far to nudge any of `values` onto the nearest target, or else onto the grid. */
function nudge(values: number[], targets: number[], step: number, tolerance: number): number {
  const hits = values.flatMap((value) => targets.map((t) => t - value)).filter((d) => Math.abs(d) <= tolerance);
  if (hits.length) return hits.reduce((best, d) => (Math.abs(d) < Math.abs(best) ? d : best));
  return Math.round(values[0] / step) * step - values[0];
}

function fitView(points: Point[], least: number): Box2 {
  let [minX, maxX, minY, maxY] = [-inches(6), inches(72), -inches(48), inches(6)];
  if (points.length) {
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
    [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // Leave room to draw beside what is already there.
    const span = Math.max(maxX - minX, maxY - minY, least);
    const [midX, midY] = [(minX + maxX) / 2, (minY + maxY) / 2];
    [minX, maxX, minY, maxY] = [midX - span * 0.75, midX + span * 0.75, midY - span * 0.6, midY + span * 0.6];
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Tick spacing that keeps ruler labels apart. */
function tickStep(scale: number, units: UnitSystem): number {
  const steps =
    units === 'metric'
      ? [5, 10, 25, 50, 100, 250, 500, 1000, 2500]
      : [0.25, 0.5, 1, 3, 6, 12, 24, 48, 96, 192].map(inches);
  return steps.find((step) => step / scale >= 56) ?? steps[steps.length - 1];
}

const ticks = (from: number, to: number, step: number) =>
  Array.from({ length: Math.max(0, Math.floor(to / step) - Math.ceil(from / step) + 1) }, (_, i) => (Math.ceil(from / step) + i) * step);

/** Points the 3D camera exactly where the drawing on top of it looks. */
function SameCamera({ look, x, y, scale }: { look: Projection; x: number; y: number; scale: number }) {
  const camera = useThree((s) => s.camera) as OrthographicCamera;
  useLayoutEffect(() => {
    const at = toScene(look.right.map((v, i) => v * x - look.up[i] * y) as Vec3);
    const eye = toScene(look.toward);
    camera.up.set(...toScene(look.up)).normalize();
    // Far enough back that nothing is behind the camera.
    camera.position.set(at[0] + eye[0] * 5000, at[1] + eye[1] * 5000, at[2] + eye[2] * 5000);
    camera.lookAt(...at);
    camera.near = 1;
    camera.far = 10000;
    camera.zoom = MM_PER_UNIT / scale;
    camera.updateProjectionMatrix();
  });
  return null;
}

const NOWHERE: Vec3 = [0, 0, 0];

interface Props {
  selection: Selection;
  /** The joints to show dots for, each a glued-up panel's worth of connections. */
  joints: Connection[][];
  /** The one being edited. */
  joint?: Connection[];
  /** Moves the cursor to a size field, to type it. */
  focusSize: (axis: Axis) => void;
}

/**
 * The model seen without perspective, with everything for placing it exactly
 * drawn on top. Rulers and guides need a square-on view; the rest works in any.
 */
export function Drawing({ selection, joints, joint, focusSize }: Props) {
  const project = useStore((s) => s.project);
  const { picked, pieces: moving } = selection;
  const tool = useStore((s) => s.tool);
  const rest = useStore((s) => s.rest);
  const spread = useStore((s) => s.spread);
  const view = useStore((s) => s.view);
  const orbit = useStore((s) => s.orbit);
  const zoom = useStore((s) => s.zooms[view]);
  const { addShape, updateShape, shiftPieces, pick, setZoom, setGuides, setView, setTool, setRest, setSpread, setJoint } = useStore.getState();
  const { h, v, depth } = PLANES[view];
  const flat = view !== '3d';
  const look = projection(view, orbit);
  const pieces = usePieces();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [offset, setOffset] = useState<Vec3 | null>(null);
  const [marquee, setMarquee] = useState<Box2 | null>(null);
  const [guideDraft, setGuideDraft] = useState<Guide | null>(null);
  const [frozen, setFrozen] = useState<Box2 | null>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [showGuides, setShowGuides] = useState(true);
  const [hand, setHand] = useState(false);
  const space = useRef(false);

  const things: Thing[] = [
    ...project.shapes.map((shape): Thing => ({ id: shape.id, name: shape.name, box: shapeBox(shape), shape })),
    ...pieces.filter((p) => !p.shapeId).map((p): Thing => ({ id: p.part.id, name: p.part.label, box: p.box })),
  ];
  const see = (point: Vec3) => flatten(look, point);

  /** Boards in full color: those of the joint being edited, or else what is selected. */
  const lit = joint ? new Set(joint.flatMap((c) => [c.a.part.id, c.b.part.id])) : selection.boards;
  const drawing = tool === 'box' || tool === 'cylinder';
  const isolated = rest === 'hidden' && lit.size > 0 && !drawing;
  const visible = isolated ? pieces.filter((p) => lit.has(p.part.id)) : pieces;
  /** Boards drawn away from where they belong, to show how they are joined. */
  const apart = new Map<string, Vec3>();
  if (tool === 'joints' && joint && isolated) {
    const { b, n, dir } = joint[0];
    const gap: Vec3 = [0, 0, 0];
    gap[n] = -dir * (b.box.max[n] - b.box.min[n] + inches(2));
    for (const c of joint) apart.set(c.a.part.id, gap);
  } else if (spread && visible.length) {
    // Glued-up panels come apart from the rest as one board, not strip by strip.
    const boardOf = (p: Shown) => p.part.panel ?? p.part.id;
    const centre = middle(unionBoxes(visible.map((p) => p.box)));
    const boards = new Map<string, Box[]>();
    for (const p of visible) boards.set(boardOf(p), [...(boards.get(boardOf(p)) ?? []), p.box]);
    for (const p of visible) apart.set(p.part.id, middle(unionBoxes(boards.get(boardOf(p))!)).map((c, i) => (c - centre[i]) * spread) as Vec3);
  }
  /** Boards are only looked at, joined and selected here; dragging moves nothing. */
  const fixed = tool === 'joints' || spread > 0;
  const boardBox = (p: Shown) => shifted(p.box, apart.get(p.part.id) ?? NOWHERE);
  const seen = isolated || apart.size ? visible.map(boardBox) : things.map((t) => t.box);
  const fit = fitView(seen.flatMap((box) => boxCorners(box).map(see)), isolated ? inches(6) : inches(36));
  const fitScale = Math.max(fit.width / size.width, fit.height / size.height);
  const at = zoom ?? { x: fit.x + fit.width / 2, y: fit.y + fit.height / 2, scale: fitScale };
  const viewBox: Box2 = frozen ?? {
    x: at.x - (size.width * at.scale) / 2,
    y: at.y - (size.height * at.scale) / 2,
    width: size.width * at.scale,
    height: size.height * at.scale,
  };
  const scale = viewBox.width / size.width;
  const show = (mm: number) => `${mm < -EPSILON ? '-' : ''}${formatLength(Math.abs(mm), project.units)}`;

  /** Zooms by a factor, keeping the given drawing point still on screen. */
  const zoomBy = (factor: number, around?: { x: number; y: number }) => {
    const scaled = clamp(at.scale * factor, CLOSEST, FARTHEST);
    const p = around ?? at;
    const k = scaled / at.scale;
    setZoom(view, { x: p.x + (at.x - p.x) * k, y: p.y + (at.y - p.y) * k, scale: scaled });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest('input, select, textarea')) return;
    if (event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    const wanted = { v: 'select', b: 'box', c: 'cylinder', j: 'joints' }[key] as Tool | undefined;
    if (key === ' ') {
      event.preventDefault();
      space.current = true;
      setHand(true);
    } else if (key === '+' || key === '=') zoomBy(1 / 1.25);
    else if (key === '-') zoomBy(1.25);
    else if (key === '0') setZoom(view, null);
    else if (rest === 'hidden' && !joint && !drawing && (key === 'arrowleft' || key === 'arrowright')) {
      event.preventDefault();
      step(key === 'arrowright' ? 1 : -1);
    }
    else if (key === 'escape') {
      // One step back at a time: out of the joint, the tool, the board and then the selection.
      if (joint) setJoint(null);
      else if (tool !== 'select') setTool('select');
      else pick(moving.some((id) => !picked.includes(id)) ? moving : []);
    } else if (wanted) setTool(wanted);
  };
  /** Goes to the board before or after the selected one. A whole piece leads to its own boards. */
  const step = (by: 1 | -1) => {
    if (!pieces.length) return;
    const shown = pieces.map((p, i) => (selection.boards.has(p.part.id) ? i : -1)).filter((i) => i >= 0);
    const whole = shown.length > 1;
    const from = !shown.length ? (by > 0 ? -1 : 0) : by > 0 ? shown[0] - (whole ? 1 : 0) : shown[shown.length - 1] + (whole ? 1 : 0);
    pick([pickFor(pieces, pieces[(from + by + pieces.length) % pieces.length].part.id)]);
  };
  const showRest = (name: Rest) => {
    setRest(name);
    if (name === 'hidden' && !lit.size) step(1);
  };

  const latest = useRef({ zoomBy, onKeyDown });
  latest.current = { zoomBy, onKeyDown };

  useEffect(() => {
    const element = svg.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(element);

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (drag.current) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(element.getScreenCTM()!.inverse());
      latest.current.zoomBy(Math.exp(clamp(event.deltaY, -200, 200) * 0.0015), p);
    };
    const keyDown = (event: KeyboardEvent) => latest.current.onKeyDown(event);
    const release = () => {
      space.current = false;
      setHand(false);
    };
    const keyUp = (event: KeyboardEvent) => event.key === ' ' && release();

    element.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', release);
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', release);
    };
  }, []);

  const guides = flat ? project.guides.filter((g) => g.id !== guideDraft?.id && (g.axis === h || g.axis === v)) : [];
  if (guideDraft) guides.push(guideDraft);

  const point = (event: { clientX: number; clientY: number }): Point => {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };

  /** The edges and centres that a dragged thing can line up with. */
  const targets = (axis: Axis, moving: string[], withGuides = true) => [
    ...(axis === 2 ? [0] : []),
    ...things.filter((t) => !moving.includes(t.id)).flatMap((t) => marks(t.box, axis)),
    ...(flat && showGuides && withGuides ? project.guides.filter((g) => g.axis === axis).map((g) => g.value) : []),
  ];
  const snapped = (values: number[], axis: Axis, atScale: number, moving: string[] = [], withGuides = true) =>
    nudge(values, targets(axis, moving, withGuides), grid(project.units), SNAP * atScale);
  const snap = (value: number, axis: Axis, atScale: number, moving: string[] = []) =>
    value + snapped([value], axis, atScale, moving);
  const snapPoint = ([a, b]: Point, atScale: number): Point => [snap(a, h, atScale), snap(b, v, atScale)];
  /** Dragging straight across must not also shift a typed size up or down onto the grid. */
  const still = (delta: number, d: Drag) => Math.abs(delta) <= 4 * d.scale;

  const begin = (event: PointerEvent, mode: Drag['mode'], extra: Partial<Drag> = {}) => {
    const turning = mode === 'orbit' || event.button === 2 || (event.button === 1 && !event.shiftKey) || (event.button === 0 && event.altKey);
    const panning = (event.button === 1 && event.shiftKey) || (event.button === 0 && space.current);
    if (event.button > 2) return;
    event.stopPropagation();
    event.preventDefault();
    // Preventing the default also stops fields from losing focus and committing.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    svg.current!.setPointerCapture(event.pointerId);
    const onScreen = turning || panning;
    const start: Point = onScreen ? [event.clientX, event.clientY] : point(event);
    const adding = event.shiftKey || event.ctrlKey || event.metaKey;
    // With a drawing tool, pressing on a piece draws over it.
    const actual = turning ? 'orbit' : panning ? 'pan' : drawing && mode !== 'guide' ? 'draw' : mode;
    drag.current = {
      ...extra,
      mode: actual,
      start,
      now: start,
      scale,
      view: viewBox,
      adding,
      moved: false,
      orbit: flat ? PLANES[view].orbit : orbit,
    };
    setFrozen(onScreen ? null : viewBox);
    if (actual === 'move' && !adding && !moving.includes(extra.id!)) pick([extra.id!]);
  };

  /** Turns about the middle of the model, which stays where it is on screen. */
  const turnTo = (turned: Orbit) => {
    const centre = things.length ? middle(unionBoxes(things.map((t) => t.box))) : NOWHERE;
    const [from, to] = [see(centre), flatten(projection('3d', turned), centre)];
    setZoom('3d', { x: at.x + to[0] - from[0], y: at.y + to[1] - from[1], scale: at.scale });
    setView('3d', turned);
  };
  const lookFrom = (to: LookFrom) => (typeof to === 'string' ? setView(to) : turnTo(to));

  /** The id to select for the board seen at a place on the drawing. */
  const boardAt = (at: Point, shapeId?: string): string | undefined => {
    const items = visible.filter((p) => !shapeId || p.shapeId === shapeId);
    const id = pickAt(look, at, items.map((p) => ({ id: p.part.id, triangles: p.triangles, offset: apart.get(p.part.id) })));
    return id && pickFor(pieces, id);
  };

  const shapeAt = (d: Drag): Shape | null => {
    if (d.mode === 'draw') {
      const [a, b] = snapPoint(unproject(look, d.start, h, v), d.scale);
      let [c, e] = snapPoint(unproject(look, d.now, h, v), d.scale);
      const round = tool === 'cylinder';
      if (round && !(flat && v === 2)) {
        // Seen from its end, a cylinder is a circle.
        const across = Math.max(Math.abs(c - a), Math.abs(e - b));
        [c, e] = [a + (c < a ? -across : across), b + (e < b ? -across : across)];
      }
      if (Math.abs(c - a) <= EPSILON || Math.abs(e - b) <= EPSILON) return null;
      const position: Vec3 = [0, 0, 0];
      // How far it goes into the drawing is not known until it is typed.
      const dims: Vec3 = [0, 0, 0];
      [position[h], position[v]] = [Math.min(a, c), Math.min(b, e)];
      [dims[h], dims[v]] = [Math.abs(c - a), Math.abs(e - b)];
      const shape = createShape(position, dims, nextShapeName(project.shapes));
      if (!round) return shape;
      if (flat && v === 2) shape.size[depth] = dims[h];
      return { ...shape, build: 'cylinder', grain: 2 };
    }

    const original = d.original!;
    const own = [original.id];
    const position = [...original.position] as Vec3;
    let result = original;
    const least = grid(project.units);
    const stretch = (axis: Axis, delta: number, far: boolean) => {
      if (still(delta, d)) return;
      const low = original.position[axis];
      const high = low + original.size[axis];
      const length = far
        ? Math.max(least, snap(high + delta, axis, d.scale, own) - low)
        : high - Math.min(snap(low + delta, axis, d.scale, own), high - least);
      result = withSize(result, axis, length);
      if (!far) position[axis] = high - length;
    };
    if (d.mode === 'face') stretch(d.axis!, alongAxis(d), d.side === 'max');
    else {
      stretch(h, d.now[0] - d.start[0], d.far![0]);
      stretch(v, d.start[1] - d.now[1], d.far![1]);
    }
    return { ...result, position };
  };

  /** How far a drag goes along one axis of the model. */
  const alongAxis = (d: Drag): number => {
    const [x, y] = [look.right[d.axis!], -look.up[d.axis!]];
    return ((d.now[0] - d.start[0]) * x + (d.now[1] - d.start[1]) * y) / (x * x + y * y);
  };

  const pickedThings = things.filter((t) => moving.includes(t.id));
  const pickedBox = pickedThings.length ? unionBoxes(pickedThings.map((t) => t.box)) : null;

  const offsetOf = (d: Drag): Vec3 => {
    const result: Vec3 = [0, 0, 0];
    if (!pickedBox) return result;
    const deltas: [Axis, number][] =
      d.mode === 'axis'
        ? [[d.axis!, alongAxis(d)]]
        : (() => {
            const [a, b] = [unproject(look, d.start, h, v), unproject(look, d.now, h, v)];
            return [[h, b[0] - a[0]], [v, b[1] - a[1]]] as [Axis, number][];
          })();
    for (const [axis, delta] of deltas) {
      if (still(delta, d)) continue;
      result[axis] = delta + snapped(marks(pickedBox, axis).map((value) => value + delta), axis, d.scale, moving);
    }
    return result;
  };

  const guideAt = (d: Drag): Guide => {
    const guide = d.guide!;
    const value = guide.axis === h ? d.now[0] : -d.now[1];
    return { ...guide, value: value + snapped([value], guide.axis, d.scale, [], false) };
  };

  /** Dropping a guide back on its ruler, or off the drawing, removes it. */
  const discards = (guide: Guide, event: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const [x, y] = [event.clientX - r.left, event.clientY - r.top];
    return x < 0 || y < 0 || x > r.width || y > r.height || (guide.axis === h ? x < RULER : y < RULER);
  };

  const marqueeOf = (d: Drag): Box2 => ({
    x: Math.min(d.start[0], d.now[0]),
    y: Math.min(d.start[1], d.now[1]),
    width: Math.abs(d.now[0] - d.start[0]),
    height: Math.abs(d.now[1] - d.start[1]),
  });

  /** What a thing covers on the drawing. */
  const outline = (t: Thing): Point[] => {
    if (t.shape && resolveBuild(t.shape) === 'cylinder') {
      const axis = cylinderAxis(t.shape);
      const [a, b] = ([0, 1, 2] as Axis[]).filter((i) => i !== axis);
      const centre = middle(t.box);
      const rings = (['min', 'max'] as const).flatMap((end) =>
        Array.from({ length: 32 }, (_, i): Vec3 => {
          const p = [...centre] as Vec3;
          p[axis] = t.box[end][axis];
          p[a] += (Math.cos((i / 32) * Math.PI * 2) * t.shape!.size[a]) / 2;
          p[b] += (Math.sin((i / 32) * Math.PI * 2) * t.shape!.size[b]) / 2;
          return p;
        }),
      );
      return hull(rings.map(see));
    }
    return hull(boxCorners(t.box).map(see));
  };

  const onMove = (event: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'pan') {
      const [dx, dy] = [event.clientX - d.start[0], event.clientY - d.start[1]];
      setZoom(view, {
        x: d.view.x + d.view.width / 2 - dx * d.scale,
        y: d.view.y + d.view.height / 2 - dy * d.scale,
        scale: d.scale,
      });
      return;
    }
    if (d.mode === 'orbit') {
      const [dx, dy] = [event.clientX - d.start[0], event.clientY - d.start[1]];
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      turnTo([d.orbit![0] - dx * 0.4, clamp(d.orbit![1] + dy * 0.4, LOWEST, 90)]);
      return;
    }
    d.now = point(event);
    d.moved ||= Math.hypot(d.now[0] - d.start[0], d.now[1] - d.start[1]) > 4 * d.scale;
    if (!d.moved) return;
    if (d.mode === 'guide') setGuideDraft(guideAt(d));
    else if (d.mode === 'marquee') setMarquee(marqueeOf(d));
    else if (d.mode === 'move' || d.mode === 'axis') setOffset(offsetOf(d));
    else setDraft(shapeAt(d));
  };

  const onUp = (event: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDraft(null);
    setOffset(null);
    setMarquee(null);
    setGuideDraft(null);
    setFrozen(null);
    if (event.type === 'pointerup' && !d.moved) d.click?.();
    if (event.type === 'pointercancel' || d.mode === 'pan' || d.mode === 'orbit') return;
    if (!d.moved) {
      let target: string | undefined;
      if (d.mode === 'marquee') target = fixed ? boardAt(d.start) : undefined;
      else if (d.mode === 'move') {
        // Once one board of a piece is selected, a click selects another.
        const inside = moving.includes(d.id!) && !picked.includes(d.id!);
        target = (inside && boardAt(d.start, d.id)) || d.id;
      } else return;
      if (!d.adding) pick(target ? [target] : []);
      else if (target) pick(toggle(pieces, picked, [target]));
      return;
    }
    d.now = point(event);
    if (d.mode === 'guide') {
      const guide = guideAt(d);
      const others = project.guides.filter((g) => g.id !== guide.id);
      if (!discards(guide, event)) setGuides([...others, guide]);
      else if (others.length < project.guides.length) setGuides(others);
    } else if (d.mode === 'marquee') {
      const r = marqueeOf(d);
      const covered = apart.size
        ? visible.map((p) => ({ id: pickFor(pieces, p.part.id), points: hull(boxCorners(boardBox(p)).map(see)) }))
        : things.map((t) => ({ id: t.id, points: outline(t) }));
      const found = covered
        .filter(({ points }) => {
          const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
          return Math.max(...xs) >= r.x && Math.min(...xs) <= r.x + r.width && Math.max(...ys) >= r.y && Math.min(...ys) <= r.y + r.height;
        })
        .map((t) => t.id);
      pick(d.adding ? toggle(pieces, picked, found.filter((id) => !picked.includes(id))) : found);
    } else if (d.mode === 'move' || d.mode === 'axis') {
      const by = offsetOf(d);
      if (Math.hypot(...by) > 0.01) shiftPieces(moving, by);
    } else {
      const shape = shapeAt(d);
      if (!shape) return;
      if (d.mode !== 'draw') updateShape(shape);
      else {
        addShape(shape);
        setTool('select');
        // Ask for whatever could not be drawn from this side.
        const missing = ([0, 1, 2] as Axis[]).find((axis) => shape.size[axis] <= EPSILON);
        if (missing !== undefined) setTimeout(() => focusSize(missing));
      }
    }
  };

  /** Double-clicking a piece goes into it, to the board under the pointer. */
  const onDoubleClick = (event: MouseEvent) => {
    if (tool !== 'select' || event.button) return;
    const id = boardAt(point(event));
    if (id && !picked.includes(id)) pick(event.shiftKey || event.ctrlKey || event.metaKey ? toggle(pieces, picked, [id]) : [id]);
  };

  const moved = (t: Thing): Thing => {
    if (draft?.id === t.id) return { ...t, shape: draft, box: shapeBox(draft) };
    if (!offset || !moving.includes(t.id)) return t;
    const box = shifted(t.box, offset);
    return { ...t, box, ...(t.shape && { shape: { ...t.shape, position: box.min } }) };
  };
  const shown = (isolated ? things.filter((t) => picked.includes(t.id)) : things).map(moved);
  if (draft && !things.some((t) => t.id === draft.id)) shown.push({ id: draft.id, name: draft.name, box: shapeBox(draft), shape: draft });
  const active = draft ? shapeBox(draft) : offset && pickedBox ? shifted(pickedBox, offset) : null;
  const last = draft?.id ?? picked[picked.length - 1];
  const board = pieces.find((p) => p.part.id === last);
  const main: Thing | undefined =
    shown.find((t) => t.id === last) ?? (board && { id: board.part.id, name: board.part.label, box: shifted(board.box, offset ?? NOWHERE) });
  // Nearer things go on top; square on, larger outlines go underneath so small ones stay clickable.
  const order = (t: Thing) => {
    const near = middle(t.box).reduce((sum, value, i) => sum + value * look.toward[i], 0);
    return flat ? -((t.box.max[h] - t.box.min[h]) * (t.box.max[v] - t.box.min[v])) : near;
  };
  const ordered = [...shown].sort((a, b) => order(a) - order(b));
  const text = 13 * scale;

  /** Lines showing what the thing being dragged is lined up with. */
  const alignments = () => {
    if (!active || !flat) return null;
    const own = draft ? [draft.id] : moving;
    const others = things.filter((t) => !own.includes(t.id)).map((t) => t.box);
    return ([h, v] as Axis[]).flatMap((axis) => {
      const across = axis === h ? v : h;
      const lines = new Map<number, [number, number]>();
      for (const other of others) {
        for (const value of marks(other, axis)) {
          if (!marks(active, axis).some((mine) => Math.abs(mine - value) < 0.01)) continue;
          const [low, high] = lines.get(value) ?? [active.min[across], active.max[across]];
          lines.set(value, [Math.min(low, other.min[across]), Math.max(high, other.max[across])]);
        }
      }
      return [...lines].map(([value, [low, high]]) =>
        axis === h ? (
          <line key={`h${value}`} className="smart" x1={value} x2={value} y1={-low} y2={-high} />
        ) : (
          <line key={`v${value}`} className="smart" y1={-value} y2={-value} x1={low} x2={high} />
        ),
      );
    });
  };

  const rulers = () => {
    const step = tickStep(scale, project.units);
    const bar = RULER * scale;
    const small = 10 * scale;
    const acrossFrom = viewBox.x + bar;
    const downFrom = viewBox.y + bar;
    const across = ticks(acrossFrom, viewBox.x + viewBox.width, step / 4);
    const up = ticks(-(viewBox.y + viewBox.height), -downFrom, step / 4);
    const major = (value: number) => Math.abs(value / step - Math.round(value / step)) < 1e-6;
    const startGuide = (axis: Axis) => (event: PointerEvent) =>
      begin(event, 'guide', { guide: { id: crypto.randomUUID(), axis, value: 0 } });
    return (
      <g className="ruler">
        <g data-ruler="top" onPointerDown={startGuide(v)}>
          <rect x={viewBox.x} y={viewBox.y} width={viewBox.width} height={bar} />
          <path d={across.map((x) => `M${x} ${downFrom}v${-(major(x) ? bar : bar / 4)}`).join('')} />
          {across.filter(major).map((x) => (
            <text key={x} x={x + 3 * scale} y={viewBox.y + small} fontSize={small}>
              {show(x)}
            </text>
          ))}
        </g>
        <g data-ruler="left" onPointerDown={startGuide(h)}>
          <rect x={viewBox.x} y={viewBox.y} width={bar} height={viewBox.height} />
          <path d={up.map((z) => `M${acrossFrom} ${-z}h${-(major(z) ? bar : bar / 4)}`).join('')} />
          {up.filter(major).map((z) => (
            <text key={z} transform={`translate(${viewBox.x + small} ${-z - 3 * scale}) rotate(-90)`} fontSize={small}>
              {show(z)}
            </text>
          ))}
        </g>
        <rect x={viewBox.x} y={viewBox.y} width={bar} height={bar} />
      </g>
    );
  };

  const dimensions = ({ min, max }: Box) => {
    const r = { x: min[h], y: -max[v], width: max[h] - min[h], height: max[v] - min[v] };
    const gap = 18 * scale;
    const tick = 4 * scale;
    const bottom = r.y + r.height + gap;
    const left = r.x - gap;
    return (
      <g className="dimension">
        <path d={`M${r.x} ${bottom}h${r.width}M${r.x} ${bottom - tick}v${2 * tick}M${r.x + r.width} ${bottom - tick}v${2 * tick}`} />
        <path d={`M${left} ${r.y}v${r.height}M${left - tick} ${r.y}h${2 * tick}M${left - tick} ${r.y + r.height}h${2 * tick}`} />
        <text x={r.x + r.width / 2} y={bottom + text * 1.1} fontSize={text} textAnchor="middle" onPointerDown={(e) => e.stopPropagation()} onClick={() => focusSize(h)}>
          {show(r.width)}
        </text>
        <text
          transform={`translate(${left - text * 0.4} ${r.y + r.height / 2}) rotate(-90)`}
          fontSize={text}
          textAnchor="middle"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => focusSize(v)}
        >
          {show(r.height)}
        </text>
      </g>
    );
  };

  const handle = ([x, y]: Point, key: string, data: Record<string, string>, start: (e: PointerEvent) => void) => (
    <rect key={key} className="handle" {...data} x={x - 5 * scale} y={y - 5 * scale} width={10 * scale} height={10 * scale} onPointerDown={start} />
  );

  /** Square-on handles: the corners of the box round a piece. */
  const cornerHandles = (shape: Shape) =>
    [false, true].flatMap((farH) =>
      [false, true].map((farV) =>
        handle(
          [shape.position[h] + (farH ? shape.size[h] : 0), -(shape.position[v] + (farV ? shape.size[v] : 0))],
          `${farH}${farV}`,
          { 'data-corner': `${farH ? 'right' : 'left'} ${farV ? 'top' : 'bottom'}` },
          (e) => begin(e, 'resize', { original: shape, far: [farH, farV] }),
        ),
      ),
    );

  /** In 3D: an arrow along each axis to move by, and a handle on each near face to resize by. */
  const axisHandles = (box: Box, shape?: Shape) =>
    ([0, 1, 2] as Axis[]).map((axis) => {
      const side = look.toward[axis] >= 0 ? 'max' : 'min';
      const centre = middle(box);
      centre[axis] = box[side][axis];
      const [x, y] = see(centre);
      const sign = side === 'max' ? 1 : -1;
      const [dx, dy] = [look.right[axis] * sign, -look.up[axis] * sign];
      const length = Math.hypot(dx, dy);
      if (length < 0.1) return null;
      const [ux, uy] = [dx / length, dy / length];
      const place = (along: number, across = 0) => `${x + (ux * along - uy * across) * scale} ${y + (uy * along + ux * across) * scale}`;
      return (
        <g key={axis} className="axis" stroke={AXIS_COLORS[axis]} fill={AXIS_COLORS[axis]}>
          <path className="line" d={`M${place(10)}L${place(44)}`} />
          <path d={`M${place(58)}L${place(42, 6)}L${place(42, -6)}Z`} />
          <path className="grab" data-arrow={'xyz'[axis]} d={`M${place(10)}L${place(58)}`} onPointerDown={(e) => begin(e, 'axis', { axis })} />
          {shape && handle([x, y], 'face', { 'data-face': 'xyz'[axis] }, (e) => begin(e, 'face', { original: shape, axis, side }))}
        </g>
      );
    });

  /** Which end is which, as named on the cut list, when just one board is selected. */
  const ends = () => {
    const only = !joint && lit.size === 1 && !draft ? pieces.find((p) => lit.has(p.part.id)) : undefined;
    if (!only) return null;
    const { part, transform } = only;
    const { width, thickness } = partSection(part, findStock(project, part));
    const by = apart.get(part.id) ?? offset ?? NOWHERE;
    const spot = (x: number, y: number) => see(toWorld([x, y, thickness / 2], part, width, thickness, transform).map((c, i) => c + by[i]) as Vec3);
    const [a, b] = [spot(0, width / 2), spot(part.length, width / 2)];
    // Seen from its end, a board would have both in one place.
    const tags: [string, Point][] = Math.hypot(a[0] - b[0], a[1] - b[1]) > 30 * scale ? [['A', a], ['B', b]] : [];
    if (isolated) tags.push(['near edge', spot(part.length / 2, 0)]);
    return tags.map(([label, [x, y]]) => (
      <text key={label} className="tag" x={x} y={y} fontSize={text} textAnchor="middle" dominantBaseline="middle">
        {label}
      </text>
    ));
  };

  const dots = () =>
    joints.map((members) => {
      const c = members[0];
      const by = apart.get(c.b.part.id) ?? NOWHERE;
      const [x, y] = see(middle(unionBoxes(members.map((m) => m.contact))).map((value, i) => value + by[i]) as Vec3);
      const current = c.id === joint?.[0].id;
      return (
        <circle
          key={c.id}
          className={`dot${current ? ' current' : members.some((m) => jointOn(project, m)) ? ' joined' : ''}`}
          data-joint={`${c.a.part.label} → ${c.b.part.label}`}
          cx={x}
          cy={y}
          r={8 * scale}
          onPointerDown={(e) => {
            if (e.button || e.altKey || space.current) return;
            e.stopPropagation();
            setJoint(c.id);
          }}
        >
          <title>{`${c.a.part.label} → ${c.b.part.label}`}</title>
        </circle>
      );
    });

  /** What is shown while looking at one thing at a time. */
  const alone = !lit.size
    ? 'Everything'
    : lit.size === 1
      ? `${visible[0].part.label} (${pieces.indexOf(visible[0]) + 1} of ${pieces.length})`
      : `${(picked.length === 1 && main?.name) || 'Selected'}: ${lit.size} boards`;

  const colorOf = (piece: Shown) => {
    if (joint?.some((c) => c.a.part.id === piece.part.id)) return '#e8a33d';
    if (joint?.some((c) => c.b.part.id === piece.part.id)) return '#7fa7c9';
    return woodColor(findStock(project, piece.part).kind);
  };

  const wood = (piece: Shown) => {
    const id = piece.shapeId ?? piece.part.id;
    if (draft?.id === id) return null;
    // Always a position: leaving it out after a drag would keep the last one.
    const by: Vec3 = toScene(offset && moving.includes(id) ? offset : (apart.get(piece.part.id) ?? NOWHERE));
    const chosen = lit.has(piece.part.id);
    // A whole piece already has a line round it.
    const lined = chosen && !joint && (fixed || !picked.includes(id));
    return (
      <group key={piece.part.id} position={by}>
        <Solid triangles={piece.triangles} color={colorOf(piece)} outline={lined ? '#b00020' : undefined} faded={rest === 'faded' && lit.size > 0 && !chosen && !drawing} />
      </group>
    );
  };

  return (
    <>
      <div className="bar">
        <div className="segmented" role="group" aria-label="Tool">
          {(Object.keys(TOOLS) as Tool[]).map((name) => (
            <button key={name} aria-pressed={name === tool} title={TOOLS[name].title} onClick={() => setTool(name)}>
              {TOOLS[name].label}
            </button>
          ))}
        </div>
        <span>Show</span>
        <div className="segmented" role="group" aria-label="Show">
          {(Object.keys(RESTS) as Rest[]).map((name) => (
            <button key={name} aria-pressed={name === rest} title={RESTS[name].title} onClick={() => showRest(name)}>
              {RESTS[name].label}
            </button>
          ))}
        </div>
      </div>
      <div className="bar">
        <ViewButtons view={view} onChange={(name) => setView(name)} />
        <button aria-pressed={spread > 0} title="Pull the boards apart to see how they go together" onClick={() => setSpread(spread ? 0 : 0.5)}>
          Exploded view
        </button>
        {spread > 0 && (
          <input type="range" aria-label="How far apart" min={0.1} max={1.5} step={0.1} value={spread} onChange={(e) => setSpread(Number(e.target.value))} />
        )}
        <div className="zoom" role="group" aria-label="Zoom and guides">
          {flat && project.guides.length > 0 && <button onClick={() => setGuides([])}>Clear guides</button>}
          {flat && (
            <label>
              <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} /> Guides
            </label>
          )}
          <button aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomBy(1.25)}>
            −
          </button>
          <output aria-label="Zoom level">{Math.round((fitScale / scale) * 100)}%</output>
          <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomBy(1 / 1.25)}>
            +
          </button>
          <button title="Fit everything (0)" onClick={() => setZoom(view, null)}>
            Fit
          </button>
        </div>
      </div>
      <div className="stage">
        <div className="under">
          <Canvas orthographic>
            <Lights />
            <SameCamera look={look} x={viewBox.x + viewBox.width / 2} y={viewBox.y + viewBox.height / 2} scale={scale} />
            {!flat && !spread && <gridHelper args={[60, 60, '#b8bcc2', '#d6d9dd']} />}
            {visible.map(wood)}
          </Canvas>
        </div>
        <svg
          ref={svg}
          className={`drawing tool-${tool}${hand ? ' hand' : ''}`}
          data-testid="drawing"
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
          onPointerDown={(e) => begin(e, 'marquee')}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onDoubleClick={onDoubleClick}
          onContextMenu={(e) => e.preventDefault()}
        >
          <defs>
            <pattern id="grid" width={inches(6)} height={inches(6)} patternUnits="userSpaceOnUse">
              <path d={`M${inches(6)} 0H0V${inches(6)}`} />
            </pattern>
          </defs>
          <rect x={viewBox.x} y={viewBox.y} width={viewBox.width} height={viewBox.height} fill={flat ? 'url(#grid)' : 'transparent'} />
          {flat && v === 2 && <line className="floor" x1={viewBox.x} x2={viewBox.x + viewBox.width} y1={0} y2={0} />}
          {!fixed && ordered.map((t) => {
            const [x, y] = see(middle(t.box));
            const chosen = picked.includes(t.id) || t.id === draft?.id;
            const unfinished = t.shape && isUnfinished(t.shape);
            return (
              <g key={t.id}>
                <path
                  className={[t.shape ? 'shape' : 'loose', chosen && 'selected', unfinished && 'unfinished'].filter(Boolean).join(' ')}
                  {...(t.shape ? { 'data-shape': t.name } : { 'data-part': t.name })}
                  d={pathOf(outline(t))}
                  onPointerDown={(e) => begin(e, 'move', { id: t.id })}
                />
                {(flat || chosen || unfinished) && (
                  <text x={x} y={y} fontSize={text} textAnchor="middle" dominantBaseline="middle">
                    {t.name}
                  </text>
                )}
              </g>
            );
          })}
          {showGuides &&
            guides.map((guide) => {
              const line =
                guide.axis === h
                  ? { x1: guide.value, x2: guide.value, y1: viewBox.y, y2: viewBox.y + viewBox.height }
                  : { y1: -guide.value, y2: -guide.value, x1: viewBox.x, x2: viewBox.x + viewBox.width };
              return (
                <g key={guide.id} className={guide.axis === h ? 'guide upright' : 'guide'} data-guide={show(guide.value)}>
                  <line className="line" {...line} />
                  <line className="grab" {...line} onPointerDown={(e) => begin(e, 'guide', { guide })} />
                </g>
              );
            })}
          {guideDraft && (
            <text
              className="guide-value"
              x={guideDraft.axis === h ? guideDraft.value + 4 * scale : viewBox.x + 30 * scale}
              y={guideDraft.axis === h ? viewBox.y + 36 * scale : -guideDraft.value - 4 * scale}
              fontSize={text}
            >
              {show(guideDraft.value)}
            </text>
          )}
          {alignments()}
          {main && flat && !fixed && dimensions(main.box)}
          {main?.shape && flat && picked.length < 2 && !fixed && !drawing && cornerHandles(main.shape)}
          {!flat && !draft && !fixed && !drawing && !(isolated && moving.some((id) => !picked.includes(id))) && pickedBox && axisHandles(active ?? pickedBox, picked.length === 1 ? main?.shape : undefined)}
          {ends()}
          {tool === 'joints' && !(joint && isolated) && dots()}
          {marquee && <rect className="marquee" {...marquee} />}
          {flat && rulers()}
        </svg>
        <ViewCube look={look} onLook={lookFrom} onTurn={(e, click) => begin(e, 'orbit', { click })} />
        <div className="overlay column">
          {drawing && <p className="hint">Drag out its {flat ? 'outline' : 'footprint on the floor'}. You type the rest after.</p>}
          {tool === 'joints' && (
            <p className="hint">
              {joints.length ? 'Click a dot to join two boards, or a board to see everything it meets.' : 'No boards touch here. Move pieces together to join them.'}
            </p>
          )}
          {tool === 'select' && spread > 0 && <p className="hint">Click a board to select it. Turn off Exploded view to move or resize pieces.</p>}
          {rest === 'hidden' && !joint && !drawing && pieces.length > 0 && (
            <div className="stepper" role="group" aria-label="One at a time">
              <button aria-label="Previous board" title="Previous board (←)" onClick={() => step(-1)}>
                ‹
              </button>
              <output>{alone}</output>
              <button aria-label="Next board" title="Next board (→)" onClick={() => step(1)}>
                ›
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
