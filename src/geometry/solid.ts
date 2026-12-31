import Module, { type ManifoldToplevel } from 'manifold-3d';
import type { Vec3 } from '../core/model/project';

let kernel: ManifoldToplevel | undefined;

/** Loads the solid-modelling code. The browser has to say where its binary is. */
export async function initSolids(wasmUrl?: string): Promise<void> {
  if (kernel) return;
  const loaded = await Module(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
  loaded.setup();
  kernel = loaded;
}

/**
 * The hull of `base`, with the `adds` joined on and the `removes` cut away.
 * Returns the corners of its triangles, nine numbers each.
 */
export function solidTriangles(base: Vec3[], adds: Vec3[][] = [], removes: Vec3[][] = []): number[] {
  if (!kernel) throw new Error('Solid modelling is not loaded');
  const { Manifold } = kernel;
  const made: InstanceType<typeof Manifold>[] = [];
  const keep = (m: InstanceType<typeof Manifold>) => (made.push(m), m);

  let solid = keep(Manifold.hull(base));
  for (const points of adds) solid = keep(solid.add(keep(Manifold.hull(points))));
  for (const points of removes) solid = keep(solid.subtract(keep(Manifold.hull(points))));

  const mesh = solid.getMesh();
  const triangles: number[] = [];
  for (const vertex of mesh.triVerts) {
    const at = vertex * mesh.numProp;
    triangles.push(mesh.vertProperties[at], mesh.vertProperties[at + 1], mesh.vertProperties[at + 2]);
  }
  for (const m of made) m.delete();
  return triangles;
}
