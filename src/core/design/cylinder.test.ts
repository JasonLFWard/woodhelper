import { beforeAll, describe, expect, it } from 'vitest';
import { initSolids } from '../../geometry/solid';
import { unionBoxes } from '../../geometry/transform';
import { pieceTriangles } from '../../ui/meshes';
import { cutList } from '../cutlist/cutlist';
import { buildProject } from '../joinery/build';
import { applyChanges } from '../joinery/edit';
import { createProject, createShape, type Project, type Shape, type Vec3 } from '../model/project';
import { inches } from '../units/units';
import { assemblyParts, placedBounds } from './assembly';

beforeAll(() => initSolids());

const inch = (...v: number[]) => v.map(inches) as Vec3;
const cylinder = (size: Vec3, changes: Partial<Shape> = {}): Project => ({
  ...createProject(),
  shapes: [{ ...createShape([0, 0, 0], inch(...size), 'Round'), id: 'c', build: 'cylinder', ...changes }],
});
const parts = (project: Project) => assemblyParts(project).map((p) => p.part);
const size = (project: Project) => {
  const box = unionBoxes(assemblyParts(project).map((p) => placedBounds(project, p)));
  return [...box.min, ...box.max].map((v) => +(v / 25.4).toFixed(2) + 0);
};
function volume(project: Project): number {
  const build = buildProject(project);
  let six = 0;
  for (const piece of build.pieces) {
    const t = pieceTriangles(project, piece);
    for (let i = 0; i < t.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.slice(i, i + 9);
      six += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    }
  }
  return six / 6 / 25.4 ** 3;
}

describe('cylinders', () => {
  it('use a dowel rod when there is one, or are turned from square stock', () => {
    const rod = cylinder([1, 1, 20]);
    expect(cutList(rod)[0]).toMatchObject({ stockName: '1 dowel rod', cuts: [] });
    const leg = cylinder([3, 3, 28]);
    expect(cutList(leg)[0]).toMatchObject({ stockName: '4x4', cuts: ['Turn round to 3"'] });
    expect(volume(leg)).toBeCloseTo(Math.PI * 1.5 ** 2 * 28, -1);
    expect(size(cylinder([20, 1, 1], { grain: 0 }))).toEqual([0, 0, 0, 20, 1, 1]);
  });

  it('are cut from a sheet when flat, and say so when too thick', () => {
    const top = cylinder([30, 30, 0.75]);
    expect(cutList(top)[0]).toMatchObject({ stockName: '3/4 plywood', cuts: ['Cut to a 30" circle'] });
    expect(parts(cylinder([8, 8, 20]))).toEqual([]);
  });

  it('fit into a drilled socket, which lengthens the rod', () => {
    const project = cylinder([1, 1, 20], { position: inch(5, 1.25, 1.5) });
    project.shapes.push({ ...createShape([0, 0, 0], inch(24, 3.5, 1.5), 'Base'), id: 'b' });
    const [connection] = buildProject(project).connections;
    const joined = { ...project, joints: applyChanges([], [{ connection, type: 'socket', params: {} }]) };
    const { pieces, warnings } = buildProject(joined);
    expect(warnings).toEqual([]);
    expect(pieces[0].cut.length / 25.4).toBeCloseTo(21, 3);
    expect(pieces[1].notes[0]).toBe('Drill 1" hole 1" deep, centre 5-1/2" from end A, centred, in the top face');
    expect(volume(joined)).toBeCloseTo(volume(project), 1);
  });
});
