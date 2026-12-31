import { boundsOf, rotationMatrix, toWorld, unionBoxes, type Box } from '../../geometry/transform';
import { partCorners } from '../../geometry/partShape';
import { findStock, partSection, type Part, type Project, type Shape, type Vec3 } from '../model/project';
import { EPSILON, formatLength, inches } from '../units/units';
import { generateParts, isUnfinished, resolveBuild } from './generate';

type Axis = 0 | 1 | 2;
type Side = 'min' | 'max';
const AXES: Axis[] = [0, 1, 2];

/** Adjustments smaller than this are normal for plywood and not worth mentioning. */
const WORTH_NOTING = inches(1 / 16);

/** A drawn piece or a part placed by hand, as it is fitted to its neighbours. */
interface Item {
  id: string;
  name: string;
  shape?: Shape;
  drawn: Box;
  real: Box;
  /** The axis of a flat board's thickness. */
  thin?: Axis;
  /** Directions in which the boards can simply be cut longer or shorter. */
  stretch: boolean[];
  offset: Vec3;
}

/** `other` is against the `side` face of `item`. */
interface Meeting {
  item: Item;
  other: Item;
  axis: Axis;
  side: Side;
}

export interface Fitted {
  /** The drawn shapes as they are built. */
  shapes: Shape[];
  /** How far parts placed by hand are moved. */
  offsets: Map<string, Vec3>;
  notes: Map<string, string[]>;
}

export const outlineOf = (s: Shape): Box => ({
  min: s.position,
  max: s.position.map((v, i) => v + s.size[i]) as Vec3,
});

export function partBounds(project: Project, part: Part): Box {
  const { width, thickness } = partSection(part, findStock(project, part));
  return boundsOf(
    partCorners(part, width, thickness)
      .flat(2)
      .map((p) => toWorld(p, part, width, thickness, part.transform!)),
  );
}

const extent = (box: Box, axis: Axis) => box.max[axis] - box.min[axis];
const opposite = (side: Side): Side => (side === 'min' ? 'max' : 'min');
const isSquareTo = (part: Part) =>
  rotationMatrix(part.transform!.rotation).every((row) => row.every((v) => Math.abs(v) < 0.001 || Math.abs(v) > 0.999));
const axisOf = (part: Part, local: 0 | 1 | 2) => {
  const m = rotationMatrix(part.transform!.rotation);
  return AXES.find((axis) => Math.abs(m[axis][local]) > 0.999)!;
};

function itemFor(project: Project, shape: Shape): Item | undefined {
  if (isUnfinished(shape)) return;
  const { parts } = generateParts(shape, project.stock, project.units);
  if (!parts.length) return;
  const item: Item = {
    id: shape.id,
    name: shape.name,
    shape,
    drawn: outlineOf(shape),
    real: unionBoxes(parts.map((p) => partBounds(project, p))),
    stretch: [false, false, false],
    offset: [0, 0, 0],
  };
  const build = resolveBuild(shape);
  if (build === 'single' || build === 'panel') {
    const [length, width] = [axisOf(parts[0], 0), axisOf(parts[0], 1)];
    const sheet = findStock(project, parts[0]).kind === 'sheet';
    item.thin = axisOf(parts[0], 2);
    item.stretch[length] = true;
    // A board keeps its bought width; plywood and glue-ups are cut to any width.
    item.stretch[width] = sheet || parts.length > 1;
    // Settle these now, so that a small change in size cannot pick other stock.
    item.shape = { ...shape, build, grain: length, material: sheet ? 'plywood' : 'lumber' };
  } else if (build === 'cylinder' && parts[0].round) {
    item.stretch[axisOf(parts[0], 0)] = true;
  }
  return item;
}

