import { expect, it } from 'vitest';
import { startModel } from '../edit/model';
import { findRooms } from '../plan/rooms';
import type { Wall } from '../plan/walls';
import { dimensionsOf, formatCm } from './dimensions';

const wall = (x1: number, y1: number, x2: number, y2: number, openings: Wall['openings'] = []): Wall =>
	({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, thickness: 20, sure: true, openings, home: true });
const walls = [
	wall(0, 0, 420, 0, [{ at: 100, width: 90, kind: 'door', hasGlass: false, sure: true }]),
	wall(420, 0, 420, 320), wall(420, 320, 0, 320), wall(0, 320, 0, 0),
];
const model = startModel({ walls, parapets: [], rooms: findRooms(walls, []).map((room) => ({ ...room, home: true })) });

it('shows wall lengths outside the rooms and opening widths inside', () => {
	const dimensions = dimensionsOf(model, null);
	expect(dimensions.map(({ text }) => text)).toEqual(['420', '420', '320', '320', '90']);
	const south = dimensions.filter(({ from, to }) => Math.abs(from.y) === 10 && Math.abs(to.y) === 10);
	expect(south.map(({ text, out }) => [text, Math.round(out.y)])).toEqual([['420', -1], ['90', 1]]);
});

it('shows the free wall on both sides of the selected opening', () => {
	const selected = dimensionsOf(model, { kind: 'opening', id: model.walls[0].openings[0].id }).filter((d) => d.selected);
	// From the inner corners at 10 and 410 to the edges of the door at 55 and 145.
	expect(selected.map(({ text }) => text)).toEqual(['265', '90', '45']);
});

it('does not hide half centimetres', () => {
	expect([877.5, 210.00001, 179.94].map(formatCm)).toEqual(['877.5', '210', '179.9']);
});