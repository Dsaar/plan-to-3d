import { expect, it } from 'vitest';
import { isInside } from '../plan/outline';
import { standIn } from './viewpoint';

const loop = (...points: [number, number][]) => ({ outline: points.map(([x, y]) => ({ x, y })), holes: [] });

it('stands in a corner of a plain room, away from the walls', () => {
	const room = loop([0, 0], [400, 0], [400, 300], [0, 300]);
	const { at, towards } = standIn(room, []);
	expect(isInside(room, at)).toBe(true);
	expect(Math.min(at.x, 400 - at.x, at.y, 300 - at.y)).toBeGreaterThanOrEqual(55);
	expect(Math.hypot(at.x - towards.x, at.y - towards.y)).toBeGreaterThan(120);
});

it('looks at the widest window from the other side of the room', () => {
	const room = loop([0, 0], [400, 0], [400, 300], [0, 300]);
	const opening = (at: number, width: number) => ({ at, width, kind: 'window' as const, hasGlass: true, sure: true });
	const wall = (y: number, width: number) =>
		({ from: { x: 0, y }, to: { x: 400, y }, thickness: 20, sure: true, home: true, openings: [opening(200, width)] });
	const { at, towards } = standIn(room, [wall(-10, 60), wall(310, 160)]);
	expect(towards).toEqual({ x: 200, y: 290 });
	expect(at.y).toBeLessThan(100);
});

it('does not look through a wall in an L-shaped room', () => {
	const room = loop([0, 0], [600, 0], [600, 200], [200, 200], [200, 600], [0, 600]);
	const { at, towards } = standIn(room, []);
	for (let part = 0; part <= 1; part += 0.01) {
		expect(isInside(room, { x: at.x + (towards.x - at.x) * part, y: at.y + (towards.y - at.y) * part })).toBe(true);
	}
});

it('still finds a place in a very narrow room', () => {
	const room = loop([0, 0], [500, 0], [500, 60], [0, 60]);
	expect(isInside(room, standIn(room, []).at)).toBe(true);
});