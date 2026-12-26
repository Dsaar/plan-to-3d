import type { Point } from '../dwg/transform';
import { holds, MAX_LINING, toBoxes, TOUCH, type Box } from './boxes';
import { isDoorLeaf, type DoorSwing } from './doorSwings';
import { fromFrame, groupByDirection, toFrame, type Direction, type Face, type Segment } from './faces';
import { isWallFill, withoutPipes, type FillArea } from './fills';
import type { Opening } from './openings';
import { findStrips, isClosedAt, isCrossed, type Strip } from './strips';

/*
 * How walls are found, in four steps:
 *   faces.ts  groups the lines by direction
 *   strips.ts lists the spaces between neighbouring parallel lines
 *   walls.ts  decides which of those strips are wall (this file)
 *   boxes.ts  joins the strips into whole walls and measures them
 */

export interface Wall {
	/** The ends of the centre line, in cm. */
	from: Point;
	to: Point;
	thickness: number;
	/** False = probably a wall, but the evidence is weak. */
	sure: boolean;
	openings: Opening[];
	/** It borders a room or a balcony of the apartment. */
	home: boolean;
}

export function lengthOf({ from, to }: Wall): number {
	return Math.hypot(to.x - from.x, to.y - from.y);
}

/** A point as the wall sees it: how far along its centre line, and how far to the side. */
export function local(wall: Wall, p: Point): { along: number; across: number } {
	const length = lengthOf(wall);
	const [ux, uy] = [(wall.to.x - wall.from.x) / length, (wall.to.y - wall.from.y) / length];
	const [dx, dy] = [p.x - wall.from.x, p.y - wall.from.y];
	return { along: dx * ux + dy * uy, across: dy * ux - dx * uy };
}

/** The opposite of `local`: the point this far along the wall and to the side. */
export function pointOn(wall: Wall, along: number, across = 0): Point {
	const length = lengthOf(wall);
	const [ux, uy] = [(wall.to.x - wall.from.x) / length, (wall.to.y - wall.from.y) / length];
	return { x: wall.from.x + along * ux - across * uy, y: wall.from.y + along * uy + across * ux };
}

export function isParallel(a: Wall, b: Wall): boolean {
	return Math.abs(sineBetween(a, b)) < 0.01;
}

export function isSquareTo(a: Wall, b: Wall): boolean {
	return Math.abs(sineBetween(a, b)) > 0.9999;
}

/** Where the centre line of `other` crosses ours. Null = they run nearly the same way. */
export function crossingAt(wall: Wall, other: Wall): { along: number; missedBy: number; half: number } | null {
	const sine = Math.abs(sineBetween(wall, other));
	if (sine < 0.3) return null;
	const a = local(wall, other.from);
	const b = local(wall, other.to);
	const part = a.across / (a.across - b.across);
	const onOther = part * lengthOf(other);
	return {
		along: a.along + part * (b.along - a.along),
		// How far the other wall stops short of our line.
		missedBy: Math.max(0, -onOther, onOther - lengthOf(other)),
		// Half its thickness, measured along our line.
		half: other.thickness / 2 / sine,
	};
}

function sineBetween(a: Wall, b: Wall): number {
	const [ax, ay] = [a.to.x - a.from.x, a.to.y - a.from.y];
	const [bx, by] = [b.to.x - b.from.x, b.to.y - b.from.y];
	return (ax * by - ay * bx) / (lengthOf(a) * lengthOf(b));
}

/** The four corners of the wall as seen from above. */
export function cornersOf(wall: Wall): Point[] {
	const { from, to, thickness } = wall;
	const half = thickness / 2 / lengthOf(wall);
	// Half the thickness, pointing sideways from the centre line.
	const side = { x: -(to.y - from.y) * half, y: (to.x - from.x) * half };
	return [
		{ x: from.x + side.x, y: from.y + side.y },
		{ x: to.x + side.x, y: to.y + side.y },
		{ x: to.x - side.x, y: to.y - side.y },
		{ x: from.x - side.x, y: from.y - side.y },
	];
}

