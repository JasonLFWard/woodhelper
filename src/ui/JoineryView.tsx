import { OrbitControls } from '@react-three/drei';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { joinFixes } from '../core/design/fit';
import { buildProject, jointOn, type Build } from '../core/joinery/build';
import type { Connection } from '../core/joinery/connections';
import { junctions, matching, oppositeEnd, otherEndOfReceiver, type JointChange } from '../core/joinery/edit';
import { availableTypes, jointName, jointShape, jointSizes, PARAMS } from '../core/joinery/joints';
import { findStock, type JointParams, type JointType, type Project, type Vec3 } from '../core/model/project';
import { inches } from '../core/units/units';
import { unionBoxes } from '../geometry/transform';
import { usePieces, type Shown } from './AssemblyView';
import { LengthInput } from './LengthInput';
import { Lights, Solid, toScene, woodColor } from './Solid';
import { useStore } from './store';
import { FitCamera } from './Viewport';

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

/** A dot of fixed screen size that shows through the wood. */
function Marker({ position, color, onClick }: { position: Vec3; color: string; onClick: () => void }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.arc(32, 32, 26, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
    context.lineWidth = 8;
    context.strokeStyle = '#fff';
    context.stroke();
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, [color]);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite
      position={position}
      scale={[0.022, 0.022, 1]}
      renderOrder={2}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        if (event.delta < 4) onClick();
      }}
    >
      <spriteMaterial map={texture} sizeAttenuation={false} depthTest={false} />
    </sprite>
  );
}

const middle = (box: { min: Vec3; max: Vec3 }): Vec3 =>
  [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2) as Vec3;

const shift = (triangles: number[], offset: Vec3) =>
  offset.some(Boolean) ? triangles.map((value, i) => value + offset[i % 3]) : triangles;

interface SceneProps {
  pieces: Shown[];
  joints: Connection[][];
  selected?: Connection[];
  explode: boolean;
  isolate: boolean;
  fit: number;
  onSelect: (id: string) => void;
}

function Scene({ pieces, joints, selected, explode, isolate, fit, onSelect }: SceneProps) {
  const project = useStore((s) => s.project);
  const first = selected?.[0];
  const aIds = new Set(selected?.map((c) => c.a.part.id));
  const bIds = new Set(selected?.map((c) => c.b.part.id));
  const alone = isolate && first !== undefined;
  const shown = alone ? pieces.filter((p) => aIds.has(p.part.id) || bIds.has(p.part.id)) : pieces;
  const all = pieces.length
    ? unionBoxes((shown.length ? shown : pieces).map((p) => p.box))
    : { min: [0, 0, 0] as Vec3, max: [1000, 600, 900] as Vec3 };
  const centre = middle(all);
  const radius = Math.hypot(...all.max.map((v, i) => v - all.min[i])) / 2;

  const offsets = useMemo(() => {
    // Glued-up panels come apart from the rest as one board, not strip by strip.
    const boardOf = (piece: Shown) => piece.part.panel ?? piece.part.id;
    const boards = new Map<string, Shown['box'][]>();
    for (const piece of pieces) boards.set(boardOf(piece), [...(boards.get(boardOf(piece)) ?? []), piece.box]);
    const result = new Map<string, Vec3>();
    for (const piece of pieces) {
      if (alone && aIds.has(piece.part.id)) {
        const gap: Vec3 = [0, 0, 0];
        gap[first.n] = -first.dir * (first.b.box.max[first.n] - first.b.box.min[first.n] + inches(2));
        result.set(piece.part.id, gap);
      } else if (explode && !alone) {
        const board = middle(unionBoxes(boards.get(boardOf(piece))!));
        result.set(piece.part.id, board.map((v, i) => (v - centre[i]) * 0.5) as Vec3);
      }
    }
    return result;
  }, [pieces, first, explode, alone, centre.join()]);
  const offset = (id: string): Vec3 => offsets.get(id) ?? [0, 0, 0];

  const color = (piece: Shown) => {
    if (aIds.has(piece.part.id)) return '#e8a33d';
    if (bIds.has(piece.part.id)) return '#7fa7c9';
    return woodColor(findStock(project, piece.part).kind);
  };

  return (
    <>
      <gridHelper args={[60, 60, '#b8bcc2', '#d6d9dd']} />
      {shown.map((piece) => (
        <Solid key={piece.part.id} triangles={shift(piece.triangles, offset(piece.part.id))} color={color(piece)} />
      ))}
      {!alone &&
        joints.map((members) => {
          const c = members[0];
          const at = middle(unionBoxes(members.map((m) => m.contact)));
          const move = offset(c.b.part.id);
          return (
            <Marker
              key={c.id}
              position={toScene([at[0] + move[0], at[1] + move[1], at[2] + move[2]])}
              color={c.id === first?.id ? '#b00020' : members.some((m) => jointOn(project, m)) ? '#c56a00' : '#5b6470'}
              onClick={() => onSelect(c.id)}
            />
          );
        })}
      <FitCamera radius={radius * (explode && !alone ? 1.4 : 1)} centre={centre} trigger={`${fit} ${alone ? first.id : ''} ${explode}`} />
    </>
  );
}

