import { useState } from 'react';
import type { Selection } from '../core/design/selection';
import { jointOn, type Build } from '../core/joinery/build';
import type { Connection } from '../core/joinery/connections';
import { matching, oppositeEnd, otherEndOfReceiver, type JointChange } from '../core/joinery/edit';
import { availableTypes, jointName, jointShape, jointSizes, PARAMS } from '../core/joinery/joints';
import type { JointParams, JointType, Project } from '../core/model/project';
import { LengthInput } from './LengthInput';
import { useStore } from './store';

const PARAM_NAMES: Record<keyof JointParams, string> = {
  count: 'Number',
  depth: 'Depth',
  width: 'Tenon width',
  thickness: 'Tenon thickness',
  diameter: 'Dowel size',
  slope: 'Slope (1 in …)',
};

const COUNT_NAMES: Partial<Record<JointType, string>> = {
  screws: 'Screws',
  pocket: 'Screws',
  dowel: 'Dowels',
  box: 'Fingers',
  dovetail: 'Tails',
};

/** The name of a board, or of the glued-up panel it is part of. */
const nameOf = ({ part }: Connection['a']) => (part.panel ? part.label.replace(/ \d+$/, '') : part.label);
const title = (c: Connection) => `${nameOf(c.a)} → ${nameOf(c.b)}`;

function ownerName(project: Project, c: Connection) {
  const shape = project.shapes.find((s) => s.id === c.a.shapeId && s.id === c.b.shapeId);
  return shape?.name ?? 'Other boards';
}

interface PanelProps {
  build: Build;
  /** Those it may be copied to. */
  joints: Connection[][];
  members: Connection[];
}

