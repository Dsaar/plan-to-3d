# Plan to 3D

Turns a DWG floor plan into an editable 2D plan and a matching 3D model, in the browser.

    npm install
    npm run dev

Run the tests with `npm test`.

## Stages

1. Open a DWG in the browser, off the main thread.
2. Unpack every symbol into plain lines and draw the plan, with pan and zoom.
3. Find the walls: pick the right drawing and unit, then measure each wall's length and thickness.

## How walls are found

1. `src/plan/units.ts`: door swings are 60 to 110 cm wide, which gives the drawing unit.
2. `src/plan/sheets.ts`: splits the file into separate drawings and skips a crossed-out copy.
3. `src/plan/faces.ts`: groups lines by direction.
4. `src/plan/strips.ts`: lists the space between each pair of neighbouring parallel lines.
5. `src/plan/walls.ts`: decides which strips are wall, starting from hatching or from the layer whose lines pair up best. Layer names are never read.
6. `src/plan/boxes.ts`: joins strips into whole walls and measures them along the centre line.