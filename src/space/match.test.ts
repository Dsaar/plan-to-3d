import { Mesh, Raycaster, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { addOpening, changeRoom, moveWall, removeWall, setThickness } from '../edit/edits';
import { allWalls, startModel, type EditWall, type Model } from '../edit/model';
import { mergeShapes, pointsInside, solidOf } from '../plan/outline';
import { findRooms } from '../plan/rooms';
import { lengthOf, local, pointOn, type Wall } from '../plan/walls';
import { CEILING, OPENING_HEIGHTS, PARAPET } from './heights';
import { elementHit, geometryOf, meshesOf, toPlan, toSpace } from './meshes';
import { highlightOf, solidsOf } from './solids';

/*
 * These tests measure the finished 3D triangles, turn the result back into plan
 * coordinates and compare it with the model that the 2D view draws.
 */

/** Far from zero, like a real drawing. */
const ORIGIN = { x: -3500, y: -2500 };

const opening = (at: number, width: number, kind: 'door' | 'window' | 'passage'): Wall['openings'][0] =>
	({ at, width, kind, hasGlass: kind === 'window', sure: true });

/** Two rooms side by side, and a balcony with parapets below the left one. `turn` rotates the whole flat. */
function flat(turn = 0): Model {
	const at = (x: number, y: number) =>
		({ x: ORIGIN.x + x * Math.cos(turn) - y * Math.sin(turn), y: ORIGIN.y + x * Math.sin(turn) + y * Math.cos(turn) });
	const wall = (x1: number, y1: number, x2: number, y2: number, thickness: number, openings: Wall['openings'] = []): Wall =>
		({ from: at(x1, y1), to: at(x2, y2), thickness, sure: true, openings, home: true });
	const walls = [
		wall(0, 0, 720, 0, 20, [opening(150, 180, 'door'), opening(600, 100, 'window')]),
		wall(720, 0, 720, 320, 30), wall(720, 320, 0, 320, 20), wall(0, 320, 0, 0, 20),
		wall(420, 0, 420, 320, 10, [opening(100, 80, 'door'), opening(230, 90, 'passage')]),
	];
	const parapets = [wall(0, 0, 0, -200, 15), wall(0, -200, 420, -200, 15), wall(420, -200, 420, 0, 15)];
	const rooms = findRooms([...walls, ...parapets], []).map((room) => ({ ...room, home: true }));
	const model = startModel({ walls, parapets, rooms });
	const balcony = model.rooms.find(({ outline }) => outline.some((p) => local(walls[0], p).across < -20))!;
	balcony.kind = 'balcony';
	return model;
}

/** Every corner of every triangle, back in cm on the plan. */
function points(geometry: BufferGeometry) {
	const position = geometry.getAttribute('position');
	return Array.from({ length: position.count }, (_, i) => {
		const p = new Vector3().fromBufferAttribute(position, i);
		return { ...toPlan(p, ORIGIN), height: p.y * 100 };
	});
}

function volume(geometry: BufferGeometry): number {
	const position = geometry.getAttribute('position');
	let sum = 0;
	for (let i = 0; i < position.count; i += 3) {
		const [a, b, c] = [0, 1, 2].map((j) => new Vector3().fromBufferAttribute(position, i + j));
		sum += a.dot(b.cross(c)) / 6;
	}
	return sum;
}

/** The area seen from above, in m². */
function floorArea(geometry: BufferGeometry): number {
	const all = points(geometry);
	let sum = 0;
	for (let i = 0; i < all.length; i += 3) {
		const [a, b, c] = all.slice(i, i + 3);
		sum += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
	}
	return sum / 10_000;
}

function range(values: number[]): [number, number] {
	return [Math.min(...values), Math.max(...values)];
}

const meshesIn = (model: Model) => meshesOf(solidsOf(model), ORIGIN).children as Mesh[];

function expectSame(model: Model) {
	const all = allWalls(model);
	const meshes = meshesIn(model);
	const partsOf = (id: string, looks: string[]) =>
		meshes.filter(({ userData }) => userData.element?.id === id && looks.includes(userData.look));

	for (const wall of all) {
		const isParapet = model.parapets.includes(wall);
		const [mesh, ...more] = partsOf(wall.id, ['wall', 'otherWall', 'unsureWall', 'parapet']);
		expect(more).toEqual([]);
		// The shape that the 2D plan highlights: the centre line by the thickness.
		const marked = points(geometryOf(highlightOf(model, { kind: 'wall', id: wall.id }), ORIGIN));
		const [start, end] = range(marked.map((p) => local(wall, p).along));
		expect(start).toBeCloseTo(0, 1);
		expect(end).toBeCloseTo(lengthOf(wall), 1);
		for (const list of [marked, points(mesh.geometry)]) {
			const [left, right] = range(list.map((p) => local(wall, p).across));
			expect(right - left).toBeCloseTo(wall.thickness, 1);
			expect(left + right).toBeCloseTo(0, 1);
			expect(range(list.map((p) => p.height))).toEqual([near(0), near(isParapet ? PARAPET : CEILING)]);
		}
		for (const o of wall.openings) expect(holeIn(meshes, wall, o)).toEqual(expected(o));
	}
	for (const room of model.rooms) {
		const floors = partsOf(room.id, ['floor', 'balconyFloor', 'otherFloor', 'openFloor']);
		expect(floors).toHaveLength(1);
		expect(floorArea(floors[0].geometry)).toBeCloseTo(room.area, 3);
	}
	// The walls together fill exactly the 2D shape, minus the holes. So no two of them take up the same place.
	const ground = (walls: EditWall[]) => floorArea(geometryOf(
		mergeShapes(walls.map((wall) => ({ outline: solidOf(wall, all), holes: [] }))).map((shape) => ({ shape, bottom: 0, top: 0 })), ORIGIN));
	const holes = model.walls.flatMap(({ thickness, openings }) => openings.map(({ width, kind }) =>
		(width * thickness * (OPENING_HEIGHTS[kind].top - OPENING_HEIGHTS[kind].bottom)) / 1e6));
	const expectedVolume = (ground(model.walls) * CEILING + (ground(all) - ground(model.walls)) * PARAPET) / 100 - holes.reduce((a, b) => a + b, 0);
	const built = meshes.filter(({ userData }) => userData.element?.kind === 'wall').reduce((sum, { geometry }) => sum + volume(geometry), 0);
	expect(built).toBeCloseTo(expectedVolume, 2);
}

const expected = ({ at, width, kind }: Wall['openings'][0]) => {
	const { bottom, top } = OPENING_HEIGHTS[kind];
	return { start: near(at - width / 2), end: near(at + width / 2), bottom: near(bottom), top: near(top) };
};
const near = (value: number) => expect.closeTo(value, 1);

/** Finds the edges of a hole the way you would with a tape: from its middle outwards, until something solid is in the way. */
function holeIn(meshes: Mesh[], wall: Wall, { at, kind }: Wall['openings'][0]) {
	const solid = meshes.filter(({ userData }) => userData.element?.kind === 'wall' || userData.look === 'floor');
	const { bottom, top } = OPENING_HEIGHTS[kind];
	const from = toSpace(pointOn(wall, at), (bottom + top) / 2, ORIGIN);
	const forward = toSpace(pointOn(wall, at + 100), (bottom + top) / 2, ORIGIN).sub(from).normalize();
	const reach = (direction: Vector3) => new Raycaster(from, direction).intersectObjects(solid)[0]?.distance * 100;
	const middle = (bottom + top) / 2;
	return {
		start: at - reach(forward.clone().negate()), end: at + reach(forward),
		bottom: middle - reach(new Vector3(0, -1, 0)), top: middle + reach(new Vector3(0, 1, 0)),
	};
}

describe('the 3D view has the same measurements as the plan', () => {
	it('as it was read', () => expectSame(flat()));

	it('at an odd angle', () => expectSame(flat(0.4)));

	it('after moving a wall', () => {
		const model = flat();
		const moved = moveWall(model, model.walls[4].id, 37).model;
		expect(moved).not.toBe(model);
		expectSame(moved);
	});

	it('after changing a thickness', () => {
		const model = flat();
		expectSame(setThickness(model, model.walls[4].id, 26).model);
	});

	it('after adding a window', () => {
		const model = flat();
		const { model: next, added } = addOpening(model, model.walls[2].id, 200, 'window');
		expectSame(next);
		expect(meshesIn(next).some(({ userData }) => userData.element?.id === added && userData.look === 'glass')).toBe(true);
	});
});

it('selects the room wherever you click on its floor, and not the plate below it', () => {
	const model = flat();
	const building = meshesOf(solidsOf(model), ORIGIN);
	for (const room of model.rooms) {
		for (const { p } of pointsInside(room)) {
			// Straight down from high above, as in the view from above.
			const ray = new Raycaster(toSpace(p, 3000, ORIGIN), new Vector3(0, -1, 0));
			expect(elementHit(ray, building)?.element).toEqual({ kind: 'room', id: room.id });
		}
	}
});

it('has nothing at the same height as a floor, because that flickers on a real graphics card', () => {
	const model = flat();
	const building = meshesOf(solidsOf(model), ORIGIN);
	for (const room of model.rooms) {
		for (const { p } of pointsInside(room)) {
			const ray = new Raycaster(toSpace(p, 3000, ORIGIN), new Vector3(0, -1, 0));
			const [floor, ...below] = ray.intersectObjects(building.children);
			for (const { distance } of below) expect(distance - floor.distance).toBeGreaterThan(0.005);
		}
	}
});

describe('what the 3D view shows', () => {
	const looksOf = (model: Model, id: string) => meshesIn(model).filter(({ userData }) => userData.element?.id === id).map(({ userData }) => userData.look);

	it('puts a ceiling over a room, but not over a balcony', () => {
		const model = flat();
		const [room, balcony] = (['room', 'balcony'] as const).map((kind) => model.rooms.find((r) => r.kind === kind)!);
		expect(looksOf(model, room.id)).toEqual(['floor', 'ceiling']);
		expect(looksOf(model, balcony.id)).toEqual(['balconyFloor']);
	});

	it('leaves an open gap empty', () => {
		const model = flat();
		// Only the piece of floor in it.
		expect(looksOf(model, model.walls[4].openings[1].id)).toEqual(['floor']);
	});

	it('does not show a room that is no longer closed as if it were finished', () => {
		const model = flat();
		const open = removeWall(model, model.walls[1].id).model;
		expect(open.lost).toHaveLength(1);
		expect(looksOf(open, open.lost[0].id)).toEqual([]);
		expect(meshesIn(open).map(({ userData }) => userData.look)).toContain('openFloor');
	});

	it('shows a room outside the apartment without a ceiling', () => {
		const model = flat();
		const { id } = model.rooms.find(({ kind }) => kind === 'room')!;
		expect(looksOf(changeRoom(model, id, { home: false }).model, id)).toEqual(['otherFloor']);
	});
});