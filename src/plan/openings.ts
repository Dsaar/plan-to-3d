import type { Point } from '../dwg/transform';
import type { DoorSwing } from './doorSwings';
import type { Segment } from './faces';
import { insideFill, type FillArea } from './fills';
import { crossingAt, isParallel, lengthOf, local, pointOn, type Wall } from './walls';

/** A gap in a wall. All sizes are in cm. */
export interface Opening {
	/** From the start of the wall's centre line to the middle of the opening. */
	at: number;
	width: number;
	/** A passage is a gap with no door or window drawn in it. */
	kind: 'door' | 'window' | 'passage';
	/** Lines run through it along the wall, as glass and sills do. */
	hasGlass: boolean;
	sure: boolean;
}

/** What the drawing shows around the walls. */
export interface Clues {
	/** Every straight line, including the ones inside symbols. */
	lines: Segment[];
	swings: DoorSwing[];
	fills: FillArea[];
}

const MIN_OPENING = 35;
const MAX_OPENING = 450;
/** A gap with nothing drawn in it is only an opening up to this width. */
const MAX_PASSAGE = 150;
const DOOR = { min: 50, max: 130 };
/** How far a door's hinge can be from the edge of the wall: the thickness of a frame. */
const FRAME = 15;
const MAX_STUB = 30;
/** The share of a gap that window lines have to cover. */
const COVERED = 0.7;

/** Finds the openings, and makes each wall run on through its own. */
export function findOpenings(pieces: Wall[], clues: Clues): Wall[] {
	const swings = clues.swings.filter(({ radius }) => radius >= DOOR.min && radius <= DOOR.max);
	const joined = bridgeGaps(pieces, { ...clues, swings });
	for (const swing of swings) addDoor(swing, joined, clues.lines);
	for (const wall of joined) addWindows(wall, clues);
	for (const wall of joined) wall.openings = mergeDoubleDoors(wall.openings);
	return joined;
}

/** Joins two pieces of wall when the gap between them holds a door or a window. */
function bridgeGaps(pieces: Wall[], clues: Clues): Wall[] {
	let walls = pieces.map((wall) => ({ ...wall, openings: [...wall.openings] }));
	for (let i = 0; i < walls.length;) {
		const bridged = bridge(walls[i], walls, clues);
		if (!bridged) {
			i++;
			continue;
		}
		// Start over, because the longer wall may reach another gap.
		walls = [bridged.wall, ...walls.filter((_, j) => j !== i && walls[j] !== bridged.swallowed)];
		i = 0;
	}
	return walls;
}

function bridge(wall: Wall, walls: Wall[], clues: Clues): { wall: Wall; swallowed: Wall | null } | null {
	for (const forward of [true, false]) {
		const ahead = forward ? wall : reversed(wall);
		const next = nextWall(ahead, walls.filter((other) => other !== wall));
		if (!next || next.gap > MAX_OPENING) continue;
		const length = lengthOf(ahead);
		const openings = [...ahead.openings];
		// A gap too small for an opening is only a crack in the drawing.
		const isCrack = next.continues && next.gap < MIN_OPENING;
		if (!isCrack) {
			const kind = next.gap < MIN_OPENING ? null : whatIsIn(ahead, length, length + next.gap, clues, next.continues);
			if (!kind) continue;
			const [start, end] = kind.hasGlass
				? trimToWallEnds(ahead, length, length + next.gap, clues)
				: [length, length + next.gap];
			openings.push({ at: (start + end) / 2, width: end - start, ...kind });
		}
		if (!next.continues) {
			// The opening runs up to a crossing wall, or to a wall of another thickness.
			return { wall: { ...ahead, to: pointOn(ahead, next.reach), openings }, swallowed: null };
		}
		// The longer piece decides where the centre line is and how thick the wall is.
		const other = sameWay(ahead, next.wall);
		const main = lengthOf(other) > length ? other : ahead;
		const [first, last] = [local(main, ahead.from).along, local(main, other.to).along];
		const shift = local(ahead, other.from).along;
		return {
			wall: {
				...main,
				from: pointOn(main, first),
				to: pointOn(main, last),
				sure: ahead.sure && other.sure,
				openings: [...openings, ...other.openings.map((o) => ({ ...o, at: o.at + shift }))],
			},
			swallowed: next.wall,
		};
	}
	return null;
}

interface Next {
	wall: Wall;
	/** The empty space before it. */
	gap: number;
	/** How far along our own line the bridge should run. */
	reach: number;
	/** It is the same wall going on, not a crossing one. */
	continues: boolean;
}

