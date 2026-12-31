import type { Point, Vec3 } from '../core/model/project';
import { dot } from './transform';

export type ViewName = '3d' | 'front' | 'top' | 'side';
type Axis = 0 | 1 | 2;

/** A way of looking at the model without perspective, so sizes stay true. */
export interface Projection {
  right: Vec3;
  up: Vec3;
  /** From the model to the eye. */
  toward: Vec3;
}

/** Degrees round from the front, and up from level. */
export type Orbit = [number, number];

/**
 * h and v are the axes things are drawn and dragged on, and depth the remaining
 * one: across, up and into the screen when square on, and the floor in 3D.
 */
export const PLANES: Record<ViewName, { label: string; title: string; h: Axis; v: Axis; depth: Axis; orbit?: Orbit }> = {
  '3d': { label: '3D', title: 'Look from any side', h: 0, v: 1, depth: 2 },
  front: { label: 'Front (XZ)', title: 'Square on from the front', h: 0, v: 2, depth: 1, orbit: [0, 0] },
  top: { label: 'Top (XY)', title: 'Straight down', h: 0, v: 1, depth: 2, orbit: [0, 90] },
  side: { label: 'Side (YZ)', title: 'Square on from the right', h: 1, v: 2, depth: 0, orbit: [90, 0] },
};
export const VIEW_NAMES = Object.keys(PLANES) as ViewName[];

export function projection(view: ViewName, orbit: Orbit): Projection {
  const [round, above] = (PLANES[view].orbit ?? orbit).map((d) => (d * Math.PI) / 180);
  const clean = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);
  const [sr, cr, sa, ca] = [Math.sin(round), Math.cos(round), Math.sin(above), Math.cos(above)].map(clean);
  return { right: [cr, sr, 0], up: [-sr * sa, cr * sa, ca], toward: [sr * ca, -cr * ca, sa] };
}

/** Drawing coordinates: across, and down as on a screen. */
export const project = (p: Projection, point: Vec3): Point => [dot(point, p.right), -dot(point, p.up)];

/** The point on the plane of two axes, through the origin, that is seen at a place on the drawing. */
export function unproject(p: Projection, [x, y]: Point, h: Axis, v: Axis): Point {
  const [a, b, c, d] = [p.right[h], p.right[v], p.up[h], p.up[v]];
  const det = a * d - b * c;
  return [(x * d + y * b) / det, (-y * a - x * c) / det];
}

/** The outline round some points, for filling and clicking. */
export function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const kept: Point[] = [];
    for (const p of list) {
      while (kept.length > 1) {
        const [a, b] = [kept[kept.length - 2], kept[kept.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
        kept.pop();
      }
      kept.push(p);
    }
    return kept.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
