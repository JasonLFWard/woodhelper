import type { Project } from '../model/project';
import type { Placed } from './assembly';
import { boardsIn } from './groups';

/**
 * What can be selected: drawn shapes, parts added by hand, and single boards of
 * a drawn shape, all by id. The same ids make up an assembly.
 */
export interface Selection {
  /** Those that still exist. */
  picked: string[];
  /** The shapes and parts they are, or belong to. These are what moves. */
  pieces: string[];
  /** Every board they stand for. */
  boards: Set<string>;
}

export const isPiece = (project: Project, id: string) => project.shapes.some((s) => s.id === id) || project.parts.some((p) => p.id === id);

const shapeOf = (placed: Placed[], id: string) => placed.find((p) => p.part.id === id)?.shapeId;

export function resolve(project: Project, placed: Placed[], ids: string[]): Selection {
  const picked = ids.filter((id) => isPiece(project, id) || shapeOf(placed, id) !== undefined);
  return {
    picked,
    pieces: [...new Set(picked.map((id) => (isPiece(project, id) ? id : shapeOf(placed, id)!)))],
    boards: new Set(boardsIn(placed, picked)),
  };
}

/** What to select for one board: a piece made of just that board is selected as itself, so that it can be edited. */
export function pickFor(placed: Placed[], boardId: string): string {
  const shape = shapeOf(placed, boardId);
  return shape && placed.filter((p) => p.shapeId === shape).length === 1 ? shape : boardId;
}

/** Adds to a selection, or takes out what was in it. A piece and its own boards are never both in it. */
export function toggle(placed: Placed[], picked: string[], ids: string[]): string[] {
  if (ids.every((id) => picked.includes(id))) return picked.filter((id) => !ids.includes(id));
  return ids.reduce((list, id) => {
    if (list.includes(id)) return list;
    const shape = shapeOf(placed, id);
    return [...list.filter((other) => other !== shape && shapeOf(placed, other) !== id), id];
  }, picked);
}
