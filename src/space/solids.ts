import { allWalls, type EditRoom, type EditWall, type Model } from '../edit/model';
import { isWetRoom } from '../plan/labels';
import type { Opening } from '../plan/openings';
import { mergeShapes, openingShape, solidOf, subtract, type Shape } from '../plan/outline';
import { cornersOf, lengthOf } from '../plan/walls';
import type { Selection } from '../view/pick';
import { detailsOf } from './details';
import { CEILING, OPENING_HEIGHTS, PARAPET, SLAB, SLAB_GAP, SLIDING } from './heights';

/*
 * The model as solid pieces, still in the coordinates of the plan and in cm.
 * Nothing here knows about three.js, so it can be measured in a test.
 */

/** A flat shape pulled straight up. */
export interface Prism {
	shape: Shape;
	bottom: number;
	top: number;
}

/** What a piece is made of. */
export type Look =
	| 'wall' | 'otherWall' | 'unsureWall' | 'parapet' | 'slab'
	| 'door' | 'glass'
	| 'floor' | 'tileFloor' | 'balconyFloor' | 'otherFloor' | 'openFloor' | 'ceiling'
	// Finishing touches. See details.ts.
	| 'frame' | 'sill' | 'handle' | 'skirting' | 'cap'
	// Only there while you stand in a room. It keeps out the sun.
	| 'roof';

/** One piece of the 3D view, and the element of the plan that it shows. */
export interface Solid {
	element: Selection | null;
	look: Look;
	/** A prism with the same top and bottom is a flat surface. */
	prisms: Prism[];
}

const LEAF = { door: 4, glass: 2 };

export function hasPane({ kind, width }: Opening): boolean {
	return kind === 'window' || (kind === 'door' && width >= SLIDING);
}

export function solidsOf(model: Model): Solid[] {
	const walls = wallSolids(model);
	const floors = floorSolids(model, walls);
	return [...walls, ...openingSolids(model), ...floors, ...detailsOf(model, walls), slabUnder([...walls, ...floors]), roofOver(floors, walls)];
}

/**
 * In the corners two walls take up the same place. In 3D that would flicker, so
 * every spot goes to one wall only: first to the wall whose opening is there, and
 * then to the most important wall. Together they are still exactly the 2D shape.
 */
function wallSolids(model: Model): Solid[] {
	const all = allWalls(model);
	const rank = (wall: EditWall) => (model.parapets.includes(wall) ? 2 : wall.home ? 0 : 1);
	const ordered = [...all].sort((a, b) => rank(a) - rank(b) || b.thickness - a.thickness || lengthOf(b) - lengthOf(a));

	const taken = ordered.flatMap((wall) => wall.openings.map((opening) => openingShape(wall, opening, wall.thickness)));
	return ordered.map((wall): Solid => {
		const solid = solidOf(wall, all);
		const top = rank(wall) === 2 ? PARAPET : CEILING;
		const full = subtract(solid, taken).map((shape): Prism => ({ shape, bottom: 0, top }));
		taken.push(solid);
		// The wall goes on below and above each opening.
		const around = wall.openings.flatMap((opening): Prism[] => {
			const shape = { outline: openingShape(wall, opening, wall.thickness), holes: [] };
			const { bottom, top: head } = OPENING_HEIGHTS[opening.kind];
			return [{ shape, bottom: 0, top: bottom }, { shape, bottom: head, top }].filter((prism) => prism.top > prism.bottom);
		});
		return { element: { kind: 'wall', id: wall.id }, look: lookOf(wall, rank(wall)), prisms: [...full, ...around] };
	});
}

function lookOf(wall: EditWall, rank: number): Look {
	if (rank === 2) return 'parapet';
	if (rank === 1) return 'otherWall';
	return wall.sure ? 'wall' : 'unsureWall';
}

/** What fills the hole: a door leaf or a pane of glass. An open gap stays empty. */
function openingSolids({ walls }: Model): Solid[] {
	return walls.flatMap((wall) => wall.openings.flatMap((opening): Solid[] => {
		if (opening.kind === 'passage') return [];
		const look = hasPane(opening) ? 'glass' : 'door';
		const shape = { outline: openingShape(wall, opening, LEAF[look]), holes: [] };
		return [{ element: { kind: 'opening', id: opening.id }, look, prisms: [{ shape, ...OPENING_HEIGHTS[opening.kind] }] }];
	}));
}

