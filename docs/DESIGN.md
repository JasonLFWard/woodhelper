# Woodhelper: design and architecture plan

Status: stage 1 is built. Stage 2 is built except offcuts. From stages 3, 5 and 6 the joint types are built; part drawings are not. Stage 4 is built except reordering and annotating steps.

## 1. Goal

Start with real lumber and plywood, cut it and join it, assemble it in 3D, and get:

1. A **cut list**, with drawings for any part that has joinery
2. A **buy sheet**: which boards to buy and how to lay the parts out on them
3. **Assembly instructions**

Decided so far: web app, imperial and metric display, all the common joint types, Canadian lumber sizes, plywood in the first version.

Target user: mainly you, a woodworker in Canada with a saw, drill, router or chisels (tools assumed). No onboarding, accounts or translation are planned.

## 2. The workflow

There are two ways in. **Draw** the outline of a piece with overall sizes and the app works out the boards, or add **parts** one at a time. Both feed the same assembly, cut list and buy sheet. A drawing stores only its outline and build options; its boards are regenerated from them, until the user unlocks them into ordinary parts.

The steps for individual parts:

| Step | User does | App does |
|---|---|---|
| Stock | Picks "2x4" or "3/4 plywood" | Creates a part using the actual size, not the nominal name |
| Cut | Sets length, width, miter, bevel, rip width | Updates the 3D part |
| Join | Picks where two parts meet and a joint type | Cuts both parts |
| Assemble | Places, copies, mirrors, groups | Snaps faces and edges, flags collisions |
| Output | Opens the Plans view | Generates cut list, buy sheet, instructions |

## 3. Core design decisions

### 3.1 A part is a recipe, not a mesh

A part is a stock type, a blank size (length, plus width for plywood) and a list of operations (crosscut, rip, dado and so on). The 3D shape is computed from that recipe and never edited directly. The cut list, drawings and instructions all read the same recipe, so they cannot disagree with the model.

### 3.2 A joint is one object that cuts both parts

A mortise and tenon is stored once. It generates the mortise on one part and the tenon on the other. Changing the tenon thickness updates both.

Each joint also defines how length is affected. A tenon, or a board seated in a dado, makes the part **longer** than the visible gap. The app adds this automatically and shows it: `18" shoulder to shoulder + 2 x 3/4" tenon = 19-1/2" cut length`.

### 3.3 Joints follow positions

Parts are positioned by the drawing or by hand. The app finds where boards touch, and a joint is attached to that pair of parts. Which part is cut how, and its default sizes, are worked out again from the current geometry, so a resized drawing keeps its joints. Only values typed by hand are stored. If two joined parts no longer touch, the app warns.

Positioning parts from their joints, or a general CAD constraint solver, can be added later if this proves too limiting.

Before that, drawn pieces are fitted together (`core/design/fit.ts`): outlines that touch or nearly touch are built touching. Boards are cut to meet where their length or width allows and moved otherwise. Every view reads the fitted boards, so Design and Joinery cannot disagree. Back panels are then let into the boards around them (`core/design/inset.ts`), either trapped in a groove all round or sliding in from below.

### 3.4 Units

Lengths are stored in millimetres at full precision and compared with a small tolerance. Imperial or metric is only a display and input setting, so switching never changes the model. Input accepts `3' 2-1/2"`, `38.5` and `965mm`. A rounded display value is marked `≈`.

### 3.5 Real lumber

- The catalog maps names to actual sizes: 2x4 is 1-1/2" x 3-1/2", 1x6 is 3/4" x 5-1/2".
- Available lengths and prices are editable.
- Any part or stock entry can be overridden with a measured size.
- Canada uses the same inch-based lumber sizes, so there is one lumber catalog. Metric mode shows those sizes in millimetres.
- Prices are entered by you, in Canadian dollars.

### 3.6 Plywood

- Sheets have a thickness, a size (4' x 8' by default, editable) and a grain direction.
- The actual thickness is often less than the name suggests and varies by product, so measure it and enter it. Dadoes and grooves that receive plywood take their width from that value.
- A part can lock its grain direction, which limits how the optimizer may rotate it.

## 4. Joints

All use the same interface: parameters, the material removed from each part, length allowance, direction of insertion, hardware, and instruction text.

| Joint | Main parameters | Difficulty | Stage |
|---|---|---|---|
| Butt with screws or pocket holes | screw size, count, spacing | Low | 2 |
| Dowels | diameter, depth, count | Low | 3 |
| Dado / rabbet / groove | width, depth, stopped or through | Low | 3 |
| Half-lap | corner, tee or cross | Low | 3 |
| Mortise and tenon | tenon size, shoulders, through or blind | Medium | 5 |
| Box joint | finger width, fit | Medium | 5 |
| Dovetail | angle, tail spacing, through or half-blind | High | 6 |

Crosscut, miter, bevel and rip are operations on a single part, not joints.

## 5. Outputs

### 5.1 Cut list

Part label, quantity, stock, final size, cut length, angles and joinery notes. Identical parts are grouped. Parts with joinery also get a dimensioned drawing per machined face, because a list alone is not enough to lay out a mortise.

