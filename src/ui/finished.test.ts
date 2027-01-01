import { beforeAll, describe, expect, it } from 'vitest';
import { buildProject } from '../core/joinery/build';
import { createPart, createProject, createShape, withEndCut, type JointType, type Project, type Vec3 } from '../core/model/project';
import { inches } from '../core/units/units';
import { initSolids } from '../geometry/solid';
import { finishedView } from './finished';

beforeAll(() => initSolids());

const cabinet = (type?: JointType, inset = false): Project => {
  const shape = { ...createShape([0, 0, 0], [24, 12, 30].map(inches) as Vec3, 'C'), id: 'C', build: 'cabinet' as const };
  const project = { ...createProject(), shapes: [shape] };
  const corners = buildProject(project).connections.filter((c) => c.kind === 'corner');
  return {
    ...project,
    joints: type ? corners.map((c) => ({ a: c.a.part.id, b: c.b.part.id, type, params: {} })) : [],
    insets: inset ? [{ part: 'C:back', offset: inches(0.25), depth: inches(0.25) }] : [],
  };
};
const viewOf = (project: Project, id: string) => {
  const piece = buildProject(project).pieces.find((p) => p.part.id === id)!;
  return { piece, view: finishedView(project, piece) };
};
const polygons = (path: string) =>
  path.split('M').filter(Boolean).map((p) => p.replace('Z', '').split('L').map((xy) => xy.split(' ').map(Number)));
/** Square inches covered, for triangles that do not overlap. */
const area = (path: string) =>
  polygons(path).reduce((sum, [a, b, c]) => sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, 0) / 25.4 ** 2;

describe('finished pieces on the cutting diagrams', () => {
  it('are plain rectangles when nothing is cut into them', () => {
    const { piece, view } = viewOf(cabinet(), 'C:top');
    expect(area(view.body)).toBeCloseTo((piece.cut.length * piece.cut.width!) / 25.4 ** 2, 1);
    expect(view.recessed + view.hidden).toBe('');
    expect(polygons(view.edges)).toHaveLength(4);
  });

  it.each(['box', 'dovetail'] as const)('have the gaps of a %s joint cut out, within the blank', (type) => {
    const { piece, view } = viewOf(cabinet(type), 'C:top');
    expect(area(view.body)).toBeLessThan((piece.cut.length * piece.cut.width!) / 25.4 ** 2 - 1);
    const points = polygons(view.edges).flat();
    expect(Math.min(...points.map((p) => p[0]))).toBeCloseTo(0, 1);
    expect(Math.max(...points.map((p) => p[0]))).toBeCloseTo(piece.cut.length, 1);
  });

  it('show grooves and rabbets on the face they are cut in', () => {
    const { piece, view } = viewOf(cabinet('dado', true), 'C:left side');
    const note = piece.notes.find((n) => n.startsWith('Groove'))!;
    expect(note).toContain(`in the ${view.face} face`);
    // Two rabbets the width of the board, and a groove between them.
    expect(area(view.recessed)).toBeGreaterThan(20);
    expect(area(view.recessed)).toBeLessThan(28);
    // Seen from above, the far edge is at the top of the page, and from below at the bottom.
    const groove = polygons(view.recessed).flat().filter(([x]) => x > inches(5) && x < inches(25));
    const all = polygons(view.recessed).filter((t) => Math.max(...t.map((p) => p[0])) - Math.min(...t.map((p) => p[0])) > inches(10)).flat();
    const y = [...groove, ...all].reduce((sum, p) => sum + p[1], 0) / (groove.length + all.length);
    const atTop = y < piece.cut.width! / 2;
    expect(atTop).toBe((view.face === 'top') === note.includes('far edge'));
  });

  it('dash the dowel holes inside', () => {
    const { view } = viewOf(cabinet('dowel'), 'C:top');
    // The sides of each hole, an inch long, and not just its far end.
    const long = polygons(view.hidden).filter(([p, q]) => Math.abs(Math.abs(p[0] - q[0]) - inches(1)) < 0.1);
    expect(long).toHaveLength(12);
    expect(view.recessed).toBe('');
  });

  it('follow an angled end', () => {
    const project = createProject();
    const stock = project.stock.find((s) => s.id === '1x4')!;
    const part = withEndCut(createPart(stock, 'Rail'), { type: 'endCut', end: 'B', miter: 45, bevel: 0 });
    project.parts.push(part);
    const { view } = viewOf(project, part.id);
    // Long along the near edge, which is the bottom of the page.
    const points = polygons(view.body).flat();
    const reach = (edge: number) => Math.max(...points.filter((p) => Math.abs(p[1] - edge) < 0.1).map((p) => p[0]));
    const width = Math.max(...points.map((p) => p[1]));
    expect(reach(width) - reach(0)).toBeCloseTo(width, 0);
  });
});
