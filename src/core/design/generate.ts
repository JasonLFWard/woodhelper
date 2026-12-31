import { eulerFromMatrix } from '../../geometry/transform';
import type { Stock } from '../lumber/catalog';
import type { Material, Part, Shape, Vec3 } from '../model/project';
import { EPSILON, formatLength, inches, type UnitSystem } from '../units/units';

type Board = Extract<Stock, { kind: 'board' }>;
type Axis = 0 | 1 | 2;

/** How far a drawn thickness may be from real stock and still count as it. */
const THICKNESS_TOLERANCE = inches(1 / 16);
/** Widest board used when gluing up a wide panel. */
const GLUE_UP_WIDTH = inches(5.5);
const MIN_GLUE_UP_STRIP = inches(2);
/** Anything this thin is a board or panel rather than a box. */
const THIN = inches(1.5);
/** Widest cross-section still treated as a single stick. */
const STICK = inches(5.5);

export interface Generated {
  parts: Part[];
  /** Places where real lumber differs from what was drawn. */
  notes: string[];
}

export function resolveBuild(shape: Shape): Exclude<Shape['build'], 'auto'> {
  if (shape.build !== 'auto') return shape.build;
  const [a, b] = [...shape.size].sort((x, y) => x - y);
  if (a <= THIN + THICKNESS_TOLERANCE) return b <= STICK + EPSILON ? 'single' : 'panel';
  return b <= STICK + EPSILON ? 'single' : 'cabinet';
}

class Builder {
  readonly parts: Part[] = [];
  readonly notes = new Set<string>();

  constructor(
    private readonly shape: Shape,
    private readonly stock: Stock[],
    private readonly units: UnitSystem,
  ) {}

  private show = (mm: number) => formatLength(mm, this.units);

  private get boards(): Board[] {
    return this.stock.filter((s): s is Board => s.kind === 'board');
  }

  findStock(id: string): Stock {
    const found = this.stock.find((s) => s.id === id);
    if (!found) throw new Error(`Unknown stock: ${id}`);
    return found;
  }

  /**
   * Adds one part filling a box aligned with the model axes. The part is as
   * thick as its stock, growing from `min` unless `fromTop` keeps the far face.
   */
  add(label: string, stock: Stock, min: Vec3, size: Vec3, lengthAxis: Axis, widthAxis: Axis, fromTop = false, panel?: string): void {
    const thicknessAxis = (3 - lengthAxis - widthAxis) as Axis;
    const drawn = size[thicknessAxis];
    const thickness = stock.thickness;
    if (Math.abs(drawn - thickness) > EPSILON) {
      this.notes.add(`Drawn ${this.show(drawn)} thick; ${stock.name} is actually ${this.show(thickness)}.`);
    }
    const length = size[lengthAxis];
    const width = size[widthAxis];
    if (length <= EPSILON || width <= EPSILON) return this.tooSmall();

    const position = min.map((v, i) => v + size[i] / 2) as Vec3;
    if (fromTop) position[thicknessAxis] = min[thicknessAxis] + size[thicknessAxis] - thickness / 2;
    else position[thicknessAxis] = min[thicknessAxis] + thickness / 2;

    const l = [0, 0, 0];
    const w = [0, 0, 0];
    l[lengthAxis] = 1;
    w[widthAxis] = 1;
    const t = [l[1] * w[2] - l[2] * w[1], l[2] * w[0] - l[0] * w[2], l[0] * w[1] - l[1] * w[0]];
    const rotation = eulerFromMatrix([
      [l[0], w[0], t[0]],
      [l[1], w[1], t[1]],
      [l[2], w[2], t[2]],
    ]);

    const base: Part = {
      // Named by role, so joinery stays on the same board when the drawing changes.
      id: `${this.shape.id}:${label || 'board'}`,
      label: `${this.shape.name} ${label}`.trim(),
      stockId: stock.id,
      length,
      operations: [],
      transform: { position, rotation },
      ...(panel !== undefined && { panel: `${this.shape.id}:${panel || 'board'}` }),
    };
    if (stock.kind === 'sheet') {
      this.parts.push({ ...base, width, grainLocked: true });
    } else {
      const ripped = Math.abs(stock.width - width) > EPSILON;
      this.parts.push({ ...base, operations: ripped ? [{ type: 'rip', width }] : [] });
    }
  }

