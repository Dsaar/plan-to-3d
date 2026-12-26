import {
	BackSide, BufferGeometry, ExtrudeGeometry, FrontSide, Group, Mesh, MeshStandardMaterial, Path, Raycaster, Shape as Outline, ShapeGeometry, Vector2, Vector3,
	type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point } from '../dwg/transform';
import type { Selection } from '../view/pick';
import type { Look, Prism, Solid } from './solids';
import { plaster, tiles, wood, type Surface } from './textures';

/*
 * Solids become three.js meshes here. The plan is in cm with y pointing north.
 * The 3D view is in metres with y pointing up, so north becomes -z. `origin` is
 * the point of the plan that ends up at 0,0: drawings can sit kilometres away
 * from their own origin, and graphics cards are not exact that far out.
 */

export function toSpace(p: Point, height: number, origin: Point): Vector3 {
	return new Vector3((p.x - origin.x) / 100, height / 100, -(p.y - origin.y) / 100);
}

export function toPlan({ x, z }: { x: number; z: number }, origin: Point): Point {
	return { x: x * 100 + origin.x, y: -z * 100 + origin.y };
}

// By default the far side of a wall gives the shadow, and then the sun leaks in where a skirting board touches it. So use the near side.
const plain = (colour: string, roughness = 0.9, metalness = 0) => new MeshStandardMaterial({ color: colour, roughness, metalness, shadowSide: FrontSide });

export const MATERIALS = {
	wall: plain('#f4f2ee'),
	otherWall: plain('#c3c9d0'),
	// Orange, as on the plan: we are not sure that this is a wall.
	unsureWall: plain('#f0b45c'),
	parapet: plain('#e6e1d8'),
	slab: plain('#b9b4ab', 1),
	roof: plain('#b9b4ab', 1),
	door: plain('#d8cfc2', 0.5),
	glass: new MeshStandardMaterial({ color: '#bcd6dd', roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false }),
	floor: plain('#ccb395', 0.5),
	tileFloor: plain('#d9d5cd', 0.35),
	balconyFloor: plain('#c4bcae', 0.8),
	otherFloor: plain('#cfd4da'),
	// Pink, as on the plan: an edit opened this room.
	openFloor: plain('#f2a59b'),
	// Only visible from below, so you can look into the rooms from above.
	ceiling: new MeshStandardMaterial({ color: '#fbfaf7', roughness: 1, side: BackSide }),
	frame: plain('#4a4d50', 0.4, 0.3),
	sill: plain('#d6d1c7', 0.4),
	handle: plain('#9a9b9c', 0.35),
	skirting: plain('#f7f5f1', 0.5),
	cap: plain('#cfc8bb', 0.7),
} satisfies Record<Look, Material>;

let isDressed = false;

/** Gives the materials their textures. Separate, because drawing them needs a browser, and the tests have none. */
export function dressMaterials() {
	if (isDressed) return;
	isDressed = true;
	const [oak, stone, paint] = [wood(), tiles(), plaster()];
	const dress = (looks: (keyof typeof MATERIALS)[], { map, bump }: Surface, bumpScale: number) => {
		for (const look of looks) Object.assign(MATERIALS[look], { map: map ?? null, bumpMap: bump, bumpScale });
	};
	dress(['floor'], oak, 1);
	dress(['tileFloor', 'balconyFloor'], stone, 1);
	dress(['wall', 'parapet', 'ceiling'], paint, 0.4);
}

/** One mesh for each solid. It remembers which element of the plan it shows. */
export function meshesOf(solids: Solid[], origin: Point): Group {
	const group = new Group();
	for (const { element, look, prisms } of solids) {
		if (prisms.length === 0) continue;
		const mesh = new Mesh(geometryOf(prisms, origin), MATERIALS[look]);
		mesh.userData = { element, look };
		// Light goes through glass. Floors and ceilings are too thin to give a shadow: the roof and the plate below do that.
		mesh.castShadow = look !== 'glass' && prisms.some(({ bottom, top }) => top > bottom);
		mesh.receiveShadow = look !== 'glass';
		group.add(mesh);
	}
	return group;
}

/** What a ray from the camera hits first. Null = nothing that is an element of the plan. */
export function elementHit(ray: Raycaster, building: Group): { element: Selection; point: Vector3 } | null {
	// Leave out the floor plate. Its top is exactly level with the floors, so it would win from them now and then.
	const [hit] = ray.intersectObjects(building.children.filter(({ userData }) => userData.element));
	return hit ? { element: hit.object.userData.element, point: hit.point } : null;
}

export function geometryOf(prisms: Prism[], origin: Point): BufferGeometry {
	const pieces = prisms.map(({ shape, bottom, top }) => {
		const inMetres = (points: Point[]) => points.map(({ x, y }) => new Vector2((x - origin.x) / 100, (y - origin.y) / 100));
		const flat = new Outline(inMetres(shape.outline));
		flat.holes.push(...shape.holes.map((hole) => new Path(inMetres(hole))));
		const piece = top > bottom
			? new ExtrudeGeometry(flat, { depth: (top - bottom) / 100, bevelEnabled: false })
			: new ShapeGeometry(flat).toNonIndexed();
		// three.js draws a shape standing up and pulls it towards you. Lay it down, so it is pulled up.
		return piece.rotateX(-Math.PI / 2).translate(0, bottom / 100, 0);
	});
	const merged = mergeGeometries(pieces);
	for (const piece of pieces) piece.dispose();
	return merged;
}