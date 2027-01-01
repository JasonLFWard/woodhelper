import type { Box } from '../../geometry/transform';
import { faceName, member, type Axis, type Member, type Sign } from '../joinery/connections';
import { findStock, type Inset, type Part, type Project, type Vec3 } from '../model/project';
import { EPSILON, formatLength, inches } from '../units/units';
import type { Placed } from './assembly';

const AXES: Axis[] = [0, 1, 2];
const TOLERANCE = inches(1 / 16);
type Side = 'min' | 'max';

export interface Groove {
  /** The board the groove is cut in, and the panel that sits in it. */
  part: string;
  panel: string;
  /** The direction from the board's face into it. */
  axis: Axis;
  volume: Vec3[];
  note: string;
  /** The panel slides along this groove from underneath, after everything else is together. */
  slides?: boolean;
}

/** The boards round a back panel, by which edge of the panel they are at. */
interface Surround {
  back: Member;
  /** The direction from the panel towards the front of the piece. */
  front: Sign;
  normal: Axis;
  edges: { axis: Axis; side: Side; boards: Member[] }[];
  /** The back of the boards around it. */
  rear: number;
}

/** Whether an edge of the panel is its lower one, which it could slide in past. */
const isBelow = (edge: { axis: Axis; side: Side }) => edge.axis === 2 && edge.side === 'min';

const extent = (box: Box, axis: Axis) => box.max[axis] - box.min[axis];
const overlap = (a: Box, b: Box, axis: Axis) => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]);

/** Finds what surrounds a panel, if boards run along at least three of its edges. */
function surround(members: Member[], id: string): Surround | undefined {
  const back = members.find((m) => m.part.id === id);
  if (!back || !back.aligned || back.round || back.shaped || back.part.panel) return;
  const normal = back.axes.thickness;
  const others = members.filter((m) => m !== back && m.aligned && !m.round && !m.shaped);
  const edges = AXES.filter((axis) => axis !== normal).flatMap((axis) =>
    (['min', 'max'] as const).map((side) => {
      const along = AXES.find((i) => i !== axis && i !== normal)!;
      const outward = side === 'max' ? 1 : -1;
      // Sides often run on past the top or below the bottom.
      const recess = Math.max(inches(1 / 4), extent(back.box, axis) * 0.2);
      const near = others.filter((m) => {
        if (m.axes.thickness !== axis || overlap(m.box, back.box, along) <= TOLERANCE) return false;
        const inner = m.box[side === 'max' ? 'min' : 'max'][axis];
        const between = Math.abs(inner - back.box[side][axis]) <= TOLERANCE && overlap(m.box, back.box, normal) > TOLERANCE;
        const behind =
          Math.abs(overlap(m.box, back.box, normal)) <= TOLERANCE &&
          (m.box[side][axis] - back.box[side][axis]) * outward > -recess &&
          (inner - back.box[side][axis]) * outward < 0;
        return between || behind;
      });
      const outermost = Math.max(...near.map((m) => m.box[side][axis] * outward));
      const boards = near.filter((m) => m.box[side][axis] * outward >= outermost - TOLERANCE);
      return { axis, side, boards };
    }),
  );
  const found = edges.filter((e) => e.boards.length);

  const frame = found.flatMap((e) => e.boards);
  const least = (pick: (m: Member) => number) => Math.min(...frame.map(pick));
  // The side of a bookcase also has boards round it, one of them the thinner back.
  const spare = least((m) => extent(m.box, m.axes.thickness)) - extent(back.box, normal);
  if (found.length < 3 || spare < -EPSILON || (found.length < 4 && spare <= EPSILON)) return;
  // The panel is at the back, so the boards run further out on the front side.
  const above = least((m) => m.box.max[normal] - back.box.max[normal]);
  const below = least((m) => back.box.min[normal] - m.box.min[normal]);
  const front: Sign = above > below ? 1 : -1;
  const rear = front > 0 ? Math.max(...frame.map((m) => m.box.min[normal])) : Math.min(...frame.map((m) => m.box.max[normal]));
  const room = least((m) => extent(m.box, normal));
  if (room < extent(back.box, normal) * 2) return;
  return { back, front, normal, edges: found, rear };
}

