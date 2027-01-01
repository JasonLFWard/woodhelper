import { isInside } from '../../geometry/partShape';
import { boundsOf, rotationMatrix, toPart, unionBoxes, type Box } from '../../geometry/transform';
import { worldCorners, type Placed } from '../design/assembly';
import { endCut, findStock, isRod, partSection, type Project, type Vec3 } from '../model/project';
import { inches } from '../units/units';

export type Axis = 0 | 1 | 2;
export type Sign = 1 | -1;

const TOLERANCE = inches(1 / 32);
// Plywood is 1/32" under its nominal size, so a side drawn flush ends up that far shy.
const FLUSH = inches(1 / 16);

export interface Member extends Placed {
  box: Box;
  /** The whole glued-up panel this board is in, or just the board, before any cutting back. */
  panelBox: Box;
  /** Where the board reached before it was cut back to let a panel slide past. */
  cutBack?: Box;
  /** The model axis each dimension of the part runs along. */
  axes: { length: Axis; width: Axis; thickness: Axis };
  /** Whether the part's end B is towards the high side of its length axis. */
  lengthSign: Sign;
  widthSign: Sign;
  thicknessSign: Sign;
  /** Sits square to the model, so that it can be measured and joined. */
  aligned: boolean;
  /** Which ends are cut square; joints need that. */
  squareEnds: { A: boolean; B: boolean };
  /** A rod, round along its length. */
  round: boolean;
  /** Cut to an outline, so only its two faces are flat. */
  shaped: boolean;
}

/**
 * corner: the end of a meets the face of b, flush with b's end, as in a box.
 * frame: two boards in one plane meeting at a corner.
 * tee: the end of a meets b anywhere else.
 * side: faces or edges touching.
 */
export type ConnectionKind = 'corner' | 'frame' | 'tee' | 'side';

export interface Connection {
  id: string;
  a: Member;
  b: Member;
  kind: ConnectionKind;
  /** Both boards lie in the same plane with the same thickness. */
  coplanar: boolean;
  /** From a into b. */
  n: Axis;
  u: Axis;
  v: Axis;
  dir: Sign;
  /** Where a's end meets b. */
  face: number;
  /** The area in contact, flat along n. */
  contact: Box;
  /** The side along u on which a is flush with the end of b, if it is. */
  flush?: Sign;
}

const size = (box: Box, axis: Axis) => box.max[axis] - box.min[axis];
const near = (x: number, y: number, tolerance = TOLERANCE) => Math.abs(x - y) <= tolerance;

export function member(project: Project, placed: Placed): Member {
  const matrix = rotationMatrix(placed.transform.rotation);
  const along = (local: number) => {
    const axis = [0, 1, 2].find((world) => Math.abs(matrix[world][local]) > 0.999) as Axis | undefined;
    return { axis, sign: (axis !== undefined && matrix[axis][local] > 0 ? 1 : -1) as Sign };
  };
  const [length, width, thickness] = [along(0), along(1), along(2)];
  const ends = [endCut(placed.part, 'A'), endCut(placed.part, 'B')];
  const box = boundsOf(worldCorners(project, placed));
  return {
    ...placed,
    box,
    panelBox: box,
    axes: { length: length.axis ?? 0, width: width.axis ?? 1, thickness: thickness.axis ?? 2 },
    lengthSign: length.sign,
    widthSign: width.sign,
    thicknessSign: thickness.sign,
    aligned: length.axis !== undefined && width.axis !== undefined,
    squareEnds: { A: !ends[0].miter && !ends[0].bevel, B: !ends[1].miter && !ends[1].bevel },
    round: isRod(placed.part, findStock(project, placed.part)),
    shaped: placed.part.outline !== undefined,
  };
}

/** Whether a point on a face of a shaped part is on the part itself. */
function isOnShape(project: Project, m: Member, point: Vec3): boolean {
  if (!m.part.outline) return true;
  const { width, thickness } = partSection(m.part, findStock(project, m.part));
  const [x, y] = toPart(point, m.part, width, thickness, m.transform);
  return isInside([x, y], m.part.outline.points);
}