/** The joint between two boards: its type, sizes, and where else to use it. */
export function JointPanel({ build, joints, members }: PanelProps) {
  /** Set after a joint is picked, to offer it at the other ends too. */
  const [asking, onAsk] = useState(false);
  const project = useStore((s) => s.project);
  const changeJoints = useStore((s) => s.changeJoints);
  const c = members[0];
  const reps = joints.map((group) => group[0]);
  const membersOf = (rep: Connection) => joints.find((group) => group[0] === rep)!;
  const active = build.joints.find((j) => members.includes(j.connection));
  const type = active?.joint.type;
  const params = active?.joint.params ?? {};

  const change = (targets: Connection[], next: JointType | undefined, values: JointParams): JointChange[] =>
    targets.flatMap(membersOf).map((connection) => ({ connection, type: next, params: values }));
  const usable = (targets: Connection[]) => targets.filter((t) => !type || availableTypes(t).includes(type));
  const differs = (rep: Connection) =>
    membersOf(rep).some((t) => {
      const other = jointOn(project, t);
      return other?.type !== type || JSON.stringify(other?.params ?? {}) !== JSON.stringify(type ? params : {});
    });
  const copy = (targets: Connection[]) => changeJoints(change(targets, type, params));

  const similar = usable(matching(reps, c));
  const cornerCount = similar.length + 1;
  const ends = [
    { board: nameOf(c.a), targets: usable(oppositeEnd(reps, c)).filter(differs) },
    { board: nameOf(c.b), targets: usable(otherEndOfReceiver(reps, c)).filter(differs) },
  ].filter((end) => end.targets.length);

  const sizes = type && jointSizes(project, c, type, params);
  const shape = type && jointShape(project, c, type, params, build.growth);
  const setParam = (key: keyof JointParams, value: number | undefined) => {
    const next = { ...params, [key]: value };
    if (value === undefined) delete next[key];
    changeJoints(change([c], type, next), `joint ${c.id}`);
  };

  return (
    <>
      <h3>{title(c)}</h3>
      <p>
        {c.kind === 'side'
          ? 'These two touch face to face or edge to edge.'
          : `The end of ${nameOf(c.a)} (orange) meets ${nameOf(c.b)} (blue).`}
        {members.length > 1 && ` This is a glued-up panel, so the joint is cut on each of its ${members.length} boards.`}
      </p>
      <div className="joint-types" role="group" aria-label="Joint">
        <button aria-pressed={!type} onClick={() => (changeJoints(change([c], undefined, {})), onAsk(false))}>
          Butt
        </button>
        {availableTypes(c).map((option) => (
          <button
            key={option}
            aria-pressed={option === type}
            onClick={() => {
              if (option !== type) changeJoints(change([c], option, {}));
              onAsk(true);
            }}
          >
            {jointName(option, c)}
          </button>
        ))}
      </div>

      {asking && type && ends.length > 0 && (
        <div className="ask" role="group" aria-label="Other end">
          {ends.map((end) => (
            <button key={end.board} onClick={() => copy(end.targets)}>
              Do the same at the other end of {end.board}
            </button>
          ))}
          <button onClick={() => onAsk(false)}>No thanks</button>
        </div>
      )}

      {similar.length > 0 && (
        <button className="wide" disabled={!similar.some(differs)} onClick={() => copy(similar.filter(differs))}>
          {c.kind === 'corner' && cornerCount === 4 ? 'Copy to all 4 corners' : `Copy to all ${cornerCount} matching joints`}
        </button>
      )}

      {type && sizes && (
        <>
          {PARAMS[type].map((key) =>
            key === 'count' || key === 'slope' ? (
              <label className="field" key={key}>
                <span>{key === 'count' ? COUNT_NAMES[type] : PARAM_NAMES[key]}</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={sizes[key]}
                  onChange={(e) => {
                    const value = Math.round(Number(e.target.value));
                    if (value >= 1) setParam(key, Math.min(value, 60));
                  }}
                />
              </label>
            ) : (
              <LengthInput key={key} label={PARAM_NAMES[key]} value={sizes[key]} onChange={(v) => v && setParam(key, v)} />
            ),
          )}
          {Object.keys(params).length > 0 && (
            <button onClick={() => changeJoints(change([c], type, {}))}>Back to automatic sizes</button>
          )}
        </>
      )}

      {shape && (
        <dl className="joint-notes">
          {[
            [nameOf(c.a), shape.notesA],
            [nameOf(c.b), shape.notesB],
          ].map(([label, notes]) => (
            <div key={label as string}>
              <dt>{label}</dt>
              <dd>{(notes as string[]).join('; ') || 'No cutting'}</dd>
            </div>
          ))}
          {shape.hardware.map((h) => (
            <div key={h.name}>
              <dt>Hardware</dt>
              <dd>
                {h.count} × {h.name}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/**
 * The joints that belong to a selection: everything one board meets, or for more,
 * those within it. Boards of one piece that lie face to face are left out unless asked for.
 */
export function jointsOf(project: Project, all: Connection[][], { boards }: Selection, faces: boolean): Connection[][] {
  const boardOf = ({ part }: Connection['a']) => part.panel ?? part.id;
  const chosen = new Set(all.flatMap(([c]) => [c.a, c.b]).filter((m) => boards.has(m.part.id)).map(boardOf));
  const has = (m: Connection['a']) => boards.has(m.part.id);
  const met = new Set(all.flat().flatMap((c) => [c.a, c.b]).filter(has).map((m) => m.part.id));
  if (chosen.size === 1 && met.size === boards.size) return all.filter(([c]) => has(c.a) || has(c.b));
  return all.filter((members) => {
    const c = members[0];
    if (boards.size && !(has(c.a) && has(c.b))) return false;
    const inside = c.kind === 'side' && c.a.shapeId !== undefined && c.a.shapeId === c.b.shapeId;
    return faces || !inside || members.some((m) => jointOn(project, m));
  });
}

export function JointList({ build, joints }: { build: Build; joints: Connection[][] }) {
  const project = useStore((s) => s.project);
  const setJoint = useStore((s) => s.setJoint);
  const groups = new Map<string, Connection[][]>();
  for (const members of joints) {
    const name = ownerName(project, members[0]);
    groups.set(name, [...(groups.get(name) ?? []), members]);
  }
  return (
    <div data-testid="joints">
      {!joints.length && <p>Nothing touches here yet. Boards that touch can be joined.</p>}
      {[...groups].map(([name, list]) => (
        <section key={name}>
          {groups.size > 1 && <h3>{name}</h3>}
          <ul>
            {list.map((members) => (
              <li key={members[0].id}>
                <button onClick={() => setJoint(members[0].id)}>
                  <strong>{title(members[0])}</strong>
                  <span>{build.joints.find((j) => members.includes(j.connection))?.name ?? 'Butt'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
