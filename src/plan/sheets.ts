import type { Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import type { Bounds } from '../view/view';

/** One separate drawing inside the file: a plan, a second copy of it, a detail. */
export interface Sheet {
	bounds: Bounds;
	doors: number;
	/** A big X is drawn across it. */
	crossedOut: boolean;
}

/** Drawings with more empty space than this between them (in cm) are separate. */
const GAP = 100;
const MAX_LINE = 100_000;

/** Splits the file into separate drawings, best candidate for the plan first. Coordinates are in cm. */
export function findSheets(strokes: Stroke[], doorsAt: Point[]): Sheet[] {
	// Mark every GAP-sized square that has ink in it. Squares that touch belong together.
	const cells = new Map<string, number>();
	const key = (x: number, y: number) => `${Math.floor(x / GAP)},${Math.floor(y / GAP)}`;
	for (const { points } of strokes) {
		for (let i = 1; i < points.length; i++) {
			const [a, b] = [points[i - 1], points[i]];
			// A stray line of more than a kilometre would take forever, and joins everything it passes.
			if (Math.hypot(b.x - a.x, b.y - a.y) > MAX_LINE) {
				cells.set(key(a.x, a.y), -1);
				continue;
			}
			const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (GAP / 2)));
			for (let s = 0; s <= steps; s++) {
				cells.set(key(a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps), -1);
			}
		}
	}

	let count = 0;
	for (const [start, group] of cells) {
		if (group !== -1) continue;
		const queue = [start];
		cells.set(start, count);
		for (const cell of queue) {
			const [x, y] = cell.split(',').map(Number);
			for (let dx = -1; dx <= 1; dx++) {
				for (let dy = -1; dy <= 1; dy++) {
					const next = `${x + dx},${y + dy}`;
					if (cells.get(next) !== -1) continue;
					cells.set(next, count);
					queue.push(next);
				}
			}
		}
		count++;
	}

	const members: Stroke[][] = Array.from({ length: count }, () => []);
	for (const stroke of strokes) {
		members[cells.get(key(stroke.points[0].x, stroke.points[0].y))!].push(stroke);
	}
	const doors = new Array<number>(count).fill(0);
	for (const { x, y } of doorsAt) {
		const group = cells.get(key(x, y));
		if (group !== undefined) doors[group]++;
	}

	return members
		.map((group, i) => {
			const bounds = boundsOf(group.flatMap((stroke) => stroke.points));
			return { bounds, doors: doors[i], crossedOut: isCrossedOut(group, bounds) };
		})
		.sort((a, b) => Number(a.crossedOut) - Number(b.crossedOut) || b.doors - a.doors || size(b) - size(a));
}

/** Two long lines running corner to corner, one rising and one falling. */
function isCrossedOut(strokes: Stroke[], bounds: Bounds): boolean {
	const [width, height] = [bounds.maxX - bounds.minX, bounds.maxY - bounds.minY];
	let [rising, falling] = [false, false];
	for (const { points } of strokes) {
		if (points.length !== 2) continue;
		const dx = points[1].x - points[0].x;
		const dy = points[1].y - points[0].y;
		if (Math.abs(dx) < width * 0.5 || Math.abs(dy) < height * 0.5) continue;
		if (dx * dy > 0) rising = true;
		else falling = true;
	}
	return rising && falling;
}

export function boundsOf(points: Point[]): Bounds {
	const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
	for (const { x, y } of points) {
		bounds.minX = Math.min(bounds.minX, x);
		bounds.minY = Math.min(bounds.minY, y);
		bounds.maxX = Math.max(bounds.maxX, x);
		bounds.maxY = Math.max(bounds.maxY, y);
	}
	return bounds;
}

function size({ bounds }: Sheet): number {
	return (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
}