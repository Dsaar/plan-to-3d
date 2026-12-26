import type { Opening } from '../plan/openings';
import { areaOfShape, enclosedSpaces, overlapOf, type Shape } from '../plan/outline';
import type { Plan } from '../plan/recognise';
import { isHomeWall, MIN_ROOM, type Room } from '../plan/rooms';
import type { Wall } from '../plan/walls';

/*
 * The plan as the user edits it. The walls, parapets and openings are the truth.
 * The rooms follow from them, and are worked out again after every edit.
 * Nothing here is ever changed in place: each edit makes a new model, so undo
 * only has to go back to the previous one.
 */

/** Every element has an id that stays the same while the lists around it change. */
export interface EditOpening extends Opening {
	id: string;
	/** Set by the user, so it is no longer a guess. */
	edited?: boolean;
}

export interface EditWall extends Wall {
	id: string;
	edited?: boolean;
	openings: EditOpening[];
}

export interface EditRoom extends Room {
	id: string;
	/** An edit joined a room to the outdoors, or the apartment to the rest of the building. */
	mixed?: boolean;
}

export interface Model {
	walls: EditWall[];
	/** Low walls around the balconies. They work like walls, but have no openings. */
	parapets: EditWall[];
	rooms: EditRoom[];
	/** Rooms whose walls no longer close, as they were when they still did. */
	lost: EditRoom[];
	/** The number for the next new element. */
	nextId: number;
}

export function startModel({ walls, parapets, rooms }: Pick<Plan, 'walls' | 'parapets' | 'rooms'>): Model {
	let nextId = 1;
	const withId = <T>(prefix: string, item: T) => ({ ...item, id: `${prefix}${nextId++}` });
	const toEdit = (prefix: string) => (wall: Wall): EditWall =>
		withId(prefix, { ...wall, openings: wall.openings.map((opening) => withId('opening-', opening)) });
	return {
		walls: walls.map(toEdit('wall-')),
		parapets: parapets.map(toEdit('parapet-')),
		rooms: rooms.map((room) => withId('room-', room)),
		lost: [],
		nextId,
	};
}

/** Walls and parapets in one list, for everything that treats them alike. */
export function allWalls({ walls, parapets }: Model): EditWall[] {
	return [...walls, ...parapets];
}

export function findWall(model: Model, id: string): EditWall | null {
	return allWalls(model).find((wall) => wall.id === id) ?? null;
}

export function findOpening(model: Model, id: string): { wall: EditWall; opening: EditOpening } | null {
	for (const wall of model.walls) {
		const opening = wall.openings.find((o) => o.id === id);
		if (opening) return { wall, opening };
	}
	return null;
}

/** Puts a changed list of walls and parapets in the model, and works out the rooms again. */
export function withWalls(model: Model, changed: EditWall[]): Model {
	const parapetIds = new Set(model.parapets.map(({ id }) => id));
	const { rooms, lost, nextId } = followRooms(model, enclosedSpaces(changed));
	return withHomeWalls({
		walls: changed.filter(({ id }) => !parapetIds.has(id)),
		parapets: changed.filter(({ id }) => parapetIds.has(id)),
		rooms, lost, nextId,
	});
}

/** Marks which walls border the apartment. */
export function withHomeWalls(model: Model): Model {
	// A room that is open now still shows its walls, or there would be nothing to repair.
	const rooms = [...model.rooms, ...model.lost];
	return { ...model, walls: model.walls.map((wall) => ({ ...wall, home: isHomeWall(wall, rooms) })) };
}

/**
 * The walls say where the rooms are, but not what they are called. So each room
 * from before the edit hands its name on to the space that now takes its place.
 */
function followRooms(before: Model, spaces: Shape[]): Pick<Model, 'rooms' | 'lost' | 'nextId'> {
	const known = [...before.rooms, ...before.lost];
	const shares = spaces.map((space) => known.map((room) => shareOf(space, room)));
	const bySize = (a: Share, b: Share) => b.area - a.area;

	/** For each space, the known room that it mostly consists of. */
	const origin = shares.map((row) => {
		const [best] = [...row].sort(bySize);
		return best && best.ofSmaller > 0.5 ? row.indexOf(best) : -1;
	});
	/** For each known room, the space that takes its place. -1 = none, so its walls no longer close. */
	const heir = known.map((_, k) => {
		const own = shares.filter((_, s) => origin[s] === k).map((row) => row[k]);
		// Without a space of its own, it became part of the neighbour that now covers it.
		const [best] = (own.length > 0 ? own : shares.map((row) => row[k])).sort(bySize);
		return best && best.ofSmaller > 0.5 ? shares.findIndex((row) => row[k] === best) : -1;
	});

	let { nextId } = before;
	const rooms = spaces.flatMap((space, s): EditRoom[] => {
		const area = areaOfShape(space) / 10_000;
		const from = known.filter((_, k) => heir[k] === s).sort((a, b) => b.area - a.area);
		if (from.length > 0) {
			// More than one when the wall between two rooms was removed.
			const names = new Set(from.flatMap(({ name }) => name ?? []));
			return [{
				...space, area, id: from[0].id, kind: from[0].kind,
				name: names.size > 0 ? [...names].join(' / ') : null,
				home: from.some(({ home }) => home),
				mixed: from.some((room) => room.mixed || room.kind !== from[0].kind || room.home !== from[0].home),
			}];
		}
		if (area < MIN_ROOM) return [];
		// A new space: a piece cut off from a room, or something that was outdoors.
		const whole = known[origin[s]];
		return [{ ...space, area, id: `room-${nextId++}`, name: null, kind: whole?.kind ?? 'room', home: whole?.home ?? false }];
	});
	// In order of id, so the list on the page does not jump around.
	rooms.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
	return { rooms, lost: known.filter((_, k) => heir[k] < 0), nextId };
}

interface Share {
	/** The part that two shapes have in common, in cm². */
	area: number;
	/** The same, as a part of the smaller one. */
	ofSmaller: number;
}

function shareOf(a: Shape, b: Shape): Share {
	const [p, q] = [rangeOf(a), rangeOf(b)];
	const apart = p.minX >= q.maxX || q.minX >= p.maxX || p.minY >= q.maxY || q.minY >= p.maxY;
	const area = apart ? 0 : overlapOf(a, b);
	return { area, ofSmaller: area / Math.min(areaOfShape(a), areaOfShape(b)) };
}

function rangeOf({ outline }: Shape) {
	const xs = outline.map(({ x }) => x);
	const ys = outline.map(({ y }) => y);
	return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}