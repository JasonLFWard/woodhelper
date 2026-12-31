import { endCut, type End, type Part, type Point, type Vec3 } from '../core/model/project';

export type { Vec3 };

/**
 * A part after end cuts and rips is always an eight-cornered block. Part space
 * is x along the length, y across the width (0 = near edge), z through the
 * thickness (0 = bottom face). corners[x][y][z] with 0 = low and 1 = high.
 */
export type Corners = Vec3[][][];

const tan = (degrees: number) => Math.tan((degrees * Math.PI) / 180);

/** Distance each corner of an end is set back from that end's long point. */
function setback(part: Part, end: End, y: number, z: number, width: number, thickness: number): number {
  const { miter, bevel } = endCut(part, end);
  const fromLongEdge = miter >= 0 ? y : width - y;
  const fromLongFace = bevel >= 0 ? z : thickness - z;
  // On a compound cut the bevel is tilted in the mitered saw's frame.
  const bevelSlope = tan(Math.abs(bevel)) / Math.cos((miter * Math.PI) / 180);
  return fromLongEdge * tan(Math.abs(miter)) + fromLongFace * bevelSlope;
}

export function partCorners(part: Part, width: number, thickness: number): Corners {
  return [0, 1].map((xi) =>
    [0, width].map((y) =>
      [0, thickness].map((z): Vec3 => {
        const back = setback(part, xi === 0 ? 'A' : 'B', y, z, width, thickness);
        return [xi === 0 ? back : part.length - back, y, z];
      }),
    ),
  );
}

/** Points round both ends of a rod, whose solid is their hull. */
export function rodPoints(part: Part, diameter: number): Vec3[] {
  const r = diameter / 2;
  return Array.from({ length: 40 }, (_, i) => {
    const angle = (i / 40) * Math.PI * 2;
    const [y, z] = [r + r * Math.cos(angle), r + r * Math.sin(angle)];
    return [
      [setback(part, 'A', y, z, diameter, diameter), y, z],
      [part.length - setback(part, 'B', y, z, diameter, diameter), y, z],
    ] as Vec3[];
  }).flat();
}

export function isInside([x, y]: Point, points: Point[]): boolean {
  let inside = false;
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length];
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside;
  });
  return inside;
}

/** Lengths of the four lengthwise edges. */
export function edgeLengths(corners: Corners): number[] {
  return [0, 1].flatMap((y) => [0, 1].map((z) => corners[1][y][z][0] - corners[0][y][z][0]));
}

type Index = [number, number, number];

/** Counter-clockwise seen from outside. */
const FACES: Index[][] = [
  [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], // end A
  [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], // end B
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], // near edge
  [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], // far edge
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], // bottom
  [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], // top
];

export function partFaces(corners: Corners): Vec3[][] {
  return FACES.map((face) => face.map(([x, y, z]) => corners[x][y][z]));
}