/** Looks along the wall, past its end, for the first wall in the way. Null = the end is not free. */
function nextWall(wall: Wall, others: Wall[]): Next | null {
	const length = lengthOf(wall);
	let nearest: Next | null = null;
	for (const other of others) {
		let found: Next;
		if (isParallel(wall, other)) {
			const [a, b] = [local(wall, other.from), local(wall, other.to)];
			const overlap = (wall.thickness + other.thickness) / 2 - Math.abs(a.across);
			if (overlap < Math.min(wall.thickness, other.thickness) * 0.5) continue;
			const near = Math.min(a.along, b.along);
			if (Math.max(a.along, b.along) <= length) continue;
			const continues = Math.abs(wall.thickness - other.thickness) < 6 && Math.abs(a.across) < 4;
			found = { wall: other, gap: near - length, reach: near + 1, continues };
		} else {
			const crossing = crossingAt(wall, other);
			if (!crossing || crossing.missedBy > wall.thickness / 2) continue;
			const half = crossing.half;
			if (crossing.along + half < length - 1) continue;
			found = { wall: other, gap: crossing.along - half - length, reach: crossing.along, continues: false };
		}
		if (found.gap < 4 && !found.continues) return null;
		if (!nearest || found.gap < nearest.gap) nearest = found;
	}
	return nearest;
}

/** Decides what fills the gap between two points along a wall. Null = nothing that makes it an opening. */
function whatIsIn(
	wall: Wall, start: number, end: number, { lines, swings }: Clues, continues: boolean,
): Pick<Opening, 'kind' | 'hasGlass' | 'sure'> | null {
	const width = end - start;
	const doors = swings.flatMap((swing) => closedDoor(swing, wall) ?? [])
		.filter((door) => door.from > start - FRAME && door.to < end + FRAME);
	const doorWidth = doors.reduce((sum, door) => sum + door.to - door.from, 0);

	const half = wall.thickness / 2;
	const inside = parallelLines(wall, lines, half + 4)
		.filter((line) => line.from > start - 6 && line.to < end + 6);
	const covers = (test: (across: number) => boolean) =>
		coverage(inside.filter((line) => test(line.across)), start, end) > COVERED * width;
	const hasGlass = covers((across) => Math.abs(across) < half * 0.8);
	if (doorWidth > width * 0.6) return { kind: 'door', hasGlass, sure: true };
	if (hasGlass) return { kind: 'window', hasGlass, sure: true };
	// An architect draws all doors in one way, so only look for this one when there are no arcs.
	if (swings.length === 0 && hasDoorPanel(wall, start, end, lines)) return { kind: 'door', hasGlass, sure: true };
	const edges = covers((across) => across > half * 0.8) && covers((across) => across < -half * 0.8);
	if (edges || (continues && width <= MAX_PASSAGE)) return { kind: 'passage', hasGlass, sure: false };
	return null;
}

/** Some architects leave out the arc, and draw only the open door: a slanted line from one side of the gap. */
function hasDoorPanel(wall: Wall, start: number, end: number, lines: Segment[]): boolean {
	const width = end - start;
	const reach = wall.thickness / 2 + 5;
	const isPanel = (hinge: Point, tip: Point) => {
		const a = local(wall, hinge);
		const b = local(wall, tip);
		const length = Math.hypot(b.along - a.along, b.across - a.across);
		// Shorter than the gap is fine, because a double door has two panels.
		return length > width * 0.4 && length < width * 1.1 && Math.abs(a.across) < reach && Math.min(Math.abs(a.along - start), Math.abs(a.along - end)) < 10 &&
			Math.abs(b.across) > length * 0.25 && b.along > start - 10 && b.along < end + 10;
	};
	return lines.some(({ from, to }) => isPanel(from, to) || isPanel(to, from));
}

/**
 * A short stub of wall beside an opening is easy to miss, and then the gap looks
 * too wide. If a line closes the wall off a little further in, and nothing is
 * drawn before it, the opening starts there.
 */
function trimToWallEnds(wall: Wall, start: number, end: number, { lines, swings }: Clues): [number, number] {
	const ends = crossLines(wall, lines);
	const doors = swings.flatMap((swing) => closedDoor(swing, wall) ?? []);
	const inside = [...parallelLines(wall, lines, wall.thickness * 0.3), ...doors];
	const isEmpty = (from: number, to: number) =>
		!inside.some((line) => Math.min(line.to, to) - Math.max(line.from, from) > 2);
	const first = ends.filter((x) => x > start && x < start + MAX_STUB && isEmpty(start, x));
	const last = ends.filter((x) => x < end && x > end - MAX_STUB && isEmpty(x, end));
	return [Math.max(start, ...first), Math.min(end, ...last)];
}

/** Some architects draw the wall straight on through a door. Then the door itself shows where the opening is. */
function addDoor(swing: DoorSwing, walls: Wall[], lines: Segment[]) {
	const fits = walls.flatMap((wall) => {
		const door = closedDoor(swing, wall);
		return door && door.from > -FRAME && door.to < lengthOf(wall) + FRAME ? [{ wall, door }] : [];
	});
	if (fits.length === 0) return;
	// An open door lies flat against the wall next to it, so that wall fits too.
	// The real one is the wall the hinge is closest to the middle of.
	const { wall, door } = fits.reduce((a, b) => (b.door.off < a.door.off ? b : a));
	const isKnown = wall.openings.some(({ at, width }) =>
		door.from < at + width / 2 - 10 && door.to > at - width / 2 + 10);
	if (isKnown) return;

	// The opening includes the door frame, up to where the wall itself ends.
	const ends = crossLines(wall, lines);
	const before = ends.filter((x) => x <= door.from + 1 && x > door.from - FRAME);
	const after = ends.filter((x) => x >= door.to - 1 && x < door.to + FRAME);
	const start = before.length > 0 ? Math.max(...before) : door.from;
	const end = after.length > 0 ? Math.min(...after) : door.to;
	wall.openings.push({ at: (start + end) / 2, width: end - start, kind: 'door', hasGlass: false, sure: true });
}

