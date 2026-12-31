import { describe, expect, it } from 'vitest';
import { edgeLengths, partCorners, partFaces, type Vec3 } from '../../geometry/partShape';
import { inches } from '../units/units';
import { checkPart } from './checks';
import { createPart, createProject, partSection, withEndCut, withRip, type Part } from './project';
import { parseProject, serializeProject } from './serialize';

const project = createProject();
const stock = (id: string) => project.stock.find((s) => s.id === id)!;
const board = (): Part => createPart(stock('2x4'), 'Board');
const lengthsInInches = (part: Part) => {
  const { width, thickness } = partSection(part, stock(part.stockId));
  return edgeLengths(partCorners(part, width, thickness)).map((mm) => mm / 25.4);
};
const messages = (part: Part) => checkPart(part, stock(part.stockId), 'imperial').map((i) => i.message);
const close = (values: number[]) => values.map((n) => expect.closeTo(n, 6));

describe('part shape', () => {
  it('shortens the far edge by the width on each 45° miter', () => {
    let part = withEndCut(board(), { type: 'endCut', end: 'A', miter: 45, bevel: 0 });
    part = withEndCut(part, { type: 'endCut', end: 'B', miter: 45, bevel: 0 });
    expect(lengthsInInches(part)).toEqual(close([24, 24, 17, 17]));
  });

  it('keeps every edge the same length on parallel miters', () => {
    let part = withEndCut(board(), { type: 'endCut', end: 'A', miter: 45, bevel: 0 });
    part = withEndCut(part, { type: 'endCut', end: 'B', miter: -45, bevel: 0 });
    expect(lengthsInInches(part)).toEqual(close([20.5, 20.5, 20.5, 20.5]));
  });

  it('applies compound angles with saw settings, keeping the end flat', () => {
    const part = withEndCut(board(), { type: 'endCut', end: 'B', miter: 30, bevel: -20 });
    const corners = partCorners(part, inches(3.5), inches(1.5));
    const [a, b, c, d] = partFaces(corners)[1];
    const sub = (p: Vec3, q: Vec3) => p.map((v, i) => v - q[i]);
    const [u, v, w] = [sub(b, a), sub(c, a), sub(d, a)];
    const volume =
      u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]);
    expect(volume).toBeCloseTo(0, 4);
    const setback = corners[1][0][1][0] - corners[1][0][0][0];
    expect(setback).toBeCloseTo((inches(1.5) * Math.tan(Math.PI / 9)) / Math.cos(Math.PI / 6), 6);
  });

  it('measures miters across the ripped width', () => {
    const part = withEndCut(withRip(board(), inches(2)), { type: 'endCut', end: 'B', miter: 45, bevel: 0 });
    expect(Math.min(...lengthsInInches(part))).toBeCloseTo(22, 6);
  });
});

describe('checks', () => {
  it('reports crossing cuts, oversize rips and narrow rips', () => {
    let short = { ...board(), length: inches(5) };
    short = withEndCut(short, { type: 'endCut', end: 'A', miter: 45, bevel: 0 });
    short = withEndCut(short, { type: 'endCut', end: 'B', miter: 45, bevel: 0 });
    expect(messages(short)[0]).toMatch(/cross/);
    expect(messages(withRip(board(), inches(4)))[0]).toMatch(/wider/);
    expect(messages(withRip(board(), inches(1)))[0]).toMatch(/Narrow/);
  });

  it('lets plywood rotate on the sheet only when grain is unlocked', () => {
    const panel = { ...createPart(stock('3/4 plywood'), 'Panel'), length: inches(40), width: inches(90) };
    expect(messages(panel)[0]).toMatch(/fit/);
    expect(messages({ ...panel, grainLocked: false })).toEqual([]);
  });
});

describe('project files', () => {
  const saved = () => {
    const mitered = withEndCut(board(), { type: 'endCut', end: 'A', miter: 45, bevel: 10 });
    return { ...createProject(), parts: [mitered, createPart(stock('1/2 plywood'), 'Panel')] };
  };

  it('round-trips parts and stock', () => {
    const original = saved();
    expect(parseProject(serializeProject(original))).toEqual(original);
  });

  it.each([
    ['not JSON', 'nope'],
    ['a newer version', JSON.stringify({ ...saved(), version: 99 })],
    ['unknown stock', JSON.stringify({ ...saved(), stock: [] })],
    ['a negative length', JSON.stringify({ ...saved(), parts: [{ ...board(), length: -1 }] })],
    ['a panel without width', JSON.stringify({ ...saved(), parts: [{ ...saved().parts[1], width: undefined }] })],
  ])('rejects %s', (_, text) => {
    expect(() => parseProject(text)).toThrow(/Not a valid Woodhelper project/);
  });
});
