import type { EditRoom, EditWall } from '../edit/model';
import { isInside } from '../plan/outline';
import { pointOn } from '../plan/walls';

export function nameOf({ name, kind }: EditRoom): string {
	return name ?? (kind === 'balcony' ? 'Balcony' : 'Room');
}

/** Look this often along the wall, in cm, and this far from its face. */
const STEP = 10;
const AWAY = 5;

/** The rooms that touch a wall between two points on it, measured from its start. In the order you pass them. */
export function roomsBeside(rooms: EditRoom[], wall: EditWall, from: number, to: number): EditRoom[] {
	const found = new Set<EditRoom>();
	for (let along = from + STEP / 2; along < to; along += STEP) {
		for (const side of [1, -1]) {
			const p = pointOn(wall, along, side * (wall.thickness / 2 + AWAY));
			const room = rooms.find((shape) => isInside(shape, p));
			if (room) found.add(room);
		}
	}
	return [...found];
}