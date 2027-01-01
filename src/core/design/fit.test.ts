import { describe, expect, it } from 'vitest';
import { unionBoxes } from '../../geometry/transform';
import { cutList } from '../cutlist/cutlist';
import { buildProject } from '../joinery/build';
import { availableTypes } from '../joinery/joints';
import { instructions } from '../instructions/instructions';
import { createPart, createProject, createShape, type Project, type Shape, type Vec3 } from '../model/project';
import { parseProject } from '../model/serialize';
import { inches } from '../units/units';
import { assemblyParts, placedBounds } from './assembly';
import { fitTogether } from './fit';
import { backPanel } from './inset';

const inch = (...v: number[]) => v.map(inches) as Vec3;
const piece = (id: string, position: Vec3, size: Vec3, changes: Partial<Shape> = {}): Shape => ({
  ...createShape(inch(...position), inch(...size), id),
  id,
  ...changes,
});
const withShapes = (...shapes: Shape[]): Project => ({ ...createProject(), shapes });
const kinds = (project: Project) =>
  Object.fromEntries(buildProject(project).connections.map((c) => [`${c.a.shapeId}-${c.b.shapeId}`, c.kind]));
const envelope = (project: Project, id?: string) => {
  const box = unionBoxes(assemblyParts(project).filter((p) => !id || p.shapeId === id).map((p) => placedBounds(project, p)));
  return [...box.min, ...box.max].map((v) => +(v / 25.4).toFixed(3) + 0);
};

describe('pieces drawn touching are built touching', () => {
  it('when plywood is thinner than its name', () => {
    const project = withShapes(
      piece('L', [0, 0, 0], [0.75, 12, 30]),
      piece('S', [0.75, 0, 10], [20, 12, 0.75]),
      piece('R', [20.75, 0, 0], [0.75, 12, 30]),
    );
    expect(kinds(project)).toEqual({ 'S-L': 'tee', 'S-R': 'tee' });
    expect(envelope(project).slice(0, 1)).toEqual([0]);
    expect(buildProject(project).warnings).toEqual([]);
  });

  it('when a board is drawn much thicker than it is, keeping the outside flush', () => {
    const project = withShapes(
      // Drawn 1-3/16" thick; the closest real board is 1".
      piece('L', [0, 0, 0], [1.1875, 5.5, 24], { material: 'lumber' }),
      piece('R', [46.8125, 0, 0], [1.1875, 5.5, 24], { material: 'lumber' }),
      piece('T', [0, 0, 24], [48, 5.5, 1.1875], { material: 'lumber' }),
      piece('B', [1.1875, 0, 0], [45.625, 5.5, 1.1875], { material: 'lumber' }),
    );
    expect(kinds(project)).toEqual({ 'L-T': 'corner', 'R-T': 'corner', 'B-L': 'corner', 'B-R': 'corner' });
    expect(envelope(project).filter((_, i) => i === 0 || i === 3)).toEqual([0, 48]);
    expect(fitTogether(project).notes.get('B')).toEqual(['Cut 3/8" longer than drawn to meet L and R.']);
  });

  it('when a small gap was left, but not a big one or with fitting off', () => {
    const at = (gap: number) =>
      withShapes(piece('L', [0, 0, 0], [0.75, 12, 30]), piece('S', [0.75 + gap, 0, 10], [20, 12, 0.75]));
    expect(kinds(at(0.2))).toEqual({ 'S-L': 'tee' });
    expect(kinds(at(0.5))).toEqual({});
    const off = at(0.2);
    off.settings.touch = 0;
    expect(kinds(off)).toEqual({});
  });

  it('when corners were drawn over each other', () => {
    const project = withShapes(piece('L', [0, 0, 0], [0.75, 12, 30]), piece('T', [0, 0, 29.25], [20, 12, 0.75]));
    expect(kinds(project)).toEqual({ 'T-L': 'corner' });
    expect(buildProject(project).warnings).toEqual([]);
  });

  it('for parts placed by hand, which are moved rather than cut', () => {
    const project = withShapes(piece('L', [0, 0, 0], [0.75, 11.25, 30], { material: 'lumber' }));
    const stock = project.stock.find((s) => s.id === '1x4')!;
    const part = { ...createPart(stock, 'Rail'), transform: { position: inch(12.9, 6, 10), rotation: [0, 0, 0] as Vec3 } };
    project.parts.push(part);
    const { connections, pieces } = buildProject(project);
    expect(connections).toHaveLength(1);
    expect(pieces.find((p) => p.part.id === part.id)!.part.length).toBe(part.length);
  });

  it('and says when boards are truly in the same place', () => {
    const project = withShapes(piece('A', [0, 0, 0], [3.5, 3.5, 20]), piece('B', [1, 1, 5], [3.5, 3.5, 20]));
    expect(buildProject(project).warnings.join()).toContain('same place');
  });
});