function contactOf(project: Project, first: Member, second: Member): Connection | undefined {
  if (first.part.panel && first.part.panel === second.part.panel) return;
  let n: Axis | undefined;
  for (const axis of [0, 1, 2] as Axis[]) {
    const overlap = Math.min(first.box.max[axis], second.box.max[axis]) - Math.max(first.box.min[axis], second.box.min[axis]);
    if (overlap < -TOLERANCE) return;
    if (overlap <= TOLERANCE) {
      // Meeting along two axes is only an edge or a point.
      if (n !== undefined) return;
      n = axis;
    }
  }
  if (n === undefined) return;

  for (const [m, other] of [[first, second], [second, first]]) {
    if (m.shaped && m.axes.thickness !== n) return;
    const towards = m.box.max[n] - TOLERANCE <= other.box.min[n] ? 1 : -1;
    if (m.axes.length === n && !m.squareEnds[towards === m.lengthSign ? 'B' : 'A']) return;
  }
  const firstEnds = first.axes.length === n;
  const secondEnds = second.axes.length === n;
  const [a, b] = secondEnds && !firstEnds ? [second, first] : [first, second];
  const hasEnd = firstEnds !== secondEnds;
  const dir: Sign = a.box.max[n] - TOLERANCE <= b.box.min[n] ? 1 : -1;
  const face = dir > 0 ? a.box.max[n] : a.box.min[n];
  const others = ([0, 1, 2] as Axis[]).filter((i) => i !== n);
  // u runs along b's length where that is possible.
  const u = others.find((i) => i === b.axes.length) ?? others[0];
  const v = others.find((i) => i !== u)!;

  const contact: Box = {
    min: [0, 1, 2].map((i) => (i === n ? face : Math.max(a.box.min[i], b.box.min[i]))) as Box['min'],
    max: [0, 1, 2].map((i) => (i === n ? face : Math.min(a.box.max[i], b.box.max[i]))) as Box['max'],
  };

  const centre = contact.min.map((v, i) => (v + contact.max[i]) / 2) as Vec3;
  if (!isOnShape(project, first, centre) || !isOnShape(project, second, centre)) return;

  const plain = [a, b].every((m) => !m.round && !m.shaped) && b.squareEnds.A && b.squareEnds.B;
  let kind: ConnectionKind = hasEnd ? 'tee' : 'side';
  let flush: Sign | undefined;
  const coplanar = hasEnd && a.axes.thickness === b.axes.thickness && near(size(a.box, a.axes.thickness), size(b.box, b.axes.thickness));
  if (hasEnd && plain && b.axes.length === u) {
    if (near(a.box.max[u], b.box.max[u], FLUSH)) flush = 1;
    else if (near(a.box.min[u], b.box.min[u], FLUSH)) flush = -1;
    if (flush !== undefined) {
      // A glued-up panel is as wide as all its boards together.
      const sameWidth = near(a.panelBox.min[v], b.panelBox.min[v]) && near(a.panelBox.max[v], b.panelBox.max[v]);
      if (a.axes.thickness === u && b.axes.thickness === n && sameWidth) kind = 'corner';
      else if (coplanar && b.axes.width === n) kind = 'frame';
    }
  }

  return { id: `${a.part.id}|${b.part.id}`, a, b, kind, coplanar, n, u, v, dir, face, contact, flush };
}

/**
 * Every place where two parts touch. A board in `cutBack` still makes the corners
 * it made at its full width, so cutting it back does not undo its joints.
 */
export function findConnections(project: Project, placed: Placed[], cutBack?: Map<string, Box>): Connection[] {
  const members = placed.map((p) => ({ ...member(project, p), cutBack: cutBack?.get(p.part.id) })).filter((m) => m.aligned);
  const fullBox = (m: Member) => m.cutBack ?? m.box;
  for (const m of members) {
    m.panelBox = m.part.panel ? unionBoxes(members.filter((o) => o.part.panel === m.part.panel).map(fullBox)) : fullBox(m);
  }
  return members.flatMap((first, i) =>
    members.slice(i + 1).flatMap((second) => contactOf(project, first, second) ?? []),
  );
}

/** What the side of a board facing one way along a model axis is called on the cut list. */
export function faceName(m: Member, axis: Axis, side: Sign): string {
  if (m.axes.length === axis) return side === m.lengthSign ? 'end B' : 'end A';
  if (m.axes.width === axis) return side === m.widthSign ? 'far edge' : 'near edge';
  return side === m.thicknessSign ? 'top face' : 'bottom face';
}

/** Thickness of a part, for sizing joints. */
export const thicknessOf = (project: Project, m: Member) => partSection(m.part, findStock(project, m.part)).thickness;
export const widthOf = (project: Project, m: Member) => partSection(m.part, findStock(project, m.part)).width;
