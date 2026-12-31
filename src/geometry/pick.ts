import type { Vec3 } from '../core/model/project';
import type { Projection } from './projection';
import { cross, dot } from './transform';

export interface Pickable {
  id: string;
  /** Nine numbers per triangle, in model coordinates. */
  triangles: number[];
  /** How far it is drawn from where it belongs. */
  offset?: Vec3;
}

/** What is seen at a place on the drawing: the nearest surface to the eye. */
export function pickAt(p: Projection, [x, y]: [number, number], items: Pickable[]): string | undefined {
  const [e, f] = [p.right, p.up];
  let nearest = -Infinity;
  let found: string | undefined;
  for (const { id, triangles: t, offset } of items) {
    // Moving the thing one way is the same as moving the place looked at the other.
    const at: Vec3 = offset ?? [0, 0, 0];
    const [px, py, back] = [x - dot(at, e), -y - dot(at, f), dot(at, p.toward)];
    for (let i = 0; i < t.length; i += 9) {
      const a: Vec3 = [t[i], t[i + 1], t[i + 2]];
      const u: Vec3 = [t[i + 3] - a[0], t[i + 4] - a[1], t[i + 5] - a[2]];
      const w: Vec3 = [t[i + 6] - a[0], t[i + 7] - a[1], t[i + 8] - a[2]];
      const [ux, uy, wx, wy] = [dot(u, e), dot(u, f), dot(w, e), dot(w, f)];
      const area = ux * wy - uy * wx;
      // Seen edge-on.
      if (Math.abs(area) < 1e-9 * (1 + Math.hypot(...cross(u, w)))) continue;
      const [dx, dy] = [px - dot(a, e), py - dot(a, f)];
      const s = (dx * wy - dy * wx) / area;
      const r = (ux * dy - uy * dx) / area;
      if (s < 0 || r < 0 || s + r > 1) continue;
      const depth = dot(a, p.toward) + s * dot(u, p.toward) + r * dot(w, p.toward) + back;
      if (depth > nearest) [nearest, found] = [depth, id];
    }
  }
  return found;
}
