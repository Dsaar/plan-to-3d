import { Data3DTexture, HalfFloatType, LinearFilter, type Scene } from 'three';
import { LightProbeGridWebGL } from 'three/addons/lighting/LightProbeGridWebGL.js';
import type { Point } from '../dwg/transform';
import { CEILING } from '../space/heights';
import { toSpace } from '../space/meshes';
import { openAir, type Baked, type BakeRequest } from './bake';

/*
 * The soft light in the scene. There are two versions: one without a roof, to look
 * into the apartment from outside, and one with a roof, to stand in a room.
 * An edit makes both a little out of date. During a drag we keep using them, and when
 * the plan has been still for a moment, a worker calculates them again.
 */

export type Place = 'outside' | 'inside';

export interface Daylight {
	/** Call this after every change of the plan. */
	update(requests: Record<Place, BakeRequest>): void;
	/** Uses the light for this kind of view. */
	show(place: Place): void;
	/** How light a room is with a roof on. Null while that is not known yet. */
	brightnessOf(roomId: string): number | null;
	dispose(): void;
}

/** Wait until there was no edit for this long, in ms. */
const QUIET = 250;

export function createDaylight(scene: Scene, origin: Point, onReady: () => void): Daylight {
	// One probe for everything around the building. It also lights the building until the first calculation is done.
	const surroundings = new LightProbeGridWebGL(1000, 1000, 1000, 1, 1, 1);
	surroundings.texture = toTexture(openAir(), 1, 1, 1);
	const grids: Record<Place, LightProbeGridWebGL> = { outside: emptyGrid(), inside: emptyGrid() };
	scene.add(surroundings, grids.outside, grids.inside);

	let place: Place = 'outside';
	let brightness: Record<string, number> = {};
	let worker: Worker | null = null;
	let timer = 0;

	/** Three.js compiles all materials again when the number of grids changes. So start with one that lights nothing. */
	function emptyGrid(): LightProbeGridWebGL {
		const grid = new LightProbeGridWebGL(0.01, 0.01, 0.01, 1, 1, 1);
		grid.texture = surroundings.texture;
		grid.position.y = -400;
		grid.updateBoundingBox();
		return grid;
	}

	/** Calculates one kind after the other, and starts with the one on the screen. */
	function start(requests: Record<Place, BakeRequest>) {
		const order: Place[] = place === 'inside' ? ['inside', 'outside'] : ['outside', 'inside'];
		worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = ({ data }: MessageEvent<Baked>) => {
			replace(order.shift()!, data);
			if (order.length === 0) stop();
			onReady();
		};
		// Without the calculation the building keeps the even light of the open air. Everything else still works.
		worker.onerror = stop;
		for (const each of order) worker.postMessage(requests[each]);
	}

	/** An answer about an older plan is of no use, so do not wait for it. */
	function stop() {
		clearTimeout(timer);
		worker?.terminate();
		worker = null;
	}

	function replace(where: Place, { min, width, depth, resolution, atlas, brightness: rooms }: Baked) {
		const grid = new LightProbeGridWebGL(width / 100, CEILING / 100, depth / 100, ...resolution);
		grid.position.copy(toSpace({ x: min.x + width / 2, y: min.y + depth / 2 }, CEILING / 2, origin));
		grid.updateBoundingBox();
		grid.texture = toTexture(atlas, ...resolution);
		// Where grids overlap, the highest one counts. The surroundings have 0.
		grid.priority = 1;
		grid.visible = where === place;
		remove(grids[where]);
		scene.add(grid);
		grids[where] = grid;
		if (where === 'inside') brightness = rooms;
	}

	function remove(grid: LightProbeGridWebGL) {
		scene.remove(grid);
		if (grid.texture !== surroundings.texture) grid.texture?.dispose();
	}

	return {
		update(requests) {
			stop();
			timer = window.setTimeout(() => start(requests), QUIET);
		},
		show(next) {
			place = next;
			grids.outside.visible = place === 'outside';
			grids.inside.visible = place === 'inside';
		},
		brightnessOf: (roomId) => brightness[roomId] ?? null,
		dispose() {
			stop();
			remove(grids.outside);
			remove(grids.inside);
			surroundings.texture?.dispose();
		},
	};
}

function toTexture(atlas: Uint16Array<ArrayBuffer>, nx: number, ny: number, nz: number): Data3DTexture {
	// Seven blocks above each other, each with a spare slice at both ends. See `pack` in bake.ts.
	const texture = new Data3DTexture(atlas, nx, ny, 7 * (nz + 2));
	texture.type = HalfFloatType;
	texture.minFilter = texture.magFilter = LinearFilter;
	texture.needsUpdate = true;
	return texture;
}