import { layOut } from '../core/design/assembly';
import { backPanel } from '../core/design/inset';
import { LengthInput } from './LengthInput';
import { useStore } from './store';

/** Shown for a panel with boards round it, such as the back of a bookcase. */
export function InsetPanel({ partId }: { partId: string }) {
  const project = useStore((s) => s.project);
  const setInset = useStore((s) => s.setInset);
  const found = backPanel(project, layOut(project).before, partId);
  if (!found) return null;
  const { inset, boards, canSlide } = found;
  const active = project.insets.some((i) => i.part === partId);
  const slides = canSlide && inset.fromBelow === true;

  return (
    <fieldset data-testid="inset">
      <legend>Back panel</legend>
      {active ? (
        <>
          {canSlide && (
            <label className="field">
              <span>How it goes in</span>
              <select value={slides ? 'below' : 'all'} onChange={(e) => setInset({ ...inset, fromBelow: e.target.value === 'below' })}>
                <option value="all">Grooved all round, put in during glue-up</option>
                <option value="below">Slides in from below, after glue-up</option>
              </select>
            </label>
          )}
          <p>
            {!boards
              ? 'The boards around this panel have moved, so it has no groove now.'
              : slides
                ? 'Slides up into grooves in the sides and top. The bottom is notched at the back to let it past, so it can go in last and come out again.'
                : `Sits in a groove cut in all ${boards} boards around it. Shelves stop at its face.`}
          </p>
          <LengthInput label="Groove depth" value={inset.depth} onChange={(depth) => depth && setInset({ ...inset, depth })} />
          <LengthInput
            label="In from the back edge"
            value={inset.offset}
            signed
            onChange={(offset) => offset !== undefined && setInset({ ...inset, offset: Math.max(0, offset) })}
          />
          <button onClick={() => setInset(partId)}>Take out of the groove</button>
        </>
      ) : (
        <>
          <p>This looks like the back of something. It can sit in a groove in the {boards} boards around it.</p>
          <button onClick={() => setInset(inset)}>Inset in a groove</button>
          {canSlide && (
            <>
              <p>Or notch the bottom, so that the back slides in from below after the rest is glued.</p>
              <button onClick={() => setInset({ ...inset, fromBelow: true })}>Slide in from below</button>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
