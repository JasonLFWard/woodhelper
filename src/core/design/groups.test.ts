import { describe, expect, it } from 'vitest';
import { createProject, createShape, type Project } from '../model/project';
import { parseProject } from '../model/serialize';
import { inches } from '../units/units';
import { assemblyParts } from './assembly';
import { boardsIn, regroup } from './groups';

const project = (): Project => ({
  ...createProject(),
  shapes: ['a', 'b'].map((id, i) => ({
    ...createShape([inches(40 * i), 0, 0], [inches(24), inches(12), inches(30)], id),
    id,
    build: 'cabinet' as const,
  })),
});
const group = (id: string, members: string[] = []) => ({ id, name: id, members });

describe('assemblies', () => {
  it('keep a whole drawn piece as one, so new boards join it', () => {
    const before = project();
    const placed = assemblyParts(before);
    const [made] = regroup([], placed, boardsIn(placed, ['a']), group('g'));
    expect(made.members).toEqual(['a']);
    const taller = { ...before, shapes: before.shapes.map((s) => ({ ...s, shelves: 3 })) };
    expect(boardsIn(assemblyParts(taller), made.members)).toContain('a:shelf 3');
  });

  it('hold each board once, and go when they are empty', () => {
    const placed = assemblyParts(project());
    const first = regroup([], placed, ['a', 'b:top'], group('one'));
    const second = regroup(first, placed, ['a:top', 'b:top'], group('two'));
    expect(second.find((a) => a.id === 'one')!.members).not.toContain('a:top');
    expect(boardsIn(placed, second.find((a) => a.id === 'one')!.members)).toHaveLength(boardsIn(placed, ['a']).length - 1);
    expect(second.find((a) => a.id === 'two')!.members.sort()).toEqual(['a:top', 'b:top']);
    expect(regroup(second, placed, ['a', 'b']).length).toBe(0);
  });

  it('take every strip of a glued-up panel, and are saved', () => {
    const lumber = project();
    lumber.shapes = lumber.shapes.map((s) => ({ ...s, material: 'lumber' }));
    const placed = assemblyParts(lumber);
    const strips = placed.filter((p) => p.part.panel === 'a:top').map((p) => p.part.id);
    expect(strips.length).toBeGreaterThan(1);
    expect(boardsIn(placed, [strips[0]])).toEqual(strips);
    lumber.assemblies = regroup([], placed, [strips[0]], group('g'));
    expect(parseProject(JSON.stringify(lumber))).toEqual(lumber);
  });
});
