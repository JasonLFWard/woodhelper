import { edgeLengths, partCorners } from '../../geometry/partShape';
import { checkPart } from '../model/checks';
import { buildProject } from '../joinery/build';
import { endCut, findStock, partSection, type End, type Part, type Project } from '../model/project';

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

/** Identical parts from the whole project, grouped with a quantity. */
export function cutList(project: Project): CutRow[] {
  const rows = new Map<string, Omit<CutRow, 'key'>>();
  for (const piece of buildProject(project).pieces) {
    const part = piece.cut;
    const stock = findStock(project, part);
    const { width, thickness } = partSection(part, stock);
    const cuts = [...describeEnd(part, 'A'), ...describeEnd(part, 'B'), ...[...piece.notes].sort()];
    const ripped = stock.kind === 'board' && part.operations.some((op) => op.type === 'rip');
    const grainLocked = stock.kind === 'sheet' && (part.grainLocked ?? false);
    const id = JSON.stringify([
      stock.id,
      ...[part.length, width, thickness].map((v) => v.toFixed(2)),
      cuts,
      grainLocked,
      part.measuredWidth?.toFixed(2),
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
