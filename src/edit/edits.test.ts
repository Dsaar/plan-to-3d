import { describe, expect, it } from 'vitest';
import { findRooms } from '../plan/rooms';
import { lengthOf, type Wall } from '../plan/walls';
import {
	addOpening, changeRoom, dragItem, moveOpening, moveWall, removeOpening, removeWall, setKind, setThickness, setWidth,
} from './edits';
import { record, redo, startHistory, undo } from './history';
import { allWalls, findOpening, findWall, startModel, withWalls, type Model } from './model';

const wall = (x1: number, y1: number, x2: number, y2: number, thickness = 20, openings: Wall['openings'] = []): Wall =>
	({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, thickness, sure: true, openings, home: true });
const opening = (at: number, width: number, kind: 'door' | 'window'): Wall['openings'][0] =>
	({ at, width, kind, hasGlass: kind === 'window', sure: false });

/**
 *   +---- north ----+-----------+   720 x 320 between the centre lines
 *   |     A       middle   B    |   the middle wall is 10 thick, at x = 420,
 *   +---- south ----+-----------+   and has a door from y = 110 to y = 190
 */
function twoRooms(turn = 0): Model {
	const rotate = ({ x, y }: { x: number; y: number }) =>
		({ x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) });
	const walls = [
		wall(0, 0, 720, 0, 20, [opening(100, 100, 'window'), opening(600, 100, 'window')]),
		wall(720, 0, 720, 320), wall(720, 320, 0, 320), wall(0, 320, 0, 0),
		wall(420, 0, 420, 320, 10, [opening(150, 80, 'door')]),
	].map((w) => ({ ...w, from: rotate(w.from), to: rotate(w.to) }));
	const rooms = findRooms(walls, []).sort((a, b) => b.area - a.area)
		.map((room, i) => ({ ...room, name: 'AB'[i], home: true }));
	return startModel({ walls, parapets: [], rooms });
}

const [SOUTH, EAST, NORTH, WEST, MIDDLE] = [0, 1, 2, 3, 4];
const idOf = (model: Model, wall: number) => model.walls[wall].id;
const doorOf = (model: Model) => model.walls[MIDDLE].openings[0];
const areas = (model: Model) => model.rooms.map(({ name, area }) => `${name} ${area.toFixed(2)}`);

describe('rooms after an edit', () => {
	it('stay exactly the same when nothing changed', () => {
		const model = twoRooms();
		expect(withWalls(model, allWalls(model)).rooms).toMatchObject(model.rooms);
	});

	it('come back with their name and id when the walls close again', () => {
		const model = twoRooms();
		const open = removeWall(model, idOf(model, WEST)).model;
		expect(areas(open)).toEqual(['B 8.55']);
		expect(open.lost.map(({ name }) => name)).toEqual(['A']);
		const closed = withWalls(open, allWalls(model));
		expect(closed.rooms).toMatchObject(model.rooms);
		expect(closed.lost).toEqual([]);
	});

	it('become one room when the wall between them goes', () => {
		const model = twoRooms();
		// 700 x 300 cm.
		expect(areas(removeWall(model, idOf(model, MIDDLE)).model)).toEqual(['A / B 21.00']);
	});

	it('are marked when a room and a balcony become one, so nobody trusts the area', () => {
		const { walls, rooms } = twoRooms();
		const model = startModel({ walls, parapets: [], rooms: [rooms[0], { ...rooms[1], kind: 'balcony' }] });
		expect(removeWall(model, idOf(model, MIDDLE)).model.rooms).toMatchObject([{ mixed: true }]);
		expect(moveWall(model, idOf(model, MIDDLE), 10).model.rooms.map(({ mixed }) => mixed)).toEqual([false, false]);
	});

	it('keep their own name when a neighbour takes most of their space', () => {
		const model = twoRooms();
		// 285 cm wide becomes 35 cm. The windows would block this, so they go first.
		const bare = model.walls[SOUTH].openings.reduce((m, { id }) => removeOpening(m, id).model, model);
		expect(areas(moveWall(bare, idOf(model, MIDDLE), -250).model)).toEqual(['A 19.65', 'B 1.05']);
	});
});

