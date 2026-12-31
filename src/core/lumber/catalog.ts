import { inches } from '../units/units';

export interface BoardLength {
  length: number;
  price?: number;
}

export interface SheetSize {
  length: number;
  width: number;
  price?: number;
}

export type Stock =
  | {
      kind: 'board';
      id: string;
      name: string;
      thickness: number;
      width: number;
      lengths: BoardLength[];
      /** A dowel rod: thickness and width are its diameter. */
      round?: boolean;
    }
  | { kind: 'sheet'; id: string; name: string; thickness: number; sizes: SheetSize[] };

/** [name, actual thickness, actual width] in inches */
const BOARDS: [string, number, number][] = [
  ['1x2', 0.75, 1.5],
  ['1x3', 0.75, 2.5],
  ['1x4', 0.75, 3.5],
  ['1x6', 0.75, 5.5],
  ['1x8', 0.75, 7.25],
  ['1x10', 0.75, 9.25],
  ['1x12', 0.75, 11.25],
  ['5/4x6', 1, 5.5],
  ['2x2', 1.5, 1.5],
  ['2x3', 1.5, 2.5],
  ['2x4', 1.5, 3.5],
  ['2x6', 1.5, 5.5],
  ['2x8', 1.5, 7.25],
  ['2x10', 1.5, 9.25],
  ['2x12', 1.5, 11.25],
  ['4x4', 3.5, 3.5],
  ['6x6', 5.5, 5.5],
];

/** [name, diameter] in inches */
const RODS: [string, number][] = [
  ['1/4 dowel rod', 1 / 4],
  ['3/8 dowel rod', 3 / 8],
  ['1/2 dowel rod', 1 / 2],
  ['5/8 dowel rod', 5 / 8],
  ['3/4 dowel rod', 3 / 4],
  ['1 dowel rod', 1],
  ['1-1/4 dowel rod', 1.25],
];

/** [name, typical actual thickness] in inches. Measure the real sheet. */
const PLYWOOD: [string, number][] = [
  ['1/4 plywood', 1 / 4],
  ['1/2 plywood', 15 / 32],
  ['5/8 plywood', 19 / 32],
  ['3/4 plywood', 23 / 32],
];

const feet = (...values: number[]) => values.map((ft) => inches(ft * 12));

function boardLengths(name: string): number[] {
  if (name.startsWith('1x') || name.startsWith('5/4')) return feet(6, 8, 10, 12);
  if (name === '4x4' || name === '6x6') return feet(8, 10, 12);
  const long = feet(8, 10, 12, 14, 16);
  // 92-5/8" precut studs
  return name === '2x4' || name === '2x6' ? [inches(92.625), ...long] : long;
}

export const rodStock = (): Stock[] =>
  RODS.map(([name, diameter]) => ({
    kind: 'board',
    id: name,
    name,
    round: true,
    thickness: inches(diameter),
    width: inches(diameter),
    lengths: feet(3, 4).map((length) => ({ length })),
  }));

export function defaultStock(): Stock[] {
  return [
    ...BOARDS.map(([name, thickness, width]): Stock => ({
      kind: 'board',
      id: name,
      name,
      thickness: inches(thickness),
      width: inches(width),
      lengths: boardLengths(name).map((length) => ({ length })),
    })),
    ...rodStock(),
    ...PLYWOOD.map(([name, thickness]): Stock => ({
      kind: 'sheet',
      id: name,
      name,
      thickness: inches(thickness),
      sizes: [{ length: inches(96), width: inches(48) }],
    })),
  ];
}
