import { expect, it } from 'vitest';
import { checkOpenings, findBalconies, openNamedBalconies } from './balconies';
import type { DoorSwing } from './doorSwings';
import type { Segment } from './faces';
import type { Opening } from './openings';
import { findOpenings } from './openings';
import { areaOfShape, enclosedSpaces } from './outline';
import type { Room } from './rooms';
import { findRooms } from './rooms';
import type { Wall } from './walls';

const wall = (x1: number, y1: number, x2: number, y2: number, openings: Opening[] = []): Wall =>
	({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, thickness: 20, sure: true, openings, home: true });
const opening = (at: number, width: number, kind: Opening['kind'], hasGlass = false): Opening =>
	({ at, width, kind, hasGlass, sure: true });
const line = (layer: string, x1: number, y1: number, x2: number, y2: number): Segment =>
	({ layer, from: { x: x1, y: y1 }, to: { x: x2, y: y2 } });

/** One room of 4 x 3 m inside. The south wall runs along y = 0. */
const house = (south: Opening[]) => [
	wall(0, 0, 420, 0, south), wall(420, 0, 420, 320), wall(420, 320, 0, 320), wall(0, 320, 0, 0),
];
const homeIn = (walls: Wall[]): Room[] => findRooms(walls, []).map((room) => ({ ...room, home: true }));

/** A parapet 10 cm thick around 3 x 1.5 m, south of the house. The corners are 5 cm open. */
const parapet = [
	line('rail', 50, -10, 50, -165), line('rail', 60, -10, 60, -160),
	line('rail', 370, -10, 370, -165), line('rail', 360, -10, 360, -160),
	line('rail', 50, -170, 370, -170), line('rail', 60, -160, 360, -160),
];

it('finds the balcony behind a door, and measures it inside the parapet', () => {
	const walls = house([opening(210, 90, 'door')]);
	const { balconies, parapets } = findBalconies(walls, homeIn(walls), parapet, []);
	expect(balconies.map(({ area }) => area.toFixed(2))).toEqual(['4.50']);
	expect(parapets).toHaveLength(3);
});

it('runs a parapet on to the wall it continues, so walls and parapets close the balcony by themselves', () => {
	const side = [...house([opening(210, 90, 'door')]), wall(55, -10, 55, -60)];
	// The west side starts 12 cm after the end of that wall.
	const [west, west2, ...others] = parapet;
	const short = [west, west2].map((l) => ({ ...l, from: { x: l.from.x, y: -72 } }));
	const { balconies, parapets } = findBalconies(side, homeIn(side), [...short, ...others], []);
	expect(balconies).toHaveLength(1);
	expect(enclosedSpaces([...side, ...parapets]).map((space) => areaOfShape(space)).sort()).toContain(areaOfShape(balconies[0]));
	expect(parapets.some(({ from, to }) => Math.max(from.y, to.y) === -60)).toBe(true);
});

it('does not take a beam across the balcony for its edge', () => {
	const walls = house([opening(210, 90, 'door')]);
	const beam = [line('beam', 200, -10, 200, -160), line('beam', 215, -10, 215, -160)];
	const { balconies } = findBalconies(walls, homeIn(walls), [...parapet, ...beam], []);
	expect(balconies.map(({ area }) => area.toFixed(2))).toEqual(['4.50']);
});

it('does not call a ledge outside a window a balcony', () => {
	const walls = house([opening(210, 100, 'window', true)]);
	expect(findBalconies(walls, homeIn(walls), parapet, []).balconies).toEqual([]);
});

it('takes a wide opening to a balcony for a sliding door, and says so', () => {
	const walls = house([opening(210, 200, 'window', true)]);
	const rooms = homeIn(walls);
	const { balconies } = findBalconies(walls, rooms, parapet, []);
	expect(checkOpenings(walls, [...rooms, ...balconies]).join()).toMatch(/sliding/);
	expect(walls[0].openings[0]).toMatchObject({ kind: 'door', sure: false });
});

it('takes a swinging shutter that leads nowhere for a window', () => {
	const walls = house([opening(210, 100, 'door', true)]);
	checkOpenings(walls, homeIn(walls));
	expect(walls[0].openings[0]).toMatchObject({ kind: 'window', sure: false });
});

