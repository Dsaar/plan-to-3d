import type { FlatDrawing, Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import type { Bounds } from '../view/view';
import { checkOpenings, findBalconies } from './balconies';
import { findDoorSwings } from './doorSwings';
import type { Segment } from './faces';
import { fillArea } from './fills';
import { findRoomLabels, type RoomLabel } from './labels';
import { findOpenings } from './openings';
import { isInside } from './outline';
import { chooseHome, findPassages, findRooms, isHomeWall, type Room } from './rooms';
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
	/** The low walls and railings around the balconies. */
	parapets: Wall[];
	/** Rooms and balconies. */
	rooms: Room[];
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
	const plan: Plan = { unit, sheets, sheet, strokes, walls: [], parapets: [], rooms: [], warnings };
	if (sheets.length === 0) {
		warnings.push('There are no lines in this drawing.');
		return plan;
	}
	if (choices.sheet === undefined) warnings.push(...sheetWarnings(sheets));

	const onSheet = (p: Point) => inside(p, sheets[sheet].bounds);
	const objects = findObjects({ ...drawing, strokes });
	const isObject = (symbol: number | null) => symbol !== null && objects[symbol];

	const lines: Segment[] = [];
	const building: Segment[] = [];
	for (const { type, points, layer, symbol } of strokes) {
		if ((type !== 'LINE' && type !== 'LWPOLYLINE') || !onSheet(points[0])) continue;
		for (let i = 1; i < points.length; i++) {
			const segment = { from: points[i - 1], to: points[i], layer };
			lines.push(segment);
			if (!isObject(symbol)) building.push(segment);
		}
	}
	const fills = drawing.fills
		.filter(({ loops, symbol }) => onSheet(toCm(loops[0][0])) && !isObject(symbol))
		.map(({ loops }) => fillArea(loops.map((loop) => loop.map(toCm))));
	const labels = findRoomLabels(drawing.labels).map((label) => ({ ...label, at: toCm(label.at) })).filter(({ at }) => onSheet(at));

	const pieces = findWalls(building, fills);
	if (pieces.length === 0) {
		warnings.push('We could not find any walls here. Is this a floor plan?');
		return plan;
	}
	const swingsHere = swings
		.map(({ hinge, radius, ends }) => ({ hinge: toCm(hinge), radius: radius * unit.cm, ends: [toCm(ends[0]), toCm(ends[1])] as [Point, Point] }))
		.filter(({ hinge }) => onSheet(hinge));
	const allWalls = findOpenings(pieces, { lines, swings: swingsHere, fills });

	const spaces = findRooms(allWalls, labels);
	const home = chooseHome(spaces, findPassages(allWalls, spaces), labels);
	const { balconies, parapets } = findBalconies(allWalls, home.rooms, building, labels);
	const rooms = [...home.rooms, ...balconies];
	warnings.push(...checkOpenings(allWalls, rooms));
	if (!home.sure) {
		warnings.push('We found no room names, so we kept every closed space. Some may not belong to the apartment.');
	}

	const walls = allWalls.map((wall) => ({ ...wall, home: isHomeWall(wall, rooms) }));
	warnings.push(...doubts(walls, rooms, labels));
	return { ...plan, walls, parapets, rooms };
}

/** What a person should check, because we could not settle it. */
function doubts(walls: Wall[], rooms: Room[], labels: RoomLabel[]): string[] {
	const warnings: string[] = [];
	const own = walls.filter((wall) => wall.home);
	const unsure = own.filter((wall) => !wall.sure).length;
	if (unsure > 0) warnings.push(`${unsure} wall(s) are a guess. They are orange on the plan.`);
	const passages = own.flatMap((wall) => wall.openings).filter(({ kind }) => kind === 'passage').length;
	if (passages > 0) warnings.push(`${passages} gap(s) in the walls have no door or window drawn in them. We left them open.`);
	const lost = labels.filter(({ place, at }) => place === 'home' && !rooms.some((room) => isInside(room, at)));
	if (lost.length > 0) {
		warnings.push(`We found the name but not the closed walls of: ${lost.map(({ name }) => name).join(', ')}.`);
	}
	const leadingOut = findPassages(own, rooms).filter(({ opening, sides }) =>
		opening.kind === 'door' && sides.includes(null) && sides.some((i) => i !== null && rooms[i].home)).length;
	if (leadingOut > 0) {
		warnings.push(`${leadingOut} door(s) lead out of the plan. If one of them opens to a balcony, we did not find its edge.`);
	}
	return warnings;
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