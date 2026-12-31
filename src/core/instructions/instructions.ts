import { unionBoxes, type Box } from '../../geometry/transform';
import { buildProject } from '../joinery/build';
import { member, type Axis, type Member } from '../joinery/connections';
import { junctions } from '../joinery/edit';
import { jointName, jointShape, type Hardware } from '../joinery/joints';
import type { JointType, Project, Vec3 } from '../model/project';

/** What a step puts together, with how far to draw it from its final place. */
export interface StepGroup {
  partIds: string[];
  offset: Vec3;
}

export interface Step {
  title: string;
  lines: string[];
  hardware: Hardware[];
  groups: StepGroup[];
}

export interface Instructions {
  steps: Step[];
  /** Things to check before building. */
  warnings: string[];
}

/** A board, or all the strips of a glued-up panel. */
interface Board {
  id: string;
  name: string;
  members: Member[];
}

interface Link {
  a: string;
  b: string;
  /** Boards that touch face to face or edge to edge. */
  faces: boolean;
  type?: JointType;
  /** A back panel sitting in a groove. */
  groove?: boolean;
  name: string;
  /** The direction the two boards slide together. */
  axis: Axis;
  /** Boards that lock together cannot be fitted from any other direction. */
  locks: boolean;
  hardware: Hardware[];
}

