import type { Point } from './transform';

const FULL_TURN = Math.PI * 2;
/** Curves become short straight pieces of at most this angle. */
const MAX_STEP = Math.PI / 24;

/** Points along an ellipse, or a circle when both axes are the same length. */
export function arcPoints(
	center: Point, major: Point, ratio: number, start: number, sweep: number,
): Point[] {
	const pieces = Math.max(1, Math.ceil(Math.abs(sweep) / MAX_STEP));
	const points: Point[] = [];
	for (let i = 0; i <= pieces; i++) {
		const angle = start + (sweep * i) / pieces;
		const u = Math.cos(angle);
		const v = Math.sin(angle) * ratio;
		// (-major.y, major.x) is the major axis turned by 90 degrees.
		points.push({
			x: center.x + major.x * u - major.y * v,
			y: center.y + major.y * u + major.x * v,
		});
	}
	return points;
}

/** DWG arcs run counter-clockwise, so an end before the start wraps around. */
export function counterClockwiseSweep(start: number, end: number): number {
	const sweep = (((end - start) % FULL_TURN) + FULL_TURN) % FULL_TURN;
	return sweep < 1e-9 ? FULL_TURN : sweep;
}

/**
 * A polyline can bend between two vertices. DWG stores the bend as a "bulge":
 * the tangent of a quarter of the arc's angle. Zero means a straight line.
 */
export function bulgePoints(from: Point, to: Point, bulge: number): Point[] {
	if (Math.abs(bulge) < 1e-9) return [from, to];
	const sweep = 4 * Math.atan(bulge);
	const offset = (1 - bulge * bulge) / (4 * bulge);
	const center = {
		x: (from.x + to.x) / 2 - (to.y - from.y) * offset,
		y: (from.y + to.y) / 2 + (to.x - from.x) * offset,
	};
	const radius = Math.hypot(from.x - center.x, from.y - center.y);
	const start = Math.atan2(from.y - center.y, from.x - center.x);
	return arcPoints(center, { x: radius, y: 0 }, 1, start, sweep);
}