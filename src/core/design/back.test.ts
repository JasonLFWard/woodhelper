import { describe, expect, it } from 'vitest';
import { junctions } from '../joinery/edit';
import { buildProject } from '../joinery/build';
import { createProject, createShape, type Project, type Vec3 } from '../model/project';
import { inches } from '../units/units';
import { layOut, placedBounds } from './assembly';
import { addBack, canAddBack } from './back';
import { boardsIn } from './groups';
import { backPanel } from './inset';

const at = (v: Vec3) => v.map(inches) as Vec3;
const panel = (id: string, position: Vec3, size: Vec3) => ({ ...createShape(at(position), at(size), id), id });

/** A squat box of four drawn panels, 24 wide, 12 deep and 10 high, in one assembly. */
const box = (): Project => ({
  ...createProject(),
  shapes: [
    panel('left', [0, 0, 0], [0.75, 12, 10]),
    panel('right', [23.25, 0, 0], [0.75, 12, 10]),
    panel('bottom', [0.75, 0, 0], [22.5, 12, 0.75]),
    panel('top', [0.75, 0, 9.25], [22.5, 12, 0.75]),
  ],
  assemblies: [{ id: 'g', name: 'Case', members: ['left', 'right', 'bottom', 'top'] }],
});
const boards = (project: Project, members: string[]) => new Set(boardsIn(layOut(project).placed, members));
const everything = (project: Project) => new Set(layOut(project).placed.map((p) => p.part.id));

describe('adding a back', () => {
  it('covers a box of separate pieces, in its assembly, and can be inset', () => {
    const before = box();
    const { changes, picked } = addBack(before, boards(before, before.assemblies[0].members), 'new')!;
    const after: Project = { ...before, ...changes };
    const back = layOut(after).placed.find((p) => p.part.id === picked)!;
    expect(back.part).toMatchObject({ label: 'Case back', stockId: '1/4 plywood' });
    const bounds = placedBounds(after, back);
    [0, 12, 0].forEach((v, i) => expect(bounds.min[i]).toBeCloseTo(inches(v)));
    // Real plywood is thinner than drawn, so the box is measured as it is built.
    const real = layOut(before).placed.map((p) => placedBounds(before, p));
    expect(bounds.max[0]).toBeCloseTo(Math.max(...real.map((b) => b.max[0])));
    expect(bounds.max[2]).toBeCloseTo(Math.max(...real.map((b) => b.max[2])));
    expect(after.assemblies[0].members).toContain('new');
    expect(backPanel(after, layOut(after).before, 'new')).toMatchObject({ boards: 4, canSlide: true });
    expect(canAddBack(after, everything(after))).toBe(false);
    // Nor is it offered when just the four boards are selected again.
    expect(canAddBack(after, boards(after, ['left', 'right', 'bottom', 'top']))).toBe(false);
  });

  it('leaves the other boards and their joints as they were', () => {
    const before = box();
    const after = { ...before, ...addBack(before, everything(before), 'new')!.changes };
    const rest = (p: Project) => layOut(p).placed.filter((x) => x.part.id !== 'new');
    expect(rest(after)).toEqual(rest(before));
    const ids = (p: Project) => junctions(buildProject(p).connections).map(([c]) => c.id);
    expect(ids(after)).toEqual(expect.arrayContaining(ids(before)));
  });

  it('turns on the back of a drawn cabinet', () => {
    const cabinet = { ...panel('c', [0, 0, 0], [24, 12, 30]), build: 'cabinet' as const, back: false };
    const before = { ...createProject(), shapes: [cabinet] };
    const { changes, picked } = addBack(before, everything(before), 'new')!;
    expect(picked).toBe('c');
    expect(changes.shapes![0].back).toBe(true);
    expect(changes.parts).toBeUndefined();
    const after = { ...before, ...changes };
    expect(canAddBack(after, everything(after))).toBe(false);
  });

  it('is only for a closed box', () => {
    const project = box();
    expect(canAddBack(project, boards(project, ['left', 'right', 'bottom']))).toBe(false);
    expect(canAddBack(project, new Set())).toBe(false);
    const apart = { ...project, shapes: project.shapes.map((s) => (s.id === 'right' ? { ...s, position: at([30, 0, 0]) } : s)) };
    expect(canAddBack(apart, everything(apart))).toBe(false);
    const table = { ...createProject(), shapes: [{ ...panel('t', [0, 0, 0], [48, 24, 30]), build: 'table' as const }] };
    expect(canAddBack(table, everything(table))).toBe(false);
  });

  it('does not take a door for a back', () => {
    const project = box();
    project.shapes.push(panel('door', [0, -0.75, 0], [24, 0.75, 10]));
    expect(canAddBack(project, everything(project))).toBe(true);
  });
});
