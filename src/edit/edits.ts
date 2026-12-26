import type { Point } from '../dwg/transform';
import type { Opening } from '../plan/openings';
import { isParallel, lengthOf, local, type Wall } from '../plan/walls';
import { contactOf, slideWall, thickenWall } from './joints';
import {
	allWalls, findOpening, findWall, withHomeWalls, withWalls,
	type EditOpening, type EditRoom, type EditWall, type Model,
} from './model';

/*
 * Everything the user can do to the plan. Each edit takes a model and returns a
 * new one, or explains why it could not do (all of) it.
 */

export interface Edited {
	model: Model;
	/** Set when the edit was refused, or stopped early. */
	notice: string | null;
	/** The id of a new element, so it can be selected. */
	added?: string;
}

/** All sizes are in cm. */
export const THICKNESS = { min: 5, max: 80 };
export const OPENING_WIDTH = { min: 40, max: 450 };
const NEW_OPENING = { door: 80, window: 100, passage: 90 };

export function moveWall(model: Model, id: string, by: number): Edited {
	if (by === 0) return accept(model);
	const before = allWalls(model);
	const attempt = (distance: number) => {
		const after = slideWall(before, id, distance);
		return { after, problem: after ? problemWith(before, after, id) : 'a wall that meets it would have no length left' };
	};

	let { after, problem } = attempt(by);
	if (problem) {
		// Halve the distance again and again, to end up against the obstacle. Much finer than
		// the 0.01 cm that shapes are rounded to, so no slit is left between the two.
		let [free, blocked] = [0, by];
		while (Math.abs(blocked - free) > 0.001) {
			const middle = (free + blocked) / 2;
			const next = attempt(middle);
			if (next.problem) [blocked, problem] = [middle, next.problem];
			else[free, after] = [middle, next.after];
		}
		if (free === 0) return refuse(model, `This wall cannot move that way: ${problem}.`);
	}
	return {
		model: withWalls(model, after!.map((wall) => (wall.id === id ? byUser(wall) : wall))),
		notice: problem && `The wall stops here: ${problem}.`,
	};
}

/** The centre line stays in place, so both faces of the wall move by half the difference. */
export function setThickness(model: Model, id: string, thickness: number): Edited {
	if (!(thickness >= THICKNESS.min && thickness <= THICKNESS.max)) {
		return refuse(model, `A wall can be ${THICKNESS.min} to ${THICKNESS.max} cm thick.`);
	}
	const before = allWalls(model);
	const after = thickenWall(before, id, thickness).map((wall) => (wall.id === id ? byUser(wall) : wall));
	const problem = problemWith(before, after, id);
	return problem ? refuse(model, `The wall cannot be this thick: ${problem}.`) : accept(withWalls(model, after));
}

export function removeWall(model: Model, id: string): Edited {
	return accept(withWalls(model, allWalls(model).filter((wall) => wall.id !== id)));
}

/** Adds a door or a window with its middle as close as possible to a point on the wall. */
export function addOpening(model: Model, wallId: string, at: number, kind: Opening['kind']): Edited {
	const wall = findWall(model, wallId);
	if (!wall || model.parapets.includes(wall)) return refuse(model, 'A door or a window needs a wall. This is a parapet.');
	const space = freeSpace(wall, at, allWalls(model));
	if (!space || space.end - space.start < OPENING_WIDTH.min) {
		return refuse(model, `There is no room for a ${kind} here. It needs at least ${OPENING_WIDTH.min} cm of free wall.`);
	}
	const width = Math.min(NEW_OPENING[kind], Math.floor(space.end - space.start));
	const id = `opening-${model.nextId}`;
	const opening: EditOpening = {
		id, at: clamp(at, space.start + width / 2, space.end - width / 2), width, kind,
		hasGlass: kind === 'window', sure: true, edited: true,
	};
	const notice = width < NEW_OPENING[kind] ? `Only ${width} cm fits here.` : null;
	return { model: { ...withOpenings(model, wall, [...wall.openings, opening]), nextId: model.nextId + 1 }, notice, added: id };
}

export function removeOpening(model: Model, id: string): Edited {
	const found = findOpening(model, id);
	if (!found) return accept(model);
	return accept(withOpenings(model, found.wall, found.wall.openings.filter((opening) => opening.id !== id)));
}

/** Slides an opening along its wall, up to the next opening or corner. */
export function moveOpening(model: Model, id: string, by: number): Edited {
	return changeOpening(model, id, (opening, { start, end }) => {
		const at = clamp(opening.at + by, start + opening.width / 2, end - opening.width / 2);
		return { change: { at }, notice: Math.abs(at - opening.at - by) > 0.1 ? 'It cannot go past a corner or another opening.' : null };
	});
}

/** Keeps the middle of the opening in place when there is room for that on both sides. */
export function setWidth(model: Model, id: string, width: number): Edited {
	if (!(width >= OPENING_WIDTH.min && width <= OPENING_WIDTH.max)) {
		return refuse(model, `An opening can be ${OPENING_WIDTH.min} to ${OPENING_WIDTH.max} cm wide.`);
	}
	return changeOpening(model, id, (opening, { start, end }) => (width > end - start
		? { change: null, notice: `There is only ${Math.floor(end - start)} cm of free wall here.` }
		: { change: { width, at: clamp(opening.at, start + width / 2, end - width / 2) }, notice: null }));
}

export function setKind(model: Model, id: string, kind: Opening['kind']): Edited {
	return changeOpening(model, id, () => ({ change: { kind, hasGlass: kind === 'window' }, notice: null }));
}

