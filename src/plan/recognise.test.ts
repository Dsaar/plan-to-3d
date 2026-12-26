import { describe, expect, it } from 'vitest';
import type { FlatDrawing } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import { recognise } from './recognise';
import { lengthOf, type Wall } from './walls';

/**
 * A made-up flat, drawn in a style unlike the example file: other layer names,
 * other units, turned at an angle, with or without hatching. Sizes are in cm.
 *
 *   +--------------------------------+   outside 800 x 600, walls 20 thick
 *   |            |                   |   a 10 cm partition with a door in it
 *   |  bedroom   |      living       |   a 120 cm window in the south wall
 *   |            /                   |
 *   +-----------------[ window ]-----+
 */
interface Style {
	/** Drawing units per cm: 10 for millimetres, 0.01 for metres. */
	unitsPerCm?: number;
	turn?: number;
	hatch?: boolean;
	partitionLayer?: string;
	/** The door panel is a thin rectangle, as wide as a very thin wall. */
	thickDoors?: boolean;
	/** The wall runs on under the window, which is a frame with the glass a little inside it. */
	framedWindow?: boolean;
	/** A hatched fence around the plot, longer than all the walls together. */
	fence?: boolean;
	/** Doors without an arc, only the open panel. */
	noArcs?: boolean;
}

