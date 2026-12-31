import { partCorners } from '../../geometry/partShape';
import { boundsOf, toWorld, type Box } from '../../geometry/transform';
import { findStock, partSection, type Part, type Project, type Transform, type Vec3 } from '../model/project';
import { inches } from '../units/units';
import { generateParts } from './generate';

export interface Placed {
  part: Part;
  transform: Transform;
  /** Set when the part is generated from a drawn shape. */
  shapeId?: string;
}

/** Every corner of a part where it sits in the model. */
export function worldCorners(project: Project, { part, transform }: Placed): Vec3[] {
  const { width, thickness } = partSection(part, findStock(project, part));
  return partCorners(part, width, thickness)
    .flat(2)
    .map((point) => toWorld(point, part, width, thickness, transform));
}

export const placedBounds = (project: Project, placed: Placed): Box => boundsOf(worldCorners(project, placed));

/**
 * All parts, generated and hand-made, with their place in the assembly. Parts
 * that have never been moved are laid out on the floor beside the rest.
 */
export function assemblyParts(project: Project): Placed[] {
  const placed: Placed[] = project.shapes.flatMap((shape) =>
    generateParts(shape, project.stock, project.units).parts.map((part) => ({
      part,
      transform: part.transform!,
      shapeId: shape.id,
    })),
  );
  const loose: Part[] = [];
  for (const part of project.parts) {
    if (part.transform) placed.push({ part, transform: part.transform });
    else loose.push(part);
  }

  const bounds = placed.map((p) => placedBounds(project, p));
  const startX = bounds.length ? Math.max(...bounds.map((b) => b.max[0])) + inches(6) : 0;
  let y = 0;
  for (const part of loose) {
    const { width, thickness } = partSection(part, findStock(project, part));
    placed.push({
      part,
      transform: { position: [startX + part.length / 2, y + width / 2, thickness / 2], rotation: [0, 0, 0] },
    });
    y += width + inches(2);
  }
  return placed;
}

export function allParts(project: Project): Part[] {
  return [...project.shapes.flatMap((s) => generateParts(s, project.stock, project.units).parts), ...project.parts];
}
