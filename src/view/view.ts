import type { Point } from '../dwg/transform';

/**
 * Where the camera is: screen = drawing * scale + offset.
 * Drawings have y pointing up and screens have y pointing down, so y flips.
 */
export interface View {
	scale: number;
	offsetX: number;
	offsetY: number;
}

export interface Bounds {
	minX: number; minY: number;
	maxX: number; maxY: number;
}

export function toScreen(view: View, p: Point): Point {
	return { x: p.x * view.scale + view.offsetX, y: -p.y * view.scale + view.offsetY };
}

export function toDrawing(view: View, p: Point): Point {
	return { x: (p.x - view.offsetX) / view.scale, y: -(p.y - view.offsetY) / view.scale };
}

export function pan(view: View, dx: number, dy: number): View {
	return { ...view, offsetX: view.offsetX + dx, offsetY: view.offsetY + dy };
}

/** Zooms while keeping the drawing point under `at` (in screen pixels) in place. */
export function zoomAt(view: View, at: Point, factor: number): View {
	const scale = Math.min(100, Math.max(0.001, view.scale * factor));
	const applied = scale / view.scale;
	return {
		scale,
		offsetX: at.x - (at.x - view.offsetX) * applied,
		offsetY: at.y - (at.y - view.offsetY) * applied,
	};
}

/**
 * Free space around the plan, in pixels, for the sizes that stand beside the outer walls.
 * There is more at the top and the bottom, because the buttons and the legend are there.
 */
const MARGIN = { side: 44, top: 84, bottom: 64 };

export function fit(bounds: Bounds, width: number, height: number): View {
	const free = (size: number, margins: number) => Math.max(size - margins, size * 0.7);
	const scale = Math.min(
		free(width, 2 * MARGIN.side) / Math.max(1, bounds.maxX - bounds.minX),
		free(height, MARGIN.top + MARGIN.bottom) / Math.max(1, bounds.maxY - bounds.minY),
	);
	const middle = (MARGIN.top + height - MARGIN.bottom) / 2;
	return {
		scale,
		offsetX: width / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
		offsetY: middle + ((bounds.minY + bounds.maxY) / 2) * scale,
	};
}

export interface Size {
	width: number;
	height: number;
}

/** The space for the plan got bigger or smaller. What was in its middle stays in the middle, at the same scale. */
export function keepMiddle(view: View, before: Size, after: Size): View {
	return pan(view, (after.width - before.width) / 2, (after.height - before.height) / 2);
}

/** Moves the view just far enough to see this point, if it is out of sight or under the buttons. */
export function reveal(view: View, point: Point, { width, height }: Size): View {
	const { x, y } = toScreen(view, point);
	// In a very small space, the middle is the best there is.
	const inside = (at: number, from: number, to: number) => (from > to ? (from + to) / 2 : Math.min(to, Math.max(from, at)));
	return pan(view, inside(x, MARGIN.side, width - MARGIN.side) - x, inside(y, MARGIN.top, height - MARGIN.bottom) - y);
}

/**
 * The area that holds the drawing. Real files sometimes have a stray line far
 * away, which would shrink the plan to a dot. So if the outermost 0.5% of
 * points makes the area more than 3 times bigger, those points are ignored.
 */
export function mainBounds(points: Point[]): Bounds {
	const [minX, maxX] = mainRange(points.map((p) => p.x));
	const [minY, maxY] = mainRange(points.map((p) => p.y));
	return { minX, minY, maxX, maxY };
}

function mainRange(values: number[]): [number, number] {
	if (values.length === 0) return [0, 1];
	values.sort((a, b) => a - b);
	const last = values.length - 1;
	const cut = Math.floor(values.length * 0.005);
	const all: [number, number] = [values[0], values[last]];
	const trimmed: [number, number] = [values[cut], values[last - cut]];
	return all[1] - all[0] > 3 * (trimmed[1] - trimmed[0]) ? trimmed : all;
}
