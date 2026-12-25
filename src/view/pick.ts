import type { Point } from '../dwg/transform';
import { isInside } from '../plan/outline';
import type { Plan } from '../plan/recognise';
import { lengthOf, local } from '../plan/walls';
import { wallAt } from './wallAt';

/** What the user has selected. The numbers are positions in the plan's lists. */
export type Selection =
	| { kind: 'wall'; wall: number }
	| { kind: 'opening'; wall: number; opening: number }
	| { kind: 'room'; room: number };

/** Finds what is under a point. Openings lie on walls and walls lie beside rooms, so look in that order. */
export function pickAt({ walls, rooms }: Plan, p: Point, slack: number): Selection | null {
	for (const [i, wall] of walls.entries()) {
		const { along, across } = local(wall, p);
		if (Math.abs(across) > wall.thickness / 2 + slack || along < 0 || along > lengthOf(wall)) continue;
		const opening = wall.openings.findIndex(({ at, width }) => Math.abs(along - at) <= width / 2);
		if (opening >= 0) return { kind: 'opening', wall: i, opening };
	}
	const wall = wallAt(walls, p, slack);
	if (wall !== null) return { kind: 'wall', wall };
	const room = rooms.findIndex((shape) => isInside(shape, p));
	return room >= 0 ? { kind: 'room', room } : null;
}