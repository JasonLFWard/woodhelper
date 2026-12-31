import { edgeLengths, partCorners } from '../../geometry/partShape';
import type { Stock } from '../lumber/catalog';
import { EPSILON, formatLength, inches, type UnitSystem } from '../units/units';
import { partSection, ripWidth, type Part } from './project';

export interface Issue {
  severity: 'error' | 'warning';
  message: string;
}

/** Rips narrower than this are flagged as needing extra care. */
const NARROW_RIP = inches(2);

export function checkPart(part: Part, stock: Stock, units: UnitSystem): Issue[] {
  const issues: Issue[] = [];
  const error = (message: string) => issues.push({ severity: 'error', message });
  const warn = (message: string) => issues.push({ severity: 'warning', message });
  const show = (mm: number) => formatLength(mm, units);
  const { width, thickness } = partSection(part, stock);

  if (Math.min(...edgeLengths(partCorners(part, width, thickness))) <= EPSILON) {
    error('The end cuts cross each other. Make the part longer or reduce the angles.');
  }

  if (stock.kind === 'board') {
    const boardWidth = part.measuredWidth ?? stock.width;
    const rip = ripWidth(part);
    if (rip !== undefined && rip > boardWidth + EPSILON) {
      error(`Rip width is wider than the ${show(boardWidth)} board.`);
    } else if (rip !== undefined && rip < NARROW_RIP) {
      warn('Narrow rip: use a push stick and a safe setup.');
    }
    const longest = Math.max(0, ...stock.lengths.map((l) => l.length));
    if (part.length > longest + EPSILON) {
      warn(`Longer than the longest ${stock.name} listed (${show(longest)}).`);
    }
  } else {
    const fits = stock.sizes.some((sheet) => {
      const along = part.length <= sheet.length + EPSILON && width <= sheet.width + EPSILON;
      const across = width <= sheet.length + EPSILON && part.length <= sheet.width + EPSILON;
      return along || (!part.grainLocked && across);
    });
    if (!fits) warn(`Does not fit on any listed ${stock.name} sheet.`);
  }
  return issues;
}
