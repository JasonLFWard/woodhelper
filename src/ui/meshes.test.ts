import { beforeAll, expect, it } from 'vitest';
import { buildProject } from '../core/joinery/build';
import { applyChanges } from '../core/joinery/edit';
import { createProject, createShape, type JointType, type Project, type Vec3 } from '../core/model/project';
import { inches } from '../core/units/units';
import { initSolids } from '../geometry/solid';
import { pieceTriangles } from './meshes';

beforeAll(() => initSolids());

const box = (): Project => ({
  ...createProject(),
  shapes: [
    { ...createShape([0, 0, 0], [24, 12, 30].map(inches) as Vec3, 'Box'), id: 's', build: 'cabinet', back: false, shelves: 0 },
  ],
});

function volume(project: Project, id: string): number {
  const t = pieceTriangles(project, buildProject(project).pieces.find((p) => p.part.id === `s:${id}`)!);
  let six = 0;
  for (let i = 0; i < t.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.slice(i, i + 9);
    six += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return six / 6 / 25.4 ** 3;
}

// What one board gains the other loses. A tenon drawn as a full-width stub would add too much.
it.each<JointType>(['dado', 'miter', 'box', 'dovetail'])('draws both halves of a joint: %s', (type) => {
  const plain = box();
  const connection = buildProject(plain).connections.find((c) => c.a.part.id === 's:bottom' && c.b.part.id === 's:left side')!;
  const project = { ...plain, joints: applyChanges([], [{ connection, type, params: {} }]) };
  const total = (p: Project) => volume(p, 'bottom') + volume(p, 'left side');
  expect(total(project)).toBeCloseTo(total(plain), 2);
  expect(volume(project, 'bottom')).toBeGreaterThan(volume(plain, 'bottom'));
});
