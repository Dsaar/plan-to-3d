import { areaD, FillRule, intersectD, unionD, type PathD } from 'clipper2-ts';
import type { Point } from '../dwg/transform';
import { contains } from './fills';
import { crossingAt, isParallel, lengthOf, local, pointOn, type Wall } from './walls';

/** A closed shape, possibly with holes in it. In cm. */
export interface Shape {
	outline: Point[];
	holes: Point[][];
}

/** Coordinates are rounded to this many decimals of a cm, so shapes that touch really touch. */
const DECIMALS = 2;

/**
 * Merges all walls into one shape. Every hole that is left is a space with
 * walls all around it: a room, or a shaft. Its edge is the inner face of the walls.
 */
export function enclosedSpaces(walls: Wall[]): Shape[] {
	const merged = unionD(walls.map((wall) => toPath(solidOf(wall, walls))), FillRule.NonZero, DECIMALS);
	// Clipper gives outlines a positive area and holes a negative one.
	const solids = merged.filter((path) => areaD(path) > 0);
	return merged.filter((path) => areaD(path) < 0).map((outline) => ({
		outline: toPoints(outline),
		// Something solid inside the space, such as a column.
		holes: solids.filter((solid) => contains(outline, solid[0]) && Math.abs(areaD(solid)) < Math.abs(areaD(outline))).map(toPoints),
	}));
}

/**
 * The wall as a rectangle that also fills the corners. A wall is measured to the
 * middle of the wall it meets, so here it goes on to that wall's far side.
 */
export function solidOf(wall: Wall, all: Wall[]): Point[] {
	const length = lengthOf(wall);
	const half = wall.thickness / 2;
	let [start, end] = [0, length];
	for (const other of all) {
		if (other === wall) continue;
		if (isParallel(wall, other)) {
			// The same line going on in another thickness: overlap a little, so no crack is left.
			const [a, b] = [local(wall, other.from), local(wall, other.to)];
			if (Math.abs(a.across) > half + other.thickness / 2) continue;
			if (Math.min(Math.abs(a.along), Math.abs(b.along)) < JOINT) start = Math.min(start, -JOINT);
			if (Math.min(Math.abs(a.along - length), Math.abs(b.along - length)) < JOINT) end = Math.max(end, length + JOINT);
			continue;
		}
		const crossing = crossingAt(wall, other);
		if (!crossing || crossing.missedBy > half + JOINT) continue;
		if (Math.abs(crossing.along) < crossing.half + JOINT) start = Math.min(start, crossing.along - crossing.half);
		if (Math.abs(crossing.along - length) < crossing.half + JOINT) end = Math.max(end, crossing.along + crossing.half);
	}
	return [pointOn(wall, start, half), pointOn(wall, end, half), pointOn(wall, end, -half), pointOn(wall, start, -half)];
}

/** Walls whose ends are this close to each other are joined. */
export const JOINT = 5;

export function areaOfShape({ outline, holes }: Shape): number {
	return Math.abs(areaD(toPath(outline))) - holes.reduce((sum, hole) => sum + Math.abs(areaD(toPath(hole))), 0);
}

/** The area that two shapes share. */
export function overlapOf(a: Shape, b: Shape): number {
	const paths = ({ outline, holes }: Shape) => [outline, ...holes].map(toPath);
	// EvenOdd leaves the holes empty. In the result they count as negative area.
	return intersectD(paths(a), paths(b), FillRule.EvenOdd, DECIMALS).reduce((sum, path) => sum + areaD(path), 0);
}

export function isInside(shape: Shape, p: Point): boolean {
	return contains(shape.outline, p) && !shape.holes.some((hole) => contains(hole, p));
}

/** A good place for the name of a room: the point furthest from its edges. */
export function centreOf(shape: Shape): Point {
	const xs = shape.outline.map((p) => p.x);
	const ys = shape.outline.map((p) => p.y);
	const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	let best = { p: shape.outline[0], distance: -1 };
	const STEPS = 24;
	for (let i = 1; i < STEPS; i++) {
		for (let j = 1; j < STEPS; j++) {
			const p = { x: minX + ((maxX - minX) * i) / STEPS, y: minY + ((maxY - minY) * j) / STEPS };
			if (!isInside(shape, p)) continue;
			const distance = Math.min(...[shape.outline, ...shape.holes].map((loop) => distanceToEdge(loop, p)));
			if (distance > best.distance) best = { p, distance };
		}
	}
	return best.p;
}

/** How wide the shape is at a point inside it, measured horizontally. */
export function spanAt(shape: Shape, p: Point): { left: number; right: number } {
		let [left, right] = [-Infinity, Infinity];
	for (const loop of [shape.outline, ...shape.holes]) {
		loop.forEach((a, i) => {
			const b = loop[(i + 1) % loop.length];
			if (a.y > p.y === b.y > p.y) return;
			const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
			if (x < p.x) left = Math.max(left, x);
			else right = Math.min(right, x);
		});
	}
	return { left, right };
}

function distanceToEdge(loop: Point[], p: Point): number {
	return Math.min(...loop.map((a, i) => {
		const b = loop[(i + 1) % loop.length];
		const [dx, dy] = [b.x - a.x, b.y - a.y];
		const part = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
		return Math.hypot(p.x - a.x - part * dx, p.y - a.y - part * dy);
	}));
}

function toPath(points: Point[]): PathD {
	const twice = points.reduce((sum, p, i) => {
		const q = points[(i + 1) % points.length];
		return sum + p.x * q.y - q.x * p.y;
	}, 0);
	// Clipper needs every shape to run the same way round.
	const path = points.map(({ x, y }) => ({ x, y }));
	return (twice < 0 ? path.reverse() : path) as PathD;
}

function toPoints(path: PathD): Point[] {
	// Drop points in the middle of a straight edge.
	return path
		.filter((p, i) => {
			const [a, b] = [path[(i + path.length - 1) % path.length], path[(i + 1) % path.length]];
			return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) > 0.1;
		})
		.map(({ x, y }) => ({ x, y }));
}