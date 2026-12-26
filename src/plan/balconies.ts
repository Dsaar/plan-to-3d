import type { Point } from '../dwg/transform';
import { toBoxes } from './boxes';
import { groupByDirection, type Segment } from './faces';
import { isLivingSpace, type RoomLabel } from './labels'; 
import { areaOfShape, enclosedSpaces, isInside, type Shape } from './outline';
import { besideOpening, findPassages, nameOf, type Room } from './rooms';
import { findStrips } from './strips';
import { crossingAt, isParallel, lengthOf, local, pointOn, toWalls, type Wall } from './walls';

/** How wide a parapet or a railing can be, and how short. In cm. */
const PARAPET = { min: 4, max: 40, shortest: 60 };
/** The corners of a parapet are often drawn a little open. */
const CORNER_GAP = 40;
/** An opening without a door swing that is this wide, and leads to a balcony, is a sliding door. */
const SLIDING_DOOR = 160;

/** Below this many square metres, a terrace can well be larger than the rooms. */
const SMALL_HOME = 80;

export interface Outdoors {
	balconies: Room[];
	parapets: Wall[];
	/** How many outdoor spaces were too large to be a balcony. */
	leftOut: number;
}

/**
 * A balcony is the space outside a door that a parapet closes off. Parapets are
 * drawn like walls, as two parallel lines, but often on a layer of their own.
 * So we take every such pair of lines, and keep the ones that do the job.
 */
export function findBalconies(walls: Wall[], rooms: Room[], segments: Segment[], labels: RoomLabel[]): Outdoors {
	const pairs = cutAtCrossings(closeCorners(withoutDoubles(pairsOfLines(segments).filter((pair) => {
		const points = [0.1, 0.5, 0.9].map((part) => pointOn(pair, lengthOf(pair) * part));
		return !points.every((p) => walls.some((wall) => covers(wall, p))) &&
			!points.some((p) => rooms.some((room) => isInside(room, p)));
	})), walls));

	// A parapet has open air on one side. A pergola beam or the edge of the
	// decking has the same balcony on both sides, so it is not the edge.
	const closed = enclosedSpaces([...walls, ...pairs]);
	const isOpenAir = (p: Point) =>
		!closed.some((shape) => isInside(shape, p)) && ![...walls, ...pairs].some((wall) => covers(wall, p));
	const edges = pairs.filter((pair) => [1, -1].some((side) => alongside(pair, side).some(isOpenAir)));

	const spaces = enclosedSpaces([...walls, ...edges]);
	const reached = new Set<Shape>();
	for (const { wall, opening, sides } of findPassages(walls, rooms)) {
		const leadsOut = sides.includes(null) && sides.some((i) => i !== null && rooms[i].home);
		if (!leadsOut || (opening.kind !== 'door' && opening.width < SLIDING_DOOR)) continue;
		const outside = besideOpening(wall, opening, sides[0] === null ? 1 : -1);
		const space = spaces.find((shape) => isInside(shape, outside));
		if (space) reached.add(space);
	}

	// An outdoor space larger than the whole apartment is the plot around a house, not a balcony.
	const inside = rooms.filter((room) => room.home).reduce((sum, room) => sum + room.area, 0);
	const measured = [...reached].map((shape): Room => {
		const name = nameOf(shape, labels);
		// A gap in our walls can join a bedroom to the outdoors. Its name gives it away.
		const kind = isLivingSpace(name) ? 'room' : 'balcony';
		return { ...shape, name, area: areaOfShape(shape) / 10_000, kind, home: true };
	});
	const balconies = measured.filter(({ area }) => area <= Math.max(inside, SMALL_HOME));
	const parapets = edges.filter((edge) =>
		[1, -1].some((side) => alongside(edge, side).some((p) => balconies.some((balcony) => isInside(balcony, p)))));
	return { balconies, parapets: joinPieces(parapets), leftOut: measured.length - balconies.length };
}

/**
 * Some architects draw the parapet exactly like the other walls. The balcony then
 * looks like one more room, and only its name says what it is. Its outer walls
 * become parapets, as long as they border nothing else and have no openings.
 */
export function openNamedBalconies(walls: Wall[], rooms: Room[], labels: RoomLabel[]): { walls: Wall[]; parapets: Wall[]; rooms: Room[] } {
	const holds = (room: Room, place: RoomLabel['place']) => labels.some((label) => label.place === place && isInside(room, label.at));
	const passages = findPassages(walls, rooms);
	const changed = rooms.map((room, i): Room => {
		const leadsHome = passages.some(({ sides }) => sides.includes(i) && sides.some((j) => j !== null && j !== i && rooms[j].home));
		const isBalcony = room.kind === 'room' && leadsHome && holds(room, 'outside') && !holds(room, 'home');
		return isBalcony ? { ...room, kind: 'balcony', home: true } : room;
	});
	const opened = changed.filter((room, i) => room !== rooms[i]);
	const isParapet = (wall: Wall) => {
		if (wall.openings.length > 0 || wall.thickness > PARAPET.max) return false;
		const [a, b] = [1, -1].map((side) => alongside(wall, side)
			.filter((p) => !walls.some((other) => other !== wall && covers(other, p)))
			.map((p) => changed.find((room) => isInside(room, p)) ?? null));
		const borders = (inner: (Room | null)[], outer: (Room | null)[]) =>
			inner.length > 0 && inner.every((room) => room !== null && opened.includes(room)) && outer.every((room) => room === null);
		return borders(a, b) || borders(b, a);
	};
	return { walls: walls.filter((wall) => !isParapet(wall)), parapets: walls.filter(isParapet), rooms: changed };
} 