export interface BackPanel {
  /** The settings it has, or would start from. */
  inset: Inset;
  /** How many boards surround it. */
  boards: number;
  /** Whether there is a bottom board that it could slide in past. */
  canSlide: boolean;
}

/** Whether a part is the back of something, and how it can be let in. */
export function backPanel(project: Project, placed: Placed[], id: string): BackPanel | undefined {
  const existing = project.insets.find((i) => i.part === id);
  const found = surround(placed.map((p) => member(project, p)), id);
  if (!found) return existing && { inset: existing, boards: 0, canSlide: false };
  const thinnest = Math.min(...found.edges.flatMap((e) => e.boards.map((m) => extent(m.box, e.axis))));
  const boards = new Set(found.edges.flatMap((e) => e.boards.map((m) => m.part.panel ?? m.part.id))).size;
  return {
    inset: { part: id, offset: inches(1 / 4), depth: Math.min(inches(1 / 4), thinnest / 2), ...existing },
    boards,
    canSlide: found.edges.some(isBelow),
  };
}

/** A part with one face moved, by cutting it to another size. */
function withFace(project: Project, m: Member, axis: Axis, side: Side, value: number): Placed {
  const stock = findStock(project, m.part);
  const change = side === 'max' ? value - m.box.max[axis] : m.box.min[axis] - value;
  const size = extent(m.box, axis) + change;
  let part: Part = m.part;
  if (axis === m.axes.length) part = { ...part, length: size };
  else if (axis !== m.axes.width) return m;
  else if (stock.kind === 'sheet') part = { ...part, width: size };
  else part = { ...part, operations: [{ type: 'rip', width: size }, ...part.operations.filter((op) => op.type !== 'rip')] };
  const position = [...m.transform.position] as Vec3;
  position[axis] += (side === 'max' ? change : -change) / 2;
  return { part, transform: { ...m.transform, position }, shapeId: m.shapeId };
}

const cornersOf = ({ min, max }: Box): Vec3[] =>
  [min[0], max[0]].flatMap((x) => [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z): Vec3 => [x, y, z])));

export interface Inserted {
  placed: Placed[];
  grooves: Groove[];
  /** Boards cut back to let a panel slide past, by part id, with where they reached before. */
  cutBack: Map<string, Box>;
  warnings: string[];
}

/**
 * Lets back panels into the boards around them: the panel grows into a groove in
 * each, and anything that ran to the old back, such as a shelf, stops at the new one.
 * One that slides in from below runs down past the bottom board, which is cut back
 * or notched to clear it. (A slot through it would leave a loose strip behind.)
 */