// All sizes are in centimetres.
const MIN_THICKNESS = 5;
const MAX_THICKNESS = 45;
const MIN_LINE = 4;
/** Limits for a wall found on a layer that normally holds something else. */
const MIN_STRAY = 60;
const MAX_STRAY = 25;
/** How far a door's hinge can be from the wall it hangs on. */
const DOOR_FRAME = 15;
/** What a layer without any door still counts for, compared to one with all of them. */
const NO_DOORS = 0.03;
/** On a layer that holds only walls, nearly every line has a partner. */
const WELL_PAIRED = 0.8;
const MIN_OPENING = 50;
const MAX_OPENING = 250;
/** The share of a layer's lines that must lie on walls before we trust the layer. */
const TRUST = 0.4;
/** A layer name of our own, for lines taken from the edge of hatching. */
const HATCH_EDGE = '\u0000hatch';
/** Hatched walls are a good start when they are at least this much of what the best layer has. */
const ENOUGH_HATCHED = 0.5;

export function findWalls(drawn: Segment[], fills: FillArea[], swings: DoorSwing[] = []): Wall[] {
	const segments = drawn.filter(({ from, to }) => !isDoorLeaf(from, to, swings));
	const wallFills = fills.filter(isWallFill).map(withoutPipes);
	const lines = [...segments, ...wallFills.flatMap(outline)];
	const directions = groupByDirection(lines, MIN_LINE);
	const angles = directions.map(({ angle }) => angle);

	/** Lists the strips, looking only at some of the layers. */
	const sweep = (layers?: Map<string, number>) =>
		directions.flatMap(({ angle, faces }, i) => {
			const seen = layers ? faces.filter((face) => layers.has(face.layer)) : faces;
			return findStrips({ angle, faces: seen }, i, wallFills, MAX_THICKNESS);
		});

	// Start from what is easiest to recognise. That is the hatched walls or, when
	// the architect hatches few or none, the layer whose lines look most like walls.
	const everything = sweep();
	const hatched = everything.filter((strip) => strip.filled);
	const paired = mostWallLikeLayers(directions, everything.filter(isBare), swings);
	// The fence around a plot can be hatched too. No door hangs in it, and no wall runs into it.
	const isFence = swings.length > 0 && doorsOn(hatched, directions, swings) === 0 && !paired.some((strip) =>
		[strip.start - TOUCH, strip.end + TOUCH].some((along) => {
			const p = fromFrame(along, (strip.low + strip.high) / 2, angles[strip.direction]);
			return hatched.some((other) => {
				const at = toFrame(p, angles[other.direction]);
				return at.across > other.low - 1 && at.across < other.high + 1 && at.along > other.start && at.along < other.end;
			});
		}));
	let walls = !isFence && totalLength(hatched) >= ENOUGH_HATCHED * totalLength(paired) ? hatched : paired;

	// These walls show which layers this architect draws walls on. Looking again
	// at only those layers removes the furniture and the wiring, and finds more
	// walls, which can show us more layers. It settles after a round or two.
	let known = '';
	for (let round = 0; round < 5; round++) {
		const layers = wallLayers(directions, walls);
		const names = [...layers.keys()].sort().join();
		if (names === known) break;
		known = names;
		const strips = sweep(layers);
		const filled = strips.filter((strip) => strip.filled);
		const bare = strips.filter((strip) => isBare(strip) &&
			(widthOf(strip) <= MAX_LINING || !filled.some((wall) => isBeside(wall, strip))));
		walls = [...filled, ...bestOfNeighbours(bare, layers)];
	}
	walls = walls.filter((strip) => strip.filled || !isCrossed(strip, angles[strip.direction], segments));
	walls = walls.filter((strip) => !isLooseEnd(strip, walls, angles, segments));

	const found = toBoxes(walls, angles);
	const strays = findStrays(everything.filter(isBare), found, angles, segments, swings);
	const boxes = toBoxes([...walls, ...strays], angles)
		.map((box) => ({ ...box, sure: box.sure && !strays.some((strip) => isPartOf(strip, box)) }));
	return toWalls(boxes, angles);
}

/** From positions along and across a direction back to points on the plan. */
export function toWalls(boxes: Box[], angles: number[]): Wall[] {
	return boxes.map(({ direction, low, high, start, end, sure }) => {
		const middle = (low + high) / 2;
		const angle = angles[direction];
		return {
			from: fromFrame(start, middle, angle),
			to: fromFrame(end, middle, angle),
			thickness: high - low,
			sure,
			openings: [],
			home: false,
		};
	});
}

