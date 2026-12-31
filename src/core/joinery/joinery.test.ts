import { beforeAll, describe, expect, it } from 'vitest';
import { initSolids, solidTriangles } from '../../geometry/solid';
import { cutList } from '../cutlist/cutlist';
import { createProject, createShape, type JointType, type Project, type Shape, type Vec3 } from '../model/project';
import { parseProject } from '../model/serialize';
import { inches } from '../units/units';
import { buildProject, type Piece } from './build';
import type { Connection } from './connections';
import { applyChanges, junctions, matching, oppositeEnd, otherEndOfReceiver } from './edit';
import { availableTypes, jointName } from './joints';
import { partCorners } from '../../geometry/partShape';
import { toWorld } from '../../geometry/transform';
import { findStock, partSection } from '../model/project';

beforeAll(() => initSolids());

const inch = (...v: number[]) => v.map(inches) as Vec3;
const cabinet = (changes: Partial<Shape> = {}): Project => ({
  ...createProject(),
  shapes: [{ ...createShape([0, 0, 0], inch(24, 12, 30), 'Box'), id: 's', build: 'cabinet', back: false, shelves: 1, ...changes }],
});
const find = (project: Project, a: string, b: string) => {
  const found = buildProject(project).connections.find((c) => c.a.part.id === `s:${a}` && c.b.part.id === `s:${b}`);
  if (!found) throw new Error(`no connection ${a} ${b}`);
  return found;
};
const join = (project: Project, targets: Connection[], type: JointType): Project => ({
  ...project,
  joints: applyChanges(project.joints, targets.map((connection) => ({ connection, type, params: {} }))),
});
const piece = (project: Project, id: string) => buildProject(project).pieces.find((p) => p.part.id === `s:${id}`)!;
const length = (p: Piece) => +(p.cut.length / 25.4).toFixed(3);