it('finds a window when the outlines of the wall run on through it', () => {
	const glass = [
		line('w', 100, -10, 100, 10), line('w', 250, -10, 250, 10),
		line('w', 100, -2, 250, -2), line('w', 100, 2, 250, 2),
	];
	const [south] = findOpenings(house([]), { lines: glass, swings: [], fills: [] });
	expect(south.openings).toMatchObject([{ at: 175, width: 150, kind: 'window', sure: true }]);
});

it('finds a door drawn as a slanted line without an arc', () => {
	const pieces = [wall(0, 0, 100, 0), wall(190, 0, 420, 0)];
	const panel = [line('d', 100, 0, 178, -45)];
	const [joined] = findOpenings(pieces, { lines: panel, swings: [], fills: [] });
	expect(joined.openings).toMatchObject([{ at: 145, width: 90, kind: 'door', sure: true }]);
});

it('closes a crack in a wall without calling it an opening', () => {
	const joined = findOpenings([wall(0, 0, 100, 0), wall(112, 0, 420, 0)], { lines: [], swings: [], fills: [] });
	expect(joined).toHaveLength(1);
	expect(joined[0]).toMatchObject({ to: { x: 420, y: 0 }, openings: [] });
});

it('puts a door in the space between two side walls', () => {
	// A corridor 100 cm wide. The door at its end has no wall next to it.
	const sides = [wall(0, 0, 0, 400), wall(120, 0, 120, 400)];
	const swing = { hinge: { x: 15, y: 200 }, radius: 90, ends: [{ x: 105, y: 200 }, { x: 15, y: 290 }], closed: [{ x: 105, y: 200 }] };
	const walls = findOpenings(sides, { lines: [], swings: [swing as DoorSwing], fills: [] });
	expect(walls).toHaveLength(3);
	expect(walls[2]).toMatchObject({ from: { x: 0, y: 200 }, to: { x: 120, y: 200 }, openings: [{ at: 60, width: 100, kind: 'door' }] });
});

it('gives a door to one wall only, also when it lies open against another', () => {
	// The hinge is in the corner, and the open door lies along the wall that runs up.
	const pieces = [wall(0, 0, 200, 0), wall(300, -10, 300, 400)];
	const swing = { hinge: { x: 290, y: 0 }, radius: 90, ends: [{ x: 200, y: 0 }, { x: 290, y: 90 }], closed: [{ x: 200, y: 0 }, { x: 290, y: 90 }] };
	const walls = findOpenings(pieces, { lines: [], swings: [swing as DoorSwing], fills: [] });
	expect(walls.map(({ openings }) => openings.length).sort()).toEqual([0, 1]);
	expect(walls.find(({ openings }) => openings.length === 1)!.from.y).toBeCloseTo(0);
});

it('does not take the plot around a house for a balcony', () => {
	const walls = house([opening(210, 90, 'door')]);
	const [x0, x1, y0, y1] = [-600, 1000, -600, 900];
	const fence = [0, 10].flatMap((d) => [
		line('f', x0 + d, y0 + d, x1 - d, y0 + d), line('f', x0 + d, y1 - d, x1 - d, y1 - d),
		line('f', x0 + d, y0 + d, x0 + d, y1 - d), line('f', x1 - d, y0 + d, x1 - d, y1 - d),
	]);
	expect(findBalconies(walls, homeIn(walls), fence, [])).toMatchObject({ balconies: [], leftOut: 1 });
});

it('opens a balcony whose parapet is drawn like a wall, when its name says so', () => {
	// The balcony is south of the house: 420 x 150 cm, closed off by three more walls.
	const walls = [...house([opening(210, 200, 'window', true)]), wall(0, 0, 0, -150), wall(0, -150, 420, -150), wall(420, -150, 420, 0)];
	const rooms = findRooms(walls, []).map((room) => ({ ...room, home: room.outline.some(({ y }) => y > 20) }));
	const label = (name: string, place: 'home' | 'outside') => ({ name, place, at: { x: 210, y: -75 } });
	const opened = openNamedBalconies(walls, rooms, [label('Balcony', 'outside')]);
	expect(opened.rooms.map(({ kind }) => kind).sort()).toEqual(['balcony', 'room']);
	expect(opened.parapets).toHaveLength(3);
	expect(opened.walls).toHaveLength(4);
	expect(openNamedBalconies(walls, rooms, [label('Bedroom', 'home')]).parapets).toEqual([]);
});