  tooSmall(): void {
    this.notes.add('Too small to build this way. Make the shape bigger.');
  }

  private nearestThickness<T extends Stock>(candidates: T[], thickness: number): T[] {
    const gap = (s: Stock) => Math.abs(s.thickness - thickness);
    const best = Math.min(...candidates.map(gap));
    return candidates.filter((s) => gap(s) <= Math.max(best, THICKNESS_TOLERANCE) + EPSILON);
  }

  /** The narrowest board of a suitable thickness that the width can come from. */
  private boardFor(thickness: number, width: number): Board | undefined {
    return this.nearestThickness(this.boards, thickness)
      .filter((b) => b.width >= width - EPSILON)
      .sort((a, b) => a.width - b.width)[0];
  }

  private sheetFor(thickness: number): Stock | undefined {
    return this.stock.find((s) => s.kind === 'sheet' && Math.abs(s.thickness - thickness) <= THICKNESS_TOLERANCE);
  }

  /** A flat or stick-shaped box, choosing plywood, a board or a glue-up. */
  slab(label: string, min: Vec3, size: Vec3, lengthAxis: Axis, widthAxis: Axis, material: Material, fromTop = false) {
    const thicknessAxis = (3 - lengthAxis - widthAxis) as Axis;
    const thickness = size[thicknessAxis];
    const width = size[widthAxis];
    if (width <= EPSILON || size[lengthAxis] <= EPSILON) return this.tooSmall();

    const sheet = material === 'lumber' ? undefined : this.sheetFor(thickness);
    const board = this.boardFor(thickness, width);
    const exact = board && Math.abs(board.width - width) <= EPSILON;
    const wantSheet = sheet && (material === 'plywood' || (!exact && width > STICK) || !board);
    if (material === 'plywood' && !sheet) this.notes.add(`No plywood is ${this.show(thickness)} thick; used lumber.`);

    const chosen = wantSheet ? sheet : board;
    if (chosen) return this.add(label, chosen, min, size, lengthAxis, widthAxis, fromTop);
    this.glueUp(label, min, size, lengthAxis, widthAxis, fromTop);
  }

  private glueUp(label: string, min: Vec3, size: Vec3, lengthAxis: Axis, widthAxis: Axis, fromTop: boolean) {
    const thickness = size[3 - lengthAxis - widthAxis];
    const candidates = this.nearestThickness(this.boards, thickness).sort((a, b) => b.width - a.width);
    const board = candidates.find((b) => b.width <= GLUE_UP_WIDTH + EPSILON) ?? candidates[0];
    if (!board) return this.tooSmall();

    const total = size[widthAxis];
    const count = Math.ceil((total - EPSILON) / board.width);
    const widths = Array<number>(count).fill(board.width);
    widths[count - 1] = total - board.width * (count - 1);
    if (count > 1 && widths[count - 1] < MIN_GLUE_UP_STRIP) {
      const half = (widths[count - 1] + widths[count - 2]) / 2;
      widths[count - 1] = widths[count - 2] = half;
    }

    let offset = 0;
    widths.forEach((width, i) => {
      const stripMin = [...min] as Vec3;
      const stripSize = [...size] as Vec3;
      stripMin[widthAxis] += offset;
      stripSize[widthAxis] = width;
      this.add(`${label} ${i + 1}`.trim(), board, stripMin, stripSize, lengthAxis, widthAxis, fromTop, label);
      offset += width;
    });
    this.notes.add('Wide lumber panels are glued up from boards. Allow extra width if you joint the edges.');
  }

  single(): void {
    const { position, size, grain } = this.shape;
    const [thin, ...flat] = ([0, 1, 2] as Axis[]).sort((a, b) => size[a] - size[b]);
    const lengthAxis = grain !== undefined && grain !== thin ? grain : flat[1];
    this.slab('', position, size, lengthAxis, (3 - thin - lengthAxis) as Axis, this.shape.material);
  }

