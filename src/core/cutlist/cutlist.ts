import { edgeLengths, partCorners } from '../../geometry/partShape';
import { checkPart } from '../model/checks';
import { buildProject } from '../joinery/build';
import { EPSILON, formatLength } from '../units/units';
import { endCut, findStock, isRod, partSection, type End, type Part, type Project } from '../model/project';

export interface CutRow {
  /** Short letter used on the cutting diagrams. */
  key: string;
  quantity: number;
  labels: string[];
  stockId: string;
  stockName: string;
  length: number;
  shortLength: number;
  width: number;
  thickness: number;
  ripped: boolean;
  grainLocked: boolean;
  cuts: string[];
  errors: string[];
  parts: Part[];
}

function describeEnd(part: Part, end: End): string[] {
  const { miter, bevel } = endCut(part, end);
  if (!miter && !bevel) return [];
  const pieces = [];
  if (miter) pieces.push(`${Math.abs(miter)}° miter (long ${miter > 0 ? 'near' : 'far'} edge)`);
  if (bevel) pieces.push(`${Math.abs(bevel)}° bevel (long ${bevel > 0 ? 'bottom' : 'top'} face)`);
  return [`End ${end}: ${pieces.join(', ')}`];
}

/** A, B, … Z, AA, AB, … */
export function rowKey(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : rowKey(Math.floor(index / 26) - 1) + letter;
}

const HALF_TURN = { 'near edge': 'far edge', 'far edge': 'near edge', 'top face': 'bottom face', 'bottom face': 'top face' };
const QUARTER_TURN = { 'near edge': 'bottom face', 'bottom face': 'far edge', 'far edge': 'top face', 'top face': 'near edge' };

/**
 * The cuts described the same way however the board is rolled over, so that a
 * left and a right side that are really the same board are grouped, while true
 * mirror images are not.
 */
function sameHoweverRolled(cuts: string[], squareSection: boolean): string[] {
  const roll = (from: string[], turn: Record<string, string>) =>
    from.map((cut) => cut.replace(/(?:near|far) edge|(?:top|bottom) face/g, (name) => turn[name])).sort();
  const turned = [[...cuts].sort(), roll(cuts, HALF_TURN)];
  // With cuts only on its ends, a board can be turned end for end as well.
  if (cuts.every((cut) => cut.startsWith('End '))) {
    const swapped = cuts.map((cut) => cut.replace(/^End ([AB])/, (_, end) => `End ${end === 'A' ? 'B' : 'A'}`));
    const across = roll(swapped, { ...HALF_TURN, 'top face': 'top face', 'bottom face': 'bottom face' });
    turned.push(across, roll(across, HALF_TURN));
  }
  // Cuts on an end, such as a tenon, have a direction that a quarter turn would change.
  if (squareSection && !cuts.some((cut) => cut.startsWith('End '))) {
    const quarter = roll(cuts, QUARTER_TURN);
    turned.push(quarter, roll(quarter, HALF_TURN));
  }
  return turned.reduce((best, next) => (next.join('\n') < best.join('\n') ? next : best));
}

/** Identical parts from the whole project, grouped with a quantity. */
export function cutList(project: Project): CutRow[] {
  const rows = new Map<string, Omit<CutRow, 'key'>>();
  for (const piece of buildProject(project).pieces) {
    const part = piece.cut;
    const stock = findStock(project, part);
    const { width, thickness } = partSection(part, stock);
    const shaping = [
      ...(part.round && !isRod({ ...part, round: undefined }, stock) ? [`Turn round to ${formatLength(part.round, project.units)}`] : []),
      ...(part.outline ? [part.outline.circle ? `Cut to a ${formatLength(part.outline.circle, project.units)} circle` : 'Cut to shape'] : []),
    ];
    const cuts = [...shaping, ...describeEnd(part, 'A'), ...describeEnd(part, 'B'), ...[...piece.notes].sort()];
    const ripped = stock.kind === 'board' && part.operations.some((op) => op.type === 'rip');
    const grainLocked = stock.kind === 'sheet' && (part.grainLocked ?? false);
    const id = JSON.stringify([
      stock.id,
      ...[part.length, width, thickness].map((v) => v.toFixed(2)),
      sameHoweverRolled(cuts, stock.kind === 'board' && Math.abs(width - thickness) <= EPSILON),
      grainLocked,
      part.measuredWidth?.toFixed(2),
      part.outline?.points.map((p) => p.map((v) => v.toFixed(1))),
    ]);
    const row = rows.get(id);
    if (row) {
      row.quantity++;
      row.labels.push(part.label);
      row.parts.push(part);
      continue;
    }
    rows.set(id, {
      quantity: 1,
      labels: [part.label],
      stockId: stock.id,
      stockName: stock.name,
      length: part.length,
      shortLength: Math.max(0, Math.min(...edgeLengths(partCorners(part, width, thickness))) - piece.short),
      width,
      thickness,
      ripped,
      grainLocked,
      cuts,
      errors: checkPart(part, stock, project.units)
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.message),
      parts: [part],
    });
  }
  const order = project.stock.map((s) => s.id);
  return [...rows.values()]
    .sort((a, b) => order.indexOf(a.stockId) - order.indexOf(b.stockId) || b.length - a.length || b.width - a.width)
    .map((row, i) => ({ ...row, key: rowKey(i) }));
}
