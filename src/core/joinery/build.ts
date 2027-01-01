import { layOut, type Placed } from '../design/assembly';
import { boundsOf, rotationMatrix, apply } from '../../geometry/transform';
import type { Groove } from '../design/inset';
import type { Joint, Part, Project, Transform, Vec3 } from '../model/project';
import { inches } from '../units/units';
import { findConnections, member, type Connection } from './connections';
import { availableTypes, jointName, jointShape, type Growth, type Hardware } from './joints';

export interface Piece extends Placed {
  /** The part as it has to be cut, longer where a joint needs it. */
  cut: Part;
  cutTransform: Transform;
  adds: Vec3[][];
  removes: Vec3[][];
  notes: string[];
  /** Difference between the longest and shortest faces made by joints. */
  short: number;
}

export interface ActiveJoint {
  joint: Joint;
  connection: Connection;
  name: string;
}

export interface Build {
  pieces: Piece[];
  connections: Connection[];
  joints: ActiveJoint[];
  hardware: Hardware[];
  grooves: Groove[];
  /** How much each board's own joints add beyond its ends, by part id. */
  growth: Map<string, Growth>;
  warnings: string[];
}

export const sameParts = (joint: Joint, c: Connection) =>
  (joint.a === c.a.part.id && joint.b === c.b.part.id) || (joint.a === c.b.part.id && joint.b === c.a.part.id);

export const jointOn = (project: Project, c: Connection) => project.joints.find((j) => sameParts(j, c));

const cache = new WeakMap<Project, Build>();

/**
 * Everything derived from a project: where each board sits, how joinery changes
 * it and what hardware is needed. All views read this, so they always agree.
 */
export function buildProject(project: Project): Build {
  const known = cache.get(project);
  if (known) return known;

  const { placed, grooves, cutBack, warnings: problems } = layOut(project);
  const connections = findConnections(project, placed, cutBack);
  const work = new Map(
    placed.map((p) => [
      p.part.id,
      { piece: p, adds: [] as Vec3[][], removes: [] as Vec3[][], notes: [] as string[], short: { A: 0, B: 0 } as Growth },
    ]),
  );
  const growth = new Map(placed.map((p): [string, Growth] => [p.part.id, { A: 0, B: 0 }]));
  const joints: ActiveJoint[] = [];
  const hardware = new Map<string, number>();
  const warnings = new Set<string>(problems);
  const cuts = new Map<string, Vec3[][]>();

  for (const joint of project.joints) {
    const connection = connections.find((c) => sameParts(joint, c));
    const labels = [joint.a, joint.b].map((id) => work.get(id)?.piece.part.label);
    if (!connection || !availableTypes(connection).includes(joint.type)) {
      if (labels[0] && labels[1]) warnings.add(`The joint between ${labels[0]} and ${labels[1]} no longer fits, so it is ignored.`);
      continue;
    }
    joints.push({ joint, connection, name: jointName(joint.type, connection) });
    // An end that meets several boards, such as the strips of a panel, still grows once.
    const { end, extend } = jointShape(project, connection, joint.type, joint.params);
    const grown = growth.get(connection.a.part.id)!;
    grown[end] = Math.max(grown[end], extend);
  }

  // Positions are measured from finished ends, so every length has to be known first.
  for (const { joint, connection } of joints) {
    const shape = jointShape(project, connection, joint.type, joint.params, growth);
    const a = work.get(connection.a.part.id)!;
    const b = work.get(connection.b.part.id)!;
    a.adds.push(...shape.volumes);
    b.removes.push(...shape.volumes, ...shape.holes);
    a.removes.push(...shape.holes);
    a.notes.push(...shape.notesA);
    b.notes.push(...shape.notesB);
    a.short[shape.end] = Math.max(a.short[shape.end], shape.shortA);
    if (shape.endOfB) b.short[shape.endOfB] = Math.max(b.short[shape.endOfB], shape.shortB);
    for (const { name, count } of shape.hardware) hardware.set(name, (hardware.get(name) ?? 0) + count);

    // Two cuts into the same board that share space will weaken or spoil it.
    const taken = cuts.get(connection.b.part.id) ?? [];
    const mine = [...shape.volumes, ...shape.holes];
    const overlaps = (x: Vec3[], y: Vec3[]) => {
      const [p, q] = [boundsOf(x), boundsOf(y)];
      return [0, 1, 2].every((i) => Math.min(p.max[i], q.max[i]) - Math.max(p.min[i], q.min[i]) > inches(1 / 32));
    };
    if (mine.some((x) => taken.some((y) => overlaps(x, y)))) {
      warnings.add(`Joints on ${connection.b.part.label} run into each other. Make them shallower or move them.`);
    }
    cuts.set(connection.b.part.id, [...taken, ...mine]);
  }

  for (const { part, volume, note } of grooves) {
    work.get(part)!.removes.push(volume);
    work.get(part)!.notes.push(note);
  }

  // Boards in the same place cannot both be built.
  const solid = placed.map((p) => member(project, p)).filter((m) => m.aligned && !m.shaped && m.squareEnds.A && m.squareEnds.B);
  solid.forEach((a, i) => {
    for (const b of solid.slice(i + 1)) {
      if (a.shapeId && a.shapeId === b.shapeId) continue;
      if (grooves.some((g) => (g.part === a.part.id && g.panel === b.part.id) || (g.part === b.part.id && g.panel === a.part.id))) continue;
      const overlap = [0, 1, 2].map((k) => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]));
      if (overlap.every((v) => v > inches(1 / 16))) warnings.add(`${a.part.label} and ${b.part.label} are in the same place. Move or shorten one.`);
    }
  });

  const pieces = [...work.values()].map(({ piece, adds, removes, notes, short }): Piece => {
    const { part, transform } = piece;
    const extend = growth.get(part.id)!;
    const grow = extend.A + extend.B;
    const shift = apply(rotationMatrix(transform.rotation), [(extend.B - extend.A) / 2, 0, 0]);
    return {
      ...piece,
      cut: grow ? { ...part, length: part.length + grow } : part,
      cutTransform: grow
        ? { ...transform, position: transform.position.map((v, i) => v + shift[i]) as Vec3 }
        : transform,
      adds,
      removes,
      notes: [...new Set(notes)],
      short: short.A + short.B,
    };
  });

  const result: Build = {
    pieces,
    connections,
    joints,
    hardware: [...hardware].map(([name, count]) => ({ name, count })),
    grooves,
    growth,
    warnings: [...warnings],
  };
  cache.set(project, result);
  return result;
}
