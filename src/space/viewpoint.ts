import type { Point } from '../dwg/transform';
import { centreOf, isInside, pointsInside, type Shape } from '../plan/outline';
import { besideOpening } from '../plan/rooms';
import type { Wall } from '../plan/walls';
import { hasPane } from './solids';

/** Someone standing in a room, and the point they look at. In cm on the plan. */
export interface Viewpoint {
	at: Point;
	towards: Point;
}

/** Keep this far from the walls, so your nose is not against one. */
const CLEARANCE = 55;
/** Standing further back than this makes a room look like a corridor. */
const FAR_ENOUGH = 600;

/**
 * Where to stand to see most of a room: well away from its widest window, looking
 * towards it. Without a window, look at the middle of the room.
 */
export function standIn(room: Shape, walls: Wall[]): Viewpoint {
	const middle = centreOf(room);
	const points = pointsInside(room);
	// In a narrow room there may be no point that is far enough from the walls.
	const clearance = Math.min(CLEARANCE, 0.8 * Math.max(...points.map(({ toEdge }) => toEdge)));
	const free = points.filter(({ toEdge }) => toEdge >= clearance).map(({ p }) => p);

	for (const towards of [widestWindow(room, walls), middle]) {
		if (!towards) continue;
		const distance = (p: Point) => Math.min(FAR_ENOUGH, Math.hypot(p.x - towards.x, p.y - towards.y));
		const [at] = free.filter((p) => sees(room, p, towards)).sort((a, b) => distance(b) - distance(a));
		if (at && distance(at) > 1) return { at, towards };
	}
	return { at: middle, towards: { x: middle.x, y: middle.y + 100 } };
}

/** The point just inside the room, in front of its widest window or glass door. */
export function widestWindow(room: Shape, walls: Wall[]): Point | null {
	const windows = walls.flatMap((wall) => wall.openings.filter(hasPane).flatMap((opening) =>
		([1, -1] as const).map((side) => ({ width: opening.width, p: besideOpening(wall, opening, side) }))));
	const own = windows.filter(({ p }) => isInside(room, p)).sort((a, b) => b.width - a.width);
	return own[0]?.p ?? null;
}

/** Is the straight line between two points inside the room? Checked at 20 places. */
function sees(room: Shape, a: Point, b: Point): boolean {
	return Array.from({ length: 20 }, (_, i) => (i + 0.5) / 20)
		.every((part) => isInside(room, { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part }));
}