/** How two outlines meet, if they touch or nearly do. */
function meet(a: Item, b: Item, touch: number): Meeting | undefined {
  const apart = AXES.map((i) => Math.max(a.drawn.min[i], b.drawn.min[i]) - Math.min(a.drawn.max[i], b.drawn.max[i]));
  const beside = (axis: Axis) =>
    AXES.every((i) => i === axis || -apart[i] > Math.min(touch, Math.min(extent(a.drawn, i), extent(b.drawn, i)) / 2));
  const facing = AXES.filter((i) => Math.abs(apart[i]) <= touch + EPSILON && beside(i));
  const middle = (box: Box, i: Axis) => (box.min[i] + box.max[i]) / 2;
  if (facing.length) {
    const axis = facing.reduce((best, i) => (Math.abs(apart[i]) < Math.abs(apart[best]) ? i : best));
    return { item: b, other: a, axis, side: middle(a.drawn, axis) < middle(b.drawn, axis) ? 'min' : 'max' };
  }
  if (touch <= 0 || !AXES.every((i) => apart[i] < -EPSILON)) return;
  // Drawn over each other: end the one that runs into the flat of the other.
  for (const [item, other] of [[b, a], [a, b]]) {
    const axis = other.thin;
    if (axis === undefined || !item.stretch[axis]) continue;
    const within = (side: Side) =>
      item.drawn[side][axis] > other.drawn.min[axis] - EPSILON && item.drawn[side][axis] < other.drawn.max[axis] + EPSILON;
    if (within('min') !== within('max')) return { item, other, axis, side: within('min') ? 'min' : 'max' };
  }
  return;
}

function shiftBy(item: Item, axis: Axis, by: number): void {
  const moved = (box: Box): Box => {
    const [min, max] = [[...box.min] as Vec3, [...box.max] as Vec3];
    min[axis] += by;
    max[axis] += by;
    return { min, max };
  };
  item.real = moved(item.real);
  item.offset[axis] += by;
  if (item.shape) {
    const position = [...item.shape.position] as Vec3;
    position[axis] += by;
    item.shape = { ...item.shape, position };
  }
}

/** Moves one face of a piece by cutting it longer or shorter. */
function cutTo(item: Item, axis: Axis, side: Side, value: number): void {
  const other = item.real[opposite(side)][axis];
  if ((side === 'max' ? value - other : other - value) <= inches(1 / 8)) return;
  const real = { min: [...item.real.min] as Vec3, max: [...item.real.max] as Vec3 };
  real[side][axis] = value;
  item.real = real;
  const position = [...item.shape!.position] as Vec3;
  const size = [...item.shape!.size] as Vec3;
  position[axis] = real.min[axis];
  size[axis] = extent(real, axis);
  item.shape = { ...item.shape!, position, size };
}

/**
 * In a box the grain runs round the corners, so that boards meet end to face
 * and can be joined. Only panels whose grain was not chosen are turned.
 */
function turnGrain(project: Project, touch: number): Shape[] {
  const items = project.shapes.filter((s) => resolveBuild(s) === 'panel').flatMap((s) => itemFor(project, s) ?? []);
  const wanted = new Map<string, Set<Axis>>();
  items.forEach((a, i) => {
    for (const b of items.slice(i + 1)) {
      if (a.thin === b.thin || !meet(a, b, touch)) continue;
      wanted.set(a.id, (wanted.get(a.id) ?? new Set()).add(b.thin!));
      wanted.set(b.id, (wanted.get(b.id) ?? new Set()).add(a.thin!));
    }
  });
  return project.shapes.map((shape) => {
    const [grain, ...others] = wanted.get(shape.id) ?? [];
    return grain === undefined || others.length || shape.grain !== undefined ? shape : { ...shape, grain };
  });
}

const cache = new WeakMap<Project, Fitted>();

/**
 * Pieces drawn touching, or nearly, are built touching. Real boards are often
 * thinner than drawn and hand-drawn pieces are rarely exact, so boards are cut
 * a little longer or shorter to meet, or moved when they cannot be.
 */
