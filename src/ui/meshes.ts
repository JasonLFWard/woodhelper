import type { Piece } from '../core/joinery/build';
import { findStock, isRod, partSection, type Project, type Vec3 } from '../core/model/project';
import { partCorners, partFaces, rodPoints, type Corners } from '../geometry/partShape';
import { solidTriangles, type Profile } from '../geometry/solid';
import { rotationMatrix, toWorld } from '../geometry/transform';

const cache = new WeakMap<Piece, number[]>();

/** The surface of a board with its joinery, in model coordinates, nine numbers per triangle. */
export function pieceTriangles(project: Project, piece: Piece): number[] {
  let triangles = cache.get(piece);
  if (triangles) return triangles;
  // The board up to its shoulders. Tenons, fingers and tails are in `adds`; starting
  // from the longer blank they are cut from would hide them.
  const { part, transform, adds, removes } = piece;
  const { width, thickness } = partSection(part, findStock(project, part));
  const place = (point: Vec3) => toWorld(point, part, width, thickness, transform);
  const m = rotationMatrix(transform.rotation);
  const axis = (i: number): Vec3 => [m[0][i], m[1][i], m[2][i]];
  const profile: Profile | undefined = part.outline && {
    points: part.outline.points,
    height: thickness,
    origin: place([0, 0, 0]),
    axes: [axis(0), axis(1), axis(2)],
  };
  const rod = isRod(part, findStock(project, part));
  const corners: Corners = partCorners(part, width, thickness).map((x) =>
    x.map((y) => y.map(place)),
  );
  triangles =
    adds.length || removes.length || profile || rod
      ? solidTriangles(rod ? rodPoints(part, width).map(place) : corners.flat(2), adds, removes, profile)
      : partFaces(corners).flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flat());
  cache.set(piece, triangles);
  return triangles;
}
