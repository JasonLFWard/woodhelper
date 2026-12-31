import type { Part, Transform, Vec3 } from '../core/model/project';

/** Row-major 3×3 rotation matrix. */
export type Matrix = [Vec3, Vec3, Vec3];

const RAD = Math.PI / 180;

export function rotationMatrix([rx, ry, rz]: Vec3): Matrix {
  const [sx, cx] = [Math.sin(rx * RAD), Math.cos(rx * RAD)];
  const [sy, cy] = [Math.sin(ry * RAD), Math.cos(ry * RAD)];
  const [sz, cz] = [Math.sin(rz * RAD), Math.cos(rz * RAD)];
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
}

export function eulerFromMatrix(m: Matrix): Vec3 {
  const sy = Math.max(-1, Math.min(1, -m[2][0]));
  const clean = (radians: number) => Math.round((radians / RAD) * 1e6) / 1e6 + 0;
  if (Math.abs(sy) > 1 - 1e-9) return [clean(Math.atan2(-m[1][2], m[1][1])), clean(Math.asin(sy)), 0];
  return [clean(Math.atan2(m[2][1], m[2][2])), clean(Math.asin(sy)), clean(Math.atan2(m[1][0], m[0][0]))];
}

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function apply(m: Matrix, [x, y, z]: Vec3): Vec3 {
  return [
    m[0][0] * x + m[0][1] * y + m[0][2] * z,
    m[1][0] * x + m[1][1] * y + m[1][2] * z,
    m[2][0] * x + m[2][1] * y + m[2][2] * z,
  ];
}

/** Turns a part a quarter turn about a world axis, keeping its centre. */
export function quarterTurn(transform: Transform, axis: 0 | 1 | 2): Transform {
  const turn = rotationMatrix([axis === 0 ? 90 : 0, axis === 1 ? 90 : 0, axis === 2 ? 90 : 0]);
  const current = rotationMatrix(transform.rotation);
  const column = (i: number) => apply(turn, [current[0][i], current[1][i], current[2][i]]);
  const [a, b, c] = [column(0), column(1), column(2)];
  return {
    position: transform.position,
    rotation: eulerFromMatrix([
      [a[0], b[0], c[0]],
      [a[1], b[1], c[1]],
      [a[2], b[2], c[2]],
    ]),
  };
}

/** A point in part space (see partShape) moved into the model. */
export function toWorld(point: Vec3, part: Part, width: number, thickness: number, transform: Transform): Vec3 {
  const local: Vec3 = [point[0] - part.length / 2, point[1] - width / 2, point[2] - thickness / 2];
  const turned = apply(rotationMatrix(transform.rotation), local);
  return [turned[0] + transform.position[0], turned[1] + transform.position[1], turned[2] + transform.position[2]];
}

/** The reverse of `toWorld`. */
export function toPart(point: Vec3, part: Part, width: number, thickness: number, transform: Transform): Vec3 {
  const m = rotationMatrix(transform.rotation);
  const d = point.map((v, i) => v - transform.position[i]) as Vec3;
  const local = [0, 1, 2].map((i) => m[0][i] * d[0] + m[1][i] * d[1] + m[2][i] * d[2]);
  return [local[0] + part.length / 2, local[1] + width / 2, local[2] + thickness / 2];
}

export interface Box {
  min: Vec3;
  max: Vec3;
}

export function boundsOf(points: Vec3[]): Box {
  const axis = (pick: (...v: number[]) => number, i: number) => pick(...points.map((p) => p[i]));
  return {
    min: [axis(Math.min, 0), axis(Math.min, 1), axis(Math.min, 2)],
    max: [axis(Math.max, 0), axis(Math.max, 1), axis(Math.max, 2)],
  };
}

export const unionBoxes = (boxes: Box[]): Box => boundsOf(boxes.flatMap((b) => [b.min, b.max]));

/**
 * The extra movement along each axis that would line a face of `moving` up with
 * a face of another box, or with the floor. Only faces of boxes that are near on
 * the other two axes count.
 */
export function snapOffset(moving: Box, others: Box[], tolerance: number): Vec3 {
  return [0, 1, 2].map((axis) => {
    const targets = others
      .filter((other) =>
        [0, 1, 2].every(
          (i) =>
            i === axis || (moving.min[i] <= other.max[i] + tolerance && moving.max[i] >= other.min[i] - tolerance),
        ),
      )
      .flatMap((other) => [other.min[axis], other.max[axis]]);
    if (axis === 2) targets.push(0);
    let best = 0;
    let distance = tolerance;
    for (const target of targets) {
      for (const face of [moving.min[axis], moving.max[axis]]) {
        if (Math.abs(target - face) <= distance) {
          best = target - face;
          distance = Math.abs(best);
        }
      }
    }
    return best;
  }) as Vec3;
}
