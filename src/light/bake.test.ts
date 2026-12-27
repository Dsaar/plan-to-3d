import { describe, expect, it } from 'vitest';
import type { Solid } from '../space/solids';
import { bake, openAir, type Baked } from './bake';
import { SURFACE, tilesOf, trace, type Hit } from './tiles';

const fromHalf = (bits: number) => 2 ** ((bits >> 10) - 15) * (1 + (bits & 0x3ff) / 1024);

const box = (x1: number, y1: number, x2: number, y2: number) =>
	({ outline: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }], holes: [] });
const wall = (x1: number, y1: number, x2: number, y2: number, bottom = 0, top = 260): Solid =>
	({ element: null, look: 'wall', prisms: [{ shape: box(x1, y1, x2, y2), bottom, top }] });
const LEFT = box(0, 0, 300, 300);
const RIGHT = box(310, 0, 610, 300);

/**
 * Two rooms of 3 x 3 m with 10 cm between them. The left one has a window in the west.
 * With these sizes, one row of probes falls right inside the wall of 10 cm.
 */
const ROOMS: Solid[] = [
	wall(-40, -30, 640, 0), wall(-40, 300, 640, 330), wall(610, 0, 640, 300), wall(300, 0, 310, 300),
	wall(-40, 0, 0, 100), wall(-40, 200, 0, 300), wall(-40, 100, 0, 200, 0, 100), wall(-40, 100, 0, 200, 220, 260),
	...[LEFT, RIGHT].flatMap((shape): Solid[] => [
		{ element: null, look: 'floor', prisms: [{ shape, bottom: 0, top: 0 }] },
		{ element: null, look: 'ceiling', prisms: [{ shape, bottom: 260, top: 260 }] },
	]),
];

describe('following a ray', () => {
	const tiles = tilesOf(ROOMS, true);
	/** Looks from a point on the plan, in cm. */
	function look(x: number, y: number, height: number, dx: number, dy: number, up: number): Hit {
		const hit: Hit = { surface: -1, side: -1, distance: -1 };
		const length = Math.hypot(dx, dy, up);
		trace(tiles, (x - tiles.min.x) / 5, (y - tiles.min.y) / 5, height / 5, dx / length, dy / length, up / length, hit);
		return hit;
	}

	it('stops at a wall, at the right distance', () => {
		const { surface, side, distance } = look(150, 150, 130, 1, 0, 0);
		expect([surface, side]).toEqual([SURFACE.wall, 1]);
		// 1.5 m, and a wall can be one tile thicker here than it really is.
		expect(Math.abs(distance * 5 - 150)).toBeLessThanOrEqual(5);
	});

	it('goes out through the window, but not below or above it', () => {
		expect(look(150, 150, 150, -1, 0, 0.1).surface).toBe(SURFACE.sky);
		expect(look(150, 150, 60, -1, 0, 0).surface).toBe(SURFACE.wall);
		expect(look(150, 150, 240, -1, 0, 0).surface).toBe(SURFACE.wall);
	});

	it('does not slip past a closed door of 4 cm, wherever it stands', () => {
		for (let x = 150; x < 155; x += 0.5) {
			const door: Solid = { element: null, look: 'door', prisms: [{ shape: box(x, 0, x + 4, 300), bottom: 0, top: 220 }] };
			const map = tilesOf([...ROOMS, door], true);
			const hit: Hit = { surface: -1, side: -1, distance: -1 };
			trace(map, (50 - map.min.x) / 5, (150 - map.min.y) / 5, 26, 1, 0, 0, hit);
			expect(hit.surface).toBe(SURFACE.door);
		}
	});

	it('ends on the floor and on the ceiling', () => {
		expect(look(150, 150, 130, 0.1, 0.1, -1)).toMatchObject({ surface: SURFACE.wood, side: 4 });
		expect(look(150, 150, 130, 0.1, 0.1, 1)).toMatchObject({ surface: SURFACE.ceiling, side: 5 });
	});
});

describe('the map of the building', () => {
	it('refuses a plan that is far too big, such as one read in the wrong unit', () => {
		const far = (metres: number) => [...ROOMS, wall(metres * 100, metres * 100, metres * 100 + 300, metres * 100 + 20)];
		expect(() => tilesOf(far(100), true)).not.toThrow();
		expect(() => tilesOf(far(500), true)).toThrow('of this size');
	});

	it('refuses a plan without any walls', () => {
		expect(() => tilesOf([], true)).toThrow('of this size');
	});
});

describe('the calculated light', () => {
	const request = { sun: { x: -0.7, y: 0, up: Math.sqrt(0.51) }, sunColour: [7, 7, 7] as [number, number, number] };
	const light = (hasWindow: boolean, hasRoof = true) => bake({
		solids: ROOMS, hasRoof, ...request, rooms: [{ id: 'left', shape: LEFT, hasWindow: true }, { id: 'right', shape: RIGHT, hasWindow }],
	});

	it('comes in through the window and does not leak through a 10 cm wall', () => {
		const { left, right } = light(true).brightness;
		expect(left).toBeGreaterThan(0.05);
		expect(right).toBeLessThan(left / 100);
	});

	/** The first number of a probe: how much light there is in total. Half way up the wall. */
	const amountsOf = ({ atlas, min, resolution: [nx, ny, nz] }: Baked) => Array.from({ length: nx * nz }, (_, i) => {
		const [column, row] = [i % nx, Math.floor(i / nx)];
		return { x: min.x + (column + 0.5) * 25, y: min.y + (row + 0.5) * 25, amount: fromHalf(atlas[(((nz - row) * ny + 4) * nx + column) * 4]) };
	});

	it('has no dark spots beside a wall, where a probe would be inside the wall', () => {
		const beside = amountsOf(light(true)).filter(({ x, y }) => y > 225 && y < 275 && ((x > -12.5 && x < 37.5) || (x > 262.5 && x < 305)));
		expect(beside.length).toBeGreaterThanOrEqual(6);
		const amounts = beside.map(({ amount }) => amount);
		expect(Math.min(...amounts)).toBeGreaterThan(0.3 * Math.max(...amounts));
	});

	it('does not leak in at the corners, where two walls meet', () => {
		// The corners of a room also use the probes up to 25 cm inside its walls.
		const dark = amountsOf(light(true)).filter(({ x, y }) => x > 330 && x < 632 && y > -22 && y < 322);
		expect(Math.max(...dark.map(({ amount }) => amount))).toBeLessThan(0.05);
	});

	it('is in the right place: the same on both sides of a window in the middle', () => {
		const amounts = amountsOf(light(true)).filter(({ x, y }) => x > 25 && x < 50 && y > 0 && y < 300).map(({ amount }) => amount);
		expect(amounts).toHaveLength(12);
		amounts.forEach((amount, i) => expect(Math.abs(amount / amounts[11 - i] - 1)).toBeLessThan(0.12));
	});

	it('is much weaker in a room than without a roof', () => {
		expect(light(true, false).brightness.left).toBeGreaterThan(3 * light(true).brightness.left);
	});

	it('comes from a lamp in a room without a window', () => {
		expect(light(false).brightness.right).toBeGreaterThan(0.05);
	});

	it('has the size that three.js expects: seven blocks, each with a spare slice at both ends', () => {
		const { atlas, resolution: [nx, ny, nz] } = light(true);
		expect(atlas).toHaveLength(nx * ny * (nz + 2) * 7 * 4);
		expect(openAir()).toHaveLength(3 * 7 * 4);
	});
});
