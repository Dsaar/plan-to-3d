import type { Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import type { Opening } from '../plan/openings';
import { centreOf, solidOf, widthAt } from '../plan/outline';
import type { Plan } from '../plan/recognise';
import { cornersOf, pointOn, type Wall } from '../plan/walls';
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
export function planLayers({ walls, parapets, rooms }: Plan, selection: Selection | null): Layer[] {
	const own = walls.filter((wall) => wall.home);
	const openings = own.flatMap((wall) => wall.openings.map((opening) => ({ wall, opening })));
	const ofKind = (kind: Opening['kind']) =>
		toPath(openings.filter(({ opening }) => opening.kind === kind).map(({ wall, opening }) => openingShape(wall, opening, Math.max(8, wall.thickness * 0.35))));
	const outlines = (kind: 'room' | 'balcony') =>
		toPath(rooms.filter((room) => room.home && room.kind === kind).flatMap(({ outline, holes }) => [outline, ...holes]));

	const layers: Layer[] = [
		{ path: outlines('balcony'), colour: COLOURS.balcony, rule: 'evenodd' },
		{ path: outlines('room'), colour: COLOURS.room, rule: 'evenodd' },
		{ path: toPath(walls.filter((wall) => !wall.home).map((wall) => solidOf(wall, walls))), colour: COLOURS.otherWall },
		{ path: toPath(parapets.map((parapet) => solidOf(parapet, [...walls, ...parapets]))), colour: COLOURS.parapet },
		{ path: toPath(own.filter((wall) => wall.sure).map((wall) => solidOf(wall, walls))), colour: COLOURS.wall },
		{ path: toPath(own.filter((wall) => !wall.sure).map((wall) => solidOf(wall, walls))), colour: COLOURS.unsure },
		// Openings: a white gap, with a coloured strip in the middle that shows the type.
		{ path: toPath(openings.map(({ wall, opening }) => openingShape(wall, opening, wall.thickness))), colour: '#fff' },
		{ path: ofKind('window'), colour: COLOURS.window },
		{ path: ofKind('door'), colour: COLOURS.door },
		{ path: ofKind('passage'), colour: COLOURS.passage },
	];
	if (selection) {
		const colour = selection.kind === 'room' ? COLOURS.selectedRoom : COLOURS.selected;
		layers.push({ path: toPath(selectedShapes(walls, rooms, selection)), colour, rule: 'evenodd' });
	}
	return layers;
}

function selectedShapes(walls: Wall[], rooms: Plan['rooms'], selection: Selection): Point[][] {
	if (selection.kind === 'room') return [rooms[selection.room].outline, ...rooms[selection.room].holes];
	const wall = walls[selection.wall];
	if (selection.kind === 'opening') return [openingShape(wall, wall.openings[selection.opening], wall.thickness)];
	return [cornersOf(wall)];
}

function openingShape(wall: Wall, { at, width }: Opening, depth: number): Point[] {
	const half = depth / 2;
	const [start, end] = [at - width / 2, at + width / 2];
	return [pointOn(wall, start, half), pointOn(wall, end, half), pointOn(wall, end, -half), pointOn(wall, start, -half)];
}

export interface RoomText {
	at: Point;
	lines: string[];
	/** How wide the room is there, in cm. Text that does not fit is left out until you zoom in. */
	width: number;
}

export function roomTexts({ rooms }: Plan): RoomText[] {
	return rooms.filter((room) => room.home).map((room) => {
		const at = centreOf(room);
		const name = room.name ?? (room.kind === 'balcony' ? 'Balcony' : 'Room');
		return { at, lines: [name, `${room.area.toFixed(2)} m²`], width: widthAt(room, at) };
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