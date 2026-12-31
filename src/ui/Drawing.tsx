import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createShape, type Guide, type Shape, type Vec3 } from '../core/model/project';
import { EPSILON, formatLength, inches, type UnitSystem } from '../core/units/units';
import type { Box } from '../geometry/transform';
import { move, usePieces, type Shown } from './AssemblyView';
import { nextShapeName, useStore } from './store';

export type ViewName = 'front' | 'top' | 'side';
export type Axis = 0 | 1 | 2;

/** h runs across the screen, v up it, and depth is the direction looked along. */
export const VIEWS: Record<ViewName, { label: string; h: Axis; v: Axis; depth: Axis; missing: number }> = {
  front: { label: 'Front', h: 0, v: 2, depth: 1, missing: inches(24) },
  top: { label: 'Top', h: 0, v: 1, depth: 2, missing: inches(0.75) },
  side: { label: 'Side', h: 1, v: 2, depth: 0, missing: inches(24) },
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
  mode: 'draw' | 'move' | 'resize' | 'part' | 'guide' | 'pan';
  /** In drawing units, except for panning which is in screen pixels. */
  start: [number, number];
  /** Model units per screen pixel, fixed for the length of the drag. */
  scale: number;
  view: Box2;
  original?: Shape;
  /** For resizing: whether the far side of each screen axis is being dragged. */
  far?: [boolean, boolean];
  part?: Shown;
  guide?: Guide;
  moved: boolean;
}

const shapeBox = (s: Shape): Box => ({
  min: s.position,
  max: s.position.map((value, i) => value + s.size[i]) as Vec3,
});

const marks = (box: Box, axis: Axis) => [box.min[axis], (box.min[axis] + box.max[axis]) / 2, box.max[axis]];

const shifted = (box: Box, offset: Vec3): Box => ({
  min: box.min.map((v, i) => v + offset[i]) as Vec3,
  max: box.max.map((v, i) => v + offset[i]) as Vec3,
});

/** How far to nudge any of `values` onto the nearest target, or else onto the grid. */
function nudge(values: number[], targets: number[], step: number, tolerance: number): number {
  const hits = values.flatMap((value) => targets.map((t) => t - value)).filter((d) => Math.abs(d) <= tolerance);
  if (hits.length) return hits.reduce((best, d) => (Math.abs(d) < Math.abs(best) ? d : best));
  return Math.round(values[0] / step) * step - values[0];
}

