import type { Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';

export interface DoorSwing {
	hinge: Point;
	radius: number;
	/** Where the door panel ends when open and when closed, in no fixed order. */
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
	return strokes.flatMap((stroke) => quarterCircle(stroke) ?? []).filter((swing) => hasPanel(swing, lines));
}

function quarterCircle({ type, points }: Stroke): DoorSwing | null {
	if (type !== 'ARC' || points.length < 3) return null;
	const from = points[0];
	const to = points[points.length - 1];
	const chord = distance(from, to);
	const half = (points.length - 1) / 2;
	const middle = between(points[Math.floor(half)], points[Math.ceil(half)]);
	const chordMiddle = between(from, to);
	// How far the middle of the arc bulges out from the line between its ends.
	const bulge = distance(middle, chordMiddle);
	const sweep = 4 * Math.atan2(2 * bulge, chord) * (180 / Math.PI);
	if (sweep < 75 || sweep > 105) return null;
	const radius = (chord * chord / 4 + bulge * bulge) / (2 * bulge);
	const hinge = {
		x: middle.x + ((chordMiddle.x - middle.x) / bulge) * radius,
		y: middle.y + ((chordMiddle.y - middle.y) / bulge) * radius,
	};
	return { hinge, radius, ends: [from, to] };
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