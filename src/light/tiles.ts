import type { Point } from '../dwg/transform';
import type { Shape } from '../plan/outline';
import { boundsOf } from '../plan/sheets';
import { CEILING } from '../space/heights';
import type { Look, Solid } from '../space/solids';

/*
 * The building as a map of small square tiles, so that following a ray of light
 * through it is fast. For each tile we know at which heights something solid
 * stands. It is made from the same solids as the 3D view.
 */

/** The size of a tile, in cm. */
export const TILE = 5;
/** Heights are stored in steps of this many cm. The 26 steps up to the ceiling fit in the bits of one number. */
const STEP = 10;
/** Free space around the building, in tiles. */
const MARGIN = 14;
/** About 158 x 158 m, or 70 MB. An apartment needs less than 1 million tiles, so more than this means a wrong unit. */
const MAX_TILES = 10_000_000;

/** What a ray can end on. The number is also the index in the list of colours. */
export const SURFACE = { sky: 0, ground: 1, wall: 2, wood: 3, stone: 4, door: 5, ceiling: 6, lamp: 7 } as const;

const FLOORS: Partial<Record<Look, number>> = {
	floor: SURFACE.wood, tileFloor: SURFACE.stone, balconyFloor: SURFACE.stone, otherFloor: SURFACE.stone, openFloor: SURFACE.stone,
};
/** Glass is missing here on purpose: light goes through it. */
const BLOCKS: Look[] = ['wall', 'otherWall', 'unsureWall', 'parapet', 'door'];

export interface Tiles {
	/** The plan coordinates of the corner of the first tile. */
	min: Point;
	nx: number;
	ny: number;
	/** One bit for every 10 cm of height. */
	solid: Int32Array;
	/** The SURFACE of the floor. 0 = no floor. */
	floor: Uint8Array;
	/** SURFACE.ceiling or SURFACE.lamp. 0 = open to the sky. */
	ceiling: Uint8Array;
	/** Tiles with a door in them. They have another colour than a wall. */
	door: Uint8Array;
}

/** The end of a ray. `side` is the direction that the surface faces: 0 to 5 for +x, -x, +y, -y, up, down. */
export interface Hit {
	surface: number;
	side: number;
	/** In tiles from the start of the ray. */
	distance: number;
}

export function tilesOf(solids: Solid[], hasRoof: boolean): Tiles {
	const { minX, minY, maxX, maxY } = boundsOf(solids.flatMap(({ prisms }) => prisms.flatMap(({ shape }) => shape.outline)));
	const min = { x: minX - MARGIN * TILE, y: minY - MARGIN * TILE };
	const nx = Math.ceil((maxX - minX) / TILE) + 2 * MARGIN;
	const ny = Math.ceil((maxY - minY) / TILE) + 2 * MARGIN;
	// Stop before we ask for the memory. The building then keeps the even light of the open air (see daylight.ts).
	if (!(nx * ny <= MAX_TILES)) throw new Error('The light cannot be calculated for a plan of this size.');
	const tiles: Tiles = {
		min, nx, ny,
		solid: new Int32Array(nx * ny), floor: new Uint8Array(nx * ny), ceiling: new Uint8Array(nx * ny), door: new Uint8Array(nx * ny),
	};
	for (const { look, prisms } of solids) {
		for (const { shape, bottom, top } of prisms) {
			const loops = inTiles(shape, min);
			const floor = FLOORS[look];
			if (BLOCKS.includes(look)) {
				const bits = bitsBetween(bottom, top);
				const mark = (i: number) => {
					tiles.solid[i] |= bits;
					if (look === 'door') tiles.door[i] = 1;
				};
				fill(loops, nx, mark);
				// A thin door can lie between the middles of the tiles. Follow its edge too, so no light slips past.
				alongEdges(loops, nx, mark);
			} else if (floor) {
				fill(loops, nx, (i) => { tiles.floor[i] = floor; });
			} else if (look === 'ceiling' && hasRoof) {
				const mark = (i: number) => { tiles.ceiling[i] = SURFACE.ceiling; };
				fill(loops, nx, mark);
				alongEdges(loops, nx, mark);
			}
		}
	}
	return tiles;
}

/** Turns the ceiling of a room into a lamp. */
export function hangLamp({ ceiling, min, nx }: Tiles, shape: Shape) {
	fill(inTiles(shape, min), nx, (i) => { if (ceiling[i]) ceiling[i] = SURFACE.lamp; });
}

