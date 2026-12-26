import { JOINT } from '../plan/outline';
import { crossingAt, isParallel, lengthOf, local, pointOn, type Wall } from '../plan/walls';
import type { EditWall } from './model';

/** No edit makes a wall shorter than this. In cm. */
const MIN_LENGTH = 10;

/** The part of a wall that another wall takes up where they meet, measured along the wall. Null = they do not meet. */
export function contactOf(wall: Wall, other: Wall): { along: number; start: number; end: number } | null {
	const crossing = crossingAt(wall, other);
	if (!crossing || crossing.missedBy > wall.thickness / 2 + JOINT) return null;
	const { along, half } = crossing;
	if (along < -half - JOINT || along > lengthOf(wall) + half + JOINT) return null;
	return { along, start: along - half, end: along + half };
}

/** Which end of a wall stands against another wall. Null = neither: they meet halfway, or not at all. */
export function endAgainst(wall: Wall, other: Wall): 'from' | 'to' | null {
	const contact = contactOf(wall, other);
	if (!contact) return null;
	const length = lengthOf(wall);
	const isStart = contact.along < length / 2;
	const reaches = isStart ? contact.start < JOINT : contact.end > length - JOINT;
	return reaches ? (isStart ? 'from' : 'to') : null;
}

/** Which end of a wall runs on in another wall, in the same line. Null = neither. */
function endInLineWith(wall: Wall, other: Wall): 'from' | 'to' | null {
	if (wall === other || !isParallel(wall, other)) return null;
	const [a, b] = [local(wall, other.from), local(wall, other.to)];
	if (Math.abs(a.across) > (wall.thickness + other.thickness) / 2) return null;
	const isAt = (end: number) => Math.min(Math.abs(a.along - end), Math.abs(b.along - end)) < JOINT;
	return isAt(0) ? 'from' : isAt(lengthOf(wall)) ? 'to' : null;
}

/**
 * Moves a wall sideways. The walls that meet it get longer or shorter, so the
 * corners stay closed. Null = a wall would have no length left.
 */
export function slideWall(all: EditWall[], id: string, by: number): EditWall[] | null {
	const wall = all.find((w) => w.id === id)!;
	const group = piecesOf(wall, all);
	const moved = new Map(group.map((piece) => [piece, moveSideways(piece, along(piece, wall) * by, all)]));
	const next = all.map((other) => {
		if (moved.has(other)) return moved.get(other)!;
		const ends = group.map((piece) => follow(other, piece, moved.get(piece)!, all, group));
		// Two pieces can stand against the same end. Then the longest result keeps both joined.
		const starts = ends.flatMap(({ start }) => start ?? []);
		const stops = ends.flatMap(({ stop }) => stop ?? []);
		return withEnds(other, starts.length > 0 ? Math.min(...starts) : 0, stops.length > 0 ? Math.max(...stops) : lengthOf(other));
	});
	return next.every((w) => w !== null) ? next : null;
}

/** 1 = both run the same way, -1 = opposite ways. "Sideways" is then the other side. */
function along(a: Wall, b: Wall): number {
	return (a.to.x - a.from.x) * (b.to.x - b.from.x) + (a.to.y - a.from.y) * (b.to.y - b.from.y) > 0 ? 1 : -1;
}

/**
 * A straight wall can consist of pieces, for example because its thickness
 * changes. Pieces that meet end to end move together, unless a crossing wall
 * stands at the joint, because that wall keeps the corner closed.
 */
function piecesOf(wall: EditWall, all: EditWall[]): EditWall[] {
	const group = [wall];
	for (const piece of group) {
		for (const other of all) {
			const end = group.includes(other) ? null : endInLineWith(piece, other);
			if (!end) continue;
			const isHeld = all.some((third) => endAgainst(piece, third) === end && contactOf(other, third));
			if (!isHeld) group.push(other);
		}
	}
	return group;
}

function moveSideways(wall: EditWall, by: number, all: EditWall[]): EditWall {
	const length = lengthOf(wall);
	const moved = { ...wall, from: pointOn(wall, 0, by), to: pointOn(wall, length, by) };
	// Against a slanted wall, the end also has to move along that wall.
	const slip = (end: 'from' | 'to') => {
		const other = all.find((w) => w !== wall && endAgainst(wall, w) === end);
		return other ? crossingAt(moved, other)!.along - crossingAt(wall, other)!.along : 0;
	};
	return withEnds(moved, slip('from'), length + slip('to')) ?? moved;
}

/** Where a wall has to start or stop to stay joined to the moved one. Nothing = no need to change that end. */
function follow(
	other: EditWall, wall: EditWall, moved: EditWall, all: EditWall[], group: EditWall[],
): { start?: number; stop?: number } {
	const before = contactOf(other, wall);
	if (!before) return {};
	const length = lengthOf(other);
	const after = crossingAt(other, moved)!.along;
	const end = endAgainst(other, wall);
	// The moved wall slides along this one, which only has to change if it is too short.
	if (end === null) return after < 0 ? { start: after } : after > length ? { stop: after } : {};

	// This end can always grow. It can shrink until it would let go of the next wall that it holds.
	const held = all.filter((third) => third !== other && !group.includes(third)).flatMap((third) =>
		contactOf(other, third)?.along ?? (endInLineWith(other, third) === end ? (end === 'from' ? 0 : length) : []));
	const shift = after - before.along;
	return end === 'from'
		? { start: shift < 0 ? shift : Math.max(0, Math.min(shift, ...held)) }
		: { stop: shift > 0 ? length + shift : Math.min(length, Math.max(length + shift, ...held)) };
}

/**
 * Gives one wall another thickness. A wall can stop at the face of a thick wall,
 * short of its centre line. When the thick wall gets thinner, that end has to follow.
 */
export function thickenWall(all: EditWall[], id: string, thickness: number): EditWall[] {
	const wall = all.find((w) => w.id === id)!;
	const changed = { ...wall, thickness };
	return all.map((other) => {
		if (other === wall) return changed;
		const end = endAgainst(other, wall);
		if (!end || endAgainst(other, changed)) return other;
		const { along } = contactOf(other, wall)!;
		const length = lengthOf(other);
		return withEnds(other, Math.min(0, along), Math.max(length, along)) ?? other;
	});
}

/** The same wall between two other points on its line. The openings stay where they are in the building. */
export function withEnds(wall: EditWall, start: number, end: number): EditWall | null {
	const length = lengthOf(wall);
	if (start === 0 && end === length) return wall;
	if (end - start < Math.min(MIN_LENGTH, length)) return null;
	return {
		...wall, from: pointOn(wall, start), to: pointOn(wall, end),
		openings: wall.openings.map((opening) => ({ ...opening, at: opening.at - start })),
	};
}