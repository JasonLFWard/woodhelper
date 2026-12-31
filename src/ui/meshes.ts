import type { Piece } from '../core/joinery/build';
import { findStock, partSection, type Project, type Vec3 } from '../core/model/project';
import { partCorners, partFaces, type Corners } from '../geometry/partShape';
import { solidTriangles } from '../geometry/solid';
import { toWorld } from '../geometry/transform';

const cache = new WeakMap<Piece, number[]>();

/** The surface of a board with its joinery, in model coordinates, nine numbers per triangle. */
export function pieceTriangles(project: Project, piece: Piece): number[] {
  let triangles = cache.get(piece);
  if (triangles) return triangles;
  const { cut, cutTransform, adds, removes } = piece;
  const { width, thickness } = partSection(cut, findStock(project, cut));
  const corners: Corners = partCorners(cut, width, thickness).map((x) =>
    x.map((y) => y.map((point): Vec3 => toWorld(point, cut, width, thickness, cutTransform))),
  );
  triangles =
    adds.length || removes.length
      ? solidTriangles(corners.flat(2), adds, removes)
      : partFaces(corners).flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flat());
  cache.set(piece, triangles);
  return triangles;
}
