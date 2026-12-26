import type { Point } from '../dwg/transform';
import { isInside, type Shape } from '../plan/outline';
import { CEILING } from '../space/heights';
import type { Solid } from '../space/solids';
import { hangLamp, isSolid, SURFACE, TILE, tilesOf, trace, type Hit, type Tiles } from './tiles';

/*
 * Works out the soft light in the building: daylight that falls in through the
 * windows and bounces from wall to wall. That is too heavy to do for every frame,
 * so it is done once after an edit, in a worker. The result is a grid of points in
 * the air, called probes. Each one knows how much light arrives there from every
 * side. To draw a wall, the graphics card only looks up the probes beside it.
 */

export type Colour = [number, number, number];

export interface BakeRequest {
	solids: Solid[];
	/** Without a roof when you look into the apartment from outside. */
	hasRoof: boolean;
	/** Points at the sun: x is east and y is north on the plan. Has length 1. */
	sun: { x: number; y: number; up: number };
	sunColour: Colour;
	/** The rooms of the apartment. One without a window gets a lamp. */
	rooms: { id: string; shape: Shape; hasWindow: boolean }[];
}

export interface Baked {
	/** The south-west corner of the grid on the plan, and its size. In cm. */
	min: Point;
	width: number;
	depth: number;
	/** How many probes there are to the east, upwards and to the north. */
	resolution: [number, number, number];
	/** The light at each probe, in the order in which three.js reads a light probe grid. */
	atlas: Uint16Array<ArrayBuffer>;
	/** How light each room is, to set the exposure of the camera. */
	brightness: Record<string, number>;
}

/** From one probe to the next, in tiles. 25 cm is much less than a room, and more than a thin wall. */
const SPACING = 5;
/** Not every phone takes a 3D texture of more than 1024 slices, and we need seven for each row. So a very big plan gets fewer probes. */
const MAX_ROWS = 140;
/** Layers of probes between the floor and the ceiling. */
const LAYERS = 8;
/** How many ways we look from each probe. Under a roof, light comes from small windows, and with few rays we would miss them. */
const RAYS = { indoors: 256, outdoors: 48 }; 
const BOUNCES = 4;

/** The part of the light that each kind of surface sends back, in the order of SURFACE. */
const ALBEDO: Colour[] = [
	[0, 0, 0], [0, 0, 0], [0.82, 0.81, 0.79], [0.46, 0.34, 0.23], [0.5, 0.48, 0.44], [0.62, 0.6, 0.56], [0.84, 0.83, 0.81], [0.84, 0.83, 0.81],
];
/** In a room without a window, the whole ceiling gives off this light. */
const LAMP: Colour = [0.2, 0.18, 0.15];
/** What the ground around the building sends back up. */
const GROUND: Colour = [0.42, 0.41, 0.4];

/** The sky is whiter near the horizon and bluer above. */
function skyAt(up: number): Colour {
	const part = Math.sqrt(Math.max(0, up));
	return [1.05 - 0.4 * part, 1.07 - 0.28 * part, 1.1 - 0.12 * part];
}