/** Corrects the type of an opening by what is on the other side of it. */
export function checkOpenings(walls: Wall[], rooms: Room[]): string[] {
	const warnings: string[] = [];
	let [sliding, shutters] = [0, 0];
	for (const { opening, sides } of findPassages(walls, rooms)) {
		const [a, b] = sides.map((i) => (i === null ? null : rooms[i]));
		if (!a?.home && !b?.home) continue;
		if (opening.kind === 'window' && opening.width >= SLIDING_DOOR && [a, b].some((room) => room?.kind === 'balcony')) {
			opening.kind = 'door';
			opening.sure = false;
			sliding++;
		} else if (opening.kind === 'door' && opening.hasGlass && (a === null || b === null)) {
			// A door has to lead somewhere. This one opens into the air, so it is
			// a window with a shutter or a sash that swings.
			opening.kind = 'window';
			opening.sure = false;
			shutters++;
		}
	}
	if (sliding > 0) warnings.push(`${sliding} wide opening(s) to a balcony have no door swing. We take them for sliding doors.`);
	if (shutters > 0) warnings.push(`${shutters} opening(s) are drawn with a swing but lead nowhere. We take them for windows.`);
	return warnings;
}

function pairsOfLines(segments: Segment[]): Wall[] {
	const byLayer = new Map<string, Segment[]>();
	for (const segment of segments) {
		const layer = byLayer.get(segment.layer);
		if (layer) layer.push(segment);
		else byLayer.set(segment.layer, [segment]);
	}
	// One layer at a time, so that a line of something else does not split a pair.
	return [...byLayer.values()].flatMap((own) => {
		const directions = groupByDirection(own, PARAPET.shortest / 2);
		const strips = directions
			.flatMap((direction, i) => findStrips(direction, i, [], PARAPET.max))
			.filter((s) => !s.repeats && s.high - s.low >= PARAPET.min && s.end - s.start >= PARAPET.shortest);
		const angles = directions.map(({ angle }) => angle);
		return toWalls(toBoxes(strips, angles), angles);
	});
}

/** The same parapet can be drawn on several layers. Keep the largest of the ones that overlap. */
function withoutDoubles(pairs: Wall[]): Wall[] {
	const kept: Wall[] = [];
	for (const pair of [...pairs].sort((a, b) => b.thickness * lengthOf(b) - a.thickness * lengthOf(a))) {
		const isDouble = [0.1, 0.5, 0.9].every((part) =>
			kept.some((other) => isParallel(pair, other) && covers(other, pointOn(pair, lengthOf(pair) * part))));
		if (!isDouble) kept.push(pair);
	}
	return kept;
}

/** Lengthens a parapet that stops just short of the next one, or of a wall. */
function closeCorners(pairs: Wall[], walls: Wall[]): Wall[] {
	return pairs.map((pair) => {
		const length = lengthOf(pair);
		let [start, end] = [0, length];
		for (const other of [...pairs, ...walls]) {
			if (other === pair) continue;
			if (isParallel(pair, other)) {
				// The same line going on, after a small gap.
				const [a, b] = [local(pair, other.from), local(pair, other.to)];
				if (Math.abs(a.across) > (pair.thickness + other.thickness) / 2) continue;
				for (const { along } of [a, b]) {
					if (along < 0 && along > -CORNER_GAP) start = Math.min(start, along);
					if (along > length && along < length + CORNER_GAP) end = Math.max(end, along);
				}
				continue;
			}
			const crossing = crossingAt(pair, other);
			if (!crossing || crossing.missedBy > CORNER_GAP + pair.thickness / 2) continue;
			const { along, half } = crossing;
			if (along < 0 && along > -half - CORNER_GAP) start = Math.min(start, along);
			if (along > length && along < length + half + CORNER_GAP) end = Math.max(end, along);
		}
		return { ...pair, from: pointOn(pair, start), to: pointOn(pair, end) };
	});
}

/** Cuts every pair where another one crosses it, because one long line can be a parapet in one part and a beam in the next. */
function cutAtCrossings(pairs: Wall[]): Wall[] {
	return pairs.flatMap((pair) => {
		const length = lengthOf(pair);
		const cuts = pairs.flatMap((other) => {
			const crossing = other === pair ? null : crossingAt(pair, other);
			const isCut = crossing && crossing.missedBy < pair.thickness && crossing.along > CORNER_GAP && crossing.along < length - CORNER_GAP;
			return isCut ? [crossing.along] : [];
		});
		const ends = [0, ...cuts.sort((a, b) => a - b).filter((x, i, all) => i === 0 || x - all[i - 1] > CORNER_GAP), length];
		return ends.slice(1).map((end, i) => ({ ...pair, from: pointOn(pair, ends[i]), to: pointOn(pair, end) }));
	});
}

/** Undoes the cuts between pieces that both turned out to be parapet. */
function joinPieces(pieces: Wall[]): Wall[] {
	const joined: Wall[] = [];
	for (const piece of pieces) {
		const last = joined[joined.length - 1];
		// Two sides of a corner also share a point, but they are not one piece.
		if (last && isParallel(last, piece) && last.to.x === piece.from.x && last.to.y === piece.from.y) last.to = piece.to;
		else joined.push({ ...piece });
	}
	return joined;
}

/** Three points just beside a wall, on one side of it. */
function alongside(wall: Wall, side: number): Point[] {
	return [0.1, 0.5, 0.9].map((part) => pointOn(wall, lengthOf(wall) * part, side * (wall.thickness / 2 + 3)));
}

function covers(wall: Wall, p: Point): boolean {
	const { along, across } = local(wall, p);
	return Math.abs(across) <= wall.thickness / 2 && along >= 0 && along <= lengthOf(wall);
}