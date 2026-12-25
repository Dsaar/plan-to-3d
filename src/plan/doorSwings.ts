import type { Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';

export interface DoorSwing {
	hinge: Point;
	radius: number;
	/** Where the door ends when open and when closed, in no fixed order. */
	ends: [Point, Point];
}

/**
 * Architects draw a hinged door as a quarter circle plus the open door panel,
 * a line from the hinge to one end of the arc. The radius is the width of the
 * door, so this tells us the scale of the drawing before we understand
 * anything else. The panel matters: round corners of sinks and sofas are
 * quarter circles too, but nothing runs from their centre to the arc.
 */
export function findDoorSwings(strokes: Stroke[]): DoorSwing[] {
	const lines: [Point, Point][] = [];
	for (const { type, points } of strokes) {
		if (type === 'LINE') lines.push([points[0], points[1]]);
		else if (type === 'LWPOLYLINE') for (let i = 1; i < points.length; i++) lines.push([points[i - 1], points[i]]);
	}
	return joinArcs(strokes.flatMap((stroke) => arcOf(stroke) ?? []))
		.filter(({ sweep }) => sweep > 75 && sweep < 105)
		.filter((arc) => hasPanel(arc, lines))
		.map(({ hinge, radius, ends }) => ({ hinge, radius, ends }));
}

interface Arc extends DoorSwing {
	/** In degrees. A door swings through about 90. */
	sweep: number;
}

function arcOf({ type, points }: Stroke): Arc | null {
	if (type !== 'ARC' || points.length < 3) return null;
	const from = points[0];
	const to = points[points.length - 1];
	const chord = distance(from, to);
	const half = (points.length - 1) / 2;
	const middle = between(points[Math.floor(half)], points[Math.ceil(half)]);
	const chordMiddle = between(from, to);
	// How far the middle of the arc bulges out from the line between its ends.
	const bulge = distance(middle, chordMiddle);
	if (bulge === 0) return null;
	const radius = (chord * chord / 4 + bulge * bulge) / (2 * bulge);
	const hinge = {
		x: middle.x + ((chordMiddle.x - middle.x) / bulge) * radius,
		y: middle.y + ((chordMiddle.y - middle.y) / bulge) * radius,
	};
	return { hinge, radius, ends: [from, to], sweep: 4 * Math.atan2(2 * bulge, chord) * (180 / Math.PI) };
}

/** An arc is sometimes cut into pieces where other lines cross it. Pieces of one circle that touch are one arc. */
function joinArcs(arcs: Arc[]): Arc[] {
	const joined: Arc[] = [];
	for (const arc of arcs) {
		const near = arc.radius * 0.03;
		const touches = (other: Arc) =>
			Math.abs(other.radius - arc.radius) < near && distance(other.hinge, arc.hinge) < near &&
			other.sweep + arc.sweep < 105 &&
			other.ends.some((a) => arc.ends.some((b) => distance(a, b) < near));
		const i = joined.findIndex(touches);
		if (i < 0) {
			joined.push(arc);
			continue;
		}
		const other = joined[i];
		// The two ends that do not touch are the ends of the whole arc.
		const pairs = other.ends.flatMap((a) => arc.ends.map((b): [Point, Point] => [a, b]));
		const ends = pairs.reduce((a, b) => (distance(...b) > distance(...a) ? b : a));
		joined[i] = { ...(other.sweep > arc.sweep ? other : arc), ends, sweep: other.sweep + arc.sweep };
	}
	return joined;
}

function hasPanel({ hinge, radius, ends }: DoorSwing, lines: [Point, Point][]): boolean {
	const near = radius * 0.12;
	const isNear = (p: Point, q: Point) => Math.abs(p.x - q.x) < near && Math.abs(p.y - q.y) < near;
	return lines.some(([a, b]) =>
		(isNear(a, hinge) && ends.some((end) => isNear(b, end))) ||
		(isNear(b, hinge) && ends.some((end) => isNear(a, end))));
}

function distance(a: Point, b: Point): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

function between(a: Point, b: Point): Point {
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}