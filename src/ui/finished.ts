import type { Piece } from '../core/joinery/build';
import { findStock, isRod, partSection, type Point, type Project, type Vec3 } from '../core/model/project';
import { cross, dot, toPart } from '../geometry/transform';
import { pieceTriangles } from './meshes';

/** A finished board seen square on to its face, as SVG paths in mm from the corner of its blank. */
export interface FinishedView {
  /** Which face is towards you: the one with more cut into it. */
  face: 'top' | 'bottom';
  body: string;
  /** Floors of grooves and rabbets, and sloping ends. */
  recessed: string;
  edges: string;
  /** Edges on the underside or inside the board. */
  hidden: string;
}

interface Facet {
  points: Vec3[];
  normal: Vec3;
}

/** Creases gentler than this are only the flats of a round hole or rod. */
const CREASE = Math.cos((30 * Math.PI) / 180);
const LEVEL = 0.01;
const NUDGE = 0.05;

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function facet(points: Vec3[]): Facet | undefined {
  const normal = cross(minus(points[1], points[0]), minus(points[2], points[0]));
  const length = Math.hypot(...normal);
  return length < 1e-6 ? undefined : { points, normal: normal.map((v) => v / length) as Vec3 };
}

const areaOf = ({ points: [a, b, c] }: Facet) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
const middle = (points: Vec3[]) => [0, 1, 2].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length) as Vec3;

/** Whether wood lies over a point, given the surfaces that face up. */
function isCovered([x, y, z]: Vec3, up: Facet[]): boolean {
  return up.some(({ points, normal }) => {
    const inside = points.every((p, i) => {
      const q = points[(i + 1) % 3];
      return (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) >= 0;
    });
    if (!inside) return false;
    const [p] = points;
    return p[2] - (normal[0] * (x - p[0]) + normal[1] * (y - p[1])) / normal[2] > z + NUDGE * 2;
  });
}

const cache = new WeakMap<Piece, FinishedView>();

export function finishedView(project: Project, piece: Piece): FinishedView {
  const known = cache.get(piece);
  if (known) return known;
  const stock = findStock(project, piece.cut);
  const { width, thickness } = partSection(piece.cut, stock);
  const round = isRod(piece.cut, stock);

  const flat = pieceTriangles(project, piece);
  const corners: Vec3[] = [];
  for (let i = 0; i < flat.length; i += 3) {
    corners.push(toPart([flat[i], flat[i + 1], flat[i + 2]], piece.cut, width, thickness, piece.cutTransform));
  }
  const facetsOf = (points: Vec3[]) =>
    Array.from({ length: points.length / 3 }, (_, i) => facet(points.slice(i * 3, i * 3 + 3))).filter((f) => f !== undefined);
  const recessesOf = (up: Facet[]) =>
    round ? [] : up.filter((f) => middle(f.points)[2] < thickness - NUDGE && !isCovered(middle(f.points), up));
  const upward = (facets: Facet[]) => facets.filter((f) => f.normal[2] > LEVEL);
  const cutAway = (facets: Facet[]) => recessesOf(upward(facets)).reduce((sum, f) => sum + areaOf(f), 0);

  // Rolled over along its length, which is a half turn and so not a mirror image.
  const rolled = corners.map(([x, y, z]): Vec3 => [x, width - y, thickness - z]);
  const [asIs, over] = [facetsOf(corners), facetsOf(rolled)];
  const turn = cutAway(over) > cutAway(asIs) + 1;
  const facets = turn ? over : asIs;
  const up = upward(facets);

  // Width runs up the page when the face is towards you, and SVG counts down.
  const at = ([x, y]: Vec3 | Point) => `${+x.toFixed(2)} ${+(width - y).toFixed(2)}`;
  const fill = (list: Facet[]) => list.map(({ points }) => `M${points.map(at).join('L')}Z`).join('');

  const shared = new Map<string, { ends: [Vec3, Vec3]; normals: Vec3[] }>();
  const name = (p: Vec3) => p.map((v) => Math.round(v * 100)).join(' ');
  for (const { points, normal } of facets) {
    points.forEach((p, i) => {
      const q = points[(i + 1) % 3];
      const key = [name(p), name(q)].sort().join('|');
      const edge = shared.get(key) ?? { ends: [p, q], normals: [] };
      edge.normals.push(normal);
      shared.set(key, edge);
    });
  }
  const edges = new Set<string>();
  const hidden = new Set<string>();
  for (const { ends: [p, q], normals } of shared.values()) {
    const crease = normals.length < 2 || normals.some((n) => dot(n, normals[0]) <= CREASE);
    // Where a rod or a round hole turns away from view.
    const horizon = normals.some((n) => n[2] > LEVEL) && normals.some((n) => n[2] < -LEVEL);
    if (!crease && !horizon) continue;
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const length = Math.hypot(dx, dy);
    // Edges that run straight down are only a point from here.
    if (length < NUDGE) continue;
    const [x, y, z] = middle([p, q]);
    const [nx, ny] = [(-dy / length) * NUDGE, (dx / length) * NUDGE];
    const seen = !isCovered([x + nx, y + ny, z], up) || !isCovered([x - nx, y - ny, z], up);
    (seen ? edges : hidden).add(`M${[at(p), at(q)].sort().join('L')}`);
  }

  const view: FinishedView = {
    face: turn ? 'bottom' : 'top',
    body: fill(up),
    recessed: fill(recessesOf(up)),
    edges: [...edges].join(''),
    hidden: [...hidden].filter((line) => !edges.has(line)).join(''),
  };
  cache.set(piece, view);
  return view;
}