describe('back panels', () => {
  const bookcase = (): Project =>
    withShapes(
      piece('L', [0, 0, 0], [0.75, 11.25, 36], { material: 'lumber' }),
      piece('R', [29.25, 0, 0], [0.75, 11.25, 36], { material: 'lumber' }),
      piece('T', [0.75, 0, 35.25], [28.5, 11.25, 0.75], { material: 'lumber' }),
      piece('B', [0.75, 0, 0], [28.5, 11.25, 0.75], { material: 'lumber' }),
      piece('S', [0.75, 0, 18], [28.5, 11.25, 0.75], { material: 'lumber' }),
      piece('K', [0, 11.25, 0], [30, 0.25, 36], { material: 'plywood' }),
    );
  const back = 'K:board';

  it('recognises the back, and nothing else', () => {
    const project = bookcase();
    const placed = assemblyParts(project);
    expect(backPanel(project, placed, back)).toMatchObject({ boards: 4, canSlide: true });
    for (const id of ['L', 'R', 'T', 'B', 'S']) expect(backPanel(project, placed, `${id}:board`)).toBeUndefined();
  });

  it('lets it into every board around it and shortens the shelf', () => {
    const project = { ...bookcase(), insets: [{ part: back, offset: inches(0.5), depth: inches(0.25) }] };
    const { pieces, grooves, warnings } = buildProject(project);
    expect(warnings).toEqual([]);
    expect(grooves.map((g) => g.part).sort()).toEqual(['B:board', 'L:board', 'R:board', 'T:board']);
    // 28-1/2 x 34-1/2 inside, plus 1/4 into each groove.
    const panel = pieces.find((p) => p.part.id === back)!.part;
    expect([panel.length, panel.width!].map((v) => +(v / 25.4).toFixed(3))).toEqual([35, 29]);
    expect(envelope(project)).toEqual([0, 0, 0, 30, 11.25, 36]);
    const row = (id: string) => cutList(project).find((r) => r.labels.some((l) => l.startsWith(id)))!;
    expect(row('S').width / 25.4).toBeCloseTo(10.5, 3);
    expect(row('T').cuts.join()).toMatch(/Groove 1\/4" wide × 1\/4" deep, 1\/2" from the (near|far) edge, in the (top|bottom) face, full length/);
    expect(row('L').cuts.join()).toContain('stopped: from 1/2" to 35-1/2" from end A');
    // Left and right are mirror images once grooved.
    expect(row('L')).not.toBe(row('R'));
    expect(instructions(project).steps[0].lines.join()).toContain('groove');
    expect(parseProject(JSON.stringify(project))).toEqual(project);
  });

  it('counts a top set down between longer sides', () => {
    const project = bookcase();
    project.shapes = project.shapes.map((s) => (s.id === 'T' ? { ...s, position: inch(0.75, 0, 33) } : s));
    expect(backPanel(project, assemblyParts(project), back)).toMatchObject({ boards: 4 });
  });

  it('can slide in from below, past a bottom that is cut back', () => {
    const project = { ...bookcase(), insets: [{ part: back, offset: inches(0.5), depth: inches(0.25), fromBelow: true }] };
    const { pieces, grooves, warnings } = buildProject(project);
    expect(warnings).toEqual([]);
    // Nothing is left behind the panel: the bottom stops at its front face.
    expect(grooves.map((g) => g.part).sort()).toEqual(['L:board', 'R:board', 'T:board']);
    const row = (id: string) => cutList(project).find((r) => r.labels.some((l) => l.startsWith(id)))!;
    expect(row('B').width / 25.4).toBeCloseTo(10.5, 3);
    expect(row('S').width / 25.4).toBeCloseTo(10.5, 3);
    expect(row('T').width / 25.4).toBeCloseTo(11.25, 3);
    // It runs from the underside to 1/4" into the top, so nothing stops it on the way up.
    const panel = placedBounds(project, pieces.find((p) => p.part.id === back)!);
    expect([panel.min[2], panel.max[2]].map((v) => +(v / 25.4).toFixed(3))).toEqual([0, 35.5]);
    expect(row('L').cuts.join()).toMatch(/open at end [AB] and 35-1\/2" long/);
    expect(envelope(project)).toEqual([0, 0, 0, 30, 11.25, 36]);
    const { steps } = instructions(project);
    expect(steps.at(-1)!.title).toBe('Slide in K');
    expect(steps.slice(0, -1).flatMap((s) => s.groups.flatMap((g) => g.partIds))).not.toContain(back);
    expect(steps.at(-1)!.groups.flatMap((g) => g.partIds).sort()).toEqual(pieces.map((p) => p.part.id).sort());
    expect(parseProject(JSON.stringify(project))).toEqual(project);
  });

  it.each(['plywood', 'lumber'] as const)('keeps every corner joint of a %s cabinet when the back slides in from below', (material) => {
    const project = withShapes(piece('C', [0, 0, 0], [24, 12, 30], { build: 'cabinet', material }));
    const corners = buildProject(project).connections.filter((c) => c.kind === 'corner');
    for (const type of availableTypes(corners[0])) {
      const joints = corners.map((c) => ({ a: c.a.part.id, b: c.b.part.id, type, params: {} }));
      const inset = { part: 'C:back', offset: inches(0.25), depth: inches(0.25), fromBelow: true };
      const { joints: active, pieces, warnings } = buildProject({ ...project, joints, insets: [inset] });
      expect(warnings).toEqual([]);
      expect(active).toHaveLength(corners.length);

      // The joint is cut only as far back as the bottom now reaches.
      const back = pieces.find((p) => p.part.id === 'C:back')!;
      const front = placedBounds(project, back).min[1];
      const bottom = pieces.filter((p) => p.part.id.startsWith('C:bottom'));
      for (const y of bottom.flatMap((p) => p.adds.flat()).map((p) => p[1])) expect(y).toBeLessThanOrEqual(front + 1e-6);
      if (['miter', 'box', 'dovetail'].includes(type)) {
        expect(bottom.every((p) => p.adds.length)).toBe(true);
        const side = pieces.filter((p) => p.part.id.startsWith('C:left side')).at(-1)!;
        expect(side.notes.filter((n) => /stopping 1\/2" short of the (near|far) edge/.test(n))).toHaveLength(1);
      }
    }
  });

  it('runs the side grooves out at the floor when the bottom is raised', () => {
    const project = bookcase();
    project.shapes = project.shapes.map((s) => (s.id === 'B' ? { ...s, position: inch(0.75, 0, 3) } : s));
    project.insets = [{ part: back, offset: inches(0.5), depth: inches(0.25), fromBelow: true }];
    const { grooves, warnings } = buildProject(project);
    expect(warnings).toEqual([]);
    const side = grooves.find((g) => g.part === 'L:board')!;
    expect(Math.min(...side.volume.map((p) => p[2]))).toBeCloseTo(0);
    project.shapes.push(piece('F', [5, 10, 0], [10, 0.75, 2.5], { material: 'lumber' }));
    expect(buildProject({ ...project }).warnings.join()).toContain('F is underneath K');
  });

  it('notches a bottom that runs under the sides', () => {
    const project = bookcase();
    project.shapes = project.shapes.map((s) =>
      s.id === 'B' ? { ...s, position: inch(0, 0, 0), size: inch(30, 11.25, 0.75) } : s.id === 'L' || s.id === 'R' ? { ...s, position: [s.position[0], 0, inches(0.75)], size: inch(0.75, 11.25, 35.25) } : s,
    );
    project.insets = [{ part: back, offset: inches(0.5), depth: inches(0.25), fromBelow: true }];
    const { pieces, warnings } = buildProject(project);
    expect(warnings).toEqual([]);
    expect(pieces.find((p) => p.part.id === 'B:board')!.notes.join()).toMatch(/^Notch 29" wide × 3\/4" deep in the (near|far) edge, starting 1\/2" from the end [AB]/);
    expect(envelope(project, 'B')).toEqual([0, 0, 0, 30, 11.25, 0.75]);
  });

  it('works on the back of a drawn cabinet without making it shallower', () => {
    const project = withShapes(piece('C', [0, 0, 0], [24, 12, 30], { build: 'cabinet', shelves: 1 }));
    const before = envelope(project);
    project.insets.push({ part: 'C:back', offset: inches(0.25), depth: inches(0.25) });
    const inset = { ...project };
    expect(envelope(inset)).toEqual(before);
    expect(buildProject(inset).grooves).toHaveLength(4);
    expect(buildProject(inset).warnings).toEqual([]);
  });
});

describe('unfinished pieces', () => {
  it('make no boards until every size is given, and can be saved', () => {
    const project = withShapes(piece('A', [0, 0, 0], [24, 0, 30]), piece('B', [0, 0, 0], [24, 12, 30]));
    expect(assemblyParts(project).every((p) => p.shapeId === 'B')).toBe(true);
    expect(parseProject(JSON.stringify(project)).shapes[0].size[1]).toBe(0);
  });
});
