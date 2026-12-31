import { describe, expect, it } from 'vitest';
import { cutList } from './cutlist/cutlist';
import { generateParts } from './design/generate';
import { buildProject } from './joinery/build';
import type { Connection } from './joinery/connections';
import { applyChanges } from './joinery/edit';
import { createProject, createShape, type JointType, type Project, type Shape, type Vec3 } from './model/project';
import { parseProject } from './model/serialize';
import { inches } from './units/units';

const inch = (...v: number[]) => v.map(inches) as Vec3;
const board = (id: string, position: Vec3, size: Vec3, changes: Partial<Shape> = {}): Shape => ({
  ...createShape(position, size, id),
  id,
  build: 'single',
  material: 'lumber',
  ...changes,
});
const withShapes = (...shapes: Shape[]): Project => ({ ...createProject(), shapes });
const join = (project: Project, type: JointType, pick: (c: Connection) => boolean = () => true): Project => ({
  ...project,
  joints: applyChanges(
    project.joints,
    buildProject(project).connections.filter(pick).map((connection) => ({ connection, type, params: {} })),
  ),
});
const pieceOf = (project: Project, id: string) => buildProject(project).pieces.find((p) => p.part.id.startsWith(`${id}:`))!;
const inchesOf = (mm: number) => +(mm / 25.4).toFixed(3);

describe('joinery dimensions', () => {
  it('measures cuts from the real end of a board that has a tenon of its own', () => {
    // A door frame: rails tenoned into the stiles, and a middle stile tenoned into the rail.
    const frame = withShapes(
      board('stile', inch(0, 0, 0), inch(3.5, 1.5, 30)),
      board('rail', inch(3.5, 0, 0), inch(20, 1.5, 3.5)),
      board('mid', inch(11.75, 0, 3.5), inch(3.5, 1.5, 20)),
    );
    const project = join(frame, 'mortise');
    const rail = pieceOf(project, 'rail');
    const tenon = inchesOf(rail.cut.length) - 20;
    expect(tenon).toBe(1.5);
    // The shoulder is 8-1/4" from the mortised stile, the mortise starts 1/2" further, and the tenon adds 1-1/2".
    expect(rail.notes.find((n) => n.startsWith('Mortise'))).toContain('10-1/4" from end A');
  });

  it('lengthens a board once when its end sits in two boards of a panel', () => {
    const shelf = board('shelf', inch(0.75, 1, 10), inch(20, 9.25, 0.75));
    const side = board('side', inch(0, 0, 0), inch(0.75, 14, 24), { build: 'panel', grain: 2 });
    const project = join(withShapes(shelf, side), 'dado', (c) => c.a.shapeId === 'shelf');
    expect(buildProject(project).joints.length).toBeGreaterThan(1);
    expect(inchesOf(pieceOf(project, 'shelf').cut.length)).toBe(20.25);
  });

  it('does not drill dowel holes right through a thin board', () => {
    const project = join(
      withShapes(board('low', inch(0, 0, 0), inch(20, 3.5, 0.75)), board('high', inch(0, 0, 0.75), inch(20, 3.5, 0.75))),
      'dowel',
    );
    for (const piece of buildProject(project).pieces) {
      const heights = piece.removes.flat().map((p) => p[2]);
      expect(heights.length).toBeGreaterThan(0);
      expect(Math.min(...heights)).toBeGreaterThan(1);
      expect(Math.max(...heights)).toBeLessThan(inches(1.5) - 1);
    }
  });

  it('says which face each cut goes in, and only groups boards that really match', () => {
    // Square-edged legs: 2x4 legs with aprons are left- and right-handed.
    const table = withShapes({
      ...createShape([0, 0, 0], inch(40, 24, 30), 'Table'),
      id: 't',
      build: 'table',
      legStockId: '2x4',
    });
    const project = join(table, 'mortise', (c) => /apron/.test(c.a.part.label) && /leg/.test(c.b.part.label));
    const legs = cutList(project).filter((r) => r.stockId === '2x4');
    expect(legs.map((r) => r.quantity)).toEqual([2, 2]);
    expect(legs[0].cuts.join()).toMatch(/(top|bottom) face|(near|far) edge/);
    // Square legs can be turned, so all four are the same board.
    const square = { ...table, shapes: [{ ...table.shapes[0], legStockId: '2x2' }] };
    const turned = join(square, 'mortise', (c) => /apron/.test(c.a.part.label) && /leg/.test(c.b.part.label));
    expect(cutList(turned).filter((r) => r.stockId === '2x2').map((r) => r.quantity)).toEqual([4]);
  });
});

describe('stock choices', () => {
  const table = (topStockId: string): Shape => ({
    ...createShape([0, 0, 0], inch(48, 24, 30), 'Table'),
    id: 't',
    build: 'table',
    topStockId,
  });

  it.each(['2x4', '2x10', '1x6'])('builds a table top from the chosen %s', (id) => {
    const { parts } = generateParts(table(id), createProject().stock, 'imperial');
    const top = parts.filter((p) => /top/.test(p.label));
    expect(new Set(top.map((p) => p.stockId))).toEqual(new Set([id]));
  });

  it('keeps the chosen plywood when its measured thickness is near another sheet', () => {
    const stock = createProject().stock.map((s) => (s.id === '3/4 plywood' ? { ...s, thickness: inches(21 / 32) } : s));
    const { parts } = generateParts(table('3/4 plywood'), stock, 'imperial');
    expect(parts.find((p) => /top/.test(p.label))!.stockId).toBe('3/4 plywood');
    const cabinet: Shape = { ...table('3/4 plywood'), build: 'cabinet', back: false };
    expect(new Set(generateParts(cabinet, stock, 'imperial').parts.map((p) => p.stockId))).toEqual(new Set(['3/4 plywood']));
  });
});

describe('opening files', () => {
  it('rejects a drawing that uses stock the file does not have', () => {
    const project = withShapes({ ...createShape([0, 0, 0], inch(40, 24, 30), 'T'), legStockId: 'oak' });
    expect(() => parseProject(JSON.stringify(project))).toThrow('Not a valid Woodhelper project');
  });
});

describe('projects saved with a sketch in them', () => {
  it('open with a plain box in its place, and without its joints', () => {
    const project = createProject();
    const box = createShape([1, 2, 3], [600, 0, 400], 'Sketch 1');
    const outline = { points: [[0, 0], [1, 0], [0.5, 1]], closed: true, normal: 1, make: 'auto', stockId: 'gone' };
    const other = { ...createShape([0, 0, 0], [600, 300, 400], 'Piece 1'), id: 'p' };
    const joint = { type: 'pocket', params: {} };
    const saved = {
      ...project,
      shapes: [{ ...box, id: 's', build: 'sketch', outline }, other],
      joints: [{ ...joint, a: 's:side 1', b: 'p:left' }, { ...joint, a: 'p:left', b: 'p:top' }],
      insets: [{ part: 's:board', offset: 0, depth: 6 }],
    };
    const opened = parseProject(JSON.stringify(saved));
    expect(opened.shapes).toEqual([{ ...box, id: 's', build: 'auto' }, other]);
    expect(opened.joints.map((j) => j.a)).toEqual(['p:left']);
    expect(opened.insets).toEqual([]);
  });
});
