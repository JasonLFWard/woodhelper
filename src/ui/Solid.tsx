import { useEffect, useMemo } from 'react';
import { BufferGeometry, CanvasTexture, DoubleSide, EdgesGeometry, Float32BufferAttribute, SRGBColorSpace } from 'three';
import type { Vec3 } from '../core/model/project';

export const MM_PER_UNIT = 100;

/** Model space (z up) to the y-up scene. */
export const toScene = ([x, y, z]: Vec3): Vec3 => [x / MM_PER_UNIT, z / MM_PER_UNIT, -y / MM_PER_UNIT];

/** A board drawn from its surface triangles, given in model coordinates. */
export function Solid({ triangles, color, outline = '#3d2b14' }: { triangles: number[]; color: string; outline?: string }) {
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
        <meshStandardMaterial color={color} side={DoubleSide} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
      </mesh>
      <lineSegments geometry={geometries.edges}>
        <lineBasicMaterial color={outline} />
      </lineSegments>
    </>
  );
}

/** A text tag that stays the same size on screen and is never hidden. */
export function Label({ text, position, below }: { text: string; position: Vec3; below?: boolean }) {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    const font = '600 40px system-ui, sans-serif';
    context.font = font;
    canvas.width = Math.ceil(context.measureText(text).width) + 24;
    canvas.height = 56;
    context.fillStyle = 'rgba(255, 255, 255, 0.85)';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = font;
    context.fillStyle = '#222';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, canvas.width / 2, canvas.height / 2);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return { texture, aspect: canvas.width / canvas.height };
  }, [text]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite position={position} center={[0.5, below ? 1.4 : 0.5]} scale={[0.028 * aspect, 0.028, 1]} renderOrder={1}>
      <spriteMaterial map={texture} sizeAttenuation={false} depthTest={false} />
    </sprite>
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
