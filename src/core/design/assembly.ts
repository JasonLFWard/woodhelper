import { partCorners } from '../../geometry/partShape';
import { boundsOf, toWorld, type Box } from '../../geometry/transform';
import { findStock, partSection, type Part, type Project, type Transform, type Vec3 } from '../model/project';
import { inches } from '../units/units';
import { fitTogether } from './fit';
import { generateParts } from './generate';
import { applyInsets, type Groove } from './inset';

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

export interface Layout {
  placed: Placed[];
  /** The same before back panels are let into the boards around them. */
  before: Placed[];
  grooves: Groove[];
  warnings: string[];
}

const cache = new WeakMap<Project, Layout>();

/**
 * All parts, generated and hand-made, with their place in the assembly: fitted
 * to each other, with back panels let in. Parts that have never been moved are
 * laid out on the floor beside the rest.
 */
export function layOut(project: Project): Layout {
  const known = cache.get(project);
  if (known) return known;
  const fitted = fitTogether(project);
  const placed: Placed[] = fitted.shapes.flatMap((shape) =>
    generateParts(shape, project.stock, project.units, project.insets.some((i) => i.part === `${shape.id}:back`)).parts.map((part) => ({
      part,
      transform: part.transform!,
      shapeId: shape.id,
    })),
  );
  const loose: Part[] = [];
  for (const part of project.parts) {
    const offset = fitted.offsets.get(part.id);
    if (!part.transform) loose.push(part);
    else if (!offset) placed.push({ part, transform: part.transform });
    else placed.push({ part, transform: { ...part.transform, position: part.transform.position.map((v, i) => v + offset[i]) as Vec3 } });
  }

  const inset = applyInsets(project, placed);
  const bounds = inset.placed.map((p) => placedBounds(project, p));
  const startX = bounds.length ? Math.max(...bounds.map((b) => b.max[0])) + inches(6) : 0;
  let y = 0;
  for (const part of loose) {
    const { width, thickness } = partSection(part, findStock(project, part));
    inset.placed.push({
      part,
      transform: { position: [startX + part.length / 2, y + width / 2, thickness / 2], rotation: [0, 0, 0] },
    });
    y += width + inches(2);
  }
  const layout = { ...inset, before: placed };
  cache.set(project, layout);
  return layout;
}

export const assemblyParts = (project: Project): Placed[] => layOut(project).placed;
