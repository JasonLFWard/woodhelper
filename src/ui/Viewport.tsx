import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { PerspectiveCamera } from 'three';
import { buildProject } from '../core/joinery/build';
import { findStock, partSection, type Part, type Vec3 } from '../core/model/project';
import { partCorners } from '../geometry/partShape';
import { rotationMatrix } from '../geometry/transform';
import { pieceTriangles } from './meshes';
import { Label, Lights, MM_PER_UNIT, Solid, toScene, woodColor } from './Solid';
import { useStore } from './store';

interface Controls {
  target: { set: (x: number, y: number, z: number) => void };
  update: () => void;
}

/** Looks at a point from the front and above, far enough to see `radius` mm around it. */
export function FitCamera({ radius, centre = [0, 0, 0], trigger }: { radius: number; centre?: Vec3; trigger: unknown }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const aspect = useThree((s) => s.size.width / s.size.height);

  useEffect(() => {
    const halfFov = (camera.fov * Math.PI) / 360;
    const distance = (radius / MM_PER_UNIT / Math.sin(Math.atan(Math.tan(halfFov) * Math.min(1, aspect)))) * 1.1;
    const k = distance / Math.hypot(0.35, 0.65, 0.7);
    const [x, y, z] = toScene(centre);
    camera.position.set(x + 0.35 * k, y + 0.65 * k, z + 0.7 * k);
    camera.near = distance / 100;
    camera.far = distance * 10;
    camera.lookAt(x, y, z);
    camera.updateProjectionMatrix();
    controls?.target.set(x, y, z);
    controls?.update();
    // The centre is only read when something in the list below changes.
  }, [camera, controls, aspect, trigger]);
  return null;
}

/** One board lying flat, with its joinery, centred on the origin. */
function PartMesh({ part }: { part: Part }) {
  const project = useStore((s) => s.project);
  const stock = findStock(project, part);
  const piece = buildProject(project).pieces.find((p) => p.part.id === part.id)!;
  const { width, thickness } = partSection(piece.cut, stock);
  const { length } = piece.cut;
  const triangles = useMemo(() => {
    const world = pieceTriangles(project, piece);
    const { position, rotation } = piece.cutTransform;
    const m = rotationMatrix(rotation);
    const local: number[] = [];
    for (let i = 0; i < world.length; i += 3) {
      const d = [0, 1, 2].map((k) => world[i + k] - position[k]);
      // The transpose undoes the rotation.
      local.push(...[0, 1, 2].map((axis) => m[0][axis] * d[0] + m[1][axis] * d[1] + m[2][axis] * d[2]));
    }
    return local;
  }, [project, piece]);
  const corners = partCorners(piece.cut, width, thickness);
  const above = (xi: 0 | 1) => toScene([corners[xi][0][1][0] - length / 2, 0, thickness / 2]);
  const radius = Math.hypot(length, width, thickness) / 2;

  return (
    <>
      <Solid triangles={triangles} color={woodColor(stock.kind)} />
      <Label text="A" position={above(0)} />
      <Label text="B" position={above(1)} />
      <Label text="near edge" position={toScene([0, -width / 2, -thickness / 2])} below />
      <FitCamera radius={radius} trigger={`${part.id} ${radius}`} />
    </>
  );
}

export function Viewport({ part }: { part: Part }) {
  return (
    <Canvas camera={{ fov: 40 }}>
      <Lights />
      <PartMesh part={part} />
      <OrbitControls makeDefault />
    </Canvas>
  );
}
