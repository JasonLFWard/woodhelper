import { describe, expect, it } from 'vitest';
import { assemblyParts, placedBounds } from '../core/design/assembly';
import { createPart, createProject, type Project } from '../core/model/project';
import { inches } from '../core/units/units';
import { keepCorner, placed } from './store';

const project = (): Project => {
  const empty = createProject();
  const stock = empty.stock.find((s) => s.id === '2x4')!;
  return { ...empty, parts: ['one', 'two', 'three'].map((id) => ({ ...createPart(stock, id), id })) };
};

describe('placing parts', () => {
  it('leaves the other parts where they are when one is moved', () => {
    const before = project();
    const places = assemblyParts(before);
    const parts = placed(before, 'one', { position: [0, 0, 5000], rotation: [0, 0, 0] });
    const after = assemblyParts({ ...before, parts });
    expect(after.find((p) => p.part.id === 'one')!.transform.position).toEqual([0, 0, 5000]);
    for (const id of ['two', 'three']) {
      expect(after.find((p) => p.part.id === id)!.transform).toEqual(places.find((p) => p.part.id === id)!.transform);
    }
  });

  it('keeps one end still when a placed part is lengthened', () => {
    const empty = project();
    const old = { ...empty.parts[0], transform: { position: [0, 0, 1000] as [number, number, number], rotation: [0, 90, 0] as [number, number, number] } };
    const part = keepCorner(empty, old, { ...old, length: old.length + inches(6) });
    const box = (p: typeof old) => placedBounds(empty, { part: p, transform: p.transform });
    const [a, b] = [box(old), box(part as typeof old)];
    expect(b.max[2]).toBeCloseTo(a.max[2]);
    expect(b.min[2]).toBeCloseTo(a.min[2] - inches(6));
    expect([b.min[0], b.min[1]]).toEqual([expect.closeTo(a.min[0]), expect.closeTo(a.min[1])]);
  });
});
