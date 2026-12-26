import type { Point } from '../dwg/transform';
import type { RoomLabel } from './labels';
import type { Opening } from './openings';
import { areaOfShape, enclosedSpaces, isInside, type Shape } from './outline';
import { lengthOf, pointOn, type Wall } from './walls';

export interface Room extends Shape {
	/** Null = no name was found inside. */
	name: string | null;
	/** In square metres, measured to the inner faces of the walls. */
	area: number;
	kind: 'room' | 'balcony';
	/** Part of the apartment, and not of the stairs, the lobby or a neighbour. */
	home: boolean;
}

/** An opening, and the index of the room on each side. Null = outside, or a space we do not know. */
export interface Passage {
	wall: Wall;
	opening: Opening;
	sides: [number | null, number | null];
}

/** Smaller spaces are shafts and pipe boxes. In square metres. */
export const MIN_ROOM = 1;
/** Without a name, a room beside the apartment is only taken for a closet of it up to this size. */
const MAX_CLOSET = 6;

export function findRooms(walls: Wall[], labels: RoomLabel[]): Room[] {
	return enclosedSpaces(walls)
		.map((shape): Room => ({
			...shape,
			name: nameOf(shape, labels),
			area: areaOfShape(shape) / 10_000,
			kind: 'room',
			home: false,
		}))
		.filter(({ area }) => area >= MIN_ROOM);
}

/** An open-plan space can hold several names, such as a living room and a kitchen. */
export function nameOf(shape: Shape, labels: RoomLabel[]): string | null {
	const names = new Set(labels.filter(({ at }) => isInside(shape, at)).map(({ name }) => name));
	return names.size > 0 ? [...names].join(' / ') : null;
}

export function findPassages(walls: Wall[], rooms: Room[]): Passage[] {
	const roomAt = (p: Point) => {
		const i = rooms.findIndex((room) => isInside(room, p));
		return i < 0 ? null : i;
	};
	return walls.flatMap((wall) => wall.openings.map((opening): Passage => {
		return {
			wall, opening,
			sides: [roomAt(besideOpening(wall, opening, 1)), roomAt(besideOpening(wall, opening, -1))],
		};
	}));
}

/** The point one step away from the wall, on one side of the opening. */
export function besideOpening(wall: Wall, opening: Opening, side: 1 | -1): Point {
	return pointOn(wall, opening.at, side * (wall.thickness / 2 + 10));
}

/**
 * Picks the rooms of the apartment. Rooms with a household name are certain.
 * Other rooms join them when they lie between two of them, like a corridor,
 * or when they are a closet that only opens to the apartment. The lobby does
 * neither: it is larger, and it also leads elsewhere.
 */
export function chooseHome(rooms: Room[], passages: Passage[], labels: RoomLabel[]): { rooms: Room[]; sure: boolean } {
	const has = (room: Room, place: RoomLabel['place']) =>
		labels.some((label) => label.place === place && isInside(room, label.at));
	const home = new Set(rooms.flatMap((room, i) => (has(room, 'home') ? [i] : [])));
	if (home.size === 0) {
		// No names to go by, so keep everything and let the user decide.
		return { rooms: rooms.map((room) => ({ ...room, home: !has(room, 'shared') })), sure: false };
	}

	const neighbours = (i: number) => new Set(passages
		.filter(({ opening, sides }) => opening.kind !== 'window' && sides.includes(i))
		.map(({ sides }) => (sides[0] === i ? sides[1] : sides[0])));
	for (let grew = true; grew;) {
		grew = false;
		rooms.forEach((room, i) => {
			if (home.has(i) || has(room, 'shared')) return;
			const next = [...neighbours(i)];
			const known = next.filter((j) => j !== null && home.has(j)).length;
			const isCloset = known > 0 && known === next.length && room.area <= MAX_CLOSET;
			if (known < 2 && !isCloset) return;
			home.add(i);
			grew = true;
		});
	}
	return { rooms: rooms.map((room, i) => ({ ...room, home: home.has(i) })), sure: true };
}

/** Does the wall border the apartment somewhere? Checked every 20 cm, on both sides. */
export function isHomeWall(wall: Wall, rooms: Room[]): boolean {
	const home = rooms.filter((room) => room.home);
	const steps = Math.ceil(lengthOf(wall) / 20);
	return Array.from({ length: steps }, (_, i) => (lengthOf(wall) * (i + 0.5)) / steps).some((along) =>
		[1, -1].some((side) => {
			const p = pointOn(wall, along, side * (wall.thickness / 2 + 3));
			return home.some((room) => isInside(room, p));
		}));
}