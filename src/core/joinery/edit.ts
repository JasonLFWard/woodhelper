import type { Joint, JointParams, JointType } from '../model/project';
import type { Connection } from './connections';

/** A joint, or a plain butt when the type is unset. */
export interface JointChange {
  connection: Connection;
  type: JointType | undefined;
  params: JointParams;
}

export function applyChanges(joints: Joint[], changes: JointChange[]): Joint[] {
  let next = joints;
  for (const { connection, type, params } of changes) {
    const [a, b] = [connection.a.part.id, connection.b.part.id];
    next = next.filter((j) => !((j.a === a && j.b === b) || (j.a === b && j.b === a)));
    if (type) next = [...next, { a, b, type, params }];
  }
  return next;
}

/** The board or glued-up panel a part belongs to. */
const boardOf = ({ part }: Connection['a']) => part.panel ?? part.id;

/**
 * Which piece of furniture a connection belongs to: the drawn shape, or, where
 * separately drawn or added boards meet, everything they are joined up with.
 */
function assemblies(connections: Connection[]): (c: Connection) => string {
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    const up = parent.get(id);
    return up === undefined ? id : root(up);
  };
  for (const c of connections) {
    const [a, b] = [root(boardOf(c.a)), root(boardOf(c.b))];
    if (a !== b) parent.set(a, b);
  }
  return (c) => (c.a.shapeId && c.a.shapeId === c.b.shapeId ? `shape ${c.a.shapeId}` : root(boardOf(c.a)));
}

/**
 * Where two boards or panels meet. A glued-up panel touches with each of its
 * strips, and all of those are one joint to the woodworker.
 */
export function junctions(connections: Connection[]): Connection[][] {
  const found = new Map<string, Connection[]>();
  for (const c of connections) {
    const key = [boardOf(c.a), boardOf(c.b), c.kind, c.n, c.dir, c.flush].join(' ');
    found.set(key, [...(found.get(key) ?? []), c]);
  }
  return [...found.values()];
}

/**
 * Connections built like this one in the same piece of furniture, such as the
 * other three corners of a box.
 */
export function matching(connections: Connection[], c: Connection): Connection[] {
  const assembly = assemblies(connections);
  return connections.filter(
    (other) =>
      other.id !== c.id &&
      other.kind === c.kind &&
      assembly(other) === assembly(c) &&
      other.a.part.stockId === c.a.part.stockId &&
      other.b.part.stockId === c.b.part.stockId,
  );
}

/** Where the other end of the joining board meets something in the same way. */
export function oppositeEnd(connections: Connection[], c: Connection): Connection[] {
  if (c.kind === 'side') return [];
  return connections.filter(
    (other) => boardOf(other.a) === boardOf(c.a) && other.n === c.n && other.dir !== c.dir && other.kind === c.kind,
  );
}

/** The same for the board being cut into: a board meeting its other end. */
export function otherEndOfReceiver(connections: Connection[], c: Connection): Connection[] {
  if (c.flush === undefined) return [];
  return connections.filter(
    (other) =>
      boardOf(other.b) === boardOf(c.b) &&
      other.n === c.n &&
      other.dir === c.dir &&
      other.kind === c.kind &&
      other.flush === -c.flush!,
  );
}