  panel(): void {
    this.single();
  }

  cabinet(): void {
    const { position: [x, y, z], size: [w, d, h], shelves, back } = this.shape;
    const material = this.shape.material === 'lumber' ? 'lumber' : 'plywood';
    const nominal = inches(0.75);
    const actual = (material === 'plywood' ? this.sheetFor(nominal) : this.boardFor(nominal, inches(1.5)))?.thickness;
    const backStock = back ? this.sheetFor(inches(0.25)) : undefined;
    const t = actual ?? nominal;
    const depth = d - (backStock?.thickness ?? 0);
    const inner = w - 2 * t;
    if (inner <= EPSILON || h <= 2 * t + EPSILON || depth <= EPSILON) return this.tooSmall();

    this.slab('left side', [x, y, z], [t, depth, h], 2, 1, material);
    this.slab('right side', [x + w - t, y, z], [t, depth, h], 2, 1, material);
    this.slab('bottom', [x + t, y, z], [inner, depth, t], 0, 1, material);
    this.slab('top', [x + t, y, z + h - t], [inner, depth, t], 0, 1, material);
    const gap = (h - 2 * t - shelves * t) / (shelves + 1);
    if (shelves > 0 && gap <= EPSILON) this.tooSmall();
    else {
      for (let i = 1; i <= shelves; i++) {
        this.slab(`shelf ${i}`, [x + t, y, z + i * (gap + t)], [inner, depth, t], 0, 1, material);
      }
    }
    if (backStock) this.add('back', backStock, [x, y + depth, z], [w, backStock.thickness, h], 2, 0);
  }

  table(): void {
    const { position: [x, y, z], size: [w, d, h], overhang } = this.shape;
    const top = this.findStock(this.shape.topStockId);
    const leg = this.findStock(this.shape.legStockId);
    const apron = this.findStock(this.shape.apronStockId);
    if (leg.kind !== 'board' || apron.kind !== 'board') return this.tooSmall();

    const legX = leg.width;
    const legY = leg.thickness;
    const legHeight = h - top.thickness;
    const spanX = w - 2 * overhang - 2 * legX;
    const spanY = d - 2 * overhang - 2 * legY;
    if (spanX <= EPSILON || spanY <= EPSILON || legHeight < apron.width - EPSILON) return this.tooSmall();

    this.slab(
      'top',
      [x, y, z + legHeight],
      [w, d, top.thickness],
      w >= d ? 0 : 1,
      w >= d ? 1 : 0,
      top.kind === 'sheet' ? 'plywood' : 'lumber',
      true,
    );
    const left = x + overhang;
    const right = x + w - overhang;
    const front = y + overhang;
    const rear = y + d - overhang;
    const legs: [string, number, number][] = [
      ['front left leg', left, front],
      ['front right leg', right - legX, front],
      ['back left leg', left, rear - legY],
      ['back right leg', right - legX, rear - legY],
    ];
    for (const [label, lx, ly] of legs) this.add(label, leg, [lx, ly, z], [legX, legY, legHeight], 2, 0);

    const apronZ = z + legHeight - apron.width;
    const t = apron.thickness;
    this.add('front apron', apron, [left + legX, front, apronZ], [spanX, t, apron.width], 0, 2);
    this.add('back apron', apron, [left + legX, rear - t, apronZ], [spanX, t, apron.width], 0, 2);
    this.add('left apron', apron, [left, front + legY, apronZ], [t, spanY, apron.width], 1, 2);
    this.add('right apron', apron, [right - t, front + legY, apronZ], [t, spanY, apron.width], 1, 2);
  }
}

/** The boards that make up a drawn shape, positioned where it was drawn. */
export function generateParts(shape: Shape, stock: Stock[], units: UnitSystem): Generated {
  const builder = new Builder(shape, stock, units);
  builder[resolveBuild(shape)]();
  return { parts: builder.parts, notes: [...builder.notes] };
}
