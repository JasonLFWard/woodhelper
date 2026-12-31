import { unionBoxes, type Box } from '../../geometry/transform';
import { member, type Axis } from '../joinery/connections';
import { findStock, type Project, type Shape } from '../model/project';
import { EPSILON, inches } from '../units/units';
import { assemblyParts } from './assembly';
import { resolveBuild } from './generate';

const TOLERANCE = inches(1 / 32);
const AXES: Axis[] = [0, 1, 2];

const outline = (s: Shape): Box => ({
  min: s.position,
  max: [s.position[0] + s.size[0], s.position[1] + s.size[1], s.position[2] + s.size[2]],
});

/** Whether `other` sits against the low or high face of `box` along an axis. */
function against(box: Box, other: Box, axis: Axis, side: 'min' | 'max'): boolean {
  const opposite = side === 'min' ? 'max' : 'min';
  return (
    Math.abs(other[opposite][axis] - box[side][axis]) <= EPSILON &&
    AXES.every((i) => i === axis || Math.min(box.max[i], other.max[i]) - Math.max(box.min[i], other.min[i]) > EPSILON)
  );
}

/** Whether two outlines meet face to face anywhere. */
const meets = (a: Box, b: Box) =>
  AXES.some((axis) => against(a, b, axis, 'min') || against(a, b, axis, 'max'));

const thinAxis = (s: Shape) => AXES.reduce((best, axis) => (s.size[axis] < s.size[best] ? axis : best));

/**
 * In a box the grain runs round the corners, so that boards meet end to face.
 * Returns the flat pieces whose grain has to turn for that.
 */
function grainFixes(shapes: Shape[]): Shape[] {
  const panels = shapes.filter((s) => resolveBuild(s) === 'panel');
  return panels.flatMap((shape) => {
    const thin = thinAxis(shape);
    // Grain should head towards the thickness of each panel met at an angle.
    const wanted = new Set(
      panels
        .filter((o) => o.id !== shape.id && thinAxis(o) !== thin && meets(outline(shape), outline(o)))
        .map(thinAxis),
    );
    const [grain, ...others] = wanted;
    const longest = AXES.filter((a) => a !== thin).reduce((best, a) => (shape.size[a] > shape.size[best] ? a : best));
    if (grain === undefined || others.length || grain === (shape.grain ?? longest)) return [];
    return [{ ...shape, grain }];
  });
}

/** Resizes drawn pieces to the real board where a gap would keep them apart. */
function thicknessFixes(project: Project): Shape[] {
  const placed = assemblyParts(project);
  return project.shapes.flatMap((shape) => {
    const members = placed.filter((p) => p.shapeId === shape.id).map((p) => member(project, p));
    if (!members.length) return [];
    const drawn = outline(shape);
    const real = unionBoxes(members.map((m) => m.box));
    const position: Shape['position'] = [...shape.position];
    const size: Shape['size'] = [...shape.size];
    let changed = false;
    for (const axis of AXES) {
      const extent = real.max[axis] - real.min[axis];
      if (Math.abs(extent - shape.size[axis]) <= TOLERANCE) continue;
      const touched = (['min', 'max'] as const).filter((side) =>
        project.shapes.some((o) => o.id !== shape.id && against(drawn, outline(o), axis, side)),
      );
      // Touched on both sides there is no single right way to resize.
      if (touched.length !== 1 || Math.abs(real[touched[0]][axis] - drawn[touched[0]][axis]) <= TOLERANCE) continue;
      size[axis] = extent;
      if (touched[0] === 'max') position[axis] = drawn.max[axis] - extent;
      changed = true;
    }
    if (!changed) return [];
    // A different thickness must not switch the piece between lumber and plywood.
    const kind = findStock(project, members[0].part).kind;
    const material = shape.material === 'auto' ? (kind === 'sheet' ? 'plywood' : 'lumber') : shape.material;
    return [{ ...shape, position, size, material }];
  });
}

/**
 * Drawn pieces that touch on the drawing but cannot be joined as built, with the
 * changes that let them be. Outlines still touch where they did.
 */
export function joinFixes(project: Project): Shape[] {
  const resized = thicknessFixes(project);
  const shapes = project.shapes.map((s) => resized.find((r) => r.id === s.id) ?? s);
  const turned = grainFixes(shapes);
  return shapes
    .map((s) => turned.find((t) => t.id === s.id) ?? s)
    .filter((s, i) => s !== project.shapes[i]);
}