describe('moving a wall', () => {
	// The middle wall points up, so a positive distance goes to the left.
	it.each([0, 0.4, -2])('changes both rooms by exactly the strip it moved over, turned by %f', (turn) => {
		const model = twoRooms(turn);
		expect(areas(model)).toEqual(['A 12.15', 'B 8.55']);
		const moved = moveWall(model, idOf(model, MIDDLE), -50).model;
		// 50 x 300 cm = 1.5 m².
		expect(areas(moved)).toEqual(['A 13.65', 'B 7.05']);
		expect(doorOf(moved)).toEqual(doorOf(model));
		expect(moved.walls[MIDDLE]).toMatchObject({ edited: true, sure: true });
	});

	it('stretches the walls that meet it, and leaves their openings where they are', () => {
		const model = twoRooms();
		// The west wall points down, so a positive distance goes to the right.
		const moved = moveWall(model, idOf(model, WEST), -30).model;
		expect(moved.walls.map((w) => Math.round(lengthOf(w)))).toEqual([750, 320, 750, 320, 320]);
		// 30 cm further from the start of the wall, but at the same place in the building.
		expect(moved.walls[SOUTH].openings.map(({ at }) => at)).toEqual([130, 630]);
		expect(areas(moved)).toEqual(['A 13.05', 'B 8.55']);
	});

	it('does not touch the ends of a wall that it only meets halfway', () => {
		const model = twoRooms();
		const moved = moveWall(model, idOf(model, MIDDLE), -50).model;
		expect(moved.walls.slice(0, 4)).toEqual(model.walls.slice(0, 4));
	});

	it('stops before a window, and says why', () => {
		const model = twoRooms();
		const { model: moved, notice } = moveWall(model, idOf(model, MIDDLE), -200);
		expect(notice).toMatch(/window in the way/);
		// The window starts at 550 and the wall is 5 cm thick on that side.
		expect(moved.walls[MIDDLE].from.x).toBeGreaterThan(544);
		expect(moved.walls[MIDDLE].from.x).toBeLessThan(545.2);
	});

	it('stops before a parallel wall', () => {
		const model = twoRooms();
		const bare = model.walls[SOUTH].openings.reduce((m, { id }) => removeOpening(m, id).model, model);
		const { model: moved, notice } = moveWall(bare, idOf(model, MIDDLE), -1000);
		expect(notice).toMatch(/another wall/);
		// The east wall starts at 710 and the wall is 5 cm thick on that side. No slit is left.
		expect(moved.walls[MIDDLE].from.x).toBeCloseTo(705, 2);
		// Room B is squeezed out, and room A now covers its place.
		expect(areas(moved)).toEqual(['A / B 20.70']);
	});

	it('moves the pieces of one straight wall together', () => {
		const { walls, rooms } = twoRooms();
		const [south] = walls;
		// The south wall in two pieces, joined halfway room A, where no wall crosses.
		const pieces = [{ ...south, to: { x: 250, y: 0 }, openings: [] }, { ...south, from: { x: 250, y: 0 }, thickness: 30, openings: [] }];
		const model = startModel({ walls: [...pieces, ...walls.slice(1)], parapets: [], rooms });
		const moved = moveWall(model, model.walls[0].id, -40).model;
		expect(moved.walls.slice(0, 2).map(({ from }) => from.y)).toEqual([-40, -40]);
		expect(moved.lost).toEqual([]);
	});

	it('takes a drag in any direction, and only uses the part across the wall', () => {
		const model = twoRooms();
		const moved = dragItem(model, idOf(model, MIDDLE), { x: 420, y: 200 }, { x: 440.3, y: 290 }).model;
		expect(moved.walls[MIDDLE].from).toEqual({ x: 440, y: 0 });
	});
});

