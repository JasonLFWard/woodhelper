import type { KeyboardEvent, PointerEvent } from 'react';
import type { Point, Vec3 } from '../core/model/project';
import { hull, project as flatten, type Orbit, type Projection, type ViewName } from '../geometry/projection';
import { dot } from '../geometry/transform';

/** Where a click on the cube goes: a square-on view, or a direction to look from in 3D. */
export type LookFrom = ViewName | Orbit;

export const AXIS_COLORS = ['#c62828', '#2e7d32', '#1565c0'];
/** The lowest the 3D view goes. Level with the floor, nothing could be placed on it. */
export const LOWEST = 5;

/** Half the cube's edge, in screen pixels. */
const HALF = 24;

/** Each face with the way out of it, and the way its label reads and stands. */
const FACES: { label: string; title: string; out: Vec3; right: Vec3; up: Vec3; to: LookFrom }[] = [
  { label: 'Front', title: 'Look square on from the front', out: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1], to: 'front' },
  { label: 'Right', title: 'Look square on from the right', out: [1, 0, 0], right: [0, 1, 0], up: [0, 0, 1], to: 'side' },
  { label: 'Top', title: 'Look straight down', out: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0], to: 'top' },
  { label: 'Back', title: 'Look from the back', out: [0, 1, 0], right: [-1, 0, 0], up: [0, 0, 1], to: [180, LOWEST] },
  { label: 'Left', title: 'Look from the left', out: [-1, 0, 0], right: [0, -1, 0], up: [0, 0, 1], to: [-90, LOWEST] },
];

const CORNERS: { title: string; at: Vec3; to: Orbit }[] = [
  { title: 'Look from the front right corner', at: [1, -1, 1], to: [45, 35] },
  { title: 'Look from the back right corner', at: [1, 1, 1], to: [135, 35] },
  { title: 'Look from the back left corner', at: [-1, 1, 1], to: [-135, 35] },
  { title: 'Look from the front left corner', at: [-1, -1, 1], to: [-45, 35] },
];

interface Props {
  look: Projection;
  onLook: (to: LookFrom) => void;
  /** Starts turning the view; `click` is for a press that turns out not to be a drag. */
  onTurn: (event: PointerEvent, click: () => void) => void;
}

/** A small cube that turns with the model. Drag it to turn the view, or click a face or corner to look from there. */
export function ViewCube({ look, onLook, onTurn }: Props) {
  const see = (p: Vec3): Point => flatten(look, p.map((v) => v * HALF) as Vec3);
  const button = (title: string, to: LookFrom) => ({
    role: 'button',
    tabIndex: 0,
    'aria-label': title,
    onPointerDown: (event: PointerEvent) => onTurn(event, () => onLook(to)),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      onLook(to);
    },
  });

  const axes = ([0, 1, 2] as const).map((axis) => {
    const along = (to: number) => see([-1, -1, -1].map((v, i) => (i === axis ? to : v)) as Vec3);
    const [from, to, letter] = [along(-1), along(1.5), along(1.8)];
    return {
      // The edge it runs along is in sight when either face beside it is.
      near: look.toward.some((v, i) => i !== axis && v < -0.01),
      drawn: Math.hypot(look.right[axis], look.up[axis]) > 0.2 && (
        <g key={axis} className="cube-axis" stroke={AXIS_COLORS[axis]} fill={AXIS_COLORS[axis]}>
          <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} />
          <text x={letter[0]} y={letter[1]}>
            {'XYZ'[axis]}
          </text>
        </g>
      ),
    };
  });

  return (
    <svg className="view-cube" viewBox="-60 -60 120 120" role="group" aria-label="View cube">
      {axes.filter((a) => !a.near).map((a) => a.drawn)}
      {FACES.filter((f) => dot(f.out, look.toward) > 0.01).map(({ label, title, out, right, up, to }) => {
        const corner = (a: number, b: number) => see(out.map((v, i) => v + right[i] * a + up[i] * b) as Vec3);
        const [x, y] = see(out);
        return (
          <g key={label} className="cube-face" {...button(title, to)}>
            <title>{`${title}. Drag to turn the view`}</title>
            <path d={`M${hull([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]).map((p) => p.join(' ')).join('L')}Z`} />
            <text transform={`matrix(${[...flatten(look, right), ...flatten(look, up).map((v) => -v), x, y].join(' ')})`}>{label}</text>
          </g>
        );
      })}
      {axes.filter((a) => a.near).map((a) => a.drawn)}
      {CORNERS.filter((c) => c.at.some((v, i) => v * look.toward[i] > 0.01)).map(({ title, at, to }) => {
        const [x, y] = see(at);
        return (
          <circle key={title} className="cube-corner" cx={x} cy={y} r={5} {...button(title, to)}>
            <title>{title}</title>
          </circle>
        );
      })}
    </svg>
  );
}