function flat({ unitsPerCm = 1, turn = 0, hatch = false, partitionLayer = 'K-7', ...style }: Style): FlatDrawing {
	const drawing: FlatDrawing = { strokes: [], fills: [], symbols: [], labels: [], notDrawn: {}, hidden: 0 };
	const place = ([x, y]: number[]): Point => ({
		x: (x * Math.cos(turn) - y * Math.sin(turn) + 5000) * unitsPerCm,
		y: (x * Math.sin(turn) + y * Math.cos(turn) - 900) * unitsPerCm,
	});
	const line = (layer: string, ...points: number[][]) =>
		drawing.strokes.push({ layer, type: points.length > 2 ? 'LWPOLYLINE' : 'LINE', points: points.map(place), symbol: null });
	const rectangle = (layer: string, x: number, y: number, w: number, h: number) =>
		line(layer, [x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]);
	const door = (x: number, y: number, width: number) => {
		if (style.thickDoors) rectangle('K-7', x, y, width, 6);
		else line('mobilier', [x, y], [x + width, y]);
		if (style.noArcs) return;
		const arc = Array.from({ length: 13 }, (_, i) => (i / 12) * (Math.PI / 2));
		drawing.strokes.push({
			layer: 'mobilier', type: 'ARC', symbol: null,
			points: arc.map((a) => place([x + width * Math.cos(a), y + width * Math.sin(a)])),
		});
	};

	// The outer walls, as one outline that the window interrupts.
	const outer = [
		[400, 0], [0, 0], [0, 600], [800, 600], [800, 0], [520, 0],
		[520, 20], [780, 20], [780, 580], [20, 580], [20, 20], [400, 20], [400, 0],
	];
	const withoutGap = [[[0, 0], [800, 0], [800, 600], [0, 600], [0, 0]], [[20, 20], [780, 20], [780, 580], [20, 580], [20, 20]]];
	if (style.framedWindow) for (const outline of withoutGap) line('K-7', ...outline);
	else line('K-7', ...outer);
	if (style.fence) {
		const [out, inn] = [[-900, 1700, -900, 1500], [-880, 1680, -880, 1480]].map(([x0, x1, y0, y1]) =>
			[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
		for (const outline of [out, inn]) line('plot', ...outline);
		drawing.fills.push({ layer: 'plot', loops: [out.map(place), inn.map(place)], symbol: null });
	}
	if (hatch) drawing.fills.push({ layer: 'solid stuff', loops: [outer.map(place)], symbol: null });
	if (style.framedWindow) {
		rectangle('mobilier', 400, -2, 120, 24);
		rectangle('mobilier', 405, 5, 110, 10);
	} else {
		line('mobilier', [400, 10], [520, 10]);
		line('mobilier', [400, 14], [520, 14]);
	}

	// The partition, with a door opening from y = 100 to y = 190.
	rectangle(partitionLayer, 300, 20, 10, 80);
	rectangle(partitionLayer, 300, 190, 10, 390);
	door(300, 100, 90);
	door(560, 300, 80);

	// Furniture that could be mistaken for walls: a wardrobe, a counter, a floor.
	rectangle('mobilier', 20, 400, 60, 180);
	rectangle('mobilier', 20, 420, 30, 120);
	rectangle('mobilier', 400, 520, 300, 60);
	rectangle('mobilier', 450, 200, 180, 90);
	rectangle('mobilier', 470, 215, 140, 20);
	for (let x = 330; x < 760; x += 30) line('sol', [x, 30], [x, 180]);
	return drawing;
}

/** A label typed in Hebrew while the keyboard was set to English, as in the example file. */
const labels = [
	{ text: 'j/ahbv', at: { x: 5150, y: -700 } },
	{ text: 'Living room', at: { x: 5550, y: -700 } },
];

const summary = (walls: Wall[]) =>
	walls.map((wall) => `${Math.round(lengthOf(wall))} x ${Math.round(wall.thickness)}`).sort();

/** Measured along the centre lines, from corner to corner, straight on through doors and windows. */
const EXPECTED = ['780 x 20', '780 x 20', '580 x 20', '580 x 20', '580 x 10'].sort();
const openingsIn = (walls: Wall[]) =>
	walls.flatMap((wall) => wall.openings.map(({ kind, width }) => `${kind} ${Math.round(width)}`)).sort();

describe('recognise', () => {
	const styles: [string, Style, number][] = [
		['plain lines in cm', {}, 5],
		['hatched walls', { hatch: true }, 5],
		['millimetres', { unitsPerCm: 10 }, 4],
		['metres', { unitsPerCm: 0.01 }, 6],
		['a building at an angle', { turn: 0.3 }, 5],
		['hatched, in mm, at an angle', { hatch: true, unitsPerCm: 10, turn: -0.7 }, 4],
		['door panels as thin rectangles on the wall layer', { thickDoors: true }, 5],
		['a window frame drawn over the wall', { framedWindow: true }, 5],
		['a hatched fence around the plot', { fence: true }, 5],
	];
	it.each(styles)('finds every wall and no furniture: %s', (_, style, unitCode) => {
		const { walls, rooms } = recognise(flat(style), unitCode);
		expect(summary(walls)).toEqual(EXPECTED);
		expect(walls.every((wall) => wall.sure)).toBe(true);
		expect(openingsIn(walls)).toEqual(['door 90', 'window 120']);
		// 280 x 560 and 470 x 560 cm, between the inner faces of the walls.
		expect(rooms.map(({ area }) => area.toFixed(2)).sort()).toEqual(['15.68', '26.32']);
	});

	it('names the rooms, also from garbled text', () => {
		const { rooms } = recognise({ ...flat({}), labels }, 5);
		expect(rooms.map(({ name }) => name).sort()).toEqual(['Living room', 'ח.שינה']);
		expect(rooms.every(({ home }) => home)).toBe(true);
	});

	it('works out the unit from the doors when the file does not say', () => {
		const { unit, walls, warnings } = recognise(flat({ unitsPerCm: 10 }), 0);
		expect(unit.name).toBe('millimetres');
		expect(warnings[0]).toMatch(/does not state its unit/);
		expect(summary(walls)).toEqual(EXPECTED);
	});

	it('does not believe a unit that would make the doors 9 metres wide', () => {
		const { unit, warnings } = recognise(flat({ unitsPerCm: 10 }), 5);
		expect(unit.name).toBe('millimetres');
		expect(warnings[0]).toMatch(/says centimetres/);
	});

	it('finds a wall on the wrong layer, but says it is not sure', () => {
		const { walls } = recognise(flat({ hatch: true, partitionLayer: 'mobilier' }), 5);
		const partition = walls.filter((wall) => Math.round(wall.thickness) === 10);
		expect(summary(partition)).toEqual(['580 x 10']);
		expect(partition.every((wall) => !wall.sure)).toBe(true);
	});

	it('ignores a crossed-out copy of the plan', () => {
		const drawing = flat({});
		const copy = drawing.strokes.map((stroke) => ({
			...stroke, points: stroke.points.map((p) => ({ x: p.x - 3000, y: p.y })),
		}));
		copy.push(...[[[2000, -900], [2800, -300]], [[2000, -300], [2800, -900]]].map((ends) => ({
			layer: 'x', type: 'LINE', symbol: null, points: ends.map(([x, y]) => ({ x, y })),
		})));
		const { sheets, sheet, walls } = recognise({ ...drawing, strokes: [...copy, ...drawing.strokes] }, 5);
		expect(sheets.map((s) => s.crossedOut)).toEqual([false, true]);
		expect(sheets[sheet].bounds.minX).toBeCloseTo(5000);
		expect(summary(walls)).toEqual(EXPECTED);
	});

	it('says so when there is nothing to find, instead of failing', () => {
		const empty: FlatDrawing = { strokes: [], fills: [], symbols: [], labels: [], notDrawn: {}, hidden: 0 };
		expect(recognise(empty, 5).warnings.join()).toMatch(/no lines/);
		const scribble = { layer: '0', type: 'LINE', symbol: null, points: [{ x: 0, y: 0 }, { x: 100, y: 30 }] };
		const result = recognise({ ...empty, strokes: [scribble] }, 5);
		expect(result.walls).toEqual([]);
		expect(result.warnings.join()).toMatch(/could not find any walls/);
	});

	it('works out the unit from the size of the drawing when there are no doors to measure', () => {
		for (const [unitsPerCm, name] of [[10, 'millimetres'], [1, 'centimetres'], [0.01, 'metres']] as const) {
			const { unit, warnings } = recognise(flat({ unitsPerCm, noArcs: true }), 0);
			expect(unit.name).toBe(name);
			expect(warnings[0]).toMatch(/Check a length you know/);
		}
		// The file says millimetres, but the flat would be 8 cm long.
		expect(recognise(flat({ unitsPerCm: 0.01, noArcs: true }), 4).unit.name).toBe('metres');
	});

	it('lets the user overrule the unit', () => {
		expect(recognise(flat({ unitsPerCm: 10 }), 0, { unitCode: 6 }).unit.name).toBe('metres');
	});
});