export function changeRoom(model: Model, id: string, change: Partial<Pick<EditRoom, 'name' | 'home'>>): Edited {
	const rooms = model.rooms.map((room) => (room.id === id ? { ...room, ...change } : room));
	return accept(withHomeWalls({ ...model, rooms }));
}

function changeOpening(
	model: Model, id: string,
	decide: (opening: EditOpening, space: Space) => { change: Partial<EditOpening> | null; notice: string | null },
): Edited {
	const found = findOpening(model, id);
	if (!found) return accept(model);
	const { wall, opening } = found;
	const { change, notice } = decide(opening, spaceAround(wall, opening, allWalls(model)));
	const isSame = change && Object.entries(change).every(([key, value]) => opening[key as keyof EditOpening] === value);
	if (!change || isSame) return { model, notice };
	const changed: EditOpening = { ...opening, ...change, sure: true, edited: true };
	return { model: withOpenings(model, wall, wall.openings.map((o) => (o === opening ? changed : o))), notice };
}

/** Openings do not change the shape of a wall, so the rooms stay as they are. */
function withOpenings(model: Model, wall: EditWall, openings: EditOpening[]): Model {
	const sorted = [...openings].sort((a, b) => a.at - b.at);
	return { ...model, walls: model.walls.map((w) => (w === wall ? { ...w, openings: sorted } : w)) };
}

/** A stretch along a wall. */
export interface Space {
	start: number;
	end: number;
}

/** The free wall around an opening: up to the next opening or corner on each side. */
export function spaceAround(wall: EditWall, opening: EditOpening, all: Wall[]): Space {
	const others = { ...wall, openings: wall.openings.filter((o) => o !== opening) };
	const space = freeSpace(others, opening.at, all.filter((w) => w !== wall));
	const own = { start: opening.at - opening.width / 2, end: opening.at + opening.width / 2 };
	// In a messy drawing an opening can already run into a corner. Never make it worse.
	return { start: Math.min(space?.start ?? own.start, own.start), end: Math.max(space?.end ?? own.end, own.end) };
}

/** Null = the point itself is taken, by an opening or by a wall that meets this one. */
function freeSpace(wall: Wall, at: number, all: Wall[]): Space | null {
	const taken = [
		...wall.openings.map((o) => ({ start: o.at - o.width / 2, end: o.at + o.width / 2 })),
		...all.flatMap((other) => (other === wall ? [] : contactOf(wall, other) ?? [])),
	];
	let [start, end] = [0, lengthOf(wall)];
	for (const space of taken) {
		if (space.end <= at) start = Math.max(start, space.end);
		else if (space.start >= at) end = Math.min(end, space.start);
		else return null;
	}
	return { start, end };
}

/** What an edit would break. Only counts what gets worse, because a drawing can have small flaws of its own. */
function problemWith(before: EditWall[], after: EditWall[], id: string): string | null {
	const old = new Map(before.map((wall) => [wall.id, wall]));
	for (const wall of after) {
		const was = old.get(wall.id)!;
		for (const [i, opening] of wall.openings.entries()) {
			if (hiddenPart(wall, opening, after) > hiddenPart(was, was.openings[i], before) + 0.1) {
				return 'there is a door or a window in the way';
			}
		}
	}
	const [was, now] = [old.get(id)!, after.find((wall) => wall.id === id)!];
	const isBlocked = after.some((other) => {
		if (other.id === id) return false;
		const [gapBefore, gapNow] = [gapTo(was, old.get(other.id)!), gapTo(now, other)];
		return gapBefore && gapNow && gapBefore.size >= 0 && (gapNow.size < 0 || gapNow.side !== gapBefore.side);
	});
	return isBlocked ? 'there is another wall in the way' : null;
}

/** How many cm of an opening lie past the end of its wall, or behind a wall that meets it. */
function hiddenPart(wall: Wall, { at, width }: Opening, all: Wall[]): number {
	const [start, end] = [at - width / 2, at + width / 2];
	const covered = all.map((other) => {
		const contact = other === wall ? null : contactOf(wall, other);
		return contact ? Math.min(end, contact.end) - Math.max(start, contact.start) : 0;
	});
	return Math.max(0, -start, end - lengthOf(wall), ...covered);
}

/** The space between two parallel walls that stand side by side. Null = they do not. */
function gapTo(wall: Wall, other: Wall): { size: number; side: number } | null {
	if (!isParallel(wall, other)) return null;
	const [a, b] = [local(wall, other.from), local(wall, other.to)];
	const shared = Math.min(lengthOf(wall), Math.max(a.along, b.along)) - Math.max(0, Math.min(a.along, b.along));
	if (shared < 1) return null;
	return { size: Math.abs(a.across) - (wall.thickness + other.thickness) / 2, side: Math.sign(a.across) };
}

/** Turns a drag on the plan into an edit. Moves go in whole centimetres. */
export function dragItem(model: Model, id: string, from: Point, to: Point): Edited {
	const found = findOpening(model, id);
	const wall = found?.wall ?? findWall(model, id);
	if (!wall) return accept(model);
	const [a, b] = [local(wall, from), local(wall, to)];
	return found
		? moveOpening(model, id, Math.round(b.along - a.along))
		: moveWall(model, id, Math.round(b.across - a.across));
}

function byUser(wall: EditWall): EditWall {
	return { ...wall, sure: true, edited: true };
}

function accept(model: Model): Edited {
	return { model, notice: null };
}

function refuse(model: Model, notice: string): Edited {
	return { model, notice };
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}