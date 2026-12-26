import { expect, it } from 'vitest';
import { startModel } from '../edit/model';
import { pickAt, stillExists } from './pick';

const wall = { from: { x: 0, y: 0 }, to: { x: 400, y: 0 }, thickness: 20, sure: true, home: true, openings: [] };
const model = startModel({
	walls: [{ ...wall, openings: [{ at: 200, width: 90, kind: 'door', hasGlass: false, sure: true }] }],
	parapets: [{ ...wall, from: { x: 0, y: 400 }, to: { x: 400, y: 400 } }],
	rooms: [{
		outline: [{ x: 0, y: 10 }, { x: 400, y: 10 }, { x: 400, y: 300 }, { x: 0, y: 300 }],
		holes: [], name: null, area: 11.6, kind: 'room', home: true,
	}],
});

it('picks the opening before the wall, and the wall before the room', () => {
	expect(pickAt(model, { x: 210, y: 5 }, 2)).toEqual({ kind: 'opening', id: model.walls[0].openings[0].id });
	expect(pickAt(model, { x: 50, y: 5 }, 2)).toEqual({ kind: 'wall', id: model.walls[0].id });
	expect(pickAt(model, { x: 50, y: 100 }, 2)).toEqual({ kind: 'room', id: model.rooms[0].id });
	expect(pickAt(model, { x: 50, y: 500 }, 2)).toBeNull();
});

it('picks a parapet like a wall', () => {
	expect(pickAt(model, { x: 50, y: 405 }, 2)).toEqual({ kind: 'wall', id: model.parapets[0].id });
});

it('knows when the selected element is gone', () => {
	expect(stillExists(model, { kind: 'wall', id: model.walls[0].id })).toBe(true);
	expect(stillExists(model, { kind: 'opening', id: 'opening-99' })).toBe(false);
});