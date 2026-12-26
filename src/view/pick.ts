import type { Point } from '../dwg/transform';
import { allWalls, findOpening, findWall, type Model } from '../edit/model';
import { isInside } from '../plan/outline';
import { lengthOf, local } from '../plan/walls';
import { wallAt } from './wallAt';

/** What the user has selected. Ids stay valid when elements are added or removed. */
export interface Selection {
	/** A parapet counts as a wall. */
	kind: 'wall' | 'opening' | 'room';
	id: string;
}

/** Finds what is under a point. Openings lie on walls and walls lie beside rooms, so look in that order. */
export function pickAt(model: Model, p: Point, slack: number): Selection | null {
	for (const wall of model.walls) {
		const { along, across } = local(wall, p);
		if (Math.abs(across) > wall.thickness / 2 + slack || along < 0 || along > lengthOf(wall)) continue;
		const opening = wall.openings.find(({ at, width }) => Math.abs(along - at) <= width / 2);
		if (opening) return { kind: 'opening', id: opening.id };
	}
	const walls = allWalls(model);
	const wall = wallAt(walls, p, slack);
	if (wall !== null) return { kind: 'wall', id: walls[wall].id };
	const room = model.rooms.find((shape) => isInside(shape, p));
	return room ? { kind: 'room', id: room.id } : null;
}

/** Undo can take away the very thing that is selected. */
export function stillExists(model: Model, { kind, id }: Selection): boolean {
	if (kind === 'room') return model.rooms.some((room) => room.id === id);
	return (kind === 'wall' ? findWall(model, id) : findOpening(model, id)) !== null;
}