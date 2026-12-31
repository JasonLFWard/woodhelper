import type { Assembly } from '../model/project';
import type { Placed } from './assembly';

/** The boards that some members stand for. The strips of a glued-up panel always stay together. */
export function boardsIn(placed: Placed[], members: string[]): string[] {
  const own = (p: Placed) => members.includes(p.part.id) || (p.shapeId !== undefined && members.includes(p.shapeId));
  const panels = new Set(placed.filter(own).flatMap((p) => p.part.panel ?? []));
  return placed.filter((p) => own(p) || (p.part.panel !== undefined && panels.has(p.part.panel))).map((p) => p.part.id);
}

/** Members for some boards. A whole drawn piece is kept as one, so that it can gain or lose boards. */
function membersFor(placed: Placed[], boards: string[]): string[] {
  const whole = (shapeId: string) => placed.every((p) => p.shapeId !== shapeId || boards.includes(p.part.id));
  return [...new Set(placed.filter((p) => boards.includes(p.part.id)).map((p) => (p.shapeId && whole(p.shapeId) ? p.shapeId : p.part.id)))];
}

/** Puts boards in an assembly, or in none. They leave the one they were in, which goes if that empties it. */
export function regroup(assemblies: Assembly[], placed: Placed[], ids: string[], into?: Assembly): Assembly[] {
  const moving = boardsIn(placed, ids);
  const all = into && !assemblies.some((a) => a.id === into.id) ? [...assemblies, into] : assemblies;
  return all.flatMap((assembly) => {
    const before = boardsIn(placed, assembly.members);
    const after = assembly.id === into?.id ? [...before, ...moving] : before.filter((id) => !moving.includes(id));
    if (assembly.id !== into?.id && after.length === before.length) return [assembly];
    return after.length ? [{ ...assembly, members: membersFor(placed, after) }] : [];
  });
}
