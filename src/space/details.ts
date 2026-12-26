import type { EditOpening, EditWall, Model } from '../edit/model';
import { openingShape, rimOf, subtract } from '../plan/outline';
import { pointOn } from '../plan/walls';
import type { Selection } from '../view/pick';
import { CAP, OPENING_HEIGHTS, PARAPET } from './heights';
import { hasPane, type Prism, type Solid } from './solids';

/*
 * The finishing touches: frames, window sills, door handles, skirting boards and
 * the stone on the parapets. They are not on the plan. We work them out from the
 * walls, openings and rooms, so they follow every edit. A frame always lies
 * inside its opening, so the opening keeps the exact width of the plan.
 */

/** All sizes in cm. */
const FRAME = { width: 5, depth: 7 };
const SASH = { width: 5, depth: 3 };
/** The frame around a normal door sticks out of the wall a little on both sides. */
const LINING = { width: 4, stickOut: 1 };
const SILL = { height: 3, stickOut: 3 };
const SKIRTING = { height: 8, depth: 1.2 };
/** The widest sheet of glass. A wider window gets more of them. */
const PANEL = 110;
const HANDLE = { height: 102, fromEdge: 9, length: 12, thickness: 2 };

export function detailsOf(model: Model, walls: Solid[]): Solid[] {
	return [
		...model.walls.filter(({ home }) => home).flatMap((wall) => wall.openings.flatMap((opening) => detailsOfOpening(wall, opening))),
		...skirtings(model),
		...walls.filter(({ look }) => look === 'parapet').map(({ element, prisms }): Solid =>
			({ element, look: 'cap', prisms: prisms.map(({ shape }) => ({ shape, bottom: PARAPET, top: PARAPET + CAP })) })),
	];
}

function detailsOfOpening(wall: EditWall, opening: EditOpening): Solid[] {
	const { id, kind, at, width } = opening;
	const { bottom, top } = OPENING_HEIGHTS[kind];
	const element: Selection = { kind: 'opening', id };
	const [start, end] = [at - width / 2, at + width / 2];

	/** A straight piece along the wall, between two places on its centre line. `across` moves it away from that line. */
	const bar = (from: number, to: number, low: number, high: number, depth: number, across = 0): Prism => {
		const [left, right] = [across + depth / 2, across - depth / 2];
		const outline = [pointOn(wall, from, left), pointOn(wall, to, left), pointOn(wall, to, right), pointOn(wall, from, right)];
		return { shape: { outline, holes: [] }, bottom: low, top: high };
	};
	/** Two posts with a bar over them, and one under them for a window. */
	const frame = (from: number, to: number, low: number, high: number, size: number, depth: number, hasFoot: boolean, across = 0): Prism[] => [
		bar(from, from + size, low, high, depth, across),
		bar(to - size, to, low, high, depth, across),
		bar(from + size, to - size, high - size, high, depth, across),
		...(hasFoot ? [bar(from + size, to - size, low, low + size, depth, across)] : []),
	];

	if (hasPane(opening)) {
		const isWindow = kind === 'window';
		const sill = isWindow ? [bar(start, end, bottom, bottom + SILL.height, wall.thickness + 2 * SILL.stickOut)] : [];
		const low = isWindow ? bottom + SILL.height : bottom;
		const [first, last] = [start + FRAME.width, end - FRAME.width];
		const panels = Math.max(1, Math.ceil((last - first) / PANEL));
		const each = (last - first) / panels;
		// The sheets of glass slide past each other, so every other one lies a little further out.
		const sashes = Array.from({ length: panels }, (_, i) => frame(
			first + i * each, first + (i + 1) * each, low + FRAME.width, top - FRAME.width, SASH.width, SASH.depth, true, i % 2 === 0 ? 1.6 : -1.6));
		return [
			{ element, look: 'frame', prisms: [...frame(start, end, low, top, FRAME.width, FRAME.depth, true), ...sashes.flat()] },
			{ element, look: 'sill', prisms: sill },
		];
	}
	if (kind !== 'door') return [];

	// The plan shows to which side a door opens, but our model does not keep that. So the side of the handle means nothing.
	const grip = end - LINING.width - HANDLE.fromEdge;
	const { height, length, thickness } = HANDLE;
	const handle = [1, -1].flatMap((side) => [
		bar(grip - thickness / 2, grip + thickness / 2, height, height + thickness, 4, side * 4),
		bar(grip - length, grip + thickness / 2, height, height + thickness, 1.5, side * 6.7),
	]);
	return [
		{ element, look: 'skirting', prisms: frame(start, end, bottom, top, LINING.width, wall.thickness + 2 * LINING.stickOut, false) },
		{ element, look: 'handle', prisms: handle },
	];
}

/** Along the walls of every finished room, with a gap at each door. */
function skirtings(model: Model): Solid[] {
	// A little deeper than the wall, to also cut through the board that lies against it.
	const gaps = model.walls.flatMap((wall) => wall.openings
		.filter(({ kind }) => OPENING_HEIGHTS[kind].bottom === 0)
		.map((opening) => openingShape(wall, opening, wall.thickness + 4 * SKIRTING.depth)));
	return model.rooms.filter(({ home, mixed, kind }) => home && !mixed && kind === 'room').map((room): Solid => ({
		element: { kind: 'room', id: room.id }, look: 'skirting',
		prisms: rimOf(room, SKIRTING.depth)
			.flatMap(({ outline, holes }) => subtract(outline, [...holes, ...gaps]))
			.map((shape) => ({ shape, bottom: 0, top: SKIRTING.height })),
	}));
}