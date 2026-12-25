import { expect, it } from 'vitest';
import type { Wall } from '../plan/walls';
import { wallAt } from './wallAt';

const wall = (x1: number, y1: number, x2: number, y2: number): Wall =>
	({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, thickness: 20, sure: true, openings: [], home: true });

const walls = [wall(0, 0, 300, 0), wall(300, 0, 300, 100)];

it('finds the wall under the pointer', () => {
	expect(wallAt(walls, { x: 100, y: 9 }, 0)).toBe(0);
	expect(wallAt(walls, { x: 100, y: 12 }, 0)).toBeNull();
	expect(wallAt(walls, { x: 100, y: 12 }, 3)).toBe(0);
});

it('prefers the shorter wall in a corner', () => {
	expect(wallAt(walls, { x: 297, y: 3 }, 0)).toBe(1);
});