/**
 * Walls drawn on the wrong layer. They look like a wall and run from one wall
 * or door to another, perhaps with a door on the way. A shelf in an alcove does that
 * too, so we show them and say we are not sure.
 */
function findStrays(bare: Strip[], walls: Box[], angles: number[], segments: Segment[], swings: DoorSwing[]): Strip[] {
	const candidates = bare.filter((strip) =>
		strip.end - strip.start >= MIN_STRAY && widthOf(strip) <= MAX_STRAY &&
		!walls.some((wall) => wall.direction === strip.direction &&
			Math.min(wall.end, strip.end) - Math.max(wall.start, strip.start) > 1 &&
			wall.low < strip.high + MAX_LINING && wall.high > strip.low - MAX_LINING) &&
		!isCrossed(strip, angles[strip.direction], segments));

	const jambs = swings.flatMap(({ hinge, closed }) => [hinge, ...closed]);
	const meetsWall = (strip: Strip, along: number) => {
		const angle = angles[strip.direction];
		const p = fromFrame(along, (strip.low + strip.high) / 2, angle);
		if (jambs.some((jamb) => Math.hypot(jamb.x - p.x, jamb.y - p.y) < widthOf(strip) / 2 + DOOR_FRAME)) return true;
		return walls.some((wall) =>
			Math.abs(Math.sin(angles[wall.direction] - angle)) > 0.3 && holds(wall, toFrame(p, angles[wall.direction])));
	};
	const continues = (a: Strip, b: Strip) =>
		a.direction === b.direction && Math.abs(a.low - b.low) < 1 && Math.abs(a.high - b.high) < 1 &&
		b.start - a.end > MIN_OPENING && b.start - a.end < MAX_OPENING;

	return candidates.filter((strip) => {
		const atStart = meetsWall(strip, strip.start - TOUCH);
		const atEnd = meetsWall(strip, strip.end + TOUCH);
		return (atStart || candidates.some((other) => continues(other, strip) && meetsWall(other, other.start - TOUCH))) &&
			(atEnd || candidates.some((other) => continues(strip, other) && meetsWall(other, other.end + TOUCH)));
	});
}

function isPartOf(strip: Strip, box: Box): boolean {
	return strip.direction === box.direction && strip.low >= box.low - 1 && strip.high <= box.high + 1 &&
		strip.start >= box.start - 1 && strip.end <= box.end + 1;
}

/** The edge of the hatching is as good as a line, and some architects draw nothing else. */
function outline({ loops }: FillArea): Segment[] {
	return loops.flatMap((loop) =>
		loop.map((from, i) => ({ from, to: loop[(i + 1) % loop.length], layer: HATCH_EDGE })));
}

/**
 * A short piece that sticks out of a wall with nothing closing it off. That is
 * a finish line running on into a window, not wall: real walls end in a line.
 */
function isLooseEnd(strip: Strip, walls: Strip[], angles: number[], segments: Segment[]): boolean {
	if (strip.filled || strip.end - strip.start > widthOf(strip)) return false;
	const angle = angles[strip.direction];
	return [strip.start, strip.end].some((along) => {
		const end = fromFrame(along, (strip.low + strip.high) / 2, angle);
		const goesOn = walls.some((other) => {
			if (other === strip) return false;
			if (other.direction === strip.direction) {
				return Math.min(Math.abs(other.start - along), Math.abs(other.end - along)) < 0.5 &&
					Math.min(other.high, strip.high) - Math.max(other.low, strip.low) > 1;
			}
			const p = toFrame(end, angles[other.direction]);
			return p.across > other.low - 1 && p.across < other.high + 1 &&
				p.along > other.start - widthOf(strip) && p.along < other.end + widthOf(strip);
		});
		return !goesOn && !isClosedAt(strip, along, angle, segments);
	});
}

function isBare(strip: Strip): boolean {
	return !strip.filled && !strip.repeats && widthOf(strip) >= MIN_THICKNESS;
}

/**
 * For drawings without hatching: the layer whose lines pair up best. A fence
 * around the plot pairs up well too, but no doors hang in it. Outer walls and
 * partitions can be on two layers, so a second one that also has doors joins in.
 */
