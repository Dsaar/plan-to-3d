import {
	Arc, AttributeEntity, BlockRecord, Insert, Layer, Line, LwPolyline, LwPolylineVertex, MLine, MLineSegment, MLineVertex,
	Polyline2D, Solid, Vertex2D, XY, XYZ, type Entity,
} from '@node-projects/acad-ts';
import { describe, expect, it } from 'vitest';
import { findDoorSwings } from '../plan/doorSwings';
import { flatten } from './flatten';

function block(name: string, ...entities: Entity[]) {
	const record = new BlockRecord(name);
	for (const entity of entities) record.entities.add(entity);
	return record;
}

function line(x1: number, y1: number, x2: number, y2: number) {
	const entity = new Line();
	entity.startPoint = new XYZ(x1, y1, 0);
	entity.endPoint = new XYZ(x2, y2, 0);
	return entity;
}

function insert(target: BlockRecord, options: Partial<Insert> = {}) {
	return Object.assign(new Insert(target), options);
}

function expectPoints(actual: { x: number; y: number }[], expected: [number, number][]) {
	expect(actual).toHaveLength(expected.length);
	expected.forEach(([x, y], i) => {
		expect(actual[i].x).toBeCloseTo(x, 6);
		expect(actual[i].y).toBeCloseTo(y, 6);
	});
}

describe('flatten', () => {
	const door = () => block('door', line(0, 0, 80, 10));

	it('places a symbol: scale, then rotate, then move', () => {
		const placed = insert(door(), { insertPoint: new XYZ(100, 200, 0), rotation: Math.PI / 2, xScale: 2 });
		const { strokes } = flatten(block('plan', placed));
		expectPoints(strokes[0].points, [[100, 200], [90, 360]]);
	});

	it('mirrors a symbol that is stored as seen from below', () => {
		const placed = insert(door(), { insertPoint: new XYZ(100, 200, 0), normal: new XYZ(0, 0, -1) });
		const { strokes } = flatten(block('plan', placed));
		expectPoints(strokes[0].points, [[-100, 200], [-180, 210]]);
	});

	it('places symbols inside symbols', () => {
		const inner = insert(door(), { insertPoint: new XYZ(10, 0, 0) });
		const outer = insert(block('unit', inner), { insertPoint: new XYZ(0, 5, 0), rotation: Math.PI });
		const { strokes } = flatten(block('plan', outer));
		expectPoints(strokes[0].points, [[-10, 5], [-90, -5]]);
	});

	it('gives layer 0 content the layer of the symbol', () => {
		const placed = insert(door());
		placed.layer = new Layer('Doors');
		expect(flatten(block('plan', placed)).strokes[0].layer).toBe('Doors');
	});

	it('leaves out hidden layers and says so', () => {
		const hidden = line(0, 0, 1, 1);
		hidden.layer = Object.assign(new Layer('Off'), { isOn: false });
		const result = flatten(block('plan', hidden, line(0, 0, 5, 5)));
		expect(result.strokes).toHaveLength(1);
		expect(result.hidden).toBe(1);
	});

	it('runs arcs counter-clockwise past zero degrees', () => {
		const arc = Object.assign(new Arc(), {
			center: new XYZ(0, 0, 0), radius: 10, startAngle: (3 * Math.PI) / 2, endAngle: Math.PI / 2,
		});
		const { points } = flatten(block('plan', arc)).strokes[0];
		expectPoints([points[0], points[points.length / 2 - 0.5], points[points.length - 1]], [[0, -10], [10, 0], [0, 10]]);
	});

	it('bends a polyline where it has a bulge', () => {
		const start = new LwPolylineVertex(new XY(0, 0));
		start.bulge = 1; // a half circle
		const polyline = new LwPolyline();
		polyline.vertices.push(start, new LwPolylineVertex(new XY(10, 0)));
		const { points } = flatten(block('plan', polyline)).strokes[0];
		expect(Math.min(...points.map((p) => p.y))).toBeCloseTo(-5, 6);
		expectPoints([points[0], points[points.length - 1]], [[0, 0], [10, 0]]);
	});

	it('keeps the swing of a door that is drawn as one polyline', () => {
		// The panel goes up from the hinge at (0, 0), and the quarter circle comes down to (90, 0).
		const corners = [[0, 0, 0], [0, 90, -Math.tan(Math.PI / 8)], [90, 0, 0]].map(([x, y, bulge]) =>
			Object.assign(new LwPolylineVertex(new XY(x, y)), { bulge }));
		const polyline = new LwPolyline();
		polyline.vertices.push(...corners);
		const { strokes } = flatten(block('plan', polyline));
		expect(strokes.map(({ type }) => type)).toEqual(['LWPOLYLINE', 'ARC']);
		expect(findDoorSwings(strokes)).toMatchObject([{ closed: [{ x: 90, y: 0 }] }]);
	});

	it('reads the old kind of polyline', () => {
		const corners = [[0, 0], [50, 0], [50, 20]].map(([x, y]) => new Vertex2D(new XYZ(x, y, 0)));
		const { strokes, notDrawn } = flatten(block('plan', new Polyline2D(corners)));
		expectPoints(strokes[0].points, [[0, 0], [50, 0], [50, 20]]);
		expect(notDrawn).toEqual({});
	});

	it('reads both lines of a multiline, and the gap for a door in it', () => {
		const vertex = (x: number, breaks: number[]) => Object.assign(new MLineVertex(), {
			position: new XYZ(x, 0, 0), miter: new XYZ(0, 1, 0),
			segments: [10, -10].map((offset) => Object.assign(new MLineSegment(), { parameters: [offset, 0, ...breaks] })),
		});
		const wall = new MLine();
		wall.vertices.push(vertex(0, [100, 190]), vertex(400, []));
		const { strokes } = flatten(block('plan', wall));
		expect(strokes).toHaveLength(4);
		expectPoints(strokes[0].points, [[0, 10], [100, 10]]);
		expectPoints(strokes[3].points, [[190, -10], [400, -10]]);
	});

	it('reads a filled shape, whose corners are stored in a zigzag', () => {
		const column = new Solid(new XYZ(0, 0, 0), new XYZ(30, 0, 0), new XYZ(0, 40, 0), new XYZ(30, 40, 0));
		expectPoints(flatten(block('plan', column)).fills[0].loops[0], [[0, 0], [30, 0], [30, 40], [0, 40]]);
	});

	it('reads a room name that is filled in on a symbol', () => {
		const tag = insert(block('room tag'), { insertPoint: new XYZ(5, 5, 0) });
		tag.attributes.push(Object.assign(new AttributeEntity(), { value: 'Kitchen', insertPoint: new XYZ(100, 200, 0) }));
		expect(flatten(block('plan', tag)).labels).toMatchObject([{ text: 'Kitchen', at: { x: 100, y: 200 } }]);
	});

	it('repeats a symbol in rows and columns', () => {
		const chairs = insert(door(), { columnCount: 3, columnSpacing: 100, rowCount: 2, rowSpacing: 50 });
		const starts = flatten(block('plan', chairs)).strokes.map(({ points }) => [points[0].x, points[0].y]);
		expect(starts).toEqual([[0, 0], [100, 0], [200, 0], [0, 50], [100, 50], [200, 50]]);
	});
});