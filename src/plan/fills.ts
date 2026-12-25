import type { Point } from '../dwg/transform';

const MAX_PIPE = 25;

/** A hatched or coloured area, in cm. */
export interface FillArea {
	loops: Point[][];
	minX: number; minY: number;
	maxX: number; maxY: number;
}

export function fillArea(loops: Point[][]): FillArea {
	const xs = loops.flatMap((loop) => loop.map((p) => p.x));
	const ys = loops.flatMap((loop) => loop.map((p) => p.y));
	const range = (values: number[]) =>
		values.reduce(([min, max], v) => [Math.min(min, v), Math.max(max, v)], [Infinity, -Infinity]);
	const [minX, maxX] = range(xs);
	const [minY, maxY] = range(ys);
	return { loops, minX, minY, maxX, maxY };
}

/**
 * Hatching marks concrete, but also floor tiles. A wall is a long thin shape,
 * so its area divided by half its outline is roughly its thickness. For a
 * tiled floor the same sum gives a metre or more.
 */
export function isWallFill({ loops, minX, minY, maxX, maxY }: FillArea): boolean {
	if (Math.max(maxX - minX, maxY - minY) < 15) return false;
	const outline = loops.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a));
	const holes = loops.filter((loop) => loop !== outline && contains(outline, loop[0]));
	const area = areaOf(outline) - holes.reduce((sum, hole) => sum + areaOf(hole), 0);
	const thickness = (2 * area) / perimeterOf(outline);
	return thickness > 2 && thickness < 45;
}

/** Pipes leave small round holes in the hatching. The wall goes on around them. */
export function withoutPipes(fill: FillArea): FillArea {
	const loops = fill.loops.filter((loop) => {
		const { minX, minY, maxX, maxY } = fillArea([loop]);
		const small = Math.max(maxX - minX, maxY - minY) < MAX_PIPE;
		return !small || !fill.loops.some((other) => other !== loop && contains(other, loop[0]));
	});
	return { ...fill, loops };
}

export function insideFill(p: Point, fills: FillArea[]): boolean {
	return fills.some((fill) => {
		if (p.x < fill.minX || p.x > fill.maxX || p.y < fill.minY || p.y > fill.maxY) return false;
		// Inside an odd number of loops: in the shape, but not in one of its holes.
		return fill.loops.filter((loop) => contains(loop, p)).length % 2 === 1;
	});
}

/** Counts how often a ray to the right crosses the outline. Odd = inside. */
export function contains(loop: Point[], p: Point): boolean {
	let inside = false;
	for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
		const [a, b] = [loop[i], loop[j]];
		if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
	}
	return inside;
}

export function areaOf(loop: Point[]): number {
	let twice = 0;
	for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
		twice += loop[j].x * loop[i].y - loop[i].x * loop[j].y;
	}
	return Math.abs(twice) / 2;
}

function perimeterOf(loop: Point[]): number {
	let length = 0;
	for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
		length += Math.hypot(loop[i].x - loop[j].x, loop[i].y - loop[j].y);
	}
	return length;
}