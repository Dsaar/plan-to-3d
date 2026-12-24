import {
	Arc, BlockRecord, Insert, Layer, Line, LwPolyline, LwPolylineVertex, XY, XYZ, type Entity,
} from '@node-projects/acad-ts';
import { describe, expect, it } from 'vitest';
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
});