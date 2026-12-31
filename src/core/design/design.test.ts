import { describe, expect, it } from 'vitest';
import { boundsOf, eulerFromMatrix, quarterTurn, rotationMatrix, snapOffset, unionBoxes } from '../../geometry/transform';
import { buySheet, pack, type Item, type Offer } from '../nesting/pack';
import { cutList } from '../cutlist/cutlist';
import { createProject, createShape, type Project, type Shape, type Vec3 } from '../model/project';
import { parseProject } from '../model/serialize';
import { inches } from '../units/units';
import { assemblyParts, placedBounds } from './assembly';
import { generateParts } from './generate';

const inch = (...v: number[]) => v.map(inches) as Vec3;
const shapeOf = (size: Vec3, changes: Partial<Shape> = {}): Shape => ({
  ...createShape([0, 0, 0], size, 'Piece'),
  ...changes,
});
const design = (shape: Shape): Project => ({ ...createProject(), shapes: [shape] });
const summary = (project: Project) =>
  cutList(project).map(
    (r) => `${r.quantity} ${r.stockName} ${+(r.length / 25.4).toFixed(3)} x ${+(r.width / 25.4).toFixed(3)}`,
  );
const envelope = (project: Project) => {
  const box = unionBoxes(assemblyParts(project).map((p) => placedBounds(project, p)));
  // Adding zero turns -0 into 0.
  return [...box.min, ...box.max].map((v) => +(v / 25.4).toFixed(3) + 0);
};

describe('generating boards from a drawing', () => {
  it('builds a table with legs and aprons that fill the drawn size', () => {
    const project = design(shapeOf(inch(60, 24, 36), { build: 'table' }));
    expect(summary(project)).toEqual([
      '2 1x4 51 x 3.5',
      '2 1x4 15 x 3.5',
      '4 4x4 35.281 x 3.5',
      '1 3/4 plywood 60 x 24',
    ]);
    expect(envelope(project)).toEqual([0, 0, 0, 60, 24, 36]);
  });

  it('builds a cabinet whose panels use the real plywood thickness', () => {
    const project = design(shapeOf(inch(24, 12, 30), { build: 'cabinet', shelves: 1 }));
    expect(summary(project)).toEqual(['1 1/4 plywood 30 x 24', '2 3/4 plywood 30 x 11.75', '3 3/4 plywood 22.562 x 11.75']);
    expect(envelope(project)).toEqual([0, 0, 0, 24, 12, 30]);
  });

  it('picks an exact board, then a rip, then a glue-up', () => {
    const boards = (size: Vec3, changes: Partial<Shape> = {}) => summary(design(shapeOf(size, changes)));
    expect(boards(inch(48, 3.5, 1.5))).toEqual(['1 2x4 48 x 3.5']);
    expect(boards(inch(48, 3, 1.5))).toEqual(['1 2x4 48 x 3']);
    expect(boards(inch(48, 24, 0.75))).toEqual(['1 3/4 plywood 48 x 24']);
    expect(boards(inch(48, 12, 1.5))).toEqual(['1 2x6 48 x 5.5', '2 2x6 48 x 3.25']);
  });

  it('glues up panels wider than any board without leaving a sliver', () => {
    const project = design(shapeOf(inch(48, 23, 1.5)));
    expect(summary(project)).toEqual(['3 2x6 48 x 5.5', '2 2x6 48 x 3.25']);
  });

  it('says when the stock differs from the drawing', () => {
    const { notes } = generateParts(shapeOf(inch(48, 24, 0.75)), createProject().stock, 'imperial');
    expect(notes).toEqual(['Drawn 3/4" thick; 3/4 plywood is actually 23/32".']);
  });

  it('reports a shape too small to build', () => {
    const { parts, notes } = generateParts(shapeOf(inch(5, 5, 20), { build: 'table' }), createProject().stock, 'imperial');
    expect(parts).toEqual([]);
    expect(notes[0]).toMatch(/Too small/);
  });
});

