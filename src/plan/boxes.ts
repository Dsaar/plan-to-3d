import { fromFrame, toFrame } from './faces';
import type { Strip } from './strips';

/** A piece of wall, measured along and across its own direction. In cm. */
export interface Box {
	/** Index into the list of directions. */
	direction: number;
	low: number;
	high: number;
	start: number;
	end: number;
	sure: boolean;
}

/** A bare strip beside a hatched wall is its lining, up to this thickness. Wider is a shaft or a cupboard. */
export const MAX_LINING = 16;
/** Things this close to each other are touching. */
export const TOUCH = 4;
/** Two outlines of the same wall can differ this much along its length (a column, a finish). */
const SAME_WALL = 3.5;
/** A slot inside a hatched wall runs at least this far. */
const MIN_SLOT = 40;
const MIN_WALL = 15;
/** The longest piece of a wall that can be hidden behind a crossing wall. */
const MAX_CROSSING = 60;

/** Turns strips into whole walls: joined, trimmed and measured to where they meet. */
export function toBoxes(strips: Strip[], angles: number[]): Box[] {
	const boxes = joinAlong(trimCorners(joinAlong(stack(strips), angles)), angles);
	const solid = boxes.filter((box) => boxLength(box) >= MIN_WALL);
	const reaching = boxes.map((box) => reachNeighbours(box, solid, angles));
	const isScrap = (box: Box) => boxLength(box) < MIN_WALL || boxLength(box) < (box.high - box.low) / 2;
	const walls = dropCovered(reaching.filter((box) => !isScrap(box)), angles);
	return walls.map((box) => ({ ...box, sure: boxLength(box) > 100 || touchesAnother(box, walls, angles) }));
}

/** Strips lying side by side are the layers of one wall, such as concrete with a lining. */
function stack(strips: Strip[]): Box[] {
	const boxes: Box[] = [];
	for (const direction of new Set(strips.map((strip) => strip.direction))) {
		const own = strips.filter((strip) => strip.direction === direction);
		const cuts = [...new Set(own.flatMap((strip) => [strip.start, strip.end]))].sort((a, b) => a - b);
		let open: Box[] = [];
		for (let i = 1; i < cuts.length; i++) {
			const [start, end] = [cuts[i - 1], cuts[i]];
			const middle = (start + end) / 2;
			const active = own.filter((s) => s.start < middle && s.end > middle).sort((a, b) => a.low - b.low);
			const now: Box[] = [];
			let lastSolid = false;
			for (const strip of active) {
				const { low, high } = strip;
				const solid = strip.filled && strip.end - strip.start > MIN_SLOT;
				const last = now[now.length - 1];
				// Two hatched strips with a narrow gap are one wall with a slot or insulation inside.
				const allowed = solid && lastSolid ? MAX_LINING : TOUCH;
				if (last && low - last.high < allowed) last.high = Math.max(last.high, high);
				else now.push({ direction, low, high, start, end, sure: true });
				lastSolid = solid;
			}
			open = now.map((box) => {
				const before = open.find((b) => b.end === start && b.low === box.low && b.high === box.high);
				if (!before) {
					boxes.push(box);
					return box;
				}
				before.end = end;
				return before;
			});
		}
	}
	return boxes;
}

/**
 * Where two walls meet, the corner itself can look like a short, thick piece of
 * either one. Give it the thickness of the wall it continues.
 */
function trimCorners(boxes: Box[]): Box[] {
	return boxes.map((box) => {
		const thickness = box.high - box.low;
		if (boxLength(box) > thickness) return box;
		const next = boxes.find((other) =>
			other.direction === box.direction && boxLength(other) > thickness &&
			(Math.abs(other.start - box.end) < 0.5 || Math.abs(other.end - box.start) < 0.5) &&
			other.low > box.low - 1 && other.high < box.high + 1 && other.high - other.low < thickness - SAME_WALL);
		return next ? { ...box, low: next.low, high: next.high } : box;
	});
}

/** Joins pieces of one wall that were split by a small bump or by a crossing wall. */
function joinAlong(boxes: Box[], angles: number[]): Box[] {
	const pieces = boxes.map((box) => ({ ...box, main: box.end - box.start }));
	pieces.sort((a, b) => a.start - b.start);
	for (let changed = true; changed;) {
		changed = false;
		for (const a of pieces) {
			const b = pieces.find((other) =>
				other !== a && other.direction === a.direction && other.start >= a.start &&
				Math.abs(other.low - a.low) < SAME_WALL && Math.abs(other.high - a.high) < SAME_WALL &&
				other.start - a.end < MAX_CROSSING && (other.start - a.end < 0.5 || isHidden(a, other, pieces, angles)));
			if (!b) continue;
			// The longer piece decides the outline.
			if (b.main > a.main) [a.low, a.high, a.main] = [b.low, b.high, b.main];
			a.end = Math.max(a.end, b.end);
			pieces.splice(pieces.indexOf(b), 1);
			changed = true;
			break;
		}
	}
	return pieces;
}

