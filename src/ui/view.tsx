import { PLANES, VIEW_NAMES, type ViewName } from '../geometry/projection';

export function ViewButtons({ view, onChange }: { view: ViewName; onChange: (view: ViewName) => void }) {
  return (
    <div className="segmented" role="group" aria-label="View">
      {VIEW_NAMES.map((name) => (
        <button key={name} aria-pressed={name === view} title={PLANES[name].title} onClick={() => onChange(name)}>
          {PLANES[name].label}
        </button>
      ))}
    </div>
  );
}
