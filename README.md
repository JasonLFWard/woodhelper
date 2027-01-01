# Woodhelper

Plan woodworking projects from real lumber and plywood. See [the design plan](docs/DESIGN.md).

**Working now:**

- **Design:** one workspace for the whole build.
  - Draw boxes, panels and cylinders in 3D or square on, type exact sizes, and the app picks the lumber and plywood. Add single boards and set their length, miter, bevel and rip.
  - Work on any one board of a piece, and group pieces or boards into named assemblies.
  - Pick where two boards meet and choose a joint; both boards are cut to match.
- **Plans:** cut list with joinery notes, shopping list, screws and dowels, cutting diagrams showing each piece with its finished cuts, and illustrated assembly steps, with printing.

Plans follow the design as it changes.

**Not yet:** using offcuts you already own, part drawings for joinery, and reordering or annotating assembly steps.

## Drawing controls

Tools are in the bar across the top, with what to add and how much to show. The model is listed on the left, the properties of what is selected are on the right, and the view, guides and zoom are in the bar below the drawing. Hover over a button to see its shortcut.

| Action | How |
|---|---|
| Look square on | **Front (XZ)**, **Top (XY)** or **Side (YZ)**, in the bar below the drawing |
| Turn the view | Middle-drag, right-drag or Alt-drag |
| View cube (top right) | Drag it to turn the view. Click **Front**, **Right** or **Top** to look square on, **Back** or **Left** to look from there in 3D, or a corner dot for an angled view |
| Pan | Hold Space and drag, or Shift with middle-drag |
| Zoom | Scroll wheel, `+` and `-`, or the zoom buttons. `0` or **Fit** shows everything |
| Select | Click, or drag round several pieces. Shift-click adds or removes one |
| Work on one board | Double-click it, or pick it in the list. Then click other boards of the same piece. `Esc` steps back out |
| View one board or piece by itself | **Show: One at a time**. Step through every board with `‹` `›` or the arrow keys, or pick a board, piece or assembly in the list. **Others faded** and **Everything** bring the rest back |
| See how it goes together | **Exploded view** pulls the boards apart, with a slider for how far. Combine it with **One at a time** to explode one piece or assembly |
| Join boards | **Joints** (`J`), then click a dot |
| Draw | **Draw box** (`B`) or **Draw cylinder** (`C`), then drag. The size you cannot see stays unset until you type it |
| Move | Drag a piece, or the colored arrows in 3D. All selected pieces move together |
| Resize | Drag a corner, or the square on a face in 3D |
| Match sizes | With several pieces selected, **Apply to all** next to width, depth or height |
| Guides (square-on views) | Drag out of a ruler to add one, back onto it to remove it |

Dragging snaps to guides and to the edges and centres of other pieces; magenta lines show what is lined up.

## Boards and assemblies

- The list on the left shows assemblies, the pieces in them, and the boards of each piece. Select anything there or on the drawing.
- Boards of a drawn piece follow the drawing and move with it. **Unlock boards** turns them into separate parts.
- With several things selected, **Group into an assembly** and give it a name. A board is in one assembly at most; change that under **In assembly**.
- **Show its joints** shows only the joints between an assembly's own boards. Copying a joint stays inside its assembly.
- **Add back** appears when the selected boards form an upright box (two sides, a top and a bottom) with no back. It adds a 1/4" plywood panel behind them, in the same assembly, and selects it so you can inset it. A drawn cabinet gets its own back and keeps its overall depth.

## Pieces that touch

Pieces drawn within 1/4" of each other are built touching, and real boards are often thinner than drawn. The app cuts boards slightly longer or shorter to meet, moves those that cannot be cut, and says so when it is more than a trifle. Change **Join pieces this close** below the list, or set it to 0 to build exactly as drawn (for example, to keep a gap round a drawer).

## Joinery

Choose **Joints** (`J`) and click a dot, or pick a joint from the list. With something selected, only its joints are shown; press `Esc` or click empty space for all of them.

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
- Rods can also be fitted in a drilled socket.
- With **Joints** on, click a board to see everything it meets. **Exploded view** spreads the boards out; **One at a time** while a joint is open shows just its two boards, separated. If boards surround it, as with the back of a bookcase, **Inset in a groove** cuts a groove in all of them, sizes the panel to fit and shortens the shelves.
- **Slide in from below** is for a back that goes in after glue-up. The grooves run out at the lower end of the sides, and the bottom is cut back to the face of the panel (or notched, if it runs under the sides) so the back can pass it.
- Positions are measured from the end of the board as cut, tenons included. **End A**, **near edge** and **top face** are named the same way everywhere. Select one board to see its ends marked A and B, and choose **One at a time** to mark the near edge too.
- Check the sizes against your tools and wood. The app does no strength analysis.

## Assembly instructions

The Plans tab orders the steps from the joints: glued-up panels first, then everything that slides together in one direction, then the next. Boards that only touch, such as a cabinet back, go on last. It warns about boards that touch nothing, have no joint chosen, or lock from two directions.

## How drawings are built

Check these against how you would build it:

- **Cabinet:** 3/4" sides run the full height; top, bottom and shelves fit between them. The optional 1/4" back covers the rear, and the other panels are that much shallower.
- **Table or bench:** a top, four legs, and four aprons flush with the outer faces of the legs.
- **Cylinders** use a dowel rod if one matches, are turned from square lumber up to 5-1/2" across, or are cut from a sheet when flat.
- **Wide solid-lumber panels** are glued up from boards, with no extra width for jointing.
- Parts are sized to **butt** together until you choose a joint.
- Cutting layouts are good but not guaranteed to use the fewest boards.

A drawing stays editable as a whole. **Unlock boards** turns it into individual parts that can be cut and moved one by one; the drawing is removed (Undo brings it back).

## Run

Requires Node.js. On Windows, one step installs what is needed, starts the app and opens it in the browser:

```
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

Add `-Check` to run all the tests instead. Or do it by hand:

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
