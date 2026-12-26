import type { Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import { allWalls, findOpening, findWall, type Model } from '../edit/model';
import type { Opening } from '../plan/openings';
import { centreOf, solidOf, spanAt } from '../plan/outline'; 
import { cornersOf, lengthOf, pointOn, type Wall } from '../plan/walls';
import type { Selection } from './pick';

export const COLOURS = {
	wall: '#334155',
	/** Walls of the stairs, the lifts and the neighbours. */
	otherWall: '#b6c0cc',
	unsure: '#f59e0b',
	parapet: '#6b8f71',
	door: '#c2410c',
	window: '#0284c7',
	passage: '#94a3b8',
	room: '#e8f0fb',
	balcony: '#e6f4e8',
	/** A room that an edit has opened up. */
	open: '#fde3e0',
	selected: '#2563eb',
	selectedRoom: '#2563eb55',
};

/** One filled shape on the canvas. */
interface Layer {
	path: Path2D;
	colour: string;
	/** 'evenodd' leaves holes empty. Walls overlap in the corners, so they must not use it. */
	rule?: CanvasFillRule;
}

/** The plan as shapes, from bottom to top. Built once, then drawn at any zoom. */
export function planLayers(model: Model, selection: Selection | null): Layer[] {
	const { walls, parapets, rooms, lost } = model;
	const all = allWalls(model);
	const own = walls.filter((wall) => wall.home);
	const openings = own.flatMap((wall) => wall.openings.map((opening) => ({ wall, opening })));
	const ofKind = (kind: Opening['kind']) =>
		toPath(openings.filter(({ opening }) => opening.kind === kind).map(({ wall, opening }) => openingShape(wall, opening, Math.max(8, wall.thickness * 0.35))));
	const loopsOf = (list: Model['rooms']) => toPath(list.filter(({ home }) => home).flatMap(({ outline, holes }) => [outline, ...holes]));
	const outlines = (kind: 'room' | 'balcony') => loopsOf(rooms.filter((room) => room.kind === kind && !room.mixed));

	const layers: Layer[] = [
		{ path: loopsOf([...lost, ...rooms.filter((room) => room.mixed)]), colour: COLOURS.open, rule: 'evenodd' },
		{ path: outlines('balcony'), colour: COLOURS.balcony, rule: 'evenodd' },
		{ path: outlines('room'), colour: COLOURS.room, rule: 'evenodd' },
		{ path: toPath(walls.filter((wall) => !wall.home).map((wall) => solidOf(wall, all))), colour: COLOURS.otherWall },
		{ path: toPath(parapets.map((parapet) => solidOf(parapet, all))), colour: COLOURS.parapet },
		{ path: toPath(own.filter((wall) => wall.sure).map((wall) => solidOf(wall, all))), colour: COLOURS.wall },
		{ path: toPath(own.filter((wall) => !wall.sure).map((wall) => solidOf(wall, all))), colour: COLOURS.unsure },
		// Openings: a white gap, with a coloured strip in the middle that shows the type.
		{ path: toPath(openings.map(({ wall, opening }) => openingShape(wall, opening, wall.thickness))), colour: '#fff' },
		{ path: ofKind('window'), colour: COLOURS.window },
		{ path: ofKind('door'), colour: COLOURS.door },
		{ path: ofKind('passage'), colour: COLOURS.passage },
	];
	if (selection) {
		const colour = selection.kind === 'room' ? COLOURS.selectedRoom : COLOURS.selected;
		layers.push({ path: toPath(selectedShapes(model, selection)), colour, rule: 'evenodd' });
	}
	return layers;
}

function selectedShapes(model: Model, { kind, id }: Selection): Point[][] {
	if (kind === 'room') return model.rooms.filter((room) => room.id === id).flatMap(({ outline, holes }) => [outline, ...holes]);
	const found = findOpening(model, id);
	if (found) return [openingShape(found.wall, found.opening, found.wall.thickness)];
	const wall = findWall(model, id);
	return wall ? [cornersOf(wall)] : [];
}

/** The handle that shows a selected wall or opening can be dragged, and in which direction. */
export interface Grip {
	at: Point;
	/** The directions it moves in, 1 long. */
	direction: Point;
}

export function gripOf(model: Model, selection: Selection | null): Grip | null {
	if (!selection || selection.kind === 'room') return null;
	const found = findOpening(model, selection.id);
	const wall = found?.wall ?? findWall(model, selection.id);
	if (!wall) return null;
	const at = pointOn(wall, found ? found.opening.at : lengthOf(wall) / 2);
	const next = found ? pointOn(wall, found.opening.at + 1) : pointOn(wall, lengthOf(wall) / 2, 1);
	return { at, direction: { x: next.x - at.x, y: next.y - at.y } };
}

function openingShape(wall: Wall, { at, width }: Opening, depth: number): Point[] {
	const half = depth / 2;
	const [start, end] = [at - width / 2, at + width / 2];
	return [pointOn(wall, start, half), pointOn(wall, end, half), pointOn(wall, end, -half), pointOn(wall, start, -half)];
}

export interface RoomText {
	at: Point;
	lines: string[];
	/** The walls on both sides of that point, as x in the drawing. The text has to stay between them. */
	left: number;
	right: number;
}

export function roomTexts({ rooms, lost }: Model): RoomText[] {
	return [...rooms, ...lost].filter((room) => room.home).map((room) => {
		const at = centreOf(room);
		const name = room.name ?? (room.kind === 'balcony' ? 'Balcony' : 'Room');
		return { at, lines: [name, lost.includes(room) ? 'not closed' : `${room.area.toFixed(2)} m²`], ...spanAt(room, at) };;
	});
}

/** One path for many strokes is much faster than drawing them one by one. */
export function strokesPath(strokes: Stroke[]): Path2D {
	const path = new Path2D();
	for (const { points } of strokes) {
		path.moveTo(points[0].x, points[0].y);
		for (let i = 1; i < points.length; i++) path.lineTo(points[i].x, points[i].y);
	}
	return path;
}

function toPath(shapes: Point[][]): Path2D {
	const path = new Path2D();
	for (const shape of shapes) {
		shape.forEach(({ x, y }, i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
		path.closePath();
	}
	return path;
}