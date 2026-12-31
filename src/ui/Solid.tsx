import { useEffect, useMemo } from 'react';
import { BufferGeometry, DoubleSide, EdgesGeometry, Float32BufferAttribute } from 'three';
import type { Vec3 } from '../core/model/project';

export const MM_PER_UNIT = 100;

/** Model space (z up) to the y-up scene. */
export const toScene = ([x, y, z]: Vec3): Vec3 => [x / MM_PER_UNIT, z / MM_PER_UNIT, -y / MM_PER_UNIT];

interface SolidProps {
  triangles: number[];
  color: string;
  outline?: string;
  /** Drawn as a grey ghost, to show where something else sits. */
  faded?: boolean;
}

/** A board drawn from its surface triangles, given in model coordinates. */
export function Solid({ triangles, color, outline = '#3d2b14', faded = false }: SolidProps) {
  const geometries = useMemo(() => {
    const points: number[] = [];
    for (let i = 0; i < triangles.length; i += 3) points.push(...toScene([triangles[i], triangles[i + 1], triangles[i + 2]]));
    const solid = new BufferGeometry();
    solid.setAttribute('position', new Float32BufferAttribute(points, 3));
    solid.computeVertexNormals();
    // Only creases are outlined, not the diagonals of flat faces.
    return { solid, edges: new EdgesGeometry(solid, 20) };
  }, [triangles]);

  useEffect(
    () => () => {
      geometries.solid.dispose();
      geometries.edges.dispose();
    },
    [geometries],
  );

  return (
    <>
      <mesh geometry={geometries.solid}>
        {/* Materials cannot turn see-through once made, hence the keys. */}
        <meshStandardMaterial
          key={`${faded}`}
          color={faded ? '#9aa0a8' : color}
          transparent={faded}
          opacity={faded ? 0.16 : 1}
          depthWrite={!faded}
          side={DoubleSide}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
        />
      </mesh>
      <lineSegments geometry={geometries.edges}>
        <lineBasicMaterial key={`${faded}`} color={faded ? '#7d848d' : outline} transparent={faded} opacity={faded ? 0.45 : 1} />
      </lineSegments>
    </>
  );
}

export const woodColor = (kind: 'board' | 'sheet') => (kind === 'sheet' ? '#d8b98a' : '#c99a5b');

export function Lights() {
  return (
    <>
      <color attach="background" args={['#eef0f2']} />
      <ambientLight intensity={1.1} />
      <directionalLight position={[4, 8, 6]} intensity={1.6} />
    </>
  );
}
