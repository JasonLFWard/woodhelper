import type { CutRow } from '../cutlist/cutlist';
import type { Project } from '../model/project';
import { EPSILON } from '../units/units';

export interface Item {
  key: string;
  /** Along the board or the sheet's grain. */
  length: number;
  width: number;
  rotatable: boolean;
}

export interface Offer {
  length: number;
  width: number;
  price?: number;
}

export interface Placement {
  item: Item;
  x: number;
  y: number;
  /** Size as laid out, which is swapped when the piece is turned. */
  length: number;
  width: number;
}

export interface Bin {
  offer: Offer;
  placements: Placement[];
}

export interface Packing {
  bins: Bin[];
  unplaced: Item[];
}

interface Rect {
  x: number;
  y: number;
  length: number;
  width: number;
}

/** A sheet or board being filled, as the free rectangles left on it. */
class Layout {
  private free: Rect[];
  readonly placements: Placement[] = [];

  constructor(
    readonly offer: Offer,
    private readonly kerf: number,
    private readonly trim: number,
  ) {
    this.free = [{ x: trim, y: 0, length: offer.length - 2 * trim, width: offer.width }];
  }

  /** Places the item in the tightest free space, cutting edge to edge. */
  place(item: Item): boolean {
    let best: { rect: Rect; length: number; width: number; score: number } | undefined;
    const turns = item.rotatable ? [false, true] : [false];
    for (const rect of this.free) {
      for (const turned of turns) {
        const length = turned ? item.width : item.length;
        const width = turned ? item.length : item.width;
        if (length > rect.length + EPSILON || width > rect.width + EPSILON) continue;
        // Prefer filling a strip's width, then the shortest leftover.
        const score = (rect.width - width) * 1e6 + (rect.length - length);
        if (!best || score < best.score) best = { rect, length, width, score };
      }
    }
    if (!best) return false;

    const { rect, length, width } = best;
    this.placements.push({ item, x: rect.x - this.trim, y: rect.y, length, width });
    this.free.splice(this.free.indexOf(rect), 1);
    const restLength = rect.length - length - this.kerf;
    const restWidth = rect.width - width - this.kerf;
    // Split so that the larger leftover stays in one piece.
    const splitAlong = restLength * rect.width > restWidth * rect.length;
    if (restLength > EPSILON) {
      this.free.push({ x: rect.x + length + this.kerf, y: rect.y, length: restLength, width: splitAlong ? rect.width : width });
    }
    if (restWidth > EPSILON) {
      this.free.push({ x: rect.x, y: rect.y + width + this.kerf, length: splitAlong ? length : rect.length, width: restWidth });
    }
    return true;
  }
}

function fill(items: Item[], offers: Offer[], choose: (fitting: Offer[]) => Offer, kerf: number, trim: number): Packing {
  const layouts: Layout[] = [];
  const unplaced: Item[] = [];
  for (const item of items) {
    if (layouts.some((layout) => layout.place(item))) continue;
    const fitting = offers.filter((offer) => new Layout(offer, kerf, trim).place(item));
    if (!fitting.length) {
      unplaced.push(item);
      continue;
    }
    const layout = new Layout(choose(fitting), kerf, trim);
    layout.place(item);
    layouts.push(layout);
  }

  // Swap each board for the cheapest one that still holds what was put on it.
  const priced = offers.every((o) => o.price !== undefined);
  const cost = (o: Offer) => (priced ? o.price! : o.length * o.width);
  const bins = layouts.map((layout): Bin => {
    for (const offer of [...offers].sort((a, b) => cost(a) - cost(b))) {
      if (cost(offer) >= cost(layout.offer)) break;
      const smaller = new Layout(offer, kerf, trim);
      if (layout.placements.every((p) => smaller.place(p.item))) return { offer, placements: smaller.placements };
    }
    return { offer: layout.offer, placements: layout.placements };
  });
  return { bins, unplaced };
}

/**
 * Packs pieces onto purchasable boards or sheets. Tries several orderings and
 * size choices and keeps the cheapest, or the least material if not all sizes
 * are priced. A good layout, not a guaranteed best one.
 */
export function pack(items: Item[], offers: Offer[], kerf: number, trim: number): Packing {
  const priced = offers.every((o) => o.price !== undefined);
  const cost = (packing: Packing) =>
    packing.bins.reduce((sum, b) => sum + (priced ? b.offer.price! : b.offer.length * b.offer.width), 0);
  const area = (o: Offer) => o.length * o.width;

  const orders: ((a: Item, b: Item) => number)[] = [
    (a, b) => b.length * b.width - a.length * a.width,
    (a, b) => b.width - a.width || b.length - a.length,
    (a, b) => b.length - a.length || b.width - a.width,
  ];
  const choices: ((fitting: Offer[]) => Offer)[] = [
    (fitting) => fitting.reduce((a, b) => (area(b) > area(a) ? b : a)),
    (fitting) => fitting.reduce((a, b) => (area(b) < area(a) ? b : a)),
    ...offers.map((preferred) => (fitting: Offer[]) => (fitting.includes(preferred) ? preferred : fitting[0])),
  ];

  let best: Packing | undefined;
  for (const order of orders) {
    const sorted = [...items].sort(order);
    for (const choose of choices) {
      const packing = fill(sorted, offers, choose, kerf, trim);
      if (
        !best ||
        packing.unplaced.length < best.unplaced.length ||
        (packing.unplaced.length === best.unplaced.length && cost(packing) < cost(best) - 1e-6)
      ) {
        best = packing;
      }
    }
  }
  return best!;
}

export interface Purchase extends Packing {
  stockId: string;
  stockName: string;
  kind: 'board' | 'sheet';
}

/** What to buy for a cut list, one entry per stock type. */
export function buySheet(project: Project, rows: CutRow[]): Purchase[] {
  const usable = rows.filter((row) => !row.errors.length);
  return project.stock.flatMap((stock): Purchase[] => {
    const own = usable.filter((row) => row.stockId === stock.id);
    if (!own.length) return [];
    const items = own.flatMap((row) =>
      row.parts.map((): Item => ({
        key: row.key,
        length: row.length,
        width: row.width,
        rotatable: stock.kind === 'sheet' && !row.grainLocked,
      })),
    );
    const offers: Offer[] =
      stock.kind === 'sheet' ? stock.sizes : stock.lengths.map((l) => ({ ...l, width: stock.width }));
    // Sheets are bought with good edges, so only boards have their ends trimmed.
    const trim = stock.kind === 'board' ? project.settings.endTrim : 0;
    const packing = offers.length ? pack(items, offers, project.settings.kerf, trim) : { bins: [], unplaced: items };
    return [{ stockId: stock.id, stockName: stock.name, kind: stock.kind, ...packing }];
  });
}
