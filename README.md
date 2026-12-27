# Plan to 3D

Turns a DWG floor plan into an editable 2D plan and a matching 3D model, in the browser.

Live: https://plan-to-3d-eight.vercel.app/ (no login). The choices, measurements and limits are in [DESIGN.md](DESIGN.md).

## Install and run

You need Node.js 22.12 or newer. It takes about a minute.

    npm install
    npm run dev

Open the address it prints, usually http://localhost:5173, and choose a DWG file. No drawing is included, because the example plan is private.

- `npm test` runs the tests.
- `npm run build` checks the types and builds the site into `dist`.
- `npx vercel --prod` puts it online. It is a static site, without a server part.

## Use it

- **Open** a DWG with the button, or drop it on the start page.
- **Select** a wall, door, window or room in 2D or 3D. Its sizes are at the top of the side panel, and you can change them there.
- **Move** a selected wall, door or window by dragging it in 2D, or with the arrow keys (1 cm, or 10 cm with Shift).
- **Add** a door or window with the buttons on the plan, then click a wall. Delete removes the selected one.
- **Start over** with the button next to the file name. It asks first, and then removes the plan from this browser.
- **Undo** with Ctrl+Z (Cmd+Z on a Mac). Redo with Ctrl+Y or Shift+Ctrl+Z.
- **Look around** in 3D: around, from above, or standing in a room.
- **Read the warnings** in the side panel. The number on the tab says how many need a look, and real problems stand in red above the tabs.
- **Correct a wrong guess** in the Drawing tab: the unit, or which drawing in the file to use.
- **On a phone** the panel is a sheet at the bottom: tap an element for its sizes, or a tab for its list. The menu at the top left holds the file name, "Open a plan", "Back to the original" and "Start over".

## Stages

1. Open a DWG in the browser, off the main thread.
2. Unpack every symbol into plain lines and draw the plan, with pan and zoom.
3. Find the walls: pick the right drawing and unit, then measure each wall's length and thickness.
4. Find doors, windows, rooms and balconies, and tell the apartment from the rest of the building.
5. Edit the plan in 2D, with dimensions, undo and redo. The plan is kept in the browser, and the DWG never is.
6. Show the same model in 3D: orbit, from above, or standing in a room. Selecting in one view highlights in the other.
7. Realistic light and materials: sun and shadows, daylight that bounces through the rooms, wood and tiles, frames and skirting boards.
8. Other architects: tested on 13 public drawings found on GitHub in other styles. Reads more kinds of lines, uses the doors to tell walls from fences and furniture, and says what it cannot read.
9. Start screen, design document and measurements on the live site.
10. A clearer interface: a top bar, a panel with tabs, grouped warnings, drag and drop, dialogs before a plan is lost, and a layout for phones.

## How walls are found

1. `src/plan/units.ts`: door swings are 60 to 110 cm wide, which gives the drawing unit. Without doors, the size of the whole drawing decides, and the app says so.
2. `src/plan/sheets.ts`: splits the file into separate drawings and skips a crossed-out copy.
3. `src/plan/faces.ts`: groups lines by direction.
4. `src/plan/strips.ts`: lists the space between each pair of neighbouring parallel lines.
5. `src/plan/walls.ts`: decides which strips are wall, starting from hatching or from the layer whose lines pair up best and that has doors in it. Layer names are never read.
6. `src/plan/boxes.ts`: joins strips into whole walls and measures them along the centre line.

## How the rest is found

1. `src/plan/openings.ts`: a gap between two pieces of one wall is an opening when a door swing or glass is drawn in it. The wall then runs on through it.
2. `src/plan/outline.ts`: merges all walls into one shape. Every hole left in it is an enclosed space.
3. `src/plan/labels.ts`: reads room names, also when the Hebrew is garbled. Names never decide the shape of a room.
4. `src/plan/rooms.ts`: measures the rooms to the inner faces of the walls, and picks the ones that belong to the apartment.
5. `src/plan/balconies.ts`: steps out through each door and looks for a parapet that closes off the space. A closed space that is named a balcony is opened up too.

## How editing works

1. `src/edit/model.ts`: walls, parapets and openings are the truth. The rooms are worked out from them again after every edit, and keep their names.
2. `src/edit/joints.ts`: when a wall moves sideways, the walls that meet it get longer or shorter, so corners stay closed.
3. `src/edit/edits.ts`: every edit takes a model and returns a new one, or says why it cannot. A wall stops before it covers a door or runs into another wall.
4. `src/edit/history.ts`: undo and redo go through whole models. One drag is one step.
5. `src/edit/saved.ts`: keeps the plan in the browser's local storage. "Start over" removes it.

## How the page is built

1. `src/App.tsx`: holds the open plan and decides what a click or a key does.
2. `src/panel/TopBar.tsx` and `Start.tsx`: the bar at the top, and the page before there is a plan. `useFileDrop.ts` lets you drop a file there.
3. `src/panel/Panel.tsx`: the side panel. `Selected.tsx` is always on top, and `Rooms.tsx`, `Warnings.tsx` and `Drawing.tsx` are the tabs.
4. `src/panel/sortWarnings.ts`: sorts the warnings into problems, guesses to check, and things that were not read. A warning it does not know counts as one to check.
5. `src/panel/Ask.tsx`: the question before something that undo cannot bring back. It uses the browser's own `<dialog>`.
6. `src/panel/useMedia.ts`: when the page counts as small, and when the panel becomes a sheet. `App.tsx` turns that into the classes `small` and `sheet`, which the last part of `src/style.css` uses.

## How the 3D view is built

1. `src/space/solids.ts`: turns the model into solid pieces, still in plan coordinates. Every wall, opening and room keeps its id, and every spot belongs to one wall only.
2. `src/space/heights.ts`: the heights. The ceiling was given. The others are defaults, because a plan does not hold them.
3. `src/space/meshes.ts`: turns the pieces into three.js meshes, in metres. The only place where coordinates are converted.
4. `src/space/viewpoint.ts`: picks a good place to stand in a room.
5. `src/space/stage.ts`: scene, light, camera and clicks. It builds the geometry again after every edit and only draws when something changed.
6. `src/space/details.ts`: frames, sills, door handles and skirting boards, worked out from the same model. A frame always lies inside its opening.
7. `src/space/textures.ts`, `sky.ts`, `shine.ts`: wood, tiles, plaster, sky and the soft reflection on the floor. All drawn in code, so there is nothing to download.
8. `src/space/match.test.ts`: measures the finished 3D triangles and compares them with the plan.

## How the light works

The sun is a normal light with one shadow map, drawn again only when something moved. The soft light, which bounces from wall to wall, is calculated once after an edit:

1. `src/light/tiles.ts`: the building as a map of 5 cm tiles, and a function that follows a ray of light through it.
2. `src/light/bake.ts`: looks around from points in the air every 25 cm, and notes how much light arrives there from each side.
3. `src/light/worker.ts`: runs that in the background, so the page keeps responding.
4. `src/light/daylight.ts`: hands the result to three.js as a light probe grid. During a drag, the last result stays in use.

## Licences

`@node-projects/acad-ts`, `react` and `three` have the MIT licence, and `clipper2-ts` has the Boost licence. All of them allow commercial use.
