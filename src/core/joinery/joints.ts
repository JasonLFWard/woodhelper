import type { Box } from '../../geometry/transform';
import type { JointParams, JointType, Project, Vec3 } from '../model/project';
import { EPSILON, formatLength, inches } from '../units/units';
import { thicknessOf, widthOf, type Axis, type Connection, type Member } from './connections';

export type End = 'A' | 'B';

export interface Hardware {
  name: string;
  count: number;
}

export interface JointShape {
  /** Added to a and removed from b. Each is the hull of its points. */
  volumes: Vec3[][];
  /** Drilled out of both. */
  holes: Vec3[][];
  /** How much longer a must be cut, and at which end. */
  extend: number;
  end: End;
  notesA: string[];
  notesB: string[];
  /** How much shorter than the overall length the short face of each part is. */
  shortA: number;
  shortB: number;
  hardware: Hardware[];
}

/** The settings a joint type has, after filling in the ones not set by hand. */
export type Sizes = Required<JointParams>;

export const PARAMS: Record<JointType, (keyof JointParams)[]> = {
  screws: ['count'],
  pocket: ['count'],
  dowel: ['count', 'diameter', 'depth'],
  dado: ['depth'],
  mortise: ['depth', 'thickness', 'width'],
  miter: [],
  box: ['count'],
  dovetail: ['count', 'slope'],
  halflap: [],
};

export function availableTypes(c: Connection): JointType[] {
  switch (c.kind) {
    case 'corner':
      return ['screws', 'pocket', 'dowel', 'dado', 'miter', 'box', 'dovetail'];
    case 'frame':
      return ['screws', 'pocket', 'dowel', 'mortise', 'miter', 'halflap'];
    case 'tee':
      return ['screws', 'pocket', 'dowel', 'dado', 'mortise', ...(c.coplanar ? (['halflap'] as const) : [])];
    case 'side':
      return ['screws', 'dowel'];
  }
}

const NAMES: Record<JointType, string> = {
  screws: 'Screws',
  pocket: 'Pocket screws',
  dowel: 'Dowels',
  dado: 'Dado',
  mortise: 'Mortise and tenon',
  miter: 'Miter',
  box: 'Box joint',
  dovetail: 'Dovetail',
  halflap: 'Half-lap',
};

/** A dado at the very end of a board is called a rabbet. */
export const jointName = (type: JointType, c: Connection) =>
  type === 'dado' && c.flush !== undefined ? 'Rabbet' : NAMES[type];

const extent = (box: Box, axis: Axis) => box.max[axis] - box.min[axis];
const round = (value: number, step: number) => Math.max(step, Math.round(value / step) * step);
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The longer and shorter directions across the contact area. */
function spread(c: Connection): [Axis, Axis] {
  return extent(c.contact, c.u) >= extent(c.contact, c.v) ? [c.u, c.v] : [c.v, c.u];
}

export function jointSizes(project: Project, c: Connection, type: JointType, params: JointParams): Sizes {
  const [long, short] = spread(c);
  const through = extent(c.b.box, c.n);
  const ta = thicknessOf(project, c.a);
  const tb = thicknessOf(project, c.b);
  const overlap = extent(c.contact, c.v);
  const sizes: Sizes = { depth: 0, width: 0, thickness: 0, diameter: 0, count: 0, slope: 8 };

  if (type === 'screws' || type === 'pocket') {
    sizes.count = Math.max(2, Math.ceil(extent(c.contact, long) / inches(6)));
  } else if (type === 'dowel') {
    const most = Math.min(ta, tb, extent(c.contact, short)) / 2;
    sizes.diameter = inches([0.5, 0.375, 0.25].find((d) => inches(d) <= most + EPSILON) ?? 0.25);
    sizes.count = Math.max(2, Math.round(extent(c.contact, long) / inches(4)));
    sizes.depth = Math.min(inches(1), round((through * 2) / 3, inches(1 / 16)));
  } else if (type === 'dado') {
    sizes.depth = Math.min(inches(0.25), round(through / 2, inches(1 / 32)));
  } else if (type === 'mortise') {
    const width = widthOf(project, c.a);
    sizes.depth = Math.min(inches(1.5), round((through * 2) / 3, inches(1 / 16)));
    sizes.thickness = Math.max(inches(0.25), round(ta / 3, inches(1 / 16)));
    sizes.width = width - 2 * Math.min(inches(0.5), round(width / 8, inches(1 / 8)));
  } else if (type === 'box') {
    // Fingers about as wide as the board is thick, and an odd number of them.
    const fingers = Math.max(3, Math.round(overlap / tb));
    sizes.count = fingers % 2 ? fingers : fingers + 1;
  } else if (type === 'dovetail') {
    sizes.count = Math.max(1, Math.round(overlap / (tb * 2.5)));
  }

  for (const key of PARAMS[type]) {
    const value = params[key];
    if (value !== undefined) sizes[key] = value;
  }
  // Keep hand-set sizes physically possible.
  sizes.count = clamp(Math.round(sizes.count), type === 'box' ? 2 : 1, 60);
  if (type === 'dado') sizes.depth = Math.min(sizes.depth, through * 0.75);
  if (type === 'dowel' || type === 'mortise') sizes.depth = Math.min(sizes.depth, through);
  if (type === 'mortise') {
    sizes.thickness = Math.min(sizes.thickness, ta);
    sizes.width = Math.min(sizes.width, widthOf(project, c.a));
  }
  return sizes;
}

