# Woodhelper

Plan woodworking projects from real lumber and plywood. See [the design plan](docs/DESIGN.md).

**Working now:**

- **Design:** sketch boxes and panels in front, top or side view, type exact sizes, and the app picks the lumber and plywood (single board, panel, cabinet, or table and bench). Zoom, rulers and alignment guides.
- **Parts:** add individual boards and panels, set length, miter, bevel and rip.
- **Assembly:** every board together in 3D. Drag with snapping, or type positions.
- **Joinery:** pick where two boards meet and choose a joint; both boards are cut to match.
- **Plans:** cut list with joinery notes, shopping list, screws and dowels, cutting diagrams, with printing.

All tabs show the same project, so a change on one appears on the others.

**Not yet:** using offcuts you already own, part drawings for joinery, and assembly instructions.

## Drawing controls

| Action | How |
|---|---|
| Zoom | Scroll wheel, `+` and `-`, or the zoom buttons. `0` or **Fit** shows everything |
| Pan | Hold Space and drag, or drag with the middle button |
| Add a guide | Drag out of the top or left ruler |
| Remove a guide | Drag it back onto the ruler, or **Clear guides** |

Dragging snaps to guides and to the edges and centres of other pieces; magenta lines show what is lined up.

## Joinery

On the **Joinery** tab, click a dot or pick a joint from the list.

| Where the boards meet | Joints offered (besides butt) |
|---|---|
| Box corner | Screws, pocket screws, dowels, rabbet, miter, box joint, dovetail |
| Frame corner | Screws, pocket screws, dowels, mortise and tenon, miter, half-lap |
| End into the middle of a board | Screws, pocket screws, dowels, dado, mortise and tenon, half-lap (flush faces only) |
| Face to face or edge to edge | Screws, dowels |

- Sizes are chosen from the board dimensions and follow the drawing when it is resized. Values you type are kept; **Back to automatic sizes** clears them.
- After picking a joint, the app offers to do the same at the other end of each board. **Copy to all 4 corners** (or all matching joints) repeats it around a piece.
- Cut lengths include tenons and the depth of dadoes and rabbets.
- A glued-up panel counts as one board; the joint is cut on each strip.
- Only boards that sit square to each other, with no miter or bevel cut, can be joined.
- Boards must actually touch and, at a corner, meet end to face. If separately drawn pieces don't (a piece drawn thicker than the real board, or grain running the wrong way for a box), **Make them joinable** adjusts them.
- Check the sizes against your tools and wood. The app does no strength analysis.

## How drawings are built

Check these against how you would build it:

- **Cabinet:** 3/4" sides run the full height; top, bottom and shelves fit between them. The optional 1/4" back covers the rear, and the other panels are that much shallower.
- **Table or bench:** a top, four legs, and four aprons flush with the outer faces of the legs.
- **Wide solid-lumber panels** are glued up from boards, with no extra width for jointing.
- Parts are sized to **butt** together until you choose a joint on the Joinery tab.
- Cutting layouts are good but not guaranteed to use the fewest boards.

A drawing stays editable as a whole. **Unlock boards** turns it into individual parts that can be cut and moved one by one; the drawing is removed (Undo brings it back).

## Run

Requires Node.js.

```
npm install
npm run dev
```

Open the address it prints. If PowerShell blocks `npm` with a "running scripts is disabled" error, use `npm.cmd` instead.

Your work is saved in the browser automatically. Use **Save file** to keep a copy that survives clearing browser data.

## Check

```
npm test            # unit tests
npm run build       # type check and production build
npm run test:e2e    # browser test, needs Microsoft Edge
```

## Conventions

- **Length** is the overall length, long point to long point.
- **Miter** and **bevel** are degrees from square, as set on a miter saw with the board flat. The "long side" choice says which edge or face keeps the long point.