/** The name of a board, or of the glued-up panel it is part of. */
const nameOf = ({ part }: Connection['a']) => (part.panel ? part.label.replace(/ \d+$/, '') : part.label);
const title = (c: Connection) => `${nameOf(c.a)} → ${nameOf(c.b)}`;

function ownerName(project: Project, c: Connection) {
  const shape = project.shapes.find((s) => s.id === c.a.shapeId && s.id === c.b.shapeId);
  return shape?.name ?? 'Other boards';
}

interface PanelProps {
  build: Build;
  joints: Connection[][];
  members: Connection[];
  /** Set after a joint is picked, to offer it at the other ends too. */
  asking: boolean;
  onAsk: (ask: boolean) => void;
}

function JointPanel({ build, joints, members, asking, onAsk }: PanelProps) {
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
  const shape = type && jointShape(project, c, type, params);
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

export function JoineryView() {
  const project = useStore((s) => s.project);
  const pieces = usePieces();
  const build = buildProject(project);
  const fixes = joinFixes(project);
  const updateShapes = useStore((s) => s.updateShapes);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [explode, setExplode] = useState(false);
  const [isolate, setIsolate] = useState(false);
  const [faces, setFaces] = useState(false);
  const [fit, setFit] = useState(0);

  const all = junctions(build.connections);
  const listed = all.filter((group) => faces || group[0].kind !== 'side' || group.some((c) => jointOn(project, c)));
  const selected = all.find((group) => group[0].id === selectedId);
  const select = (id: string) => {
    setSelectedId(id);
    setAsking(false);
  };
  const groups = new Map<string, Connection[][]>();
  for (const members of listed) {
    const name = ownerName(project, members[0]);
    groups.set(name, [...(groups.get(name) ?? []), members]);
  }

  return (
    <main>
      <nav>
        <label className="check">
          <input type="checkbox" checked={faces} onChange={(e) => setFaces(e.target.checked)} /> Show face-to-face contacts
        </label>
        {[...groups].map(([name, joints]) => (
          <section key={name}>
            <h3>{name}</h3>
            <ul>
              {joints.map((members) => {
                const c = members[0];
                return (
                  <li key={c.id}>
                    <button aria-current={c.id === selectedId} onClick={() => select(c.id)}>
                      <strong>{title(c)}</strong>
                      <span>{build.joints.find((j) => members.includes(j.connection))?.name ?? 'Butt'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>
      <section className="viewport">
        <Canvas camera={{ fov: 40 }}>
          <Lights />
          <Scene
            pieces={pieces}
            joints={listed}
            selected={selected}
            explode={explode}
            isolate={isolate}
            fit={fit}
            onSelect={select}
          />
          <OrbitControls makeDefault />
        </Canvas>
        <div className="overlay row toolbar">
          <label>
            <input type="checkbox" checked={explode} onChange={(e) => setExplode(e.target.checked)} /> Pull apart
          </label>
          <label>
            <input type="checkbox" checked={isolate} onChange={(e) => setIsolate(e.target.checked)} /> Only the selected joint
          </label>
          <button onClick={() => setFit(fit + 1)}>Fit view</button>
        </div>
      </section>
      <aside>
        {fixes.length > 0 && (
          <div className="warning">
            <p>
              {fixes.map((s) => s.name).join(', ')}: as built, corners here cannot be joined, because a real board is
              thinner than drawn or the grain does not run round the box. Your outlines stay touching; Undo reverses it.
            </p>
            <button onClick={() => updateShapes(fixes)}>Make them joinable</button>
          </div>
        )}
        {build.warnings.map((warning) => (
          <p key={warning} className="warning">
            {warning}
          </p>
        ))}
        {selected ? (
          <JointPanel key={selected[0].id} build={build} joints={all} members={selected} asking={asking} onAsk={setAsking} />
        ) : (
          <p>
            {build.connections.length
              ? 'Click a dot where two boards meet, or pick a joint from the list.'
              : 'No boards are touching yet. Draw furniture on the Design tab, or move boards together on the Assembly tab.'}
          </p>
        )}
      </aside>
    </main>
  );
}