const LOCKING: JointType[] = ['dowel', 'dado', 'mortise', 'box', 'dovetail', 'halflap'];
const ORDERS: Axis[][] = [[0, 1, 2], [1, 0, 2], [0, 2, 1], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

const boardId = (m: Member) => m.part.panel ?? m.part.id;
const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

function addHardware(all: Hardware[]): Hardware[] {
  const counts = new Map<string, number>();
  for (const { name, count } of all) counts.set(name, (counts.get(name) ?? 0) + count);
  return [...counts].map(([name, count]) => ({ name, count }));
}

/** Which subassembly each board is in, as boards are joined. */
class Assembled {
  private group = new Map<string, string>();
  constructor(ids: string[]) {
    for (const id of ids) this.group.set(id, id);
  }
  of = (id: string) => this.group.get(id)!;
  together = (a: string, b: string) => this.of(a) === this.of(b);
  boards = (group: string) => [...this.group].filter(([, g]) => g === group).map(([id]) => id);
  join(a: string, b: string): void {
    const [keep, gone] = [this.of(a), this.of(b)];
    if (keep === gone) return;
    for (const [id, g] of this.group) if (g === gone) this.group.set(id, keep);
  }
}

interface Stage {
  axis: Axis;
  links: Link[];
  /** Locking joints between boards that are already held apart by something else. */
  blocked: Link[];
}

/**
 * Joins everything along one direction at a time. All the joints in a step then
 * slide home together, which building corner by corner does not allow.
 */
function plan(ids: string[], links: Link[], order: Axis[]): Stage[] {
  const state = new Assembled(ids);
  const stages: Stage[] = [];
  const isFace = (link: Link) => !link.type && !link.groove && link.faces;
  // Joints first, then boards that only touch, such as a cabinet back or a table top.
  for (const wanted of [links.filter((l) => !isFace(l)), links.filter(isFace)]) {
    for (const axis of order) {
      const own = wanted.filter((l) => l.axis === axis);
      const fresh = own.filter((l) => !state.together(l.a, l.b));
      const late = own.filter((l) => l.type && state.together(l.a, l.b));
      if (!fresh.length && !late.length) continue;
      stages.push({ axis, links: [...fresh, ...late], blocked: late.filter((l) => l.locks) });
      for (const link of fresh) state.join(link.a, link.b);
    }
  }
  return stages;
}

export function instructions(project: Project): Instructions {
  const build = buildProject(project);
  const boards = new Map<string, Board>();
  for (const piece of build.pieces) {
    const m = member(project, piece);
    const id = boardId(m);
    const board = boards.get(id) ?? { id, name: m.part.panel ? m.part.label.replace(/ \d+$/, '') : m.part.label, members: [] };
    board.members.push(m);
    boards.set(id, board);
  }
  const nameOf = (id: string) => boards.get(id)!.name;
  const boxOf = (ids: string[]) => unionBoxes(ids.flatMap((id) => boards.get(id)!.members.map((m) => m.box)));
  const partsOf = (ids: string[]) => ids.flatMap((id) => boards.get(id)!.members.map((m) => m.part.id));

  const jointOf = new Map(build.joints.map((j) => [j.connection.id, j.joint]));
  const every = junctions(build.connections).flatMap((connections): Link[] => {
    const c = connections[0];
    const [a, b] = [boardId(c.a), boardId(c.b)];
    if (a === b) return [];
    const cut = connections.filter((each) => jointOf.has(each.id));
    const joint = cut.length ? jointOf.get(cut[0].id)! : undefined;
    const type = joint?.type;
    return [
      {
        a,
        b,
        faces: c.kind === 'side',
        type,
        name: type ? jointName(type, c).toLowerCase() : '',
        // Tails slide in sideways and half-laps drop together; the rest push straight in.
        axis: type === 'dovetail' ? c.u : type === 'halflap' ? c.v : c.n,
        locks: type !== undefined && LOCKING.includes(type),
        hardware: cut.flatMap((each) => {
          const { type: kind, params } = jointOf.get(each.id)!;
          return jointShape(project, each, kind, params).hardware;
        }),
      },
    ];
  });

  const idOf = (partId: string) => boardId([...boards.values()].flatMap((b) => b.members).find((m) => m.part.id === partId)!);
  // Panels that slide in after everything else, with the boards they are grooved into.
  const sliding = new Map<string, Set<string>>();
  for (const { part, panel, slides } of build.grooves) {
    if (slides) sliding.set(idOf(panel), (sliding.get(idOf(panel)) ?? new Set()).add(idOf(part)));
  }
  const slidesIn = (l: Link) => sliding.has(l.a) || sliding.has(l.b);
  const links = every.filter((l) => !slidesIn(l));
  for (const { part, panel, axis, slides } of build.grooves) {
    if (slides) continue;
    const [a, b] = [idOf(panel), idOf(part)];
    if (links.some((l) => l.groove && l.a === a && l.b === b)) continue;
    links.push({ a, b, faces: false, groove: true, name: 'sits in a groove, not glued, before the last side goes on', axis, locks: false, hardware: [] });
  }

  const steps: Step[] = [];
  for (const { name, members } of boards.values()) {
    if (members.length < 2) continue;
    const across = members[0].axes.width;
    steps.push({
      title: `Glue up ${name}`,
      lines: [`Glue ${members.length} boards edge to edge: ${list(members.map((m) => m.part.label))}.`],
      hardware: [],
      groups: spread([...members].sort((p, q) => p.box.min[across] - q.box.min[across]).map((m) => ({ partIds: [m.part.id], box: m.box })), across),
    });
  }

  const ids = [...boards.keys()].filter((id) => !sliding.has(id));
  const plans = ORDERS.map((order) => plan(ids, links, order));
  const troubles = (stages: Stage[]) => stages.reduce((sum, s) => sum + s.blocked.length, 0);
  const best = plans.reduce((a, b) => (troubles(b) < troubles(a) ? b : a));

  const state = new Assembled(ids);
  for (const stage of best) {
    // Separate pieces that come together the same way are separate steps.
    const after = new Assembled(ids);
    for (const id of ids) after.join(state.of(id), id);
    for (const link of stage.links) after.join(link.a, link.b);

    for (const group of new Set(stage.links.map((l) => after.of(l.a)))) {
      const own = stage.links.filter((l) => after.of(l.a) === group);
      const inside = after.boards(group);
      const subassemblies = [...new Set(inside.map(state.of))].map((g) => inside.filter((id) => state.of(id) === g));
      const lines = new Map<string, { board: string; to: string[]; how: string }>();
      for (const link of own) {
        // A back or a top is fitted to the frame, not the frame to it.
        const swap =
          !link.groove &&
          (!link.type || link.faces) &&
          state.boards(state.of(link.b)).length < state.boards(state.of(link.a)).length;
        const [board, to] = swap ? [link.b, link.a] : [link.a, link.b];
        const how = link.type || link.groove ? link.name : 'butt together; no joint chosen';
        const key = `${board} ${how}`;
        const line = lines.get(key) ?? { board, to: [], how };
        line.to.push(nameOf(to));
        lines.set(key, line);
      }
      const blocked = stage.blocked.filter((l) => own.includes(l));
      steps.push({
        title: titleFor(subassemblies.map((s) => s.map(nameOf))),
        lines: [
          ...[...lines.values()].map(({ board, to, how }) => `${nameOf(board)} to ${list(to)}: ${how}.`),
          ...blocked.map(
            (l) => `${nameOf(l.a)} and ${nameOf(l.b)} are already held in place, so fit this joint loosely in the step before.`,
          ),
        ],
        hardware: addHardware(own.flatMap((l) => l.hardware)),
        groups: spread(subassemblies.map((s) => ({ partIds: partsOf(s), box: boxOf(s) })), stage.axis),
      });
    }
    for (const link of stage.links) state.join(link.a, link.b);
  }

  for (const [panel, into] of sliding) {
    const rest = partsOf([...new Set([...into].flatMap((id) => state.boards(state.of(id))))]);
    const box = boxOf([panel]);
    const fixed = every.filter((l) => l.type && (l.a === panel || l.b === panel));
    steps.push({
      title: `Slide in ${nameOf(panel)}`,
      lines: [
        `Once the glue has dried, slide ${nameOf(panel)} up from underneath into the grooves in ${list([...into].map(nameOf))}. It needs no glue.`,
        ...(fixed.length
          ? fixed.map((l) => `${nameOf(l.a)} to ${nameOf(l.b)}: ${l.name}.`)
          : ['A screw or two into the back edge of the bottom keeps it there, and lets it come out again.']),
      ],
      hardware: addHardware(fixed.flatMap((l) => l.hardware)),
      groups: [
        { partIds: rest, offset: [0, 0, 0] },
        { partIds: partsOf([panel]), offset: [0, 0, (box.min[2] - box.max[2]) * 0.4] },
      ],
    });
  }

  const warnings: string[] = [];
  const alone = ids.filter((id) => !links.some((l) => l.a === id || l.b === id));
  if (alone.length && ids.length > 1) {
    warnings.push(`Not touching any other board, so left out of the steps: ${list(alone.map(nameOf))}.`);
  }
  if (troubles(best)) warnings.push('Some joints lock from two directions at once. Dry-fit those before gluing.');
  if (best.some((s) => s.links.some((l) => !l.type && !l.groove))) {
    warnings.push('Some boards only butt together. Choose joints for them with the Joints tool on the Design tab, or plan your own fasteners.');
  }
  return { steps, warnings };
}


function titleFor(subassemblies: string[][]): string {
  const names = subassemblies.map((s) => (s.length === 1 ? s[0] : `the ${s[0]} assembly`));
  return names.length === 1 ? `Finish ${names[0]}` : `Join ${list(names)}`;
}

/** Draws the things a step joins pulled apart along the direction they go together. */
function spread(items: { partIds: string[]; box: Box }[], axis: Axis): StepGroup[] {
  const centre = (box: Box) => (box.min[axis] + box.max[axis]) / 2;
  const all = unionBoxes(items.map((i) => i.box));
  const size = Math.max(...all.max.map((v, i) => v - all.min[i]));
  const levels = [...new Set(items.map((i) => Math.round(centre(i.box))))].sort((a, b) => a - b);
  return items.map(({ partIds, box }) => {
    const offset: Vec3 = [0, 0, 0];
    offset[axis] = (levels.indexOf(Math.round(centre(box))) - (levels.length - 1) / 2) * size * 0.2;
    return { partIds, offset };
  });
}