function fitView(boxes: Box[], h: Axis, v: Axis): Box2 {
  let [minH, maxH, minV, maxV] = [-inches(6), inches(72), -inches(6), inches(48)];
  if (boxes.length) {
    [minH, maxH] = [Math.min(...boxes.map((b) => b.min[h])), Math.max(...boxes.map((b) => b.max[h]))];
    [minV, maxV] = [Math.min(...boxes.map((b) => b.min[v])), Math.max(...boxes.map((b) => b.max[v]))];
    // Leave room to draw beside what is already there.
    const span = Math.max(maxH - minH, maxV - minV, inches(36));
    const [midH, midV] = [(minH + maxH) / 2, (minV + maxV) / 2];
    [minH, maxH, minV, maxV] = [midH - span * 0.75, midH + span * 0.75, midV - span * 0.6, midV + span * 0.6];
  }
  return { x: minH, y: -maxV, width: maxH - minH, height: maxV - minV };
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

export function Drawing({ view, focusSize }: { view: ViewName; focusSize: (axis: Axis) => void }) {
  const project = useStore((s) => s.project);
  const selectedShapeId = useStore((s) => s.selectedShapeId);
  const selectedId = useStore((s) => s.selectedId);
  const zoom = useStore((s) => s.zooms[view]);
  const { addShape, updateShape, selectShape, select, setZoom, setGuides } = useStore.getState();
  const { h, v, depth, missing } = VIEWS[view];
  const loose = usePieces().filter((p) => !p.shapeId);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [partDraft, setPartDraft] = useState<{ part: Shown; offset: Vec3 } | null>(null);
  const [guideDraft, setGuideDraft] = useState<Guide | null>(null);
  const [frozen, setFrozen] = useState<Box2 | null>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [showGuides, setShowGuides] = useState(true);
  const [hand, setHand] = useState(false);
  const space = useRef(false);

  const fit = fitView([...project.shapes.map(shapeBox), ...loose.map((p) => p.box)], h, v);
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
    const next = clamp(at.scale * factor, CLOSEST, FARTHEST);
    const p = around ?? at;
    const k = next / at.scale;
    setZoom(view, { x: p.x + (at.x - p.x) * k, y: p.y + (at.y - p.y) * k, scale: next });
  };
  const latestZoom = useRef(zoomBy);
  latestZoom.current = zoomBy;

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
      latestZoom.current(Math.exp(clamp(event.deltaY, -200, 200) * 0.0015), p);
    };
    const typing = (event: KeyboardEvent) =>
      event.target instanceof Element && event.target.closest('input, select, textarea');
    const onKeyDown = (event: KeyboardEvent) => {
      if (typing(event) || event.ctrlKey || event.metaKey) return;
      if (event.key === ' ') {
        event.preventDefault();
        space.current = true;
        setHand(true);
      } else if (event.key === '+' || event.key === '=') latestZoom.current(1 / 1.25);
      else if (event.key === '-') latestZoom.current(1.25);
      else if (event.key === '0') setZoom(view, null);
    };
    const release = () => {
      space.current = false;
      setHand(false);
    };
    const onKeyUp = (event: KeyboardEvent) => event.key === ' ' && release();

    element.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
    };
  }, [view, setZoom]);

  const shapes = project.shapes.map((s) => (s.id === draft?.id ? draft : s));
  if (draft && !project.shapes.some((s) => s.id === draft.id)) shapes.push(draft);
  const guides = project.guides.filter((g) => g.id !== guideDraft?.id && (g.axis === h || g.axis === v));
  if (guideDraft) guides.push(guideDraft);

  const point = (event: PointerEvent): [number, number] => {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x, -p.y];
  };

  /** The edges and centres that a dragged thing can line up with. */
  const targets = (axis: Axis, d: Drag) => [
    ...(axis === 2 ? [0] : []),
    ...project.shapes.filter((s) => s.id !== d.original?.id).flatMap((s) => marks(shapeBox(s), axis)),
    ...loose.filter((p) => p.part.id !== d.part?.part.id).flatMap((p) => marks(p.box, axis)),
    ...(showGuides && d.mode !== 'guide' ? project.guides.filter((g) => g.axis === axis).map((g) => g.value) : []),
  ];

  const snapped = (values: number[], axis: Axis, d: Drag) =>
    nudge(values, targets(axis, d), grid(project.units), SNAP * d.scale);
  const snap = (value: number, axis: Axis, d: Drag) => value + snapped([value], axis, d);

  const begin = (event: PointerEvent, mode: Drag['mode'], extra: Partial<Drag> = {}) => {
    const pan = event.button === 1 || (event.button === 0 && space.current);
    if (!pan && event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    // Preventing the default also stops fields from losing focus and committing.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    svg.current!.setPointerCapture(event.pointerId);
    const start: [number, number] = pan ? [event.clientX, event.clientY] : point(event);
    drag.current = { ...extra, mode: pan ? 'pan' : mode, start, scale, view: viewBox, moved: false };
    setFrozen(pan ? null : viewBox);
    if (pan) return;
    if (mode === 'part') {
      selectShape(null);
      select(extra.part!.part.id);
    } else if (mode !== 'guide') {
      selectShape(extra.original?.id ?? null);
      if (mode === 'draw') select(null);
    }
  };

  const shapeAt = (d: Drag, [ph, pv]: [number, number]): Shape | null => {
    const [sh, sv] = d.start;
    if (d.mode === 'draw') {
      const [a, b] = [snap(sh, h, d), snap(ph, h, d)];
      const [c, e] = [snap(sv, v, d), snap(pv, v, d)];
      if (Math.abs(b - a) <= EPSILON || Math.abs(e - c) <= EPSILON) return null;
      const position: Vec3 = [0, 0, 0];
      const dims: Vec3 = [0, 0, 0];
      position[h] = Math.min(a, b);
      position[v] = Math.min(c, e);
      dims[h] = Math.abs(b - a);
      dims[v] = Math.abs(e - c);
      dims[depth] = missing;
      return createShape(position, dims, nextShapeName(project.shapes));
    }

    const original = d.original!;
    const position = [...original.position] as Vec3;
    const dims = [...original.size] as Vec3;
    [h, v].forEach((axis, i) => {
      const delta = i === 0 ? ph - sh : pv - sv;
      const low = original.position[axis];
      const high = low + original.size[axis];
      if (d.mode === 'move') {
        const moved = [low, (low + high) / 2, high].map((value) => value + delta);
        position[axis] = low + delta + snapped(moved, axis, d);
      } else if (d.far![i]) {
        dims[axis] = Math.max(grid(project.units), snap(high + delta, axis, d) - low);
      } else {
        position[axis] = Math.min(snap(low + delta, axis, d), high - grid(project.units));
        dims[axis] = high - position[axis];
      }
    });
    return { ...original, position, size: dims };
  };

  const partOffset = (d: Drag, [ph, pv]: [number, number]): Vec3 => {
    const offset: Vec3 = [0, 0, 0];
    [h, v].forEach((axis, i) => {
      const delta = i === 0 ? ph - d.start[0] : pv - d.start[1];
      offset[axis] = delta + snapped(marks(d.part!.box, axis).map((value) => value + delta), axis, d);
    });
    return offset;
  };

  const guideAt = (d: Drag, [ph, pv]: [number, number]): Guide => {
    const guide = d.guide!;
    return { ...guide, value: snap(guide.axis === h ? ph : pv, guide.axis, d) };
  };

  /** Dropping a guide back on its ruler, or off the drawing, removes it. */
  const discards = (guide: Guide, event: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const [x, y] = [event.clientX - r.left, event.clientY - r.top];
    return x < 0 || y < 0 || x > r.width || y > r.height || (guide.axis === h ? x < RULER : y < RULER);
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
    const p = point(event);
    d.moved ||= Math.hypot(p[0] - d.start[0], p[1] - d.start[1]) > 4 * d.scale;
    if (!d.moved) return;
    if (d.mode === 'guide') setGuideDraft(guideAt(d, p));
    else if (d.mode === 'part') setPartDraft({ part: d.part!, offset: partOffset(d, p) });
    else setDraft(shapeAt(d, p));
  };

  const onUp = (event: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDraft(null);
    setPartDraft(null);
    setGuideDraft(null);
    setFrozen(null);
    if (!d.moved) return;
    const p = point(event);
    if (d.mode === 'guide') {
      const guide = guideAt(d, p);
      const others = project.guides.filter((g) => g.id !== guide.id);
      if (!discards(guide, event)) setGuides([...others, guide]);
      else if (others.length < project.guides.length) setGuides(others);
    } else if (d.mode === 'part') {
      const offset = partOffset(d, p);
      if (Math.hypot(...offset) > 0.01) move(d.part!, offset);
    } else {
      const shape = shapeAt(d, p);
      if (!shape) return;
      if (d.mode === 'draw') addShape(shape);
      else updateShape(shape);
    }
  };

  const rect = (box: Box) => ({
    x: box.min[h],
    y: -box.max[v],
    width: box.max[h] - box.min[h],
    height: box.max[v] - box.min[v],
  });
  const selected = shapes.find((s) => s.id === (draft?.id ?? selectedShapeId));
  // Larger outlines go underneath so small ones stay clickable.
  const ordered = [...shapes].sort((a, b) => b.size[h] * b.size[v] - a.size[h] * a.size[v]);
  const text = 13 * scale;

  /** Lines showing what the thing being dragged is lined up with. */
  const alignments = () => {
    const active = draft ? shapeBox(draft) : partDraft && shifted(partDraft.part.box, partDraft.offset);
    if (!active) return null;
    const others = [
      ...project.shapes.filter((s) => s.id !== draft?.id).map(shapeBox),
      ...loose.filter((p) => p.part.id !== partDraft?.part.part.id).map((p) => p.box),
    ];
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

  const dimensions = (s: Shape) => {
    const r = rect(shapeBox(s));
    const gap = 18 * scale;
    const tick = 4 * scale;
    const bottom = r.y + r.height + gap;
    const left = r.x - gap;
    return (
      <g className="dimension">
        <path d={`M${r.x} ${bottom}h${r.width}M${r.x} ${bottom - tick}v${2 * tick}M${r.x + r.width} ${bottom - tick}v${2 * tick}`} />
        <path d={`M${left} ${r.y}v${r.height}M${left - tick} ${r.y}h${2 * tick}M${left - tick} ${r.y + r.height}h${2 * tick}`} />
        <text x={r.x + r.width / 2} y={bottom + text * 1.1} fontSize={text} textAnchor="middle" onPointerDown={(e) => e.stopPropagation()} onClick={() => focusSize(h)}>
          {show(s.size[h])}
        </text>
        <text
          transform={`translate(${left - text * 0.4} ${r.y + r.height / 2}) rotate(-90)`}
          fontSize={text}
          textAnchor="middle"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => focusSize(v)}
        >
          {show(s.size[v])}
        </text>
      </g>
    );
  };

  return (
    <>
      <svg
        ref={svg}
        className={hand ? 'drawing hand' : 'drawing'}
        data-testid="drawing"
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
        onPointerDown={(e) => begin(e, 'draw')}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <defs>
          <pattern id="grid" width={inches(6)} height={inches(6)} patternUnits="userSpaceOnUse">
            <path d={`M${inches(6)} 0H0V${inches(6)}`} />
          </pattern>
        </defs>
        <rect x={viewBox.x} y={viewBox.y} width={viewBox.width} height={viewBox.height} fill="url(#grid)" />
        {v === 2 && <line className="floor" x1={viewBox.x} x2={viewBox.x + viewBox.width} y1={0} y2={0} />}
        {loose.map((piece) => {
          const box = partDraft?.part.part.id === piece.part.id ? shifted(piece.box, partDraft.offset) : piece.box;
          const chosen = !selectedShapeId && piece.part.id === selectedId;
          return (
            <g key={piece.part.id}>
              <rect
                className={chosen ? 'loose selected' : 'loose'}
                data-part={piece.part.label}
                {...rect(box)}
                onPointerDown={(e) => begin(e, 'part', { part: piece })}
              />
              <text x={(box.min[h] + box.max[h]) / 2} y={-(box.min[v] + box.max[v]) / 2} fontSize={text} textAnchor="middle" dominantBaseline="middle">
                {piece.part.label}
              </text>
            </g>
          );
        })}
        {ordered.map((s) => (
          <g key={s.id}>
            <rect
              className={s.id === selected?.id ? 'shape selected' : 'shape'}
              data-shape={s.name}
              {...rect(shapeBox(s))}
              onPointerDown={(e) => begin(e, 'move', { original: s })}
            />
            <text x={s.position[h] + s.size[h] / 2} y={-(s.position[v] + s.size[v] / 2)} fontSize={text} textAnchor="middle" dominantBaseline="middle">
              {s.name}
            </text>
          </g>
        ))}
        {showGuides &&
          guides.map((guide) => {
            const line =
              guide.axis === h
                ? { x1: guide.value, x2: guide.value, y1: viewBox.y, y2: viewBox.y + viewBox.height }
                : { y1: -guide.value, y2: -guide.value, x1: viewBox.x, x2: viewBox.x + viewBox.width };
            return (
              <g key={guide.id} className={guide.axis === h ? 'guide upright' : 'guide'} data-guide={show(guide.value)}>
                <line className="line" {...line} />
                <line
                  className="grab"
                  {...line}
                  onPointerDown={(e) => begin(e, 'guide', { guide })}
                />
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
        {selected && (
          <>
            {dimensions(selected)}
            {[false, true].flatMap((farH) =>
              [false, true].map((farV) => (
                <rect
                  key={`${farH}${farV}`}
                  className="handle"
                  data-corner={`${farH ? 'right' : 'left'} ${farV ? 'top' : 'bottom'}`}
                  x={selected.position[h] + (farH ? selected.size[h] : 0) - 5 * scale}
                  y={-(selected.position[v] + (farV ? selected.size[v] : 0)) - 5 * scale}
                  width={10 * scale}
                  height={10 * scale}
                  onPointerDown={(e) => begin(e, 'resize', { original: selected, far: [farH, farV] })}
                />
              )),
            )}
          </>
        )}
        {rulers()}
      </svg>
      <div className="zoom toolbar row" role="group" aria-label="Zoom and guides">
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
        <label>
          <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} /> Guides
        </label>
        {project.guides.length > 0 && <button onClick={() => setGuides([])}>Clear guides</button>}
      </div>
    </>
  );
}