describe('changing the thickness', () => {
	it('keeps the centre line, and takes half from the room on each side', () => {
		const model = twoRooms();
		const thick = setThickness(model, idOf(model, MIDDLE), 30).model;
		expect(lengthOf(thick.walls[MIDDLE])).toBe(320);
		// 10 cm x 300 cm less on both sides.
		expect(areas(thick)).toEqual(['A 11.85', 'B 8.25']);
	});

	it('refuses sizes that make no sense, and leaves the plan alone', () => {
		const model = twoRooms();
		for (const thickness of [NaN, 0, 300]) {
			expect(setThickness(model, idOf(model, MIDDLE), thickness)).toMatchObject({ model, notice: expect.stringMatching(/5 to 80/) });
		}
	});

	it('refuses to cover a door in the next wall', () => {
		const model = twoRooms();
		// Move the door against the south wall first.
		const low = moveOpening(model, doorOf(model).id, -500).model;
		expect(doorOf(low).at).toBe(50);
		expect(setThickness(low, idOf(model, SOUTH), 40).notice).toMatch(/door or a window in the way/);
	});
});

describe('doors and windows', () => {
	it('adds one where the user clicks, set by the user and not a guess', () => {
		const model = twoRooms();
		const { model: next, added } = addOpening(model, idOf(model, NORTH), 200, 'window');
		expect(findOpening(next, added!)!.opening).toMatchObject({ at: 200, width: 100, kind: 'window', sure: true, edited: true });
		expect(next.rooms).toBe(model.rooms);
	});

	it('moves a new one out of the corner', () => {
		const model = twoRooms();
		const { model: next, added } = addOpening(model, idOf(model, NORTH), 15, 'door');
		// The corner ends at 10, and the door is 80 wide.
		expect(findOpening(next, added!)!.opening.at).toBe(50);
	});

	it('refuses one on top of another, and one in a parapet', () => {
		const model = twoRooms();
		expect(addOpening(model, idOf(model, MIDDLE), 150, 'door')).toMatchObject({ model, notice: expect.stringMatching(/no room/) });
		const { walls, rooms } = model;
		const balcony = startModel({ walls, parapets: [wall(0, -200, 700, -200)], rooms });
		expect(addOpening(balcony, balcony.parapets[0].id, 100, 'door').notice).toMatch(/parapet/);
	});

	it('slides one along its wall, up to the corner or the next opening', () => {
		const model = twoRooms();
		expect(doorOf(moveOpening(model, doorOf(model).id, 20).model).at).toBe(170);
		const { model: next, notice } = moveOpening(model, doorOf(model).id, 500);
		expect(doorOf(next).at).toBe(270);
		expect(notice).toMatch(/cannot go past/);
	});

	it('changes the width around the middle, and shifts when one side is full', () => {
		const model = twoRooms();
		expect(doorOf(setWidth(model, doorOf(model).id, 100).model)).toMatchObject({ at: 150, width: 100 });
		expect(doorOf(setWidth(model, doorOf(model).id, 290).model)).toMatchObject({ at: 155, width: 290 });
		expect(setWidth(model, doorOf(model).id, 310)).toMatchObject({ model, notice: expect.stringMatching(/only 300 cm/) });
	});

	it('changes the type and removes', () => {
		const model = twoRooms();
		expect(doorOf(setKind(model, doorOf(model).id, 'window').model)).toMatchObject({ kind: 'window', hasGlass: true, sure: true });
		expect(removeOpening(model, doorOf(model).id).model.walls[MIDDLE].openings).toEqual([]);
	});
});

it('leaves the walls of a room out of the apartment when the user says so', () => {
	const model = twoRooms();
	const next = changeRoom(model, model.rooms[1].id, { home: false }).model;
	expect(findWall(next, idOf(model, EAST))!.home).toBe(false);
	expect(findWall(next, idOf(model, MIDDLE))!.home).toBe(true);
});

it('goes back and forward through whole steps', () => {
	const first = twoRooms();
	const second = moveWall(first, idOf(first, MIDDLE), 10).model;
	const third = moveWall(second, idOf(first, MIDDLE), 10).model;
	const all = record(record(startHistory(first), second), third);
	expect(undo(undo(all)).present).toBe(first);
	expect(redo(undo(undo(all))).present).toBe(second);
	// A new edit after undo drops the steps that were undone.
	expect(record(undo(all), first).future).toEqual([]);
	// Holding an arrow key makes one step.
	expect(undo(record(record(startHistory(first), second), third, true)).present).toBe(first);
	// A refused edit returns the same model, and is not a step.
	expect(record(all, third)).toBe(all);
});