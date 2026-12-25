import type { Point } from '../dwg/transform';

/** A straight line in the drawing, and the layer it is on. Coordinates are in cm. */
export interface Segment {
	from: Point;
	to: Point;
	layer: string;
}

/**
 * A line seen from a direction: `along` runs with the line and `across` is its
 * distance from the origin, measured sideways. Two parallel lines then differ
 * in one number, `across`, and that difference is the thickness between them.
 */
export interface Face {
	across: number;
	start: number;
	end: number;
	layer: string;
}

export interface Direction {
	/** Radians, from 0 up to but not including pi. */
	angle: number;
	faces: Face[];
}

const ANGLE_TOLERANCE = (0.5 * Math.PI) / 180;
/** Lines closer than this are the same line drawn twice. */
export const SAME_LINE = 0.3;

/** Groups lines by direction. Pieces of one line on one layer become one face. */
export function groupByDirection(segments: Segment[], minLength: number): Direction[] {
	const groups: { angle: number; length: number; segments: Segment[] }[] = [];
	const angled = segments
		.map((segment) => ({ segment, length: lengthOf(segment), angle: angleOf(segment) }))
		.filter(({ length }) => length >= minLength)
		.sort((a, b) => b.length - a.length);
	// Longest first: a long line gives the most precise angle, and leads its group.
	for (const { segment, length, angle } of angled) {
		let group = groups.find((g) => angleBetween(g.angle, angle) < ANGLE_TOLERANCE);
		if (!group) groups.push((group = { angle, length: 0, segments: [] }));
		group.segments.push(segment);
		group.length += length;
	}
	return groups.map(({ angle, segments: members }) => ({ angle, faces: mergeFaces(members, angle) }));
}

export function toFrame(p: Point, angle: number): { along: number; across: number } {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return { along: p.x * cos + p.y * sin, across: -p.x * sin + p.y * cos };
}

export function fromFrame(along: number, across: number, angle: number): Point {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	return { x: along * cos - across * sin, y: along * sin + across * cos };
}

function mergeFaces(segments: Segment[], angle: number): Face[] {
	const byLayer = new Map<string, Face[]>();
	for (const { from, to, layer } of segments) {
		const a = toFrame(from, angle);
		const b = toFrame(to, angle);
		const face = {
			across: (a.across + b.across) / 2,
			start: Math.min(a.along, b.along),
			end: Math.max(a.along, b.along),
			layer,
		};
		const faces = byLayer.get(layer);
		if (faces) faces.push(face);
		else byLayer.set(layer, [face]);
	}
	return [...byLayer.values()].flatMap(joinPieces).sort((a, b) => a.across - b.across);
}

function joinPieces(faces: Face[]): Face[] {
	faces.sort((a, b) => a.across - b.across);
	const joined: Face[] = [];
	for (let i = 0; i < faces.length;) {
		// Take every piece at this distance, then join the ones that touch.
		const first = faces[i].across;
		const level: Face[] = [];
		while (i < faces.length && faces[i].across - first < SAME_LINE) level.push(faces[i++]);
		level.sort((a, b) => a.start - b.start);
		let last: Face | null = null;
		for (const face of level) {
			if (last && face.start <= last.end + SAME_LINE) last.end = Math.max(last.end, face.end);
			else joined.push((last = { ...face }));
		}
	}
	return joined;
}

function lengthOf({ from, to }: Segment): number {
	return Math.hypot(to.x - from.x, to.y - from.y);
}

function angleOf({ from, to }: Segment): number {
	const angle = ((Math.atan2(to.y - from.y, to.x - from.x) % Math.PI) + Math.PI) % Math.PI;
	// Rounding can turn a horizontal line into 179.9999 degrees. Call that 0.
	return Math.PI - angle < 1e-6 ? 0 : angle;
}

/** Directions repeat every half turn, so 179 degrees is close to 1 degree. */
function angleBetween(a: number, b: number): number {
	const difference = Math.abs(a - b);
	return Math.min(difference, Math.PI - difference);
}