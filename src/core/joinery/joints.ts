import type { Box } from '../../geometry/transform';
import type { JointParams, JointType, Project, Vec3 } from '../model/project';
import { EPSILON, formatLength, inches } from '../units/units';
import { faceName, thicknessOf, widthOf, type Axis, type Connection, type Member, type Sign } from './connections';

export type End = 'A' | 'B';

/** How much a board's own joints add beyond each of its ends. */
export type Growth = Record<End, number>;
const NO_GROWTH: Growth = { A: 0, B: 0 };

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
  /** The end of b that is cut, when the joint is at one. */
  endOfB?: End;
  notesA: string[];
  notesB: string[];
  /** How much shorter than the overall length the short face of each part is. */
  shortA: number;
  shortB: number;
  hardware: Hardware[];
}

/**
 * The settings a joint type has, after filling in the ones not set by hand. For
 * dowels, `width` is the depth of the hole in a, which cannot be set.
 */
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
  socket: ['depth'],
};

export function availableTypes(c: Connection): JointType[] {
  if (c.a.round && c.kind !== 'side') return ['screws', 'dowel', 'socket'];
  if (c.a.round || c.b.round) return c.kind === 'side' ? ['screws'] : ['screws', 'dowel', 'mortise'];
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
  socket: 'Drilled socket',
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
  const behind = extent(c.a.box, c.n);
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
  } else if (type === 'socket') {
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
  if (type === 'dowel') {
    sizes.diameter = Math.min(sizes.diameter, extent(c.contact, short));
    // Leave some wood at the bottom of the hole in the other board as well.
    sizes.width = Math.min(inches(1), round((behind * 2) / 3, inches(1 / 16)));
  }
  if (type === 'dowel' || type === 'mortise' || type === 'socket') sizes.depth = Math.min(sizes.depth, through);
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

/**
 * `growth` says how much each board is lengthened by its own joints, so that
 * positions are given from the end of the board as it is actually cut.
 */
export function jointShape(
  project: Project,
  c: Connection,
  type: JointType,
  params: JointParams,
  growth?: Map<string, Growth>,
): JointShape {
  const { a, b, n, u, v, dir, face, contact } = c;
  const sizes = jointSizes(project, c, type, params);
  const show = (mm: number) => formatLength(mm, project.units);
  const far = dir > 0 ? b.box.max[n] : b.box.min[n];
  const through = Math.abs(far - face);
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

  const opposite = -dir as Sign;
  const struck = faceName(b, n, opposite);
  const grown = (m: Member) => growth?.get(m.part.id) ?? NO_GROWTH;
  /** Distances from the low and high side along an axis to each end of the board as cut. */
  const fromEnds = (m: Member, low: number, high: number) => {
    const [below, above] = [low - m.box.min[m.axes.length], m.box.max[m.axes.length] - high];
    const [fromA, fromB] = m.lengthSign > 0 ? [below, above] : [above, below];
    return [fromA + grown(m).A, fromB + grown(m).B];
  };

  /** Where an interval along one of b's cross axes falls, measured from b's end A. */
  const onB = (low: number, high: number, axis: Axis) => {
    if (b.axes.length !== axis) return '';
    const [fromA, fromB] = fromEnds(b, low, high);
    if (fromA <= inches(1 / 32)) return ' at end A';
    if (fromB <= inches(1 / 32)) return ' at end B';
    return `, ${show(fromA)} from end A`;
  };
  /** The same, for whichever of u or v is b's length. */
  const placeOnB = (ua: number, ub: number, va: number, vb: number) =>
    b.axes.length === v ? onB(va, vb, v) : onB(ua, ub, u);

  /** Where an interval falls across a board: on the centre, or from the closer side. */
  const across = (m: Member, axis: Axis, low: number, high: number) => {
    const [below, above] = [low - m.box.min[axis], m.box.max[axis] - high];
    if (Math.abs(below - above) <= inches(1 / 32)) return ', centred';
    return below < above
      ? `, ${show(below)} from the ${faceName(m, axis, -1)}`
      : `, ${show(above)} from the ${faceName(m, axis, 1)}`;
  };

  const result: JointShape = {
    volumes: [],
    holes: [],
    extend: 0,
    end,
    endOfB: c.flush === undefined ? undefined : endB(b, c.flush),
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
  /** Where cuts in b end short of its edge, because a was cut back there. */
  const stopped = () => {
    if (!a.cutBack) return '';
    const [low, high] = [v0 - Math.max(a.cutBack.min[v], b.box.min[v]), Math.min(a.cutBack.max[v], b.box.max[v]) - v1];
    if (Math.max(low, high) <= EPSILON) return '';
    return `, stopping ${show(Math.max(low, high))} short of the ${faceName(b, v, low > high ? -1 : 1)}`;
  };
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
      const centreLine = (contact.min[short] + contact.max[short]) / 2;
      const step = extent(contact, long) / sizes.count;
      const inA = sizes.width;
      for (let i = 0; i < sizes.count; i++) {
        const centre = contact.min[long] + step * (i + 0.5);
        const circle = (nv: number) =>
          Array.from({ length: 16 }, (_, k): Vec3 => {
            const angle = (k / 16) * Math.PI * 2;
            const point = at(nv, 0, 0);
            point[long] = centre + radius * Math.cos(angle);
            point[short] = centreLine + radius * Math.sin(angle);
            return point;
          });
        result.holes.push([...circle(face - dir * inA), ...circle(inward(sizes.depth))]);
      }
      const dowel = `${sizes.count} × ${show(sizes.diameter)} dowel holes`;
      const [firstHole, lastHole] = [contact.min[long] + step / 2, contact.max[long] - step / 2];
      const apart = sizes.count > 1 ? `, ${show(step)} apart` : '';
      /** Hole positions along and across the face of a board. */
      const layout = (m: Member) =>
        long === m.axes.length
          ? `, first centre ${show(fromEnds(m, firstHole, lastHole)[0])} from end A${apart}${across(m, short, centreLine, centreLine)}`
          : `${apart}, centres ${show(fromEnds(m, centreLine, centreLine)[0])} from end A${across(m, long, firstHole, lastHole)}`;
      if (c.kind === 'side') {
        const other = faceName(a, n, dir);
        const alongA = long === a.axes.length || short === a.axes.length ? layout(a) : apart;
        result.notesA.push(`${dowel}, ${show(inA)} deep in the ${other}${alongA}`);
      } else {
        result.notesA.push(`End ${end}: ${dowel}, ${show(inA)} deep${apart}`);
      }
      const alongB = long === b.axes.length || short === b.axes.length ? layout(b) : apart;
      result.notesB.push(`${dowel}, ${show(sizes.depth)} deep in the ${struck}${alongB}`);
      result.hardware.push({ name: `${show(sizes.diameter)} × ${show(inA + sizes.depth)} dowel`, count: sizes.count });
      break;
    }
    case 'dado': {
      result.volumes.push(block(face, inward(sizes.depth), u0, u1, v0, v1));
      result.extend = sizes.depth;
      const name = jointName(type, c).toLowerCase();
      const wide = b.axes.length === v ? v1 - v0 : u1 - u0;
      note(
        `sits ${show(sizes.depth)} into a ${name}`,
        `${jointName(type, c)} ${show(wide)} wide × ${show(sizes.depth)} deep${placeOnB(u0, u1, v0, v1)}, in the ${struck}`,
      );
      break;
    }
    case 'mortise': {
      const span = (axis: Axis) => (a.axes.thickness === axis ? sizes.thickness : sizes.width);
      const range = (axis: Axis): [number, number] => {
        const middle = (a.box.min[axis] + a.box.max[axis]) / 2;
        return [middle - span(axis) / 2, middle + span(axis) / 2];
      };
      const [[ua, ub], [va, vb]] = [range(u), range(v)];
      result.volumes.push(block(face, inward(sizes.depth), ua, ub, va, vb));
      result.extend = sizes.depth;
      const side = b.axes.length === u ? across(b, v, va, vb) : across(b, u, ua, ub);
      const section = `${show(sizes.thickness)} × ${show(sizes.width)}`;
      note(
        `tenon ${show(sizes.depth)} long, ${section}`,
        `Mortise ${section} × ${show(sizes.depth)} deep${placeOnB(ua, ub, va, vb)}${side}, in the ${struck}`,
      );
      break;
    }
    case 'socket': {
      const radius = thicknessOf(project, a) / 2;
      const [cu, cv] = [(a.box.min[u] + a.box.max[u]) / 2, (a.box.min[v] + a.box.max[v]) / 2];
      const circle = (nv: number) =>
        Array.from({ length: 40 }, (_, k): Vec3 => {
          const angle = (k / 40) * Math.PI * 2;
          return at(nv, cu + radius * Math.cos(angle), cv + radius * Math.sin(angle));
        });
      result.volumes.push([...circle(face), ...circle(inward(sizes.depth))]);
      result.extend = sizes.depth;
      const [alongB, acrossB, centre, crossCentre] = b.axes.length === u ? [u, v, cu, cv] : [v, u, cv, cu];
      const fromA = b.axes.length === alongB ? `, centre ${show(fromEnds(b, centre, centre)[0])} from end A` : '';
      note(
        `sits ${show(sizes.depth)} into a drilled hole`,
        `Drill ${show(radius * 2)} hole ${show(sizes.depth)} deep${fromA}${across(b, acrossB, crossCentre, crossCentre)}, in the ${struck}`,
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
      note(
        `${angle(through, u1 - u0)}° ${cut} (long ${faceName(a, u, c.flush!)})`,
        `${cornerEnd()}${angle(u1 - u0, through)}° ${cut} (long ${faceName(b, n, dir)})${stopped()}`,
      );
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
        `${cornerEnd()}${result.volumes.length} box-joint sockets ${detail}${stopped()}`,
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
        `${cornerEnd()}pins to fit ${sizes.count} tails, ${show(through)} deep${stopped()}`,
      );
      break;
    }
    case 'halflap': {
      const middle = (v0 + v1) / 2;
      result.volumes.push(block(face, far, u0, u1, middle, v1));
      result.extend = through;
      const half = show((v1 - v0) / 2);
      note(
        `half-lap ${show(through)} long, ${half} deep, in the ${faceName(a, v, -1)}`,
        `Half-lap ${show(u1 - u0)} wide, ${half} deep${placeOnB(u0, u1, v0, v1)}, in the ${faceName(b, v, 1)}`,
      );
      break;
    }
  }
  return result;
}
