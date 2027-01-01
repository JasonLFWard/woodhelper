import { useState } from 'react';
import type { Selection } from '../core/design/selection';
import { createShape } from '../core/model/project';
import { inches } from '../core/units/units';
import { Icon, type IconName } from './Icon';
import { usePieces } from './pieces';
import { neighbour } from './step';
import { nextShapeName, useStore, type Rest, type Tool } from './store';

const TOOLS: Record<Tool, { label: string; title: string; icon: IconName }> = {
  select: { label: 'Select', title: 'Click or drag round pieces to select them (V)', icon: 'select' },
  box: { label: 'Draw box', title: 'Drag out a board, panel or box (B)', icon: 'box' },
  cylinder: { label: 'Draw cylinder', title: 'Drag out a rod, leg or round top (C)', icon: 'cylinder' },
  joints: { label: 'Joints', title: 'Click where two boards meet to join them (J)', icon: 'joints' },
};

const RESTS: Record<Rest, { label: string; title: string; icon: IconName }> = {
  full: { label: 'Everything', title: 'Draw everything in full color', icon: 'full' },
  faded: { label: 'Others faded', title: 'Fade everything that is not selected', icon: 'faded' },
  hidden: { label: 'One at a time', title: 'Show only the board, piece or assembly that is selected', icon: 'alone' },
};

function AddPart() {
  const stock = useStore((s) => s.project.stock);
  const addPart = useStore((s) => s.addPart);
  const [stockId, setStockId] = useState('2x4');
  const options = (kind: 'board' | 'sheet', round = false) =>
    stock
      .filter((s) => s.kind === kind && (s.kind === 'board' && s.round === true) === round)
      .map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ));
  return (
    <div className="add-part">
      <select aria-label="Stock" title="Lumber or plywood for the new part" value={stockId} onChange={(e) => setStockId(e.target.value)}>
        <optgroup label="Lumber">{options('board')}</optgroup>
        <optgroup label="Dowel rods">{options('board', true)}</optgroup>
        <optgroup label="Plywood">{options('sheet')}</optgroup>
      </select>
      <button title="Add a single board of this stock" onClick={() => addPart(stockId)}>
        <Icon name="plus" size={14} /> Add part
      </button>
    </div>
  );
}

interface Props {
  selection: Selection;
  /** Whether a joint is being edited, so that its boards are the ones to show. */
  joining: boolean;
}

/** The tools across the top of the workspace: what to draw, what to add, and how to look at it. */
export function Ribbon({ selection, joining }: Props) {
  const project = useStore((s) => s.project);
  const tool = useStore((s) => s.tool);
  const rest = useStore((s) => s.rest);
  const spread = useStore((s) => s.spread);
  const { addShape, pick, setTool, setRest, setSpread } = useStore.getState();
  const pieces = usePieces();

  const addBox = () => {
    const right = Math.max(0, ...pieces.map((p) => p.box.max[0] + inches(6)));
    addShape(createShape([right, 0, 0], [inches(36), inches(12), inches(30)], nextShapeName(project.shapes)));
  };
  const showRest = (name: Rest) => {
    setRest(name);
    // One at a time needs one to start from.
    const first = name === 'hidden' && !joining && !selection.boards.size && neighbour(pieces, selection, 1);
    if (first) pick(first);
  };

  return (
    <div className="ribbon">
      <div className="tools" role="group" aria-label="Tool">
        {(Object.keys(TOOLS) as Tool[]).map((name) => (
          <button key={name} className="tool" aria-label={TOOLS[name].label} aria-pressed={name === tool} title={TOOLS[name].title} onClick={() => setTool(name)}>
            <Icon name={TOOLS[name].icon} size={22} />
            <span>{TOOLS[name].label}</span>
          </button>
        ))}
      </div>
      <div className="tools" role="group" aria-label="Insert">
        <button className="tool" aria-label="Add a box" title="Add a 36 × 12 × 30 inch box beside the rest" onClick={addBox}>
          <Icon name="addBox" size={22} />
          <span>Add a box</span>
        </button>
        <AddPart />
      </div>
      <div className="tools" role="group" aria-label="Show">
        {(Object.keys(RESTS) as Rest[]).map((name) => (
          <button key={name} className="tool" aria-label={RESTS[name].label} aria-pressed={name === rest} title={RESTS[name].title} onClick={() => showRest(name)}>
            <Icon name={RESTS[name].icon} size={22} />
            <span>{RESTS[name].label}</span>
          </button>
        ))}
      </div>
      <div className="tools">
        <button
          className="tool"
          aria-label="Exploded view"
          aria-pressed={spread > 0}
          title="Pull the boards apart to see how they go together"
          onClick={() => setSpread(spread ? 0 : 0.5)}
        >
          <Icon name="exploded" size={22} />
          <span>Exploded view</span>
        </button>
        {spread > 0 && (
          <input type="range" aria-label="How far apart" title="How far apart" min={0.1} max={1.5} step={0.1} value={spread} onChange={(e) => setSpread(Number(e.target.value))} />
        )}
      </div>
    </div>
  );
}