function mostWallLikeLayers(directions: Direction[], bare: Strip[], swings: DoorSwing[]): Strip[] {
	const byLayer = new Map<string, Strip[]>();
	for (const strip of bare) {
		for (const layer of strip.lowLayers) {
			if (!strip.highLayers.includes(layer)) continue;
			byLayer.set(layer, [...(byLayer.get(layer) ?? []), strip]);
		}
	}
	const drawn = lengthByLayer(directions);
	const layers = [...byLayer].map(([layer, strips]) => {
		const length = totalLength(strips);
		const paired = Math.min(1, (2 * length) / drawn.get(layer)!);
		const doors = doorsOn(strips, directions, swings);
		return { strips, paired, doors, score: length * paired * paired * (NO_DOORS + doors) };
	}).sort((a, b) => b.score - a.score);
	return layers.filter(({ paired, doors }, i) => i === 0 || (paired > WELL_PAIRED && doors > 0)).flatMap(({ strips }) => strips);
}

/** The share of the doors that hang on one of these strips. */
function doorsOn(strips: Strip[], directions: Direction[], swings: DoorSwing[]): number {
	const hangs = ({ hinge }: DoorSwing) => strips.some((strip) => {
		const { along, across } = toFrame(hinge, directions[strip.direction].angle);
		return across > strip.low - DOOR_FRAME && across < strip.high + DOOR_FRAME &&
			along > strip.start - DOOR_FRAME && along < strip.end + DOOR_FRAME;
	});
	return swings.filter(hangs).length / Math.max(1, swings.length);
}

/**
 * Layers whose lines mostly run along walls, and how much wall each one draws.
 * Judged by where their lines are, never by their names.
 */
function wallLayers(directions: Direction[], walls: Strip[]): Map<string, number> {
	const onWalls = new Map<string, number>();
	directions.forEach(({ faces }, direction) => {
		const near = walls.filter((wall) => wall.direction === direction);
		for (const face of faces) {
			const touching = near.filter((wall) =>
				Math.min(Math.abs(wall.low - face.across), Math.abs(wall.high - face.across)) < TOUCH);
			onWalls.set(face.layer, (onWalls.get(face.layer) ?? 0) + coveredLength(face, touching));
		}
	});
	const drawn = lengthByLayer(directions);
	return new Map([...onWalls].filter(([layer, length]) => length / drawn.get(layer)! >= TRUST));
}

/**
 * Two bare strips side by side are rarely both wall: one is often the gap to a
 * curtain rail or a skirting line. Keep the one on the layers that draw more wall.
 */
function bestOfNeighbours(strips: Strip[], layers: Map<string, number>): Strip[] {
	const most = (names: string[]) => Math.max(...names.map((name) => layers.get(name) ?? 0));
	const score = (strip: Strip) => Math.min(most(strip.lowLayers), most(strip.highLayers));
	return strips.filter((strip) => !strips.some((other) => isBeside(other, strip) && score(other) > score(strip)));
}

function isBeside(a: Strip, b: Strip): boolean {
	return a.direction === b.direction && a !== b && Math.min(a.end, b.end) - Math.max(a.start, b.start) > 1 &&
		(Math.abs(a.high - b.low) < TOUCH || Math.abs(a.low - b.high) < TOUCH);
}

function widthOf(strip: Strip): number {
	return strip.high - strip.low;
}

function totalLength(strips: Strip[]): number {
	return strips.reduce((sum, strip) => sum + strip.end - strip.start, 0);
}

function lengthByLayer(directions: Direction[]): Map<string, number> {
	const lengths = new Map<string, number>();
	for (const { faces } of directions) {
		for (const { layer, start, end } of faces) lengths.set(layer, (lengths.get(layer) ?? 0) + end - start);
	}
	return lengths;
}

/** How much of `face` runs along at least one of the strips. */
function coveredLength(face: Face, strips: Strip[]): number {
	let covered = 0;
	let reached = face.start;
	for (const { start, end } of [...strips].sort((a, b) => a.start - b.start)) {
		const from = Math.max(reached, start);
		const to = Math.min(face.end, end);
		if (to > from) {
			covered += to - from;
			reached = to;
		}
	}
	return covered;
}