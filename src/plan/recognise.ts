import type { FlatDrawing, Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import type { Bounds } from '../view/view';
import { findDoorSwings } from './doorSwings';
import type { Segment } from './faces';
import { fillArea } from './fills';
import { boundsOf, findSheets, type Sheet } from './sheets';
import { guessUnit, UNITS, type Unit } from './units';
import { findWalls, type Wall } from './walls';

/** What the user can decide when we got it wrong. */
export interface Choices {
	unitCode?: number;
	sheet?: number;
}

/** Everything we understood from the drawing. All sizes are in cm. */
export interface Plan {
	unit: Unit;
	/** The separate drawings in the file, and which one we used. */
	sheets: Sheet[];
	sheet: number;
	strokes: Stroke[];
	walls: Wall[];
	warnings: string[];
}

/** A symbol smaller than this is an object, such as a door or a bed, and not a piece of the building. */
const OBJECT_SIZE = 400;

export function recognise(drawing: FlatDrawing, statedUnit: number, choices: Choices = {}): Plan {
	const swings = findDoorSwings(drawing.strokes);
	const chosen = UNITS.find(({ code }) => code === choices.unitCode);
	const { unit, warning } = chosen ? { unit: chosen, warning: null } : guessUnit(statedUnit, swings);
	const warnings = warning ? [warning] : [];

	const toCm = (p: Point): Point => ({ x: p.x * unit.cm, y: p.y * unit.cm });
	const strokes = drawing.strokes.map((stroke) => ({ ...stroke, points: stroke.points.map(toCm) }));
	const sheets = findSheets(strokes, swings.map(({ hinge }) => toCm(hinge)));
	const sheet = choices.sheet !== undefined && choices.sheet < sheets.length ? choices.sheet : 0;
	if (sheets.length === 0) {
		return { unit, sheets, sheet, strokes, walls: [], warnings: [...warnings, 'There are no lines in this drawing.'] };
	}
	if (choices.sheet === undefined) warnings.push(...sheetWarnings(sheets));

	const { bounds } = sheets[sheet];
	const objects = findObjects({ ...drawing, strokes });
	const isBuilding = (p: Point, symbol: number | null) => inside(p, bounds) && !(symbol !== null && objects[symbol]);

	const segments: Segment[] = [];
	for (const { type, points, layer, symbol } of strokes) {
		if (type !== 'LINE' && type !== 'LWPOLYLINE') continue;
		if (!isBuilding(points[0], symbol)) continue;
		for (let i = 1; i < points.length; i++) segments.push({ from: points[i - 1], to: points[i], layer });
	}
	const fills = drawing.fills
		.filter(({ loops, symbol }) => isBuilding(toCm(loops[0][0]), symbol))
		.map(({ loops }) => fillArea(loops.map((loop) => loop.map(toCm))));

	const walls = findWalls(segments, fills);
	if (walls.length === 0) warnings.push('We could not find any walls here. Is this a floor plan?');
	const unsure = walls.filter((wall) => !wall.sure).length;
	if (unsure > 0) {
		warnings.push(`${unsure} of the ${walls.length} walls are a guess. They are orange on the plan, so please check them.`);
	}
	return { unit, sheets, sheet, strokes, walls, warnings };
}

function sheetWarnings(sheets: Sheet[]): string[] {
	const warnings: string[] = [];
	const crossedOut = sheets.filter((sheet) => sheet.crossedOut).length;
	if (sheets[0].crossedOut) warnings.push('The only plan we found has a big X across it, so it may be cancelled.');
	else if (crossedOut > 0) warnings.push('Another copy of the plan has a big X across it. We left it out.');
	const [first, second] = sheets.filter((sheet) => !sheet.crossedOut);
	if (second && second.doors > first.doors / 2) {
		warnings.push('The file has more than one possible plan. Check that we picked the right one.');
	}
	return warnings;
}

/** For each symbol: is it, or is it inside, something the size of a bed or a door? */
function findObjects({ strokes, symbols }: FlatDrawing): boolean[] {
	const points: Point[][] = symbols.map(() => []);
	for (const stroke of strokes) {
		for (let id = stroke.symbol; id !== null; id = symbols[id].parent) points[id].push(...stroke.points);
	}
	const objects: boolean[] = [];
	symbols.forEach(({ parent }, id) => {
		const { minX, minY, maxX, maxY } = boundsOf(points[id]);
		// Parents always come before their children in the list.
		objects.push((parent !== null && objects[parent]) || Math.max(maxX - minX, maxY - minY) < OBJECT_SIZE);
	});
	return objects;
}

function inside(p: Point, bounds: Bounds): boolean {
	return p.x >= bounds.minX && p.x <= bounds.maxX && p.y >= bounds.minY && p.y <= bounds.maxY;
}