export function fitTogether(project: Project): Fitted {
  const known = cache.get(project);
  if (known) return known;
  const { touch } = project.settings;
  const shapes = turnGrain(project, touch);
  const items: Item[] = [
    ...shapes.flatMap((s) => itemFor(project, s) ?? []),
    ...project.parts
      .filter((p) => p.transform && isSquareTo(p))
      .map((part): Item => {
        const box = partBounds(project, part);
        return { id: part.id, name: part.label, drawn: box, real: box, stretch: [false, false, false], offset: [0, 0, 0] };
      }),
  ];
  const meetings = items.flatMap((b, i) => items.slice(0, i).flatMap((a) => meet(a, b, touch) ?? []));
  const sides = (item: Item): Meeting[] =>
    meetings.flatMap((m) =>
      m.item === item ? [m] : m.other === item ? [{ item, other: m.item, axis: m.axis, side: opposite(m.side) }] : [],
    );

  // A board thinner than drawn keeps its flush face flush, such as the outside of a box.
  for (const item of items) {
    const { thin } = item;
    if (thin === undefined) continue;
    const slack = extent(item.drawn, thin) - extent(item.real, thin);
    if (Math.abs(slack) <= EPSILON) continue;
    const flush = (side: Side) =>
      sides(item).some((m) => m.axis !== thin && Math.abs(m.other.drawn[side][thin] - item.drawn[side][thin]) <= EPSILON);
    if (flush('max') && !flush('min')) shiftBy(item, thin, slack);
  }

  // Then pieces that cannot be cut to meet are moved up against the ones before them.
  const isMove = (m: Meeting) => !m.item.stretch[m.axis] && !m.other.stretch[m.axis];
  const gap = (m: Meeting) => m.other.real[opposite(m.side)][m.axis] - m.item.real[m.side][m.axis];
  const partner = new Map<string, string>();
  items.forEach((item, i) => {
    for (const axis of AXES) {
      const own = sides(item).filter((m) => m.axis === axis && isMove(m) && items.indexOf(m.other) < i);
      if (!own.length || own.some((m) => Math.abs(gap(m)) <= EPSILON)) continue;
      const closest = own.reduce((best, m) => (Math.abs(gap(m)) < Math.abs(gap(best)) ? m : best));
      if (Math.abs(gap(closest)) >= WORTH_NOTING) partner.set(item.id, `Moved ${formatLength(Math.abs(gap(closest)), project.units)} to touch ${closest.other.name}.`);
      shiftBy(item, axis, gap(closest));
    }
  });

  // Last, everything else is cut to reach its neighbours.
  items.forEach((item, i) => {
    for (const axis of AXES) {
      if (!item.stretch[axis] || !item.shape) continue;
      const before = extent(item.real, axis);
      const names = new Set<string>();
      for (const side of ['min', 'max'] as const) {
        const faces = sides(item)
          .filter((m) => m.axis === axis && m.side === side)
          // Of two that could both be cut, only the later one is; an overlap is cut where it was found.
          .filter((m) => !m.other.stretch[axis] || items.indexOf(m.other) < i);
        if (!faces.length) continue;
        const reach = faces.map((m) => m.other.real[opposite(side)][axis]);
        const value = side === 'min' ? Math.max(...reach) : Math.min(...reach);
        if (Math.abs(value - item.real[side][axis]) <= EPSILON) continue;
        for (const m of faces) names.add(m.other.name);
        cutTo(item, axis, side, value);
      }
      const change = extent(item.real, axis) - before;
      if (names.size && Math.abs(change) >= WORTH_NOTING) {
        partner.set(
          item.id,
          `Cut ${formatLength(Math.abs(change), project.units)} ${change > 0 ? 'longer' : 'shorter'} than drawn to meet ${[...names].join(' and ')}.`,
        );
      }
    }
  });

  const byId = new Map(items.map((item) => [item.id, item]));
  const result: Fitted = {
    shapes: shapes.map((s) => byId.get(s.id)?.shape ?? s),
    offsets: new Map(items.filter((i) => !i.shape && i.offset.some(Boolean)).map((i) => [i.id, i.offset])),
    notes: new Map([...partner].map(([id, note]) => [id, [note]])),
  };
  cache.set(project, result);
  return result;
}