/** Is the gap between two pieces filled by another wall? */
function isHidden(a: Box, b: Box, all: Box[], angles: number[]): boolean {
	const p = fromFrame((a.end + b.start) / 2, (a.low + a.high) / 2, angles[a.direction]);
	const gap = b.start - a.end;
	return all.some((other) => {
		if (other === a || other === b) return false;
		const { along, across } = toFrame(p, angles[other.direction]);
		const reach = (a.high - a.low) / 2 + TOUCH;
		if (across < other.low || across > other.high || along < other.start - reach || along > other.end + reach) return false;
		return other.direction === a.direction || gap <= other.high - other.low + TOUCH;
	});
}

/** Removes leftovers at corners and crossings, which lie inside the other walls there. */
function dropCovered(boxes: Box[], angles: number[]): Box[] {
	// Start with the stubbiest. In a corner, that keeps the box that runs the right way.
	const shape = (box: Box) => boxLength(box) / (box.high - box.low);
	const kept = [...boxes].sort((a, b) => shape(a) - shape(b));
	for (const box of [...kept]) {
		const others = kept.filter((other) => other !== box &&
			(boxLength(box) <= MAX_CROSSING || other.direction === box.direction));
		let covered = 0;
		for (let i = 0; i < 25; i++) {
			const along = box.start + (boxLength(box) * ((i % 5) + 0.5)) / 5;
			const across = box.low + ((box.high - box.low) * (Math.floor(i / 5) + 0.5)) / 5;
			const p = fromFrame(along, across, angles[box.direction]);
			if (others.some((other) => holds(other, toFrame(p, angles[other.direction])))) covered++;
		}
		if (covered >= 20) kept.splice(kept.indexOf(box), 1);
	}
	return kept;
}

/** Is this point inside the box? Coordinates are in the box's own direction. */
export function holds(box: Box, { along, across }: { along: number; across: number }): boolean {
	// Corners belong to both walls, so look a wall's thickness past the ends.
	const past = Math.min(box.high - box.low, boxLength(box));
	return across > box.low && across < box.high && along > box.start - past && along < box.end + past;
}

function boxLength(box: Box): number {
	return box.end - box.start;
}

/** Extends a wall to the centre line of the walls it runs into, because that is where its length is measured to. */
function reachNeighbours(box: Box, all: Box[], angles: number[]): Box {
	const angle = angles[box.direction];
	const middle = (box.low + box.high) / 2;
	const half = (box.high - box.low) / 2;
	const result = { ...box };
	for (const other of all) {
		const turn = angles[other.direction] - angle;
		if (Math.abs(Math.sin(turn)) < 0.3) continue;
		const otherMiddle = (other.low + other.high) / 2;
		// Where our centre line crosses the other one, measured along ours.
		const crossing = (middle * Math.cos(turn) - otherMiddle) / Math.sin(turn);
		const { along } = toFrame(fromFrame(crossing, middle, angle), angles[other.direction]);
		if (along < other.start - half - TOUCH || along > other.end + half + TOUCH) continue;
		const reach = (other.high - other.low) / 2 / Math.abs(Math.sin(turn)) + TOUCH;
		// Growing to the middle of the other wall is always right. Shrinking to it
		// is only right in a corner, not where a thin partition meets a thick wall.
		const isCorner = other.high - other.low > (box.high - box.low) * 0.6;
		if (Math.abs(crossing - box.start) <= reach && (crossing < box.start || isCorner)) result.start = crossing;
		if (Math.abs(crossing - box.end) <= reach && (crossing > box.end || isCorner)) result.end = crossing;
	}
	return result;
}

function touchesAnother(box: Box, all: Box[], angles: number[]): boolean {
	const reachesInto = (a: Box, b: Box) =>
		[a.start - TOUCH, a.end + TOUCH].some((along) =>
			holds(b, toFrame(fromFrame(along, (a.low + a.high) / 2, angles[a.direction]), angles[b.direction])));
	return all.some((other) => other !== box && (reachesInto(box, other) || reachesInto(other, box)));
}