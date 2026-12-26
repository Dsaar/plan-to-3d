import { expect, it } from 'vitest';
import { fit, mainBounds, toScreen, zoomAt } from './view';

const bounds = { minX: -500, minY: 100, maxX: 500, maxY: 700 };

it('fits the drawing to the middle of the screen', () => {
	const middle = toScreen(fit(bounds, 800, 600), { x: 0, y: 400 });
	expect(middle.x).toBeCloseTo(400);
	expect(middle.y).toBeCloseTo(300);
});

it('leaves room around the plan for the sizes beside the outer walls', () => {
	const corner = toScreen(fit({ minX: 0, minY: 0, maxX: 1158, maxY: 1036 }, 500, 600), { x: 0, y: 1036 });
	expect(corner.x).toBeGreaterThan(40);
	expect(corner.y).toBeGreaterThan(40);
});

it('keeps the point under the cursor in place while zooming', () => {
	const view = fit(bounds, 800, 600);
	const point = { x: 123, y: 456 };
	const cursor = toScreen(view, point);
	const after = toScreen(zoomAt(view, cursor, 2.5), point);
	expect(after.x).toBeCloseTo(cursor.x);
	expect(after.y).toBeCloseTo(cursor.y);
});

it('ignores a stray point far away', () => {
	const points = Array.from({ length: 1000 }, (_, i) => ({ x: i, y: i }));
	points.push({ x: -200000, y: -600000 });
	expect(mainBounds(points).minX).toBeGreaterThanOrEqual(0);
});

it('keeps every point when nothing is stray', () => {
	const points = Array.from({ length: 1000 }, (_, i) => ({ x: i, y: i }));
	expect(mainBounds(points)).toEqual({ minX: 0, minY: 0, maxX: 999, maxY: 999 });
});