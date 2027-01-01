import { pickFor, type Selection } from '../core/design/selection';
import type { Shown } from './pieces';

/** What to select for the board before or after the selected one. A whole piece leads to its own boards. */
export function neighbour(pieces: Shown[], selection: Selection, by: 1 | -1): string[] | null {
  if (!pieces.length) return null;
  const shown = pieces.map((p, i) => (selection.boards.has(p.part.id) ? i : -1)).filter((i) => i >= 0);
  const whole = shown.length > 1;
  const from = !shown.length ? (by > 0 ? -1 : 0) : by > 0 ? shown[0] - (whole ? 1 : 0) : shown[shown.length - 1] + (whole ? 1 : 0);
  return [pickFor(pieces, pieces[(from + by + pieces.length) % pieces.length].part.id)];
}