export function applyInsets(project: Project, placed: Placed[]): Inserted {
  let current = [...placed];
  const grooves: Groove[] = [];
  const cutBack = new Map<string, Box>();
  const warnings: string[] = [];
  const show = (mm: number) => formatLength(mm, project.units);
  const replace = (next: Placed) => {
    current = current.map((p) => (p.part.id === next.part.id ? next : p));
  };

  for (const { part: id, offset, depth: wanted, fromBelow } of project.insets) {
    const original = placed.find((p) => p.part.id === id);
    if (!original) continue;
    const found = surround(current.map((p) => member(project, p)), id);
    if (!found) {
      warnings.push(`${original.part.label} no longer has boards on at least three sides, so it is not set into them.`);
      continue;
    }
    const { front, normal, edges, rear, back } = found;
    const slides = fromBelow === true && edges.some(isBelow);
    const thickness = extent(back.box, normal);
    const frame = new Set(edges.flatMap((e) => e.boards.map((m) => m.part.id)));

    let next: Placed = original;
    const cutDepth = new Map<string, number>();
    for (const { axis, side, boards } of edges) {
      if (slides && isBelow({ axis, side })) {
        next = withFace(project, member(project, next), axis, side, Math.min(...boards.map((m) => m.box.min[axis])));
        continue;
      }
      const depth = Math.min(wanted, ...boards.map((m) => extent(m.box, axis) * 0.75));
      const inner = boards.map((m) => m.box[side === 'max' ? 'min' : 'max'][axis]);
      const face = side === 'max' ? Math.min(...inner) + depth : Math.max(...inner) - depth;
      next = withFace(project, member(project, next), axis, side, face);
      for (const m of boards) cutDepth.set(m.part.id, depth);
    }
    const middle = rear + front * (offset + thickness / 2);
    const position = [...next.transform.position] as Vec3;
    position[normal] = middle;
    next = { ...next, transform: { ...next.transform, position } };
    replace(next);

    const panel = member(project, next);
    const face = middle + (front * thickness) / 2;
    for (const p of current) {
      if (p.part.id === id || frame.has(p.part.id)) continue;
      const m = member(project, p);
      if (!m.aligned || !AXES.every((axis) => overlap(m.box, panel.box, axis) > EPSILON || (axis === normal && overlap(m.box, panel.box, axis) > -offset - thickness - TOLERANCE))) continue;
      const side: Side = front > 0 ? 'min' : 'max';
      const reaches = (m.box[side][normal] - face) * front < -EPSILON;
      if (reaches && extent(m.box, normal) > thickness + offset + EPSILON) replace(withFace(project, m, normal, side, face));
    }

    if (slides) {
      const below = current
        .map((p) => member(project, p))
        .find((m) => m.box.max[2] <= panel.box.min[2] + TOLERANCE && AXES.every((axis) => axis === 2 || overlap(m.box, panel.box, axis) > TOLERANCE));
      if (below) warnings.push(`${below.part.label} is underneath ${original.part.label}, so slide the panel in before that goes on.`);
    }

    for (const { axis, side, boards } of edges) {
      for (const m of boards) {
        const along = AXES.find((i) => i !== axis && i !== normal)!;
        if (slides && isBelow({ axis, side })) {
          const back: Side = front > 0 ? 'min' : 'max';
          const cut = Math.abs(face - m.box[back][normal]);
          const across = panel.box.min[along] - m.box.min[along] <= TOLERANCE && m.box.max[along] - panel.box.max[along] <= TOLERANCE;
          if (across && extent(m.box, normal) > cut + EPSILON) {
            replace(withFace(project, m, normal, back, face));
            cutBack.set(m.part.id, m.box);
            continue;
          }
          const gap: Box = { min: [...panel.box.min], max: [...panel.box.max] };
          gap[back][normal] = m.box[back][normal];
          const start = Math.max(0, gap.min[along] - m.box.min[along]);
          const width = Math.min(gap.max[along], m.box.max[along]) - Math.max(gap.min[along], m.box.min[along]);
          grooves.push({
            part: m.part.id,
            panel: id,
            axis,
            volume: cornersOf(gap),
            slides,
            note: `Notch ${show(width)} wide × ${show(cut)} deep in the ${faceName(m, normal, -front as Sign)}, starting ${show(start)} from the ${faceName(m, along, -1)}, for the back to slide through`,
          });
          continue;
        }
        // The panel has to get into the groove from its lower end.
        const open = slides && along === 2;
        const low = open ? m.box.min[along] : Math.max(panel.box.min[along], m.box.min[along]);
        const high = Math.min(panel.box.max[along], m.box.max[along]);
        const faceSide: Sign = side === 'max' ? -1 : 1;
        const rearSide = -front as Sign;
        const parts = [
          `Groove ${show(thickness)} wide × ${show(cutDepth.get(m.part.id)!)} deep`,
          `${show(offset + Math.abs(m.box[front > 0 ? 'min' : 'max'][normal] - rear))} from the ${faceName(m, normal, rearSide)}`,
          `in the ${faceName(m, axis, faceSide)}`,
        ];
        const whole = low - m.box.min[along] <= TOLERANCE && m.box.max[along] - high <= TOLERANCE;
        if (whole || m.axes.length !== along) parts.push('full length');
        else {
          const [first, last] = m.lengthSign > 0 ? [low - m.box.min[along], high - m.box.min[along]] : [m.box.max[along] - high, m.box.max[along] - low];
          const length = extent(m.box, along);
          if (!open) parts.push(`stopped: from ${show(first)} to ${show(last)} from end A`);
          else parts.push(first <= TOLERANCE ? `open at end A and ${show(last)} long` : `open at end B and ${show(length - first)} long`);
        }
        grooves.push({ part: m.part.id, panel: id, axis, volume: cornersOf({ min: panel.box.min.map((v, i) => (open && i === 2 ? Math.min(v, low) : v)) as Vec3, max: panel.box.max }), note: parts.join(', '), slides });
      }
    }
  }
  return { placed: current, grooves, cutBack, warnings };
}