type Direction = [x: number, y: number, up: number];
/** The six ways a surface can face, in the same order as `Hit.side`. */
const SIDES: Direction[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** Light from all around, written down as nine numbers for each colour ("spherical harmonics"). */
const NUMBERS = 27;

export function bake({ solids, hasRoof, sun, sunColour, rooms }: BakeRequest): Baked {
	const tiles = tilesOf(solids, hasRoof);
	for (const { shape, hasWindow } of rooms) if (!hasWindow) hangLamp(tiles, shape);
	const spacing = Math.max(SPACING, Math.ceil(tiles.ny / MAX_ROWS));
	const [nx, ny] = [Math.ceil(tiles.nx / spacing), Math.ceil(tiles.ny / spacing)];
	const count = nx * ny * LAYERS;
	const layer = CEILING / TILE / LAYERS;
	const probeAt = (x: number, y: number, height: number) =>
		(Math.min(LAYERS - 1, Math.max(0, Math.floor(height / layer))) * ny + Math.floor(y / spacing)) * nx + Math.floor(x / spacing);

	const probes = placeProbes(tiles, nx, ny, spacing);
	const [indoors, outdoors] = [raysAround(RAYS.indoors), raysAround(RAYS.outdoors)];
	const raysOf = ({ index, isIndoors }: Probe) => {
		const [column, row, l] = [index % nx, Math.floor(index / nx) % ny, Math.floor(index / nx / ny)];
		return (isIndoors ? indoors : outdoors)[(column % 2) + 2 * (row % 2) + 4 * (l % 2)];
	};

	/** The light that comes straight from the sky, or from a spot where the sun shines. */
	const direct = new Float32Array(count * NUMBERS);
	/** Where each ray ended: probe times 6, plus the side. So the bounces need no more rays. -1 = outside. */
	const ends = new Int32Array(probes.length * RAYS.indoors).fill(-1);
	const surfaces = new Uint8Array(probes.length * RAYS.indoors);
	const hit: Hit = { surface: 0, side: 0, distance: 0 };
	const shade: Hit = { surface: 0, side: 0, distance: 0 };
	probes.forEach((probe, p) => {
		const { index, x, y, height } = probe;
		raysOf(probe).forEach(({ way: [dx, dy, up], shape }, r) => {
			trace(tiles, x, y, height, dx, dy, up, hit);
			if (hit.surface === SURFACE.sky) return add(direct, index, shape, ...skyAt(up));
			if (hit.surface === SURFACE.ground) return add(direct, index, shape, ...GROUND);

			// Step away from the surface a little, to stand in front of it.
			const [sideX, sideY, sideUp] = SIDES[hit.side];
			const endX = x + dx * hit.distance + sideX * 1.2;
			const endY = y + dy * hit.distance + sideY * 1.2;
			const endHeight = height + up * hit.distance + sideUp * 1.2;
			ends[p * RAYS.indoors + r] = probeAt(endX, endY, endHeight) * 6 + hit.side;
			surfaces[p * RAYS.indoors + r] = hit.surface;

			if (hit.surface === SURFACE.lamp) return add(direct, index, shape, ...LAMP);
			const facing = sideX * sun.x + sideY * sun.y + sideUp * sun.up;
			if (facing <= 0) return;
			trace(tiles, endX, endY, endHeight, sun.x, sun.y, sun.up, shade);
			if (shade.surface !== SURFACE.sky) return;
			const [red, green, blue] = ALBEDO[hit.surface];
			const part = facing / Math.PI;
			add(direct, index, shape, red * part * sunColour[0], green * part * sunColour[1], blue * part * sunColour[2]);
		});
	});

	// In each round, every surface sends back a part of the light that reached it in the round before.
	let light: Float32Array = direct;
	for (let bounce = 0; bounce < BOUNCES; bounce++) {
		const arriving = arrivingAt(light, count);
		light = direct.slice();
		probes.forEach((probe, p) => {
			const { index } = probe;
			const rays = raysOf(probe);
			for (let r = 0; r < rays.length; r++) {
				const end = ends[p * RAYS.indoors + r] * 3;
				if (end < 0) continue;
				const [red, green, blue] = ALBEDO[surfaces[p * RAYS.indoors + r]];
				add(light, index, rays[r].shape, (red * arriving[end]) / Math.PI, (green * arriving[end + 1]) / Math.PI, (blue * arriving[end + 2]) / Math.PI);
			}
		});
	}

	for (const step of [1, nx, nx * ny]) light = smooth(light, probes, step, 3 * spacing, tiles);
	const arriving = arrivingAt(light, count);
	const brightnessOf = (shape: Shape) => {
		const inside = probes.filter(({ x, y }) => isInside(shape, { x: tiles.min.x + x * TILE, y: tiles.min.y + y * TILE }));
		const sum = inside.reduce((all, { index }) => all + average(arriving.subarray(index * 18, index * 18 + 18)), 0);
		return sum / Math.max(1, inside.length);
	};
	return {
		min: tiles.min, width: nx * spacing * TILE, depth: ny * spacing * TILE, resolution: [nx, LAYERS, ny],
		atlas: pack(light, nx, ny, LAYERS),
		brightness: Object.fromEntries(rooms.map(({ id, shape }) => [id, brightnessOf(shape)])),
	};
}

/** The light in the open air, with nothing in the way: one probe for everything outside the grid. */
export function openAir(): Uint16Array<ArrayBuffer> {
	const light = new Float32Array(NUMBERS);
	for (const { way, shape } of raysAround(RAYS.indoors)[0]) add(light, 0, shape, ...(way[2] > 0 ? skyAt(way[2]) : GROUND));
	return pack(light, 1, 1, 1);
}

const average = (values: Float32Array) => values.reduce((a, b) => a + b, 0) / values.length;

/** A place on the map, in tiles. */
type Spot = [x: number, y: number];

interface Probe {
	/** Its place in the grid: first to the east, then to the north, then up. */
	index: number;
	/** In tiles. */
	x: number;
	y: number;
	height: number;
	isIndoors: boolean;
}

/** The probes that some surface will use. One that falls inside a wall moves to the nearest free spot beside it. */
function placeProbes(tiles: Tiles, nx: number, ny: number, spacing: number): Probe[] {
	const probes: Probe[] = [];
	// Only probes this close to a surface are ever used.
	const nearby = Math.ceil(spacing * 1.5);
	// The tiles around a probe, nearest first.
	const around: Spot[] = [];
	for (let i = -nearby; i <= nearby; i++) for (let j = -nearby; j <= nearby; j++) around.push([i, j]);
	around.sort(([a, b], [c, d]) => a * a + b * b - c * c - d * d);

	for (let row = 0; row < ny; row++) {
		for (let column = 0; column < nx; column++) {
			const [x, y] = [(column + 0.5) * spacing, (row + 0.5) * spacing];
			const spots = around.map(([i, j]): Spot => [x + i, y + j]).filter(([a, b]) => a >= 0 && b >= 0 && a < tiles.nx && b < tiles.ny);
			const has = (list: ArrayLike<number>) => spots.some(([a, b]) => list[Math.floor(b) * tiles.nx + Math.floor(a)] !== 0);
			const [wall, floor, ceiling] = [has(tiles.solid), has(tiles.floor), has(tiles.ceiling)];
			const isCovered = ([a, b]: Spot) => tiles.ceiling[Math.floor(b) * tiles.nx + Math.floor(a)] !== 0;
			const isNear = ([a, b]: Spot) => Math.hypot(a - x, b - y) <= 1.35 * spacing;
			for (let l = 0; l < LAYERS; l++) {
				if (!wall && !(floor && l === 0) && !(ceiling && l === LAYERS - 1)) continue;
				const height = ((l + 0.5) * CEILING) / TILE / LAYERS;
				const isFree = ([a, b]: Spot) => !isSolid(tiles, a, b, height);
				// Rather to the inside than to the outside: daylight that leaks in is far more visible than the opposite.
				const free = spots.find((spot) => isNear(spot) && isCovered(spot) && isFree(spot)) ?? spots.find(isFree);
				if (free) probes.push({ index: (l * ny + row) * nx + column, x: free[0], y: free[1], height, isIndoors: isCovered(free) });
			}
		}
	}
	return probes;
}

/** Mixes each probe with its neighbours on both sides, but never through a wall. `step` goes to the next probe east, north or up. */
function smooth(light: Float32Array, probes: Probe[], step: number, reach: number, tiles: Tiles): Float32Array {
	const known = new Map(probes.map((probe) => [probe.index, probe]));
	const next = light.slice();
	for (const probe of probes) {
		const own = probe.index * NUMBERS;
		for (const other of [known.get(probe.index - step), known.get(probe.index + step)]) {
			if (!other || other.isIndoors !== probe.isIndoors || Math.abs(other.x - probe.x) + Math.abs(other.y - probe.y) > reach) continue;
			const isBlocked = [0.2, 0.4, 0.6, 0.8].some((part) => isSolid(tiles,
				probe.x + (other.x - probe.x) * part, probe.y + (other.y - probe.y) * part, probe.height + (other.height - probe.height) * part));
			if (isBlocked) continue;
			for (let i = 0; i < NUMBERS; i++) next[own + i] += 0.25 * (light[other.index * NUMBERS + i] - light[own + i]);
		}
	}
	return next;
}

/** One way to look, and what light from there adds to the nine numbers of a probe. */
interface Ray {
	way: Direction;
	shape: number[];
}

/**
 * Rays spread evenly over a sphere, along a spiral from top to bottom. Each stands for an equal part of it.
 * There are eight sets that look in between each other's rays, one for each corner of a cube of probes.
 * `smooth` then mixes the neighbours, so together they see as much as with eight times the rays.
 */
function raysAround(count: number): Ray[][] {
	return Array.from({ length: 8 }, (_, set) => Array.from({ length: count }, (_, i) => {
		const up = 1 - (2 * (i + (set + 0.5) / 8)) / count;
		const turn = i * Math.PI * (3 - Math.sqrt(5)) + set * 2.4;
		const across = Math.sqrt(1 - up * up);
		const way: Direction = [Math.cos(turn) * across, Math.sin(turn) * across, up];
		return { way, shape: harmonics(way).map((value) => (value * 4 * Math.PI) / count) };
	}));
}

/** The nine basis functions, in the order and with the axes of three.js: y is up there, and z points south. */
function harmonics([x, north, y]: Direction): number[] {
	const z = -north;
	return [
		0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x,
		1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y),
	];
}

