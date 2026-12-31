import { OrbitControls, TransformControls } from '@react-three/drei';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useState } from 'react';
import type { Group } from 'three';
import { worldCorners, type Placed } from '../core/design/assembly';
import { buildProject } from '../core/joinery/build';
import { findStock, type Transform, type Vec3 } from '../core/model/project';
import { formatLength, inches } from '../core/units/units';
import { boundsOf, quarterTurn, snapOffset, unionBoxes, type Box } from '../geometry/transform';
import { LengthInput } from './LengthInput';
import { pieceTriangles } from './meshes';
import { Label, Lights, MM_PER_UNIT, Solid, toScene, woodColor } from './Solid';
import { useStore } from './store';
import { FitCamera } from './Viewport';

const SNAP = inches(1);
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

export interface Shown extends Placed {
  triangles: number[];
  box: Box;
}

export function usePieces(): Shown[] {
  const project = useStore((s) => s.project);
  return useMemo(
    () =>
      buildProject(project).pieces.map((piece) => ({
        part: piece.part,
        transform: piece.transform,
        shapeId: piece.shapeId,
        triangles: pieceTriangles(project, piece),
        box: boundsOf(worldCorners(project, piece)),
      })),
    [project],
  );
}

/** Moves a whole drawn shape, or one hand-placed part, by an offset. */
export function move(piece: Placed, offset: Vec3) {
  const { project, updateShape, updatePart } = useStore.getState();
  if (piece.shapeId) {
    const shape = project.shapes.find((s) => s.id === piece.shapeId)!;
    updateShape({ ...shape, position: add(shape.position, offset) });
  } else {
    updatePart({ ...piece.part, transform: { ...piece.transform, position: add(piece.transform.position, offset) } });
  }
}

/** The boards that move together with the selected one. */
const groupOf = (pieces: Shown[], selected: Shown) =>
  selected.shapeId ? pieces.filter((p) => p.shapeId === selected.shapeId) : [selected];

function Scene({ pieces, selected, fit }: { pieces: Shown[]; selected?: Shown; fit: number }) {
  const project = useStore((s) => s.project);
  const select = useStore((s) => s.select);
  const [handle, setHandle] = useState<Group | null>(null);
  const group = selected ? groupOf(pieces, selected) : [];
  const groupBox = group.length ? unionBoxes(group.map((p) => p.box)) : null;
  const origin: Vec3 = groupBox
    ? [0, 1, 2].map((i) => (groupBox.min[i] + groupBox.max[i]) / 2) as Vec3
    : [0, 0, 0];
  const home = toScene(origin);
  const others = pieces.filter((p) => !group.includes(p)).map((p) => p.box);

  const offsetFromHandle = (): Vec3 => [
    (handle!.position.x - home[0]) * MM_PER_UNIT,
    -(handle!.position.z - home[2]) * MM_PER_UNIT,
    (handle!.position.y - home[1]) * MM_PER_UNIT,
  ];
  const snap = () => {
    const offset = offsetFromHandle();
    const moved: Box = { min: add(groupBox!.min, offset), max: add(groupBox!.max, offset) };
    const nudge = snapOffset(moved, others, SNAP);
    handle!.position.set(...toScene(add(origin, add(offset, nudge))));
  };
  const commit = () => {
    const offset = offsetFromHandle();
    if (Math.hypot(...offset) > 0.01) move(selected!, offset);
  };

  const all = pieces.length ? unionBoxes(pieces.map((p) => p.box)) : boundsOf([[0, 0, 0], [1000, 600, 900]]);
  const centre = [0, 1, 2].map((i) => (all.min[i] + all.max[i]) / 2) as Vec3;
  const radius = Math.hypot(...all.max.map((v, i) => v - all.min[i])) / 2;
  const size = all.max.map((v, i) => formatLength(v - all.min[i], project.units));

  const solid = (piece: Shown) => (
    <group
      key={piece.part.id}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        event.stopPropagation();
        if (event.delta < 4) select(piece.part.id);
      }}
    >
      <Solid
        triangles={piece.triangles}
        color={piece.part.id === selected?.part.id ? '#e8a33d' : woodColor(findStock(project, piece.part).kind)}
        outline={group.includes(piece) ? '#b00020' : undefined}
      />
    </group>
  );

  return (
    <>
      <gridHelper args={[60, 60, '#b8bcc2', '#d6d9dd']} />
      {pieces.filter((p) => !group.includes(p)).map(solid)}
      {/* The moving boards hang from a handle at their centre. */}
      {selected && (
        <group key={`${selected.part.id} ${origin.join()}`} ref={setHandle} position={home}>
          <group position={[-home[0], -home[1], -home[2]]}>{group.map(solid)}</group>
        </group>
      )}
      {selected && handle && (
        <TransformControls object={handle} mode="translate" size={0.8} onObjectChange={snap} onMouseUp={commit} />
      )}
      {pieces.length > 0 && (
        <Label text={`${size[0]} W × ${size[1]} D × ${size[2]} H`} position={toScene([centre[0], centre[1], all.max[2] + radius * 0.3])} />
      )}
      <FitCamera radius={radius} centre={centre} trigger={fit} />
    </>
  );
}

