import { useEffect, useState } from 'react';
import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Step } from '../core/instructions/instructions';
import { buildProject } from '../core/joinery/build';
import type { Project } from '../core/model/project';
import { pieceTriangles } from './meshes';
import { toScene } from './Solid';

const [WIDTH, HEIGHT] = [640, 420];
const COLORS = ['#d8b98a', '#7fa7c9', '#e8a33d', '#9dbf8a', '#c99bb5', '#b9b0d8'];

function draw(renderer: WebGLRenderer, project: Project, step: Step): string {
  const pieces = new Map(buildProject(project).pieces.map((p) => [p.part.id, p]));
  const scene = new Scene();
  scene.background = new Color('#ffffff');
  scene.add(new AmbientLight('#ffffff', 1.4));
  const sun = new DirectionalLight('#ffffff', 1.8);
  sun.position.set(4, 8, 6);
  scene.add(sun);
  const made: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(item: T): T => (made.push(item), item);
  const ink = keep(new LineBasicMaterial({ color: '#3d2b14' }));

  const camera = new OrthographicCamera();
  camera.position.set(0.55, 0.5, 0.75).multiplyScalar(1000);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const [min, max] = [new Vector3(Infinity, Infinity, Infinity), new Vector3(-Infinity, -Infinity, -Infinity)];
  const seen = new Vector3();

  step.groups.forEach(({ partIds, offset }, i) => {
    const wood = keep(
      new MeshStandardMaterial({ color: COLORS[i % COLORS.length], side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    );
    for (const id of partIds) {
      const triangles = pieceTriangles(project, pieces.get(id)!);
      const points: number[] = [];
      for (let k = 0; k < triangles.length; k += 3) {
        const at = toScene([triangles[k] + offset[0], triangles[k + 1] + offset[1], triangles[k + 2] + offset[2]]);
        points.push(...at);
        seen.set(...at).applyMatrix4(camera.matrixWorldInverse);
        min.min(seen);
        max.max(seen);
      }
      const solid = keep(new BufferGeometry());
      solid.setAttribute('position', new Float32BufferAttribute(points, 3));
      solid.computeVertexNormals();
      scene.add(new Mesh(solid, wood), new LineSegments(keep(new EdgesGeometry(solid, 20)), ink));
    }
  });

  // Fill the picture, keeping its proportions.
  const half = Math.max((max.x - min.x) / WIDTH, (max.y - min.y) / HEIGHT) * 0.54;
  const [x, y] = [(min.x + max.x) / 2, (min.y + max.y) / 2];
  Object.assign(camera, { left: x - half * WIDTH, right: x + half * WIDTH, bottom: y - half * HEIGHT, top: y + half * HEIGHT });
  camera.near = -max.z - 1;
  camera.far = -min.z + 1;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  for (const item of made) item.dispose();
  return renderer.domElement.toDataURL('image/png');
}

/** A picture of each step, pulled apart. Plain images, so that they print. */
export function useStepImages(project: Project, steps: Step[]): string[] {
  const [images, setImages] = useState<string[]>([]);
  useEffect(() => {
    if (!steps.length) return setImages([]);
    const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(WIDTH, HEIGHT, false);
    try {
      setImages(steps.map((step) => draw(renderer, project, step)));
    } finally {
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }, [project, steps]);
  return images;
}
