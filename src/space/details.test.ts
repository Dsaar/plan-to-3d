import { Raycaster, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { moveWall, removeWall, setWidth } from '../edit/edits';
import type { Model } from '../edit/model';
import { isInside } from '../plan/outline';
import { local, pointOn } from '../plan/walls';
import { flat, ORIGIN, points, range } from './flat.sample';
import { OPENING_HEIGHTS } from './heights';
import { meshesOf, toSpace } from './meshes';
import { solidsOf } from './solids';

/* Frames and skirting boards are extras. These tests check that they never change what the plan says. */

const meshesIn = (model: Model) => meshesOf(solidsOf(model), ORIGIN).children as Mesh[];
const EXTRAS = ['frame', 'sill', 'handle', 'skirting', 'glass', 'door'];

function expectInsideOpenings(model: Model) {
	const meshes = meshesIn(model);
	for (const wall of model.walls) {
		for (const { id, at, width, kind } of wall.openings) {
			const parts = meshes.filter(({ userData }) => userData.element?.id === id && EXTRAS.includes(userData.look)).flatMap(({ geometry }) => points(geometry));
			if (kind === 'passage') {
				expect(parts).toEqual([]);
				continue;
			}
			// Together they fill the opening from side to side, and nothing sticks out of it.
			const [start, end] = range(parts.map((p) => local(wall, p).along));
			expect(start).toBeCloseTo(at - width / 2, 1);
			expect(end).toBeCloseTo(at + width / 2, 1);
			const [low, high] = range(parts.map(({ height }) => height));
			expect(low).toBeCloseTo(OPENING_HEIGHTS[kind].bottom, 1);
			expect(high).toBeCloseTo(OPENING_HEIGHTS[kind].top, 1);
		}
	}
}

describe('frames, sills and doors are exactly as wide and high as the opening', () => {
	it('as it was read', () => expectInsideOpenings(flat()));

	it('at an odd angle', () => expectInsideOpenings(flat(0.4)));

	it('after making a window wider', () => {
		const model = flat();
		const { model: next } = setWidth(model, model.walls[0].openings[1].id, 140);
		expect(next).not.toBe(model);
		expectInsideOpenings(next);
	});
});

describe('skirting boards', () => {
	const boardsIn = (model: Model) => meshesIn(model).filter(({ userData }) => userData.look === 'skirting' && userData.element.kind === 'room');

	it('lie against the walls inside each room, also after moving a wall', () => {
		const model = flat(0.4);
		for (const plan of [model, moveWall(model, model.walls[4].id, 37).model]) {
			const rooms = plan.rooms.filter(({ kind }) => kind === 'room');
			expect(boardsIn(plan)).toHaveLength(rooms.length);
			for (const { geometry, userData } of boardsIn(plan)) {
				const room = rooms.find(({ id }) => id === userData.element.id)!;
				const middle = { x: room.outline.reduce((sum, p) => sum + p.x, 0) / room.outline.length, y: room.outline.reduce((sum, p) => sum + p.y, 0) / room.outline.length };
				for (const p of points(geometry)) {
					// Pull each corner 1 mm to the middle, because points right on the edge can go either way.
					const length = Math.hypot(middle.x - p.x, middle.y - p.y);
					expect(isInside(room, { x: p.x + (0.1 * (middle.x - p.x)) / length, y: p.y + (0.1 * (middle.y - p.y)) / length })).toBe(true);
				}
			}
		}
	});

	it('leave doors and open gaps free, and run on under a window', () => {
		const model = flat(0.4);
		for (const wall of model.walls) {
			for (const { at, kind } of wall.openings) {
				// Walk through the opening just above the floor, from one side to the other.
				const [from, to] = [60, -60].map((across) => toSpace(pointOn(wall, at, across), 4, ORIGIN));
				const hits = new Raycaster(from, to.sub(from).normalize(), 0, 1.2).intersectObjects(boardsIn(model));
				expect(hits.length > 0, `${kind} at ${at}`).toBe(kind === 'window');
			}
		}
	});

	it('are left out in a room that is no longer closed', () => {
		const model = flat();
		expect(boardsIn(removeWall(model, model.walls[1].id).model)).toHaveLength(boardsIn(model).length - 1);
	});
});