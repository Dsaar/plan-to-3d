import { expect, it } from 'vitest';
import type { Plan } from '../plan/recognise';
import { UNITS } from '../plan/units';
import { pickAt } from './pick';

const plan: Plan = {
	unit: UNITS[1], sheets: [], sheet: 0, strokes: [], parapets: [], warnings: [],
	walls: [{
		from: { x: 0, y: 0 }, to: { x: 400, y: 0 }, thickness: 20, sure: true, home: true,
		openings: [{ at: 200, width: 90, kind: 'door', hasGlass: false, sure: true }],
	}],
	rooms: [{
		outline: [{ x: 0, y: 10 }, { x: 400, y: 10 }, { x: 400, y: 300 }, { x: 0, y: 300 }],
		holes: [], name: null, area: 11.6, kind: 'room', home: true,
	}],
};

it('picks the opening before the wall, and the wall before the room', () => {
	expect(pickAt(plan, { x: 210, y: 5 }, 2)).toEqual({ kind: 'opening', wall: 0, opening: 0 });
	expect(pickAt(plan, { x: 50, y: 5 }, 2)).toEqual({ kind: 'wall', wall: 0 });
	expect(pickAt(plan, { x: 50, y: 100 }, 2)).toEqual({ kind: 'room', room: 0 });
	expect(pickAt(plan, { x: 50, y: 500 }, 2)).toBeNull();
});