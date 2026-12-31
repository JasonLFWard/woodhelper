import { describe, expect, it } from 'vitest';
import { pickAt } from '../../geometry/pick';
import { project as flatten, projection } from '../../geometry/projection';
import { createPart, createProject, createShape, type Project, type Vec3 } from '../model/project';
import { inches } from '../units/units';
import { pieceTriangles } from '../../ui/meshes';
import { buildProject } from '../joinery/build';
import { assemblyParts } from './assembly';
import { pickFor, resolve, toggle } from './selection';

const inch = (...v: number[]) => v.map(inches) as Vec3;
const project = (): Project => {
  const empty = createProject();
  return {
    ...empty,
    shapes: [
      { ...createShape([0, 0, 0], inch(24, 12, 30), 'Case'), id: 'case', build: 'cabinet' },
      { ...createShape(inch(40, 0, 0), inch(24, 12, 0.75), 'Lid'), id: 'lid', build: 'panel' },
    ],
    parts: [{ ...createPart(empty.stock.find((s) => s.id === '2x4')!, 'Rail'), id: 'rail' }],
  };
};

describe('selecting', () => {
  it('knows which pieces and boards are meant, and forgets what is gone', () => {
    const p = project();
    const found = resolve(p, assemblyParts(p), ['case:top', 'case:left side', 'rail', 'gone', 'gone:top']);
    expect(found.picked).toEqual(['case:top', 'case:left side', 'rail']);
    expect(found.pieces).toEqual(['case', 'rail']);
    expect(found.boards).toEqual(new Set(['case:top', 'case:left side', 'rail']));
    expect(resolve(p, assemblyParts(p), ['case']).boards.size).toBe(6);
  });

  it('selects a piece of one board as the piece', () => {
    const placed = assemblyParts(project());
    expect(pickFor(placed, 'lid:board')).toBe('lid');
    expect(pickFor(placed, 'case:top')).toBe('case:top');
    expect(pickFor(placed, 'rail')).toBe('rail');
  });

  it('never holds a piece along with its own boards', () => {
    const placed = assemblyParts(project());
    expect(toggle(placed, ['case', 'rail'], ['case:top'])).toEqual(['rail', 'case:top']);
    expect(toggle(placed, ['case:top', 'rail'], ['case'])).toEqual(['rail', 'case']);
    expect(toggle(placed, ['case', 'rail'], ['case'])).toEqual(['rail']);
    expect(toggle(placed, ['rail'], ['rail', 'lid'])).toEqual(['rail', 'lid']);
  });
});

describe('finding the board under the pointer', () => {
  const p = project();
  const items = buildProject(p).pieces.map((piece) => ({ id: piece.part.id, triangles: pieceTriangles(p, piece) }));

  it('finds the nearest from each side', () => {
    const at = (view: 'front' | 'top' | 'side', point: Vec3) => {
      const look = projection(view, [0, 0]);
      return pickAt(look, flatten(look, point), items);
    };
    expect(at('front', inch(0.3, 0, 20))).toBe('case:left side');
    expect(at('front', inch(12, 0, 20))).toBe('case:back');
    expect(at('top', inch(12, 5, 0))).toBe('case:top');
    expect(at('front', inch(12, 0, 50))).toBeUndefined();
  });

  it('allows for boards drawn pulled apart', () => {
    const look = projection('3d', [30, 28]);
    const top = items.find((i) => i.id === 'case:top')!;
    const offset = inch(5, -8, 60);
    const point = inch(12 + 5, 6 - 8, 30 + 60);
    expect(pickAt(look, flatten(look, point), items)).toBeUndefined();
    expect(pickAt(look, flatten(look, point), [{ ...top, offset }])).toBe('case:top');
  });
});
