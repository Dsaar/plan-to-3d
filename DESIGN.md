# Plan to 3D: design

Live: https://plan-to-3d-eight.vercel.app/ (no login). Setup and a guide to the code are in README.md.

## Approach

One model of the apartment drives both views. **Walls, parapets and openings are the truth.** A wall is a centre line with a thickness, and an opening is a position and a width on that wall. Rooms are worked out from the walls again after every edit, so they can never disagree with them. The 2D plan, the 3D model and the light only read this model. An edit returns a new model, so undo just goes back to an earlier one.

1. **Read.** A web worker reads the DWG and unpacks all symbols into plain lines.
2. **Recognise.** Doors are 60 to 110 cm wide, which gives the unit. Walls come from hatching, or from pairs of parallel lines with doors in them. Gaps in walls become doors and windows. Every hole left in the merged walls is a room. **Layer names are never read.**
3. **Show.** The same solid pieces become the 3D geometry and the input for the light.

**DWG reader:** `@node-projects/acad-ts`. It reads DWG directly in the browser, so there is no server and the drawing never leaves the computer. Its licence is MIT. I ruled out LibreDWG because it is GPL, and converters such as ODA because they need a server or an install. There are no serverless functions.

## Hardest problems

- **What is a wall?** Fences, counters and wardrobes are also two parallel lines. Doors decide: they only hang in walls.
- **Which wall is a door in?** An open door lies flat against the wall beside it. The hinge point decides.
- **Balconies are not closed rooms.** The app steps out through each outside door and looks for a low wall.
- **Corners.** Two walls overlap there, which flickers in 3D. Each spot now belongs to one wall only.
- **Realistic but light.** Sunlight is one shadow map, redrawn only when something moves. The soft light, which bounces between the walls, is calculated once after an edit, in a worker, from points every 25 cm. Drawing a frame only looks up the result. Wood, tiles, plaster and sky are drawn in code, so there are no texture files.

## Accuracy

I do not have your ground truth, so I checked in five other ways.

| Check | Result |
|---|---|
| Example: 6 rooms against the architect's own outlines, in a second copy that the app ignores | 5 within 0.03 m², one 0.05 m² larger. Older, hidden outlines differ by up to 0.16 m² |
| Example: 3 balconies against the same outlines | 0.23, 0.52 and 1.74 m² larger. Half of the last one is a niche that the architect leaves out |
| Example: 15 doors and windows against the sizes in the symbol names | All match. One name gives the clear width (70), while the gap in the wall is 75 |
| Two other architects: 11 room sizes written on their plans | All match to 0.01 m² |
| 3D triangles against the 2D plan: the example and 131 edits of it (walls moved or made thicker) | 17,556 measurements, largest difference 0.13 mm |

Renaming all 73 layers of the example to nonsense gives exactly the same result. I also tried 13 public drawings by other people, judged by eye: 8 came out well, 3 partly, and 2 not at all. 128 automatic tests cover the geometry on made-up flats, including the 2D and 3D match after edits.

**"Gross" room area:** I measure to the inner faces of the walls, as the architect's outlines do. That gives 89.47 m² for the six rooms. To the centre lines, it would be about 102 m².

## Performance

Measured on the live site on 26 and 27 December 2026: MacBook with M1 chip, Chrome 156 engine, home connection of about 10 Mbit/s. Sizes come from the browser's network data.

| What | Result | Target |
|---|---|---|
| First visit until the page shows | 0.6 and 1.1 s | 5 s |
| Total download, everything included | about 0.54 MB | 10 MB |
| Two house plans (107 and 134 m²), from file to 3D | 0.8 to 2.2 s, the very first 2.6 s | |
| A canteen of 880 m² (2.6 MB file): the same | 3.9 to 7.2 s | |
| Turning a house plan and the canteen, best runs | 60 fps | 30 fps |
| Work per frame in a room, 2540 x 1744 pixels | 10 ms, canteen 12 ms | 33 ms |

Other runs showed fewer frames, but so did an empty canvas in the same window (12 to 42 fps). So I also measured the work per frame, graphics card included: 95% of the frames took 16 ms or less.

**Real phone:** iPhone 17, with the same code on my own network. The upload worked, a house plan gave the same total as on the laptop, and turning the 3D felt smooth. I did not measure its frame rate. **Not tested:** a Windows laptop with ordinary integrated graphics, Safari on a Mac, and Edge.

## Known limits

- **Heights are not in a floor plan.** The 2.60 m ceiling was given. Heights of doors, windows and parapets are my defaults, like the colours, the floors and the sun. The app says so.
- A drawing with everything on one layer gives a poor result. Curved and single-line walls are not supported.
- AutoCAD Architecture objects and linked files (XREF) cannot be read, and the app says so.
- An open-plan living room and kitchen count as one room. A balcony needs a drawn edge.
- A plan larger than about 158 x 158 m, usually a wrong unit, gets simpler light.
- Stairs, lifts and furniture are not built in 3D. The building around the apartment is plain grey walls.

## What I cut, and why

- **All stretch goals.** The time went to accuracy, the 2D and 3D match, and other drawing styles.
- **Drawing a new wall.** Moving walls and changing their thickness had to be right first.
- **Saving the DWG.** After a refresh the edited plan is back, but not the original lines, because the DWG is private.

## What I would do next

1. Tell walls apart when everything is on one layer.
2. Remember a user's corrections for the next plan by the same architect.
3. Place furniture from the symbols in the plan.

## Working with AI

I built this with Claude in stages, and checked each one on my own computer. Two things that went wrong:

- **A rejected fix.** A light streak ran along a ceiling, and a wall had a pinkish patch. The AI blamed a lamp for both. Measured with the lamp off, the patch stayed: it was noise from too few light rays. Its first fix for the streak did not help when measured, so I dropped it. A softer lamp did.
- **A flaw the AI could not see.** The floors flickered on my Mac, but not in the AI's own pictures, because its computer has no graphics card. My screenshot showed it: two surfaces lay at the same height.
