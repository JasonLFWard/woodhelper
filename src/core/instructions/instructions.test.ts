import { describe, expect, it } from 'vitest';
import { buildProject } from '../joinery/build';
import type { Connection } from '../joinery/connections';
import { applyChanges } from '../joinery/edit';
import { createProject, createShape, type JointType, type Project, type Shape, type Vec3 } from '../model/project';
import { inches } from '../units/units';
import { instructions } from './instructions';

const inch = (...v: number[]) => v.map(inches) as Vec3;
const furniture = (build: Shape['build'], changes: Partial<Shape> = {}): Project => ({
  ...createProject(),
  shapes: [{ ...createShape([0, 0, 0], inch(40, 24, 30), 'It'), id: 's', build, ...changes }],
});
const join = (project: Project, type: JointType, pick: (c: Connection) => boolean): Project => ({
  ...project,
  joints: applyChanges(
    project.joints,
    buildProject(project).connections.filter(pick).map((connection) => ({ connection, type, params: {} })),
  ),
});
const everyPart = (project: Project) => buildProject(project).pieces.map((p) => p.part.id).sort();

describe('assembly instructions', () => {
  it('builds a mortised table as two frames, then joins them, then adds the top', () => {
    const project = join(furniture('table'), 'mortise', (c) => /apron/.test(c.a.part.label) && /leg/.test(c.b.part.label));
    const { steps, warnings } = instructions(project);
    expect(steps).toHaveLength(4);
    expect(steps[0].groups.flatMap((g) => g.partIds)).toHaveLength(3);
    expect(steps[1].groups.flatMap((g) => g.partIds)).toHaveLength(3);
    expect(steps[2].groups.flatMap((g) => g.partIds)).toHaveLength(8);
    expect(steps[3].lines.join()).toContain('It top to ');
    expect(steps[3].groups.flatMap((g) => g.partIds).sort()).toEqual(everyPart(project));
    // Every tenon can be pushed straight in.
    expect(warnings.join()).not.toContain('lock');
  });

  it('puts a cabinet together and then fits the back', () => {
    const project = join(furniture('cabinet'), 'dado', (c) => c.kind !== 'side');
    const { steps } = instructions(project);
    expect(steps).toHaveLength(2);
    expect(steps[0].lines).toContain('It shelf 1 to It left side and It right side: dado.');
    expect(steps[1].lines[0]).toMatch(/^It back to /);
  });

  it('fits dadoed shelves before sliding dovetailed corners together', () => {
    let project = join(furniture('cabinet', { back: false }), 'dado', (c) => c.kind === 'tee');
    project = join(project, 'dovetail', (c) => c.kind === 'corner');
    const { steps, warnings } = instructions(project);
    expect(steps[0].lines.join()).toContain('dado');
    expect(steps[1].lines.join()).toContain('dovetail');
    expect(warnings.join()).not.toContain('lock');
  });

  it('glues up panels first and counts hardware once', () => {
    const project = join(furniture('cabinet', { material: 'lumber', back: false }), 'screws', (c) => c.kind !== 'side');
    const { steps } = instructions(project);
    expect(steps.filter((s) => s.title.startsWith('Glue up'))).toHaveLength(5);
    const count = (all: { count: number }[]) => all.reduce((sum, h) => sum + h.count, 0);
    expect(count(steps.flatMap((s) => s.hardware))).toBe(count(buildProject(project).hardware));
  });

  it('copes with nothing, one board, and boards that do not touch', () => {
    expect(instructions(createProject())).toEqual({ steps: [], warnings: [] });
    expect(instructions(furniture('panel')).warnings).toEqual([]);
    const apart = furniture('table');
    apart.shapes.push({ ...createShape(inch(100, 0, 0), inch(20, 0.75, 3.5), 'Spare'), id: 'x', build: 'single' });
    expect(instructions(apart).warnings.join()).toContain('Spare');
  });
});
