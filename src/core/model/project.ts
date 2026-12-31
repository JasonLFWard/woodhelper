import { defaultStock, type Stock } from '../lumber/catalog';
import { inches, type UnitSystem } from '../units/units';

export const PROJECT_VERSION = 5;
export const MAX_ANGLE = 75;

/** Model space: x to the right, y towards the back, z up. */
export type Vec3 = [number, number, number];

export interface Transform {
  /** Centre of the part's blank. */
  position: Vec3;
  /** Degrees, applied about x, then y, then z. */
  rotation: Vec3;
}

export type Build = 'auto' | 'single' | 'panel' | 'cabinet' | 'table' | 'cylinder';
export type Material = 'auto' | 'plywood' | 'lumber';

export type Point = [number, number];

/** A drawn outline. The boards that make it up are generated, not stored. */
export interface Shape {
  id: string;
  name: string;
  /** Left, front, bottom corner. */
  position: Vec3;
  /** Width (x), depth (y), height (z). Zero until it has been given. */
  size: Vec3;
  build: Build;
  material: Material;
  /** Flat pieces: the axis the grain runs along, if not the longer side. Cylinders: the axis they run along. */
  grain?: 0 | 1 | 2;
  /** Cabinet only. */
  shelves: number;
  back: boolean;
  /** Table only. */
  topStockId: string;
  legStockId: string;
  apronStockId: string;
  overhang: number;
}

export interface Settings {
  kerf: number;
  /** Removed from each end of a bought board. */
  endTrim: number;
  /** Pieces drawn no further apart than this are taken to touch. */
  touch: number;
}

export const defaultSettings = (): Settings => ({ kerf: inches(1 / 8), endTrim: inches(1 / 4), touch: inches(1 / 4) });

export function createShape(position: Vec3, size: Vec3, name: string): Shape {
  const large = size[2] >= inches(30) && size[0] >= inches(48);
  return {
    id: crypto.randomUUID(),
    name,
    position,
    size,
    build: 'auto',
    material: 'auto',
    shelves: 1,
    back: true,
    topStockId: '3/4 plywood',
    legStockId: large ? '4x4' : '2x2',
    apronStockId: '1x4',
    overhang: inches(1),
  };
}

export type End = 'A' | 'B';

/**
 * Angles are in degrees from square, as set on a miter saw with the board flat.
 * Positive miter: the long point is on the near edge; negative: the far edge.
 * Positive bevel: the long point is on the bottom face; negative: the top face.
 */
export interface EndCut {
  type: 'endCut';
  end: End;
  miter: number;
  bevel: number;
}

export interface Rip {
  type: 'rip';
  width: number;
}

export type Operation = EndCut | Rip;

export interface Part {
  id: string;
  label: string;
  stockId: string;
  /** Overall length, long point to long point. */
  length: number;
  /** Sheet parts only. Boards take their width from the stock or a rip. */
  width?: number;
  grainLocked?: boolean;
  measuredThickness?: number;
  /** Boards only: measured width of the board before ripping. */
  measuredWidth?: number;
  operations: Operation[];
  /** Where the part sits in the assembly. Unset until it is moved there. */
  transform?: Transform;
  /** Diameter of a part turned round along its length. */
  round?: number;
  /** A shape cut out of the blank, from end A and the near edge. `circle` is its diameter. */
  outline?: { points: Point[]; circle?: number };
  /** Shared by the boards glued up into one panel, so they are joined as one. */
  panel?: string;
}

export const JOINT_TYPES = ['screws', 'pocket', 'dowel', 'dado', 'mortise', 'miter', 'box', 'dovetail', 'halflap', 'socket'] as const;
export type JointType = (typeof JOINT_TYPES)[number];

/** Sizes chosen by hand. Anything unset is worked out from the boards. */
export interface JointParams {
  depth?: number;
  width?: number;
  thickness?: number;
  diameter?: number;
  count?: number;
  /** Dovetail slope, as 1 in this many. */
  slope?: number;
}

/** How two touching parts are joined. One joint shapes both of them. */
export interface Joint {
  /** The part whose end meets the other. */
  a: string;
  b: string;
  type: JointType;
  params: JointParams;
}

/** An alignment line on the drawing, at a fixed position along one axis. */
export interface Guide {
  id: string;
  axis: 0 | 1 | 2;
  value: number;
}

/** A back panel let into grooves in the boards around it. */
export interface Inset {
  part: string;
  /** From the back edge of the boards around it to the panel. */
  offset: number;
  /** Of the grooves. */
  depth: number;
  /** Slides up past the bottom board once the rest is glued, instead of being trapped between the boards. */
  fromBelow?: boolean;
}

/** A named group of boards, such as a drawer. A board is in one at most. */
export interface Assembly {
  id: string;
  name: string;
  /** Ids of parts, or of drawn shapes for all of their boards. */
  members: string[];
}

export interface Project {
  version: number;
  name: string;
  units: UnitSystem;
  stock: Stock[];
  parts: Part[];
  shapes: Shape[];
  joints: Joint[];
  insets: Inset[];
  assemblies: Assembly[];
  guides: Guide[];
  settings: Settings;
}

export function createProject(): Project {
  return {
    version: PROJECT_VERSION,
    name: 'Untitled project',
    units: 'imperial',
    stock: defaultStock(),
    parts: [],
    shapes: [],
    joints: [],
    insets: [],
    assemblies: [],
    guides: [],
    settings: defaultSettings(),
  };
}

export function createPart(stock: Stock, label: string): Part {
  const base = { id: crypto.randomUUID(), label, stockId: stock.id, operations: [] };
  return stock.kind === 'board'
    ? { ...base, length: inches(24) }
    : { ...base, length: inches(24), width: inches(12), grainLocked: true };
}

export function findStock(project: Project, part: Part): Stock {
  const stock = project.stock.find((s) => s.id === part.stockId);
  if (!stock) throw new Error(`Unknown stock: ${part.stockId}`);
  return stock;
}

export function endCut(part: Part, end: End): EndCut {
  const found = part.operations.find((op): op is EndCut => op.type === 'endCut' && op.end === end);
  return found ?? { type: 'endCut', end, miter: 0, bevel: 0 };
}

export function ripWidth(part: Part): number | undefined {
  return part.operations.find((op): op is Rip => op.type === 'rip')?.width;
}

export function withEndCut(part: Part, cut: EndCut): Part {
  const others = part.operations.filter((op) => !(op.type === 'endCut' && op.end === cut.end));
  const square = cut.miter === 0 && cut.bevel === 0;
  return { ...part, operations: square ? others : [...others, cut] };
}

export function withRip(part: Part, width: number | undefined): Part {
  const others = part.operations.filter((op) => op.type !== 'rip');
  return { ...part, operations: width === undefined ? others : [{ type: 'rip', width }, ...others] };
}

/** Whether a part is a rod, either bought round or turned. */
export const isRod = (part: Part, stock: Stock) => part.round !== undefined || (stock.kind === 'board' && stock.round === true);

/** Finished cross-section of a part, in mm. */
export function partSection(part: Part, stock: Stock): { width: number; thickness: number } {
  if (part.round) return { width: part.round, thickness: part.round };
  const thickness = part.measuredThickness ?? stock.thickness;
  if (stock.kind === 'sheet') return { thickness, width: part.width ?? 0 };
  return { thickness, width: ripWidth(part) ?? part.measuredWidth ?? stock.width };
}