describe('packing', () => {
  const item = (length: number, width: number, rotatable = false): Item => ({ key: 'A', length, width, rotatable });
  const board = (length: number, price?: number): Offer => ({ length, width: 3.5, price });

  it('allows for the saw kerf', () => {
    const two = [item(48, 3.5), item(48, 3.5)];
    expect(pack(two, [board(96)], 0.125, 0).bins).toHaveLength(2);
    expect(pack(two, [board(96)], 0, 0).bins).toHaveLength(1);
  });

  it('rips two narrow strips from one board', () => {
    expect(pack([item(90, 1.5), item(90, 1.5)], [board(96)], 0.125, 0).bins).toHaveLength(1);
  });

  it('chooses the cheapest lengths, and reports pieces that fit none', () => {
    const offers = [board(96, 4), board(120, 9)];
    const result = pack([item(60, 3.5), item(30, 3.5), item(200, 3.5)], offers, 0.125, 0);
    expect(result.bins.map((b) => b.offer.length)).toEqual([96]);
    expect(result.unplaced).toHaveLength(1);
  });

  it('keeps pieces on the sheet and apart, turning only when allowed', () => {
    const sheet = [{ length: 96, width: 48 }];
    const pieces = Array.from({ length: 9 }, () => item(30, 15));
    const { bins } = pack(pieces, sheet, 0.125, 0);
    expect(bins).toHaveLength(1);
    const placed = bins[0].placements;
    placed.forEach((a, i) => {
      expect(a.x + a.length).toBeLessThanOrEqual(96);
      expect(a.y + a.width).toBeLessThanOrEqual(48);
      for (const b of placed.slice(i + 1)) {
        const apart = a.x + a.length <= b.x || b.x + b.length <= a.x || a.y + a.width <= b.y || b.y + b.width <= a.y;
        expect(apart).toBe(true);
      }
    });
    expect(pack([item(40, 90)], sheet, 0.125, 0).unplaced).toHaveLength(1);
    expect(pack([item(40, 90, true)], sheet, 0.125, 0).unplaced).toHaveLength(0);
  });

  it('buys for every part in the cut list', () => {
    const project = design(shapeOf(inch(60, 24, 36), { build: 'table' }));
    const purchases = buySheet(project, cutList(project));
    expect(purchases.map((p) => p.stockName)).toEqual(['1x4', '4x4', '3/4 plywood']);
    expect(purchases.flatMap((p) => p.bins.flatMap((b) => b.placements))).toHaveLength(9);
    expect(purchases.every((p) => p.unplaced.length === 0)).toBe(true);
  });
});

describe('positions', () => {
  it('converts rotations to angles and back, including straight up', () => {
    for (const angles of [[0, 0, 0], [90, 0, 90], [0, -90, 0], [90, 90, 0], [30, 45, 60]] as Vec3[]) {
      const matrix = rotationMatrix(angles);
      rotationMatrix(eulerFromMatrix(matrix)).flat().forEach((v, i) => expect(v).toBeCloseTo(matrix.flat()[i], 6));
    }
  });

  it('turns about world axes', () => {
    const turned = quarterTurn(quarterTurn({ position: [0, 0, 0], rotation: [0, 0, 0] }, 1), 2);
    // Length ran along x; up after the first turn, and still up after the second.
    expect(Math.abs(rotationMatrix(turned.rotation)[2][0])).toBeCloseTo(1, 6);
  });

  it('snaps to nearby faces and the floor only', () => {
    const fixed = boundsOf([[0, 0, 0], [10, 10, 10]]);
    const near = boundsOf([[10.4, 0, 0.3], [20, 10, 8]]);
    expect(snapOffset(near, [fixed], 1).map((v) => +v.toFixed(3))).toEqual([-0.4, 0, -0.3]);
    const elsewhere = boundsOf([[10.4, 50, 40], [20, 60, 50]]);
    expect(snapOffset(elsewhere, [fixed], 1)).toEqual([0, 0, 0]);
  });
});

describe('older projects', () => {
  it('opens a version 1 file', () => {
    const { shapes, settings, ...rest } = createProject();
    const opened = parseProject(JSON.stringify({ ...rest, version: 1 }));
    expect(opened.version).toBe(3);
    expect(opened.shapes).toEqual([]);
    expect(opened.settings).toEqual(settings);
  });
});