function PiecePanel({ pieces, selected }: { pieces: Shown[]; selected: Shown }) {
  const project = useStore((s) => s.project);
  const { updatePart, unlockShape, deletePart, selectShape, setTab } = useStore.getState();
  const group = groupOf(pieces, selected);
  const box = unionBoxes(group.map((p) => p.box));
  const shape = project.shapes.find((s) => s.id === selected.shapeId);
  const setTransform = (transform: Transform) => updatePart({ ...selected.part, transform });
  const turn = (axis: 0 | 1 | 2) => setTransform(quarterTurn(selected.transform, axis));
  const moveTo = (axis: number, value: number) =>
    move(selected, [0, 1, 2].map((i) => (i === axis ? value - box.min[i] : 0)) as Vec3);

  return (
    <>
      <h3>{shape ? shape.name : selected.part.label}</h3>
      {shape && (
        <p>
          {selected.part.label} is part of a drawing, so all {group.length} of its boards move together.
        </p>
      )}
      <LengthInput label="From left" value={box.min[0]} signed onChange={(v) => v !== undefined && moveTo(0, v)} />
      <LengthInput label="From front" value={box.min[1]} signed onChange={(v) => v !== undefined && moveTo(1, v)} />
      <LengthInput label="Above floor" value={box.min[2]} signed onChange={(v) => v !== undefined && moveTo(2, v)} />
      <button onClick={() => move(selected, [0, 0, -box.min[2]])}>Drop to floor</button>
      {shape ? (
        <>
          <button
            onClick={() => {
              selectShape(shape.id);
              setTab('design');
            }}
          >
            Edit drawing
          </button>
          <button
            onClick={() =>
              window.confirm(
                `Move the boards of ${shape.name} one at a time? Its drawing is removed, so you can no longer resize it as a whole.`,
              ) && unlockShape(shape.id)
            }
          >
            Unlock boards
          </button>
        </>
      ) : (
        <fieldset>
          <legend>Quarter turn</legend>
          <button onClick={() => turn(2)}>Spin</button>
          <button onClick={() => turn(0)}>Tip forward</button>
          <button onClick={() => turn(1)}>Tip sideways</button>
          <button onClick={() => window.confirm(`Delete ${selected.part.label}?`) && deletePart(selected.part.id)}>
            Delete board
          </button>
        </fieldset>
      )}
    </>
  );
}

export function AssemblyView() {
  const pieces = usePieces();
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const project = useStore((s) => s.project);
  const selected = pieces.find((p) => p.part.id === selectedId);
  const [fit, setFit] = useState(0);

  return (
    <main>
      <nav>
      <p>{pieces.length === 1 ? '1 board' : `${pieces.length} boards`}</p>
        <ul>
          {pieces.map((piece) => (
            <li key={piece.part.id}>
              <button aria-current={piece.part.id === selectedId} onClick={() => select(piece.part.id)}>
                <strong>{piece.part.label}</strong>
                <span>{findStock(project, piece.part).name}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section className="viewport">
        <Canvas camera={{ fov: 40 }} onPointerMissed={() => select(null)}>
          <Lights />
          <Scene pieces={pieces} selected={selected} fit={fit} />
          <OrbitControls makeDefault />
        </Canvas>
        <button className="overlay" onClick={() => setFit(fit + 1)}>
          Fit view
        </button>
      </section>
      <aside>
        {selected ? (
          <PiecePanel key={selected.part.id} pieces={pieces} selected={selected} />
        ) : (
          <p>Click a board, then drag the arrows to move it. Faces snap together when close.</p>
        )}
      </aside>
    </main>
  );
}
