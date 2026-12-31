import { rotationMatrix } from '../../geometry/transform';
import { findStock, isRod, withRip, type Part, type Project, type Shape, type Vec3 } from '../model/project';
import { EPSILON } from '../units/units';
import { cylinderAxis, resolveBuild } from './generate';

type Axis = 0 | 1 | 2;

/** A drawn piece with one dimension changed. A cylinder stays round. */
export function withSize(shape: Shape, axis: Axis, value: number): Shape {
  const axes = resolveBuild(shape) === 'cylinder' && axis !== cylinderAxis(shape) ? [0, 1, 2].filter((i) => i !== cylinderAxis(shape)) : [axis];
  return { ...shape, size: shape.size.map((v, i) => (axes.includes(i) ? value : v)) as Vec3 };
}

/**
 * A part cut so that it measures `value` along a model axis. Undefined when it
 * cannot be, because that is its thickness, it is at an angle or no board is that wide.
 */
export function withPartSize(project: Project, part: Part, axis: Axis, value: number): Part | undefined {
  const m = rotationMatrix(part.transform?.rotation ?? [0, 0, 0]);
  const along = [0, 1, 2].find((local) => Math.abs(m[axis][local]) > 0.999);
  const stock = findStock(project, part);
  if (part.outline || along === undefined || along === 2) return;
  if (along === 0) return { ...part, length: value };
  if (stock.kind === 'sheet') return { ...part, width: value };
  const full = part.measuredWidth ?? stock.width;
  if (isRod(part, stock) || value > full + EPSILON) return;
  return withRip(part, Math.abs(value - full) <= EPSILON ? undefined : value);
}