function floorSolids(model: Model, walls: Solid[]): Solid[] {
	const flat = (shapes: Shape[], height: number) => shapes.map((shape): Prism => ({ shape, bottom: height, top: height }));
	const solids: Solid[] = [];
	for (const room of model.rooms) {
		const element: Selection = { kind: 'room', id: room.id };
		solids.push({ element, look: floorLook(room), prisms: flat([room], 0) });
		// The app does not know what is above a room that is open to the outdoors.
		if (room.kind === 'room' && room.home && !room.mixed) solids.push({ element, look: 'ceiling', prisms: flat([room], CEILING) });
	}
	// The floor of a room stops at the wall, so each door needs a piece of its own.
	for (const wall of model.walls) {
		for (const opening of wall.openings) {
			if (OPENING_HEIGHTS[opening.kind].bottom > 0) continue;
			const shape = { outline: openingShape(wall, opening, wall.thickness), holes: [] };
			solids.push({ element: { kind: 'opening', id: opening.id }, look: wall.home ? 'floor' : 'otherFloor', prisms: flat([shape], 0) });
		}
	}
	// Where a room used to be. What stands there now goes before it.
	const present = [...walls, ...solids].flatMap(({ prisms }) => prisms.map(({ shape }) => shape.outline));
	for (const room of model.lost.filter(({ home }) => home)) {
		solids.push({ element: null, look: 'openFloor', prisms: flat(subtract(room.outline, present), 0) });
	}
	return solids;
}

function floorLook({ home, mixed, kind, name }: EditRoom): Look {
	if (!home) return 'otherFloor';
	if (mixed) return 'openFloor';
	if (kind === 'balcony') return 'balconyFloor';
	return isWetRoom(name) ? 'tileFloor' : 'floor';
}

/** The floor plate that everything stands on. */
function slabUnder(solids: Solid[]): Solid {
	const shapes = solids.flatMap(({ prisms }) => prisms.filter(({ bottom }) => bottom === 0).map(({ shape }) => shape));
	return { element: null, look: 'slab', prisms: mergeShapes(shapes).map((shape) => ({ shape, bottom: -SLAB, top: -SLAB_GAP })) };
}

/** A thick plate over all rooms with a ceiling, and over the walls around them. */
function roofOver(floors: Solid[], walls: Solid[]): Solid {
	const covered = [...floors.filter(({ look }) => look === 'ceiling'), ...walls.filter(({ look }) => look === 'wall' || look === 'unsureWall')];
	const shapes = covered.flatMap(({ prisms }) => prisms.filter(({ top }) => top === CEILING).map(({ shape }) => shape));
	return { element: null, look: 'roof', prisms: mergeShapes(shapes).map((shape) => ({ shape, bottom: CEILING + SLAB_GAP, top: CEILING + SLAB })) };
}

/** The selected element, with exactly the outline that the 2D plan highlights. */
export function highlightOf(model: Model, { kind, id }: Selection): Prism[] {
	if (kind === 'room') {
		return model.rooms.filter((room) => room.id === id).map((shape) => ({ shape, bottom: 0, top: 0 }));
	}
	const whole = (outline: Shape['outline'], bottom: number, top: number): Prism => ({ shape: { outline, holes: [] }, bottom, top });
	for (const wall of allWalls(model)) {
		const holes = wall.openings.map((opening) => ({ opening, outline: openingShape(wall, opening, wall.thickness) }));
		if (wall.id === id) {
			const top = model.parapets.includes(wall) ? PARAPET : CEILING;
			return [
				...subtract(cornersOf(wall), holes.map(({ outline }) => outline)).map((shape) => ({ shape, bottom: 0, top })),
				...holes.flatMap(({ opening, outline }) => {
					const { bottom, top: head } = OPENING_HEIGHTS[opening.kind];
					return [whole(outline, 0, bottom), whole(outline, head, top)].filter((prism) => prism.top > prism.bottom);
				}),
			];
		}
		const hole = holes.find(({ opening }) => opening.id === id);
		if (hole) {
			const { bottom, top } = OPENING_HEIGHTS[hole.opening.kind];
			return [whole(hole.outline, bottom, top)];
		}
	}
	return [];
}