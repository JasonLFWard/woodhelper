import { assemblyParts, type Placed } from '../design/assembly';
import { boundsOf, rotationMatrix, apply } from '../../geometry/transform';
import type { Joint, Part, Project, Transform, Vec3 } from '../model/project';
import { inches } from '../units/units';
import { findConnections, type Connection } from './connections';
import { availableTypes, jointName, jointShape, type End, type Hardware } from './joints';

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

  const placed = assemblyParts(project);
  const connections = findConnections(project, placed);
  const work = new Map(
    placed.map((p) => [
      p.part.id,
      { piece: p, extend: { A: 0, B: 0 } as Record<End, number>, adds: [] as Vec3[][], removes: [] as Vec3[][], notes: [] as string[], short: 0 },
    ]),
  );
  const joints: ActiveJoint[] = [];
  const hardware = new Map<string, number>();
  const warnings = new Set<string>();
  const cuts = new Map<string, Vec3[][]>();

  for (const joint of project.joints) {
    const connection = connections.find((c) => sameParts(joint, c));
    const labels = [joint.a, joint.b].map((id) => work.get(id)?.piece.part.label);
    if (!connection || !availableTypes(connection).includes(joint.type)) {
      if (labels[0] && labels[1]) warnings.add(`The joint between ${labels[0]} and ${labels[1]} no longer fits, so it is ignored.`);
      continue;
    }
    const shape = jointShape(project, connection, joint.type, joint.params);
    const a = work.get(connection.a.part.id)!;
    const b = work.get(connection.b.part.id)!;
    a.adds.push(...shape.volumes);
    b.removes.push(...shape.volumes, ...shape.holes);
    a.removes.push(...shape.holes);
    a.extend[shape.end] += shape.extend;
    a.notes.push(...shape.notesA);
    b.notes.push(...shape.notesB);
    a.short += shape.shortA;
    b.short += shape.shortB;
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

    joints.push({ joint, connection, name: jointName(joint.type, connection) });
  }

  const pieces = [...work.values()].map(({ piece, extend, adds, removes, notes, short }): Piece => {
    const { part, transform } = piece;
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
      notes,
      short,
    };
  });

  const result: Build = {
    pieces,
    connections,
    joints,
    hardware: [...hardware].map(([name, count]) => ({ name, count })),
    warnings: [...warnings],
  };
  cache.set(project, result);
  return result;
}
