import {
	BackSide, BufferGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Path, Raycaster, Shape as Outline, ShapeGeometry, Vector2, Vector3,
	type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point } from '../dwg/transform';
import type { Selection } from '../view/pick';
import type { Look, Prism, Solid } from './solids';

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

const plain = (colour: string, roughness = 0.9) => new MeshStandardMaterial({ color: colour, roughness });

export const MATERIALS: Record<Look, Material> = {
	wall: plain('#f4f1ec'),
	otherWall: plain('#c3c9d0'),
	// Orange, as on the plan: we are not sure that this is a wall.
	unsureWall: plain('#f0b45c'),
	parapet: plain('#dcd8d0'),
	// Pushed back a little, so the floors that lie on it always win.
	slab: new MeshStandardMaterial({ color: '#b9b4ab', roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }),
	door: plain('#a9794f', 0.6),
	glass: new MeshStandardMaterial({ color: '#a9cfe0', roughness: 0.05, transparent: true, opacity: 0.35, depthWrite: false }),
	floor: plain('#c9a27a', 0.6),
	balconyFloor: plain('#b8b2a7', 0.8),
	otherFloor: plain('#cfd4da'),
	// Pink, as on the plan: an edit opened this room.
	openFloor: plain('#f2a59b'),
	// Only visible from below, so you can look into the rooms from above.
	ceiling: new MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: BackSide }),
};

/** One mesh for each solid. It remembers which element of the plan it shows. */
export function meshesOf(solids: Solid[], origin: Point): Group {
	const group = new Group();
	for (const { element, look, prisms } of solids) {
		if (prisms.length === 0) continue;
		const mesh = new Mesh(geometryOf(prisms, origin), MATERIALS[look]);
		mesh.userData = { element, look };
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