function add(list: Float32Array, probe: number, shape: number[], red: number, green: number, blue: number) {
	const start = probe * NUMBERS;
	for (let i = 0; i < 9; i++) {
		const part = shape[i];
		list[start + i * 3] += red * part;
		list[start + i * 3 + 1] += green * part;
		list[start + i * 3 + 2] += blue * part;
	}
}

/** The light that falls on a surface at each probe, for each of the six ways it can face. */
function arrivingAt(light: Float32Array, count: number): Float32Array {
	// A surface takes light from half the sphere, most from straight ahead. These factors do exactly that.
	const spread = [Math.PI, ...Array(3).fill((2 * Math.PI) / 3), ...Array(5).fill(Math.PI / 4)];
	const shapes = SIDES.map((side) => harmonics(side).map((value, i) => value * spread[i]));
	const arriving = new Float32Array(count * 18);
	for (let probe = 0; probe < count; probe++) {
		if (light[probe * NUMBERS] === 0) continue;
		for (let side = 0; side < 6; side++) {
			for (let c = 0; c < 3; c++) {
				let sum = 0;
				for (let i = 0; i < 9; i++) sum += light[probe * NUMBERS + i * 3 + c] * shapes[side][i];
				arriving[(probe * 6 + side) * 3 + c] = Math.max(0, sum);
			}
		}
	}
	return arriving;
}