### 5.2 Buy sheet

Parts are packed onto purchasable boards and sheets. Boards are mainly a length problem. Sheets are a two-dimensional layout, restricted to edge-to-edge cuts so it can be made with a table saw or track saw. Both account for:

- saw kerf
- end trim and an optional defect allowance
- multiple board lengths and their prices
- offcuts the user already owns
- ripping two or more narrow parts from one wide board
- grain direction on plywood

The optimizer minimizes cost (waste if no prices are entered). It starts with a fast best-fit method, then improves the result in a background worker. It is not guaranteed to be optimal. The result shows a cutting diagram for each board and sheet, screws, dowels and glue, and total cost.

### 5.3 Assembly instructions

1. Machine the parts, grouped by saw or tool setup.
2. Build subassemblies.
3. Join subassemblies.

The app proposes an order from the joint graph and checks that each part can slide in along its joint direction. The user can reorder, group and annotate steps. Each step shows an exploded view, its parts and hardware. Export is a print layout that the browser saves as PDF.

## 6. Technology

| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript | Type safety for the model and geometry |
| Build | Vite | Simple, fast |
| UI | React | Large ecosystem |
| 3D | three.js with react-three-fiber | Standard for browser 3D |
| Solid cutting | `manifold-3d` (WebAssembly), from stage 3 | Reliable boolean cuts, much lighter than a full CAD kernel. Stage 1 cuts only need exact corner points |
| State and undo | Zustand, with snapshot history | The model is small data |
| Storage | IndexedDB autosave, plus project file export | No server or account |
| Tests | Vitest; Playwright for a few end-to-end checks | |

Browsers can clear local storage, so the app should remind users to export a project file. Project files carry a version number so older ones can be migrated.

Snap points and measurements come from the part recipe, not from triangle meshes.

## 7. Code structure

```
src/
  core/          no browser or 3D dependencies
    units/       parsing, formatting
    lumber/      catalogs
    model/       project, part, shape, joint
    joinery/     where boards touch, joint shapes and sizes
    design/      drawn shapes to boards
    cutlist/     cut list and buy sheet
    instructions/
  geometry/      recipe to solid to mesh
  ui/            React panels and 3D viewport
  storage/
```

`core` holds the logic that must be correct, and can be tested without a browser.

### Data model sketch

```ts
interface Project { version: number; units: 'imperial' | 'metric'; stock: Stock[]; shapes: Shape[]; parts: Part[]; joints: Joint[]; insets: Inset[]; assemblies: Assembly[]; guides: Guide[] }
type Stock =
  | { kind: 'board'; id: string; name: string; thickness: number; width: number; lengths: { length: number; price?: number }[] }
  | { kind: 'sheet'; id: string; name: string; thickness: number; sizes: { length: number; width: number; price?: number }[] }
interface Part    { id: string; label: string; stockId: string; length: number; width?: number; panel?: string; transform?: Transform /* and end cuts */ }
interface Joint   { a: string; b: string; type: JointType; params: JointParams }
interface Assembly { id: string; name: string; members: string[] /* part ids, or shape ids for all of their boards */ }
```

`Joint.a` and `Joint.b` are part ids. Parts generated from a drawing have ids based on their role (such as `shape:left side`), so joints survive regeneration. `Part.length` is the length between joint shoulders or ends; the cut length adds joint allowances.

## 8. Stages

Each stage ends with something usable.

| Stage | Delivers | Done when |
|---|---|---|
| 1. Parts | Units, lumber and plywood catalog, crosscut/miter/bevel/rip, 3D view, save and load | A mitered 2x4 and a plywood panel can be created, saved and reopened |
| 2. Assembly to output | Placement, snapping, butt joints, cut list, board and sheet buy sheet, undo | A workbench with a plywood top goes from stock to printed lists |
| 3. Common joints | Dowels, dado, rabbet, half-lap, part drawings | A bookshelf with dadoed shelves produces correct lengths |
| 4. Instructions | Step ordering, exploded views, print/PDF | Someone else can build from the printout |
| 5. Advanced joints | Mortise and tenon, box joint | A framed side table works end to end |
| 6. Dovetail and polish | Dovetails, templates, better optimizer | |

## 9. Risks

| Risk | Mitigation |
|---|---|
| Choosing faces and placing parts in 3D is fiddly | Prototype this first in stage 2 and test with a real project |
| Joints combined with angled cuts produce odd cases | Limit each joint to supported angles and say why when blocked |
| A wrong dimension wastes real lumber | Heavy tests on lengths and kerf, checked against hand-worked examples |
| Unsafe cuts, such as ripping very narrow stock | Warn on them; instructions do not replace tool safety guidance |
| Users assume the design is structurally sound | State that the app does no load analysis |

## 10. Not in the first release

Curves and turned parts, wood movement, finishing, load analysis, accounts and sharing, CNC export.

## 11. Open question

Should instructions adapt to the tools you own, for example table saw or circular saw, router or chisels? The proposed default is not at first. This can wait until stage 4.
