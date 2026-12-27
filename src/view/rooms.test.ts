import { expect, it } from 'vitest';
import { lengthOf } from '../plan/walls';
import { flat } from '../space/flat.sample';
import { roomsBeside } from './rooms';

for (const turn of [0, 0.4]) {
	it(`finds the rooms on both sides of a wall, turned ${turn}`, () => {
		const { walls, rooms } = flat(turn);
		const [small, large] = rooms.filter(({ kind }) => kind === 'room').sort((a, b) => a.area - b.area);
		const balcony = rooms.find(({ kind }) => kind === 'balcony')!;
		const [outer, between] = [walls[0], walls[4]];

		expect(new Set(roomsBeside(rooms, between, 0, lengthOf(between)))).toEqual(new Set([small, large]));
		// The balcony lies in front of the large room, so the whole outer wall touches all three.
		expect(new Set(roomsBeside(rooms, outer, 0, lengthOf(outer)))).toEqual(new Set([small, large, balcony]));
		// Its window only looks into the small room.
		expect(roomsBeside(rooms, outer, 550, 650)).toEqual([small]);
	});
}