/** The edges of a shape, measured in tiles from the corner of the map. */
function inTiles({ outline, holes }: Shape, min: Point): Point[][] {
	return [outline, ...holes].map((loop) => loop.map(({ x, y }) => ({ x: (x - min.x) / TILE, y: (y - min.y) / TILE })));
}

/** Bit 0 is the first 10 cm above the floor, bit 1 the next 10 cm, and so on. */
function bitsBetween(bottom: number, top: number): number {
	let bits = 0;
	for (let step = Math.round(bottom / STEP); step < Math.round(Math.min(top, CEILING) / STEP); step++) bits |= 1 << step;
	return bits;
}

/** Visits every tile whose middle lies inside the shape. Row by row: between each pair of edges you are inside. */
function fill(loops: Point[][], nx: number, visit: (index: number) => void) {
	const heights = loops.flat().map(({ y }) => y);
	const [low, high] = [Math.floor(Math.min(...heights)), Math.ceil(Math.max(...heights))];
	for (let row = low; row < high; row++) {
		const y = row + 0.5;
		const crossings = loops.flatMap((loop) => loop.flatMap((a, i) => {
			const b = loop[(i + 1) % loop.length];
			return a.y > y === b.y > y ? [] : [a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)];
		})).sort((a, b) => a - b);
		for (let i = 0; i + 1 < crossings.length; i += 2) {
			for (let x = Math.ceil(crossings[i] - 0.5); x + 0.5 < crossings[i + 1]; x++) visit(row * nx + x);
		}
	}
}

function alongEdges(loops: Point[][], nx: number, visit: (index: number) => void) {
	for (const loop of loops) {
		loop.forEach((a, i) => {
			const b = loop[(i + 1) % loop.length];
			const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
			for (let s = 0; s < steps; s++) {
				const part = (s + 0.5) / steps;
				visit(Math.floor(a.y + (b.y - a.y) * part) * nx + Math.floor(a.x + (b.x - a.x) * part));
			}
		});
	}
}

export function isSolid({ solid, nx }: Tiles, x: number, y: number, height: number): boolean {
	return ((solid[Math.floor(y) * nx + Math.floor(x)] >> Math.floor((height * TILE) / STEP)) & 1) === 1;
}

/**
 * Follows a straight ray from tile to tile until it meets something. Positions and
 * heights are in tiles. The result is written into `hit`, because making a new
 * object for each of millions of rays would be slow.
 */
export function trace(tiles: Tiles, x: number, y: number, height: number, dx: number, dy: number, up: number, hit: Hit): void {
	const { nx, ny, solid, floor, ceiling, door } = tiles;
	// Without anything in the way, the ray ends at the height of the floor or of the ceiling.
	const top = CEILING / TILE;
	const end = up > 0 ? (top - height) / up : up < 0 ? -height / up : Infinity;
	let column = Math.floor(x);
	let row = Math.floor(y);
	const [stepX, stepY] = [dx > 0 ? 1 : -1, dy > 0 ? 1 : -1];
	// How far along the ray the next tile begins, in each direction.
	let nextX = dx === 0 ? Infinity : (column + (dx > 0 ? 1 : 0) - x) / dx;
	let nextY = dy === 0 ? Infinity : (row + (dy > 0 ? 1 : 0) - y) / dy;
	const [acrossX, acrossY] = [Math.abs(1 / dx), Math.abs(1 / dy)];

	for (; ;) {
		const isX = nextX < nextY;
		const distance = isX ? nextX : nextY;
		if (distance >= end) break;
		if (isX) { column += stepX; nextX += acrossX; } else { row += stepY; nextY += acrossY; }
		if (column < 0 || row < 0 || column >= nx || row >= ny) {
			hit.surface = up > 0 ? SURFACE.sky : SURFACE.ground;
			return;
		}
		const i = row * nx + column;
		if (solid[i] !== 0 && (solid[i] >> (((height + up * distance) * TILE) / STEP)) & 1) {
			hit.surface = door[i] ? SURFACE.door : SURFACE.wall;
			hit.side = isX ? (dx > 0 ? 1 : 0) : (dy > 0 ? 3 : 2);
			hit.distance = distance;
			return;
		}
	}
	const i = row * nx + column;
	hit.distance = end;
	if (up > 0) {
		hit.surface = ceiling[i];
		hit.side = 5;
	} else {
		hit.surface = floor[i] || SURFACE.ground;
		hit.side = 4;
	}
}