/** Screw lengths that suit common thicknesses. */
function pocketScrew(thickness: number): number {
  if (thickness <= inches(0.55)) return inches(1);
  return thickness <= inches(1) ? inches(1.25) : inches(2.5);
}

export function jointShape(project: Project, c: Connection, type: JointType, params: JointParams): JointShape {
  const { a, b, n, u, v, dir, face, contact } = c;
  const sizes = jointSizes(project, c, type, params);
  const show = (mm: number) => formatLength(mm, project.units);
  const through = extent(b.box, n);
  const far = face + dir * through;
  const [u0, u1, v0, v1] = [contact.min[u], contact.max[u], contact.min[v], contact.max[v]];
  const end: End = dir * a.lengthSign > 0 ? 'B' : 'A';
  const endB = (m: Member, side: number): End => (side * m.lengthSign > 0 ? 'B' : 'A');

  const at = (nv: number, uv: number, vv: number): Vec3 => {
    const point: Vec3 = [0, 0, 0];
    point[n] = nv;
    point[u] = uv;
    point[v] = vv;
    return point;
  };
  const block = (n0: number, n1: number, ua: number, ub: number, va: number, vb: number): Vec3[] =>
    [n0, n1].flatMap((x) => [ua, ub].flatMap((y) => [va, vb].map((z) => at(x, y, z))));

  /** Where an interval along one of b's cross axes falls, measured from b's end A. */
  const onB = (low: number, high: number, axis: Axis) => {
    const [bLow, bHigh] = [b.box.min[axis], b.box.max[axis]];
    if (b.axes.length !== axis) return '';
    const fromA = b.lengthSign > 0 ? low - bLow : bHigh - high;
    const fromB = b.lengthSign > 0 ? bHigh - high : low - bLow;
    if (fromA <= inches(1 / 32)) return ' at end A';
    if (fromB <= inches(1 / 32)) return ' at end B';
    return `, ${show(fromA)} from end A`;
  };
  /** The same, for whichever of u or v is b's length. */
  const placeOnB = (ua: number, ub: number, va: number, vb: number) =>
    b.axes.length === v ? onB(va, vb, v) : onB(ua, ub, u);

  const result: JointShape = {
    volumes: [],
    holes: [],
    extend: 0,
    end,
    notesA: [],
    notesB: [],
    shortA: 0,
    shortB: 0,
    hardware: [],
  };
  const note = (forA: string, forB?: string) => {
    result.notesA.push(`End ${end}: ${forA}`);
    if (forB) result.notesB.push(forB);
  };
  const cornerEnd = () => `End ${endB(b, c.flush!)}: `;
  const inward = (depth: number) => face + dir * depth;

  switch (type) {
    case 'screws': {
      const length =
        c.kind === 'side'
          ? Math.min(extent(a.box, n) + through - inches(0.25), through + inches(1))
          : Math.ceil((through + inches(1)) / inches(0.25)) * inches(0.25);
      result.hardware.push({ name: `${show(length)} wood screw`, count: sizes.count });
      break;
    }
    case 'pocket': {
      const length = pocketScrew(thicknessOf(project, a));
      result.hardware.push({ name: `${show(length)} pocket screw`, count: sizes.count });
      note(`${sizes.count} pocket holes`);
      break;
    }
    case 'dowel': {
      const [long, short] = spread(c);
      const radius = sizes.diameter / 2;
      const middle = (contact.min[short] + contact.max[short]) / 2;
      const step = extent(contact, long) / sizes.count;
      const inA = inches(1);
      for (let i = 0; i < sizes.count; i++) {
        const centre = contact.min[long] + step * (i + 0.5);
        const circle = (nv: number) =>
          Array.from({ length: 16 }, (_, k): Vec3 => {
            const angle = (k / 16) * Math.PI * 2;
            const point = at(nv, 0, 0);
            point[long] = centre + radius * Math.cos(angle);
            point[short] = middle + radius * Math.sin(angle);
            return point;
          });
        result.holes.push([...circle(face - dir * inA), ...circle(inward(sizes.depth))]);
      }
      const dowel = `${sizes.count} × ${show(sizes.diameter)} dowel holes`;
      const where =
        long === b.axes.length ? onB(contact.min[long], contact.max[long], long) : onB(contact.min[short], contact.max[short], short);
      result.notesA.push(c.kind === 'side' ? `${dowel}, ${show(inA)} deep` : `End ${end}: ${dowel}, ${show(inA)} deep`);
      result.notesB.push(`${dowel}, ${show(sizes.depth)} deep${where}`);
      result.hardware.push({ name: `${show(sizes.diameter)} × ${show(inA + sizes.depth)} dowel`, count: sizes.count });
      break;
    }
    case 'dado': {
      result.volumes.push(block(face, inward(sizes.depth), u0, u1, v0, v1));
      result.extend = sizes.depth;
      const name = jointName(type, c).toLowerCase();
      const across = b.axes.length === v ? v1 - v0 : u1 - u0;
      note(
        `sits ${show(sizes.depth)} into a ${name}`,
        `${jointName(type, c)} ${show(across)} wide × ${show(sizes.depth)} deep${placeOnB(u0, u1, v0, v1)}`,
      );
      break;
    }
    case 'mortise': {
      const across = (axis: Axis) => (a.axes.thickness === axis ? sizes.thickness : sizes.width);
      const range = (axis: Axis): [number, number] => {
        const middle = (a.box.min[axis] + a.box.max[axis]) / 2;
        return [middle - across(axis) / 2, middle + across(axis) / 2];
      };
      const [[ua, ub], [va, vb]] = [range(u), range(v)];
      result.volumes.push(block(face, inward(sizes.depth), ua, ub, va, vb));
      result.extend = sizes.depth;
      const section = `${show(sizes.thickness)} × ${show(sizes.width)}`;
      note(
        `tenon ${show(sizes.depth)} long, ${section}`,
        `Mortise ${section} × ${show(sizes.depth)} deep${placeOnB(ua, ub, va, vb)}`,
      );
      break;
    }
    case 'miter': {
      // Cut from the inside corner to the outside corner.
      const [outer, inner] = c.flush! > 0 ? [u1, u0] : [u0, u1];
      result.volumes.push([v0, v1].flatMap((z) => [at(face, inner, z), at(face, outer, z), at(far, outer, z)]));
      result.extend = through;
      result.shortA = through;
      result.shortB = u1 - u0;
      const angle = (run: number, over: number) => Math.round((Math.atan(run / over) * 1800) / Math.PI) / 10;
      const cut = c.kind === 'corner' ? 'bevel' : 'miter';
      note(`${angle(through, u1 - u0)}° ${cut}`, `${cornerEnd()}${angle(u1 - u0, through)}° ${cut}`);
      break;
    }
    case 'box': {
      const finger = (v1 - v0) / sizes.count;
      for (let i = 0; i < sizes.count; i += 2) {
        result.volumes.push(block(face, far, u0, u1, v0 + i * finger, v0 + (i + 1) * finger));
      }
      result.extend = through;
      const detail = `${show(finger)} wide, ${show(through)} deep`;
      note(
        `${result.volumes.length} box-joint fingers ${detail}`,
        `${cornerEnd()}${result.volumes.length} box-joint sockets ${detail}`,
      );
      break;
    }
    case 'dovetail': {
      // Tails are twice as wide as the pins, measured half way up the slope.
      const unit = (v1 - v0) / (3 * sizes.count + 1);
      const flare = Math.min(through / sizes.slope, unit) / 2;
      for (let i = 0; i < sizes.count; i++) {
        const centre = v0 + unit * (2 + 3 * i);
        result.volumes.push(
          [u0, u1].flatMap((y) => [
            at(face, y, centre - unit + flare),
            at(face, y, centre + unit - flare),
            at(far, y, centre + unit + flare),
            at(far, y, centre - unit - flare),
          ]),
        );
      }
      result.extend = through;
      note(
        `${sizes.count} dovetail tails, 1:${sizes.slope}, ${show(through)} deep`,
        `${cornerEnd()}pins to fit ${sizes.count} tails, ${show(through)} deep`,
      );
      break;
    }
    case 'halflap': {
      const middle = (v0 + v1) / 2;
      result.volumes.push(block(face, far, u0, u1, middle, v1));
      result.extend = through;
      const half = show((v1 - v0) / 2);
      note(
        `half-lap ${show(through)} long, ${half} deep`,
        `Half-lap ${show(u1 - u0)} wide, ${half} deep${placeOnB(u0, u1, v0, v1)}`,
      );
      break;
    }
  }
  return result;
}