/**
 * Three.js reads all numbers from one 3D texture: seven blocks above each other with four
 * numbers per probe. Each block starts and ends with a copy of its outer slice.
 */
function pack(light: Float32Array, nx: number, ny: number, layers: number): Uint16Array<ArrayBuffer> {
	const slices = ny + 2;
	const atlas = new Uint16Array(nx * layers * slices * 7 * 4);
	for (let block = 0; block < 7; block++) {
		for (let slice = 0; slice < slices; slice++) {
			// Slices go to the south, and our rows go to the north.
			const row = ny - 1 - Math.min(ny - 1, Math.max(0, slice - 1));
			for (let l = 0; l < layers; l++) {
				for (let column = 0; column < nx; column++) {
					const from = ((l * ny + row) * nx + column) * NUMBERS + block * 4;
					const to = (((block * slices + slice) * layers + l) * nx + column) * 4;
					for (let i = 0; i < 4; i++) atlas[to + i] = block === 6 && i === 3 ? 0 : toHalf(light[from + i]);
				}
			}
		}
	}
	return atlas;
}

const float = new Float32Array(1);
const bits = new Uint32Array(float.buffer);

/** A number in 16 bits, because not every phone can blend between 32-bit ones. */
function toHalf(value: number): number {
	float[0] = value;
	const sign = (bits[0] >>> 16) & 0x8000;
	const exponent = ((bits[0] >>> 23) & 0xff) - 112;
	if (exponent <= 0) return sign;
	return exponent >= 31 ? sign | 0x7bff : sign | (exponent << 10) | ((bits[0] >>> 13) & 0x3ff);
}