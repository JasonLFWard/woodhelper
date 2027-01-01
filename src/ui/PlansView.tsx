import { useMemo } from 'react';
import { cutList, type CutRow } from '../core/cutlist/cutlist';
import { instructions } from '../core/instructions/instructions';
import { buildProject } from '../core/joinery/build';
import { buySheet, type Placement, type Purchase } from '../core/nesting/pack';
import { EPSILON, formatLength, inches } from '../core/units/units';
import { finishedView, type FinishedView } from './finished';
import { Icon } from './Icon';
import { LengthInput } from './LengthInput';
import { useStepImages } from './StepImages';
import { StockEditor } from './StockEditor';
import { useStore } from './store';

const money = (value: number) => `$${value.toFixed(2)}`;

export function PlansView() {
  const project = useStore((s) => s.project);
  const updateProject = useStore((s) => s.updateProject);
  const rows = useMemo(() => cutList(project), [project]);
  const purchases = useMemo(() => buySheet(project, rows), [project, rows]);
  const show = (mm: number) => formatLength(mm, project.units);
  // Boards are sold by the foot.
  const boardLength = (mm: number) => {
    const count = mm / inches(12);
    const whole = project.units === 'imperial' && Math.abs(count - Math.round(count)) < 1e-6;
    return whole ? `${Math.round(count)}'` : show(mm);
  };
  const { settings } = project;
  const { hardware, warnings } = buildProject(project);
  const views = useMemo(() => {
    const pieces = new Map(buildProject(project).pieces.map((p) => [p.part.id, p]));
    return new Map(rows.filter((row) => !row.errors.length).map((row) => [row.key, finishedView(project, pieces.get(row.parts[0].id)!)]));
  }, [project, rows]);

  const items = purchases.flatMap((purchase) => {
    const sizes = new Map<string, { size: string; quantity: number; price?: number; name: string }>();
    for (const { offer } of purchase.bins) {
      const size = purchase.kind === 'sheet' ? `${show(offer.length)} × ${show(offer.width)}` : boardLength(offer.length);
      const entry = sizes.get(size) ?? { size, quantity: 0, price: offer.price, name: purchase.stockName };
      entry.quantity++;
      sizes.set(size, entry);
    }
    return [...sizes.values()];
  });
  const total = items.reduce((sum, item) => sum + item.quantity * (item.price ?? 0), 0);
  const unpriced = items.some((item) => item.price === undefined);
  const errors = rows.filter((row) => row.errors.length);

  if (!rows.length) {
    return (
      <div className="desk">
        <p className="empty">Nothing to cut yet. Draw something on the Design tab or add a part.</p>
      </div>
    );
  }

  return (
    <>
      <div className="settings">
        <LengthInput label="Saw kerf" value={settings.kerf} signed onChange={(v) => v !== undefined && updateProject({ settings: { ...settings, kerf: Math.max(0, v) } })} />
        <LengthInput label="Trim off each board end" value={settings.endTrim} signed onChange={(v) => v !== undefined && updateProject({ settings: { ...settings, endTrim: Math.max(0, v) } })} />
        <button className="primary" onClick={() => window.print()}>
          <Icon name="print" /> Print
        </button>
      </div>
      <div className="desk">
        <div className="plans">
          <h1>{project.name}</h1>

          {warnings.map((warning) => (
            <p key={warning} className="warning">
              {warning}
            </p>
          ))}
          <h2>Cut list</h2>
          <table data-testid="cut-list">
            <thead>
              <tr>
                <th>Key</th>
                <th>Qty</th>
                <th>Stock</th>
                <th>Length</th>
                <th>Width</th>
                <th>Thickness</th>
                <th>Cuts and notes</th>
                <th>Used for</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>{row.key}</td>
                  <td>{row.quantity}</td>
                  <td>{row.stockName}</td>
                  <td>
                    {show(row.length)}
                    {row.length - row.shortLength > 0.5 && <small> (short side {show(row.shortLength)})</small>}
                  </td>
                  <td>{show(row.width)}</td>
                  <td>{show(row.thickness)}</td>
                  <td>
                    {[...(row.ripped ? [`Rip to ${show(row.width)}`] : []), ...row.cuts, ...(row.grainLocked ? ['Grain along length'] : [])].join('; ')}
                    {row.errors.map((error) => (
                      <div key={error} className="error">
                        {error}
                      </div>
                    ))}
                  </td>
                  <td>{row.labels.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2>Shopping list</h2>
          {errors.length > 0 && (
            <p className="error">Rows with errors ({errors.map((row) => row.key).join(', ')}) are left out until fixed.</p>
          )}
          <table data-testid="buy-sheet">
            <thead>
              <tr>
                <th>Qty</th>
                <th>Item</th>
                <th>Size to buy</th>
                <th>Price each</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={`${item.name} ${item.size}`}>
                  <td>{item.quantity}</td>
                  <td>{item.name}</td>
                  <td>{item.size}</td>
                  <td>{item.price === undefined ? '—' : money(item.price)}</td>
                  <td>{item.price === undefined ? '—' : money(item.price * item.quantity)}</td>
                </tr>
              ))}
            </tbody>
            {total > 0 && (
              <tfoot>
                <tr>
                  <th colSpan={4}>{unpriced ? 'Total of priced items' : 'Total before tax'}</th>
                  <th>{money(total)}</th>
                </tr>
              </tfoot>
            )}
          </table>
          {hardware.length > 0 && (
            <table data-testid="hardware">
              <thead>
                <tr>
                  <th>Qty</th>
                  <th>Hardware</th>
                </tr>
              </thead>
              <tbody>
                {hardware.map((item) => (
                  <tr key={item.name}>
                    <td>{item.count}</td>
                    <td>{item.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p>Screws and dowels are listed only for joints chosen with the Joints tool on the Design tab. Glue and other hardware are not listed.</p>
          <div className="stock-settings">
            {project.stock
              .filter((stock) => purchases.some((p) => p.stockId === stock.id))
              .map((stock) => (
                <StockEditor key={stock.id} stock={stock} />
              ))}
          </div>

          <h2>Cutting diagrams</h2>
          <p>
            Letters match the cut list, and each piece is drawn as it looks when finished, with the side that has more cut into it facing up. Darker
            wood is cut part of the way through, and dashed lines are cuts underneath or inside. Grey space is offcut. Cut the rectangles
            first, then the joinery.
          </p>
          {purchases.map((purchase) => (
            <Diagrams key={purchase.stockId} purchase={purchase} views={views} show={show} />
          ))}

          <Assembly rows={rows} />
        </div>
      </div>
    </>
  );
}

function Assembly({ rows }: { rows: CutRow[] }) {
  const project = useStore((s) => s.project);
  const { steps, warnings } = useMemo(() => instructions(project), [project]);
  const images = useStepImages(project, steps);
  const machined = rows.filter((row) => row.cuts.length);

  return (
    <section className="assembly" data-testid="instructions">
      <h2>Assembly instructions</h2>
      {warnings.map((warning) => (
        <p key={warning} className="warning">
          {warning}
        </p>
      ))}
      <ol>
        <li>
          <h3>Cut the parts</h3>
          <p>Cut everything on the cut list to size, following the cutting diagrams, and mark each part with its letter.</p>
        </li>
        {machined.length > 0 && (
          <li>
            <h3>Cut the angles and joinery</h3>
            <p>
              Mark end A and the top face on each board first. Select a board on the Design tab to see which is which. Test each joint on
              scrap.
            </p>
            <ul className="boards">
              {machined.map((row) => (
                <li key={row.key}>
                  <strong>
                    {row.key} (× {row.quantity})
                  </strong>{' '}
                  {row.cuts.join('; ')}
                </li>
              ))}
            </ul>
          </li>
        )}
        {steps.map((step, i) => (
          <li key={i} data-testid="step">
            <h3>{step.title}</h3>
            <ul className="boards">
              {step.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {step.hardware.length > 0 && <p>You need {step.hardware.map((h) => `${h.count} × ${h.name}`).join(', ')}.</p>}
            {images[i] && <img src={images[i]} alt={`${step.title}, pulled apart`} />}
          </li>
        ))}
      </ol>
      {steps.length > 0 && <p>Dry-fit each step before gluing, and check it is square by measuring both diagonals.</p>}
    </section>
  );
}

/** A piece in its place on the board or sheet, a quarter turn round if it was laid that way. */
function Finished({ view, placement: { item, x, y, length }, trim }: { view: FinishedView; placement: Placement; trim: number }) {
  const turned = Math.abs(length - item.length) > EPSILON;
  const place = `translate(${x + trim} ${y})${turned ? ` matrix(0 1 -1 0 ${length} 0)` : ''}`;
  return (
    <g className="finished" transform={place}>
      <path className="piece" d={view.body} />
      <path className="recessed" d={view.recessed} />
      <path className="hidden-edges" d={view.hidden} />
      <path className="edges" d={view.edges} />
    </g>
  );
}

function Diagrams({ purchase, views, show }: { purchase: Purchase; views: Map<string, FinishedView>; show: (mm: number) => string }) {
  const trim = useStore((s) => (purchase.kind === 'board' ? s.project.settings.endTrim : 0));
  const longest = Math.max(inches(96), ...purchase.bins.map((bin) => bin.offer.length));

  return (
    <section className="diagrams">
      {purchase.unplaced.length > 0 && (
        <p className="error" role="alert">
          Too big for any {purchase.stockName} size:{' '}
          {purchase.unplaced.map((item) => `${item.key} (${show(item.length)} × ${show(item.width)})`).join(', ')}
        </p>
      )}
      {purchase.bins.map((bin, i) => (
        <figure key={i}>
          <figcaption>
            {purchase.stockName} #{i + 1}: {show(bin.offer.length)}
            {purchase.kind === 'sheet' && ` × ${show(bin.offer.width)}`}
          </figcaption>
          <svg
            viewBox={`0 0 ${bin.offer.length} ${bin.offer.width}`}
            style={{ width: `${(bin.offer.length / longest) * 100}%` }}
          >
            <rect className="stock" width={bin.offer.length} height={bin.offer.width} />
            {bin.placements.map((p, j) => (
              <g key={j}>
                <title>
                  {p.item.key}: {show(p.item.length)} × {show(p.item.width)}, {views.get(p.item.key)!.face} face up
                </title>
                <rect className="blank" x={p.x + trim} y={p.y} width={p.length} height={p.width} />
                <Finished view={views.get(p.item.key)!} placement={p} trim={trim} />
                <text
                  x={p.x + trim + p.length / 2}
                  y={p.y + p.width / 2}
                  fontSize={Math.min(p.width * 0.7, p.length * 0.5, longest / 60)}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {p.item.key}
                </text>
              </g>
            ))}
          </svg>
        </figure>
      ))}
    </section>
  );
}