function volume(project: Project, p: Piece): number {
  const { width, thickness } = partSection(p.part, findStock(project, p.part));
  const base = partCorners(p.part, width, thickness)
    .flat(2)
    .map((point) => toWorld(point, p.part, width, thickness, p.transform));
  const t = solidTriangles(base, p.adds, p.removes);
  let six = 0;
  for (let i = 0; i < t.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.slice(i, i + 9);
    six += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return six / 6 / 25.4 ** 3;
}

describe('finding connections', () => {
  it('sees the corners and shelf ends of a cabinet', () => {
    const { connections } = buildProject(cabinet());
    expect(connections.filter((c) => c.kind === 'corner')).toHaveLength(4);
    expect(connections.filter((c) => c.kind === 'tee').map((c) => c.a.part.label)).toEqual(['Box shelf 1', 'Box shelf 1']);
  });

  it('offers joints that suit the meeting', () => {
    const project = cabinet();
    const corner = find(project, 'bottom', 'left side');
    const shelf = find(project, 'shelf 1', 'left side');
    expect(availableTypes(corner)).toContain('box');
    expect(availableTypes(shelf)).not.toContain('miter');
    expect([jointName('dado', corner), jointName('dado', shelf)]).toEqual(['Rabbet', 'Dado']);
  });
});

describe('copying joints', () => {
  it('finds the other three corners and the other end of a shelf', () => {
    const project = cabinet();
    const { connections } = buildProject(project);
    expect(matching(connections, find(project, 'bottom', 'left side'))).toHaveLength(3);
    const other = oppositeEnd(connections, find(project, 'shelf 1', 'left side'));
    expect(other.map((c) => c.b.part.label)).toEqual(['Box right side']);
  });

  it('treats a glued-up panel as one board, so a lumber box has four corners', () => {
    const project = cabinet({ material: 'lumber' });
    const joints = junctions(buildProject(project).connections).filter((j) => j[0].kind === 'corner');
    expect(joints).toHaveLength(4);
    expect(joints[0].length).toBeGreaterThan(1);
    const reps = joints.map((j) => j[0]);
    expect(matching(reps, reps[0])).toHaveLength(3);
    expect(oppositeEnd(reps, reps[0])).toHaveLength(1);
    expect(otherEndOfReceiver(reps, reps[0])).toHaveLength(1);
  });

  it('finds all four corners of a box made from separately drawn panels', () => {
    const panel = (id: string, position: Vec3, size: Vec3): Shape => ({
      ...createShape(position, size, id),
      id,
      build: 'panel',
      material: 'lumber',
    });
    const project: Project = {
      ...createProject(),
      shapes: [
        panel('bottom', inch(0, 0, 0), inch(48, 12, 0.75)),
        panel('top', inch(0, 0, 24.75), inch(48, 12, 0.75)),
        panel('left', inch(0, 0, 0.75), inch(0.75, 12, 24)),
        panel('right', inch(47.25, 0, 0.75), inch(0.75, 12, 24)),
      ],
    };
    const reps = junctions(buildProject(project).connections)
      .map((j) => j[0])
      .filter((c) => c.kind === 'corner');
    expect(reps).toHaveLength(4);
    expect(matching(reps, reps[0])).toHaveLength(3);
  });

  it('makes a box of separate panels joinable: real thickness and grain round the corners', () => {
    // Deeper than it is tall, with a top and bottom drawn thicker than the board.
    const panel = (id: string, position: Vec3, size: Vec3): Shape => ({
      ...createShape(position, size, id),
      id,
    });
    const project: Project = {
      ...createProject(),
      shapes: [
        panel('bottom', inch(0, 0, 0), inch(48.5, 24, 0.875)),
        panel('left', inch(0, 0, 0.875), inch(0.75, 24, 22.5)),
        panel('top', inch(0, 0, 23.375), inch(48.5, 24, 0.875)),
        panel('right', inch(47.75, 0, 0.875), inch(0.75, 24, 22.5)),
      ],
    };
    const corners = (p: Project) => junctions(buildProject(p).connections).filter((j) => j[0].kind === 'corner');
    expect(corners(project)).toHaveLength(4);
    // With fitting switched off the boards are built as drawn, and do not all meet.
    const loose = { ...project, settings: { ...project.settings, touch: 0 }, shapes: project.shapes.map((s) => ({ ...s, grain: 1 as const })) };
    expect(corners(loose)).toHaveLength(0);
  });
});

describe('cutting joints', () => {
  it('lengthens a shelf housed in dados at both ends', () => {
    let project = cabinet();
    project = join(project, [find(project, 'shelf 1', 'left side'), find(project, 'shelf 1', 'right side')], 'dado');
    // 24 - 2 x 23/32 between the sides, plus 1/4 into each.
    expect(length(piece(project, 'shelf 1'))).toBeCloseTo(23.062, 2);
    expect(length(piece(project, 'left side'))).toBe(30);
    expect(piece(project, 'left side').notes[0]).toMatch(/^Dado 23\/32" wide × 1\/4" deep, /);
    const rows = cutList(project);
    expect(rows.find((r) => r.labels.includes('Box shelf 1'))!.cuts).toEqual([
      'End A: sits 1/4" into a dado',
      'End B: sits 1/4" into a dado',
    ]);
  });

  it('gives the mating board a mortise for a tenon', () => {
    let project = cabinet();
    project = join(project, [find(project, 'shelf 1', 'left side')], 'mortise');
    expect(piece(project, 'shelf 1').notes[0]).toContain('tenon');
    expect(piece(project, 'left side').notes[0]).toContain('Mortise');
  });

  it.each(['dado', 'miter', 'box', 'dovetail'] as const)('moves wood between boards without overlap: %s', (type) => {
    const plain = cabinet();
    const project = join(plain, [find(plain, 'bottom', 'left side')], type);
    const total = (p: Project) => volume(p, piece(p, 'bottom')) + volume(p, piece(p, 'left side'));
    // What the bottom gains, the side loses.
    expect(total(project)).toBeCloseTo(total(plain), 2);
    expect(volume(project, piece(project, 'bottom'))).toBeGreaterThan(volume(plain, piece(plain, 'bottom')));
    expect(length(piece(project, 'bottom'))).toBeGreaterThan(length(piece(plain, 'bottom')));
  });

  it('runs corner boards to the outside and keeps the envelope', () => {
    let project = cabinet();
    project = join(project, buildProject(project).connections.filter((c) => c.kind === 'corner'), 'miter');
    expect(length(piece(project, 'top'))).toBe(24);
    expect(piece(project, 'top').notes).toEqual(['End A: 45° bevel (long top face)', 'End B: 45° bevel (long top face)']);
    expect(piece(project, 'left side').notes).toEqual(['End A: 45° bevel (long top face)', 'End B: 45° bevel (long top face)']);
    expect(cutList(project).every((r) => !r.errors.length)).toBe(true);
  });

  it('half-laps and mitres a flat frame', () => {
    const board = (id: string, size: Vec3, position: Vec3): Shape => ({ ...createShape(position, size, id), id, build: 'single' });
    const project: Project = {
      ...createProject(),
      shapes: [board('s', inch(3.5, 0.75, 20), inch(0, 0, 0)), board('r', inch(10, 0.75, 3.5), inch(3.5, 0, 16.5))],
    };
    const [c] = buildProject(project).connections;
    expect(c.kind).toBe('frame');
    const lapped = join(project, [c], 'halflap');
    const rail = buildProject(lapped).pieces.find((p) => p.part.id === 'r:board')!;
    expect(length(rail)).toBe(13.5);
  });

  it('drills dowel holes and counts hardware', () => {
    const plain = cabinet();
    const project = join(plain, [find(plain, 'shelf 1', 'left side')], 'dowel');
    expect(buildProject(project).hardware).toEqual([expect.objectContaining({ count: 3 })]);
    expect(volume(project, piece(project, 'left side'))).toBeLessThan(volume(plain, piece(plain, 'left side')));
  });

  it('keeps joints when the drawing is resized and reports ones that stop fitting', () => {
    let project = cabinet();
    project = join(project, [find(project, 'shelf 1', 'left side')], 'dado');
    const wider = { ...project, shapes: [{ ...project.shapes[0], size: inch(36, 12, 30) }] };
    expect(buildProject(wider).joints).toHaveLength(1);
    const gone = { ...project, shapes: [{ ...project.shapes[0], shelves: 0 }] };
    expect(buildProject(gone).joints).toHaveLength(0);
  });
});

describe('saved joinery', () => {
  it('round-trips and upgrades older files', () => {
    let project = cabinet();
    project = join(project, [find(project, 'shelf 1', 'left side')], 'dado');
    expect(parseProject(JSON.stringify(project))).toEqual(project);
    const { joints, guides, insets, ...old } = project;
    expect(parseProject(JSON.stringify({ ...old, version: 2 }))).toMatchObject({ version: 5, assemblies: [], insets: [], joints: [], guides: [] });
  });
});
