import { useMemo } from 'react';
import { worldCorners, type Placed } from '../core/design/assembly';
import { buildProject } from '../core/joinery/build';
import { boundsOf, type Box } from '../geometry/transform';
import { pieceTriangles } from './meshes';
import { useStore } from './store';

export interface Shown extends Placed {
  triangles: number[];
  box: Box;
}

/** Every board where it sits, ready to draw. */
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
