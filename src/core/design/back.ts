import { cross, eulerFromMatrix, unionBoxes, type Box } from '../../geometry/transform';
import { member, type Axis, type Member } from '../joinery/connections';
import type { Part, Project, Vec3 } from '../model/project';
import { inches } from '../units/units';
import { layOut } from './assembly';
import { resolveBuild } from './generate';
import { boardsIn, regroup } from './groups';

const TOLERANCE = inches(1 / 16);
/** How much of the opening has to be covered at the rear for it to count as having a back. */
const COVERED = 0.4;

interface Frame {
  boards: Member[];
  /** What a back would cover, up to its front face. */
  outer: Box;
}

/** The outermost boards on one side, which may be several, such as the strips of a glue-up. */
function outermost(members: Member[], axis: Axis, side: 'min' | 'max'): Member[] {
  const flat = members.filter((m) => m.axes.thickness === axis);
  const pick = side === 'max' ? Math.max : Math.min;
  const face = pick(...flat.map((m) => m.box[side][axis]));
  return flat.filter((m) => Math.abs(m.box[side][axis] - face) <= TOLERANCE);
}

/** Finds the two sides, top and bottom of a box that is open at the back. */
function openFrame(project: Project, boards: Set<string>): Frame | undefined {
  const all = layOut(project).before.map((p) => member(project, p)).filter((m) => m.aligned && !m.round && !m.shaped);
  const chosen = all.filter((m) => boards.has(m.part.id));
  const groups = [outermost(chosen, 0, 'min'), outermost(chosen, 0, 'max'), outermost(chosen, 2, 'min'), outermost(chosen, 2, 'max')];
  if (groups.some((g) => !g.length)) return;
  const [left, right, bottom, top] = groups.map((g) => unionBoxes(g.map((m) => m.box)));
  if (right.min[0] - left.max[0] <= TOLERANCE || top.min[2] - bottom.max[2] <= TOLERANCE) return;

  // Every corner has to be closed. Sides may run on a little, such as down to the floor.
  const recess = Math.max(inches(1), (top.max[2] - bottom.min[2]) * 0.2);
  for (const flat of [bottom, top]) if (flat.min[0] > left.max[0] + TOLERANCE || flat.max[0] < right.min[0] - TOLERANCE) return;
  for (const side of [left, right]) {
    if (side.max[2] < top.min[2] - TOLERANCE || side.min[2] > bottom.max[2] + TOLERANCE) return;
    if (side.max[2] > top.max[2] + recess || side.min[2] < bottom.min[2] - recess) return;
  }
  const rears = [left, right, bottom, top].map((b) => b.max[1]);
  const rear = Math.max(...rears);
  if (rear - Math.min(...rears) > Math.max(TOLERANCE, project.settings.touch)) return;

  const outer: Box = {
    min: [left.min[0], Math.max(...[left, right, bottom, top].map((b) => b.min[1])), bottom.min[2]],
    max: [right.max[0], rear, top.max[2]],
  };
  const middle = (outer.min[1] + rear) / 2;
  const across = (box: Box, axis: Axis) => Math.max(0, Math.min(box.max[axis], outer.max[axis]) - Math.max(box.min[axis], outer.min[axis]));
  const covered = all
    .filter((m) => m.axes.thickness === 1 && m.box.min[1] > middle && m.box.min[1] <= rear + TOLERANCE)
    .reduce((sum, m) => sum + across(m.box, 0) * across(m.box, 2), 0);
  if (covered >= COVERED * across(outer, 0) * across(outer, 2)) return;
  return { boards: groups.flat(), outer };
}

/** Whether some boards form an upright box without a back. */
export const canAddBack = (project: Project, boards: Set<string>): boolean => openFrame(project, boards) !== undefined;

/**
 * Closes the back of a box. A drawn cabinet gets its own back and keeps its
 * depth; otherwise a 1/4" plywood panel goes on behind, in the same assembly.
 */
export function addBack(project: Project, boards: Set<string>, id: string): { changes: Partial<Project>; picked: string } | undefined {
  const frame = openFrame(project, boards);
  if (!frame) return;
  const { placed } = layOut(project);
  const owners = new Set(frame.boards.map((m) => m.shapeId));
  const [owner] = owners;
  const shape = owners.size === 1 ? project.shapes.find((s) => s.id === owner) : undefined;
  if (shape && resolveBuild(shape) === 'cabinet' && !shape.back) {
    return { changes: { shapes: project.shapes.map((s) => (s === shape ? { ...s, back: true } : s)) }, picked: shape.id };
  }

  const gap = (thickness: number) => Math.abs(thickness - inches(1 / 4));
  const [stock] = project.stock.filter((s) => s.kind === 'sheet').sort((a, b) => gap(a.thickness) - gap(b.thickness));
  if (!stock) return;
  const assembly = project.assemblies.find((a) => {
    const held = new Set(boardsIn(placed, a.members));
    return frame.boards.every((m) => held.has(m.part.id));
  });
  const { min, max } = frame.outer;
  const name = assembly?.name ? `${assembly.name} back` : 'Back';
  const taken = new Set(placed.map((p) => p.part.label));
  let label = name;
  for (let n = 2; taken.has(label); n++) label = `${name} ${n}`;
  // Its length runs up and its width across, like the back of a cabinet.
  const [l, w]: Vec3[] = [[0, 0, 1], [1, 0, 0]];
  const t = cross(l, w);
  const part: Part = {
    id,
    label,
    stockId: stock.id,
    length: max[2] - min[2],
    width: max[0] - min[0],
    grainLocked: true,
    operations: [],
    transform: {
      position: [(min[0] + max[0]) / 2, max[1] + stock.thickness / 2, (min[2] + max[2]) / 2],
      rotation: eulerFromMatrix([0, 1, 2].map((i) => [l[i], w[i], t[i]]) as [Vec3, Vec3, Vec3]),
    },
  };
  const parts = [...project.parts, part];
  const assemblies = assembly ? regroup(project.assemblies, layOut({ ...project, parts }).placed, [id], assembly) : project.assemblies;
  return { changes: { parts, assemblies }, picked: id };
}
