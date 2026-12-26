import { Vector3, type BufferGeometry } from 'three';
import { startModel, type Model } from '../edit/model';
import { findRooms } from '../plan/rooms';
import { local, type Wall } from '../plan/walls';
import { toPlan } from './meshes';

/* A small made-up flat, and ways to measure finished triangles. Only the tests use this. */

/** Far from zero, like a real drawing. */
export const ORIGIN = { x: -3500, y: -2500 };

const opening = (at: number, width: number, kind: 'door' | 'window' | 'passage'): Wall['openings'][0] =>
	({ at, width, kind, hasGlass: kind === 'window', sure: true });

/** Two rooms side by side, and a balcony with parapets below the left one. `turn` rotates the whole flat. */
export function flat(turn = 0): Model {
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
export function points(geometry: BufferGeometry) {
	const position = geometry.getAttribute('position');
	return Array.from({ length: position.count }, (_, i) => {
		const p = new Vector3().fromBufferAttribute(position, i);
		return { ...toPlan(p, ORIGIN), height: p.y * 100 };
	});
}

/** The lowest and the highest. */
export function range(values: number[]): [number, number] {
	return [Math.min(...values), Math.max(...values)];
}