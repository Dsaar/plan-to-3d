import { expect, it } from 'vitest';
import { fit, keepMiddle, mainBounds, pan, reveal, toDrawing, toScreen, zoomAt } from './view';

const bounds = { minX: -500, minY: 100, maxX: 500, maxY: 700 };

it('fits the drawing to the middle of the free space, between the buttons and the legend', () => {
	const view = fit(bounds, 800, 600);
	const [topLeft, bottomRight] = [toScreen(view, { x: -500, y: 700 }), toScreen(view, { x: 500, y: 100 })];
	expect(topLeft.x).toBeCloseTo(800 - bottomRight.x);
	expect(topLeft.y - 84).toBeCloseTo(600 - 64 - bottomRight.y);
	expect(topLeft.y).toBeGreaterThanOrEqual(84);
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

it('keeps the middle and the scale when the space for the plan changes', () => {
	const before = { width: 1120, height: 846 };
	const after = { width: 390, height: 500 };
	const chosen = pan(zoomAt(fit(bounds, before.width, before.height), { x: 300, y: 200 }, 3), 40, -25);
	const resized = keepMiddle(chosen, before, after);
	const middle = toDrawing(chosen, { x: before.width / 2, y: before.height / 2 });
	expect(toScreen(resized, middle).x).toBeCloseTo(after.width / 2);
	expect(toScreen(resized, middle).y).toBeCloseTo(after.height / 2);
	expect(resized.scale).toBe(chosen.scale);
});

it('brings a point that went out of sight back, and moves nothing when it is in sight', () => {
	const size = { width: 390, height: 440 };
	const view = fit(bounds, size.width, size.height);
	expect(reveal(view, { x: 0, y: 400 }, size)).toEqual(view);
	const below = toDrawing(view, { x: 200, y: 700 });
	const revealed = reveal(view, below, size);
	expect(toScreen(revealed, below).y).toBeCloseTo(440 - 64);
	expect(toScreen(revealed, below).x).toBeCloseTo(200);
	expect(revealed.scale).toBe(view.scale);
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