/** Windows where the wall's two outlines simply go on, with the glass drawn between them. */
function addWindows(wall: Wall, { lines, fills }: Clues) {
	const half = wall.thickness / 2;
	const length = lengthOf(wall);
	const ends = crossLines(wall, lines);
	const glass = parallelLines(wall, lines, half * 0.7).filter((line) =>
		line.to - line.from >= MIN_OPENING && line.to - line.from <= MAX_OPENING && line.from > 5 && line.to < length - 5);
	for (const { from, to } of glass) {
		const middle = (from + to) / 2;
		const isClosed = [from, to].every((x) => ends.some((end) => Math.abs(end - x) < 3));
		const isKnown = wall.openings.some(({ at, width }) => Math.abs(at - middle) < (width + to - from) / 2);
		const isSolid = [-0.6, 0, 0.6].some((part) => insideFill(pointOn(wall, middle, half * part), fills));
		if (!isClosed || isKnown || isSolid) continue;
		const count = glass.filter((line) => Math.abs(line.from - from) < 5 && Math.abs(line.to - to) < 5).length;
		wall.openings.push({ at: middle, width: to - from, kind: 'window', hasGlass: true, sure: count >= 2 });
	}
}

interface ClosedDoor {
	from: number;
	to: number;
	/** How far the hinge is from the wall's centre line. */
	off: number;
}

/** Where a door sits in a wall when it is closed, measured along the wall. Null = not a door of this wall. */
function closedDoor({ hinge, ends }: DoorSwing, wall: Wall): ClosedDoor | null {
	const a = local(wall, hinge);
	if (Math.abs(a.across) > wall.thickness / 2 + FRAME) return null;
	for (const end of ends) {
		const b = local(wall, end);
		if (Math.abs(b.across - a.across) > 0.2 * Math.abs(b.along - a.along)) continue;
		return { from: Math.min(a.along, b.along), to: Math.max(a.along, b.along), off: Math.abs(a.across) };
	}
	return null;
}

function mergeDoubleDoors(openings: Opening[]): Opening[] {
	const merged: Opening[] = [];
	for (const opening of [...openings].sort((a, b) => a.at - b.at)) {
		const last = merged[merged.length - 1];
		const gap = last ? opening.at - opening.width / 2 - (last.at + last.width / 2) : Infinity;
		if (last?.kind !== 'door' || opening.kind !== 'door' || gap > 5) {
			merged.push({ ...opening });
			continue;
		}
		const start = last.at - last.width / 2;
		const end = opening.at + opening.width / 2;
		last.at = (start + end) / 2;
		last.width = end - start;
	}
	return merged;
}

interface Line {
	from: number;
	to: number;
	across: number;
}

/** Lines that run along the wall, no further than `reach` from its centre line. */
function parallelLines(wall: Wall, lines: Segment[], reach: number): Line[] {
	return lines.flatMap(({ from, to }) => {
		const a = local(wall, from);
		if (Math.abs(a.across) > reach) return [];
		const b = local(wall, to);
		if (Math.abs(b.across - a.across) > 0.5 || Math.abs(b.along - a.along) < 5) return [];
		return [{ from: Math.min(a.along, b.along), to: Math.max(a.along, b.along), across: a.across }];
	});
}

/** Where lines run right across the wall, from one side to the other. */
function crossLines(wall: Wall, lines: Segment[]): number[] {
	const half = wall.thickness / 2;
	return lines.flatMap(({ from, to }) => {
		const a = local(wall, from);
		const b = local(wall, to);
		const isAcross = Math.abs(a.along - b.along) < 0.5 &&
			Math.min(a.across, b.across) < -half * 0.9 && Math.max(a.across, b.across) > half * 0.9;
		return isAcross ? [a.along] : [];
	});
}

/** How much of the space between `start` and `end` the lines cover. */
function coverage(lines: Line[], start: number, end: number): number {
	let covered = 0;
	let reached = start;
	for (const { from, to } of [...lines].sort((a, b) => a.from - b.from)) {
		const next = Math.min(end, to);
		if (next <= reached) continue;
		covered += next - Math.max(reached, from);
		reached = next;
	}
	return covered;
}

function reversed(wall: Wall): Wall {
	const length = lengthOf(wall);
	return {
		...wall, from: wall.to, to: wall.from,
		openings: wall.openings.map((opening) => ({ ...opening, at: length - opening.at })),
	};
}

/** The other wall, turned round if needed so that both run in the same direction. */
function sameWay(wall: Wall, other: Wall): Wall {
	const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
	const along = ({ from, to }: Wall) => ({ x: to.x - from.x, y: to.y - from.y });
	return dot(along(wall), along(other)) > 0 ? other : reversed(other);
}