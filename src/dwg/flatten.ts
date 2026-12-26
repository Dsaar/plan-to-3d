import {
	Arc, AttributeDefinition, Circle, Ellipse, Hatch, Insert, Line, LwPolyline, MLine, MText, Polyline2D, Polyline3D, Solid, Spline, TextEntity,
	type BlockRecord, type Entity,
} from '@node-projects/acad-ts';
import { arcPoints, bulgePoints, counterClockwiseSweep } from './curves';
import { apply, combine, IDENTITY, LINKED_DRAWING, MIRROR_X, placement, type Point, type Transform } from './transform';

/** One line or curve in drawing coordinates, as a chain of points. */
export interface Stroke {
	layer: string;
	type: string;
	points: Point[];
	/** Index into `symbols` of the symbol this was drawn in. Null = drawn directly on the plan. */
	symbol: number | null;
}

/** An area the architect filled with a pattern or a solid colour. */
export interface Fill {
	layer: string;
	/** The outlines. An outline inside another one is a hole. */
	loops: Point[][];
	symbol: number | null;
}

/** A piece of text, exactly as the file stores it. */
export interface Label {
	text: string;
	at: Point;
}

/** One placed symbol, such as a door or a bed. Symbols can contain symbols. */
export interface PlacedSymbol {
	name: string;
	parent: number | null;
}

export interface FlatDrawing {
	strokes: Stroke[];
	fills: Fill[];
	symbols: PlacedSymbol[];
	labels: Label[];
	/** How many entities we did not turn into strokes, by type. */
	notDrawn: Record<string, number>;
	/** Entities left out because the architect switched their layer off. */
	hidden: number;
}

const SPLINE_POINTS = 24;
const FILL_CURVE_POINTS = 16;
const FROZEN = 1;
/** National grids reach a few million metres, so ten billion millimetres is far enough. */
const FARTHEST = 1e10;
const HIDDEN_ATTRIBUTE = 1;
const CLOSED_MLINE = 2;
/** A vertex that only steers a smoothed polyline, and is not on it. */
const CONTROL_POINT = 16;
/** A polyline that bends more than this in one go (60 degrees) can be a door swing, so we keep that part as an arc. */
const DOOR_BULGE = Math.tan(Math.PI / 12);

/** Unpacks every symbol, so what is left is plain strokes in one coordinate system. */
export function flatten(modelSpace: BlockRecord): FlatDrawing {
	const result: FlatDrawing = { strokes: [], fills: [], symbols: [], labels: [], notDrawn: {}, hidden: 0 };
	visit(modelSpace, IDENTITY, null, null, [], result);
	return result;
}

function visit(
	block: BlockRecord,
	transform: Transform,
	insertLayer: string | null,
	symbol: number | null,
	openBlocks: BlockRecord[],
	result: FlatDrawing,
) {
	for (const entity of block.entities) {
		// Layer "0" inside a symbol means "use the layer the symbol is placed on".
		const ownLayer = entity.layer?.name ?? '0';
		const layer = ownLayer === '0' && insertLayer !== null ? insertLayer : ownLayer;

		if (isHidden(entity)) {
			result.hidden++;
			continue;
		}

		if (entity instanceof Insert) {
			const target = entity.block;
			// A symbol that contains itself would never end, so skip it.
			if (!target || openBlocks.includes(target)) {
				skip(result, 'INSERT');
				continue;
			}
			if (target.blockEntity?.xRefPath && [...target.entities].length === 0) {
				skip(result, LINKED_DRAWING);
				continue;
			}
			for (const place of insertTransforms(entity)) {
				const placed = result.symbols.push({ name: target.name, parent: symbol }) - 1;
				visit(target, combine(transform, place), layer, placed, [...openBlocks, target], result);
			}
			// A room tag is often a symbol, with the name of the room filled in as an attribute.
			for (const attribute of entity.attributes) {
				if (isHidden(attribute) || Number(attribute.flags) & HIDDEN_ATTRIBUTE) continue;
				const place = combine(transform, facing(attribute.normal));
				result.labels.push({ text: attribute.value, at: apply(place, attribute.insertPoint) });
			}
			continue;
		}

		if (entity instanceof Hatch) {
			const place = combine(transform, facing(entity.normal));
			const loops = entity.paths
				.map((path) => path.getPoints(FILL_CURVE_POINTS).map((point) => apply(place, point)))
				.filter((loop) => loop.length > 2);
			if (loops.length > 0) result.fills.push({ layer, loops, symbol });
			else skip(result, 'HATCH');
			continue;
		}

		if (entity instanceof Solid) {
			// The file lists the corners in a zigzag, so the last two swap places.
			const place = combine(transform, facing(entity.normal));
			const { firstCorner, secondCorner, thirdCorner, fourthCorner } = entity;
			result.fills.push({ layer, loops: [[firstCorner, secondCorner, fourthCorner, thirdCorner].map((p) => apply(place, p))], symbol });
			continue;
		}

		// The empty form of an attribute. The filled-in text is handled above.
		if (entity instanceof AttributeDefinition) continue;

		if (entity instanceof TextEntity || entity instanceof MText) {
			// Text is anchored at a corner in drawing coordinates, except that mirrored text needs facing().
			const place = entity instanceof TextEntity ? combine(transform, facing(entity.normal)) : transform;
			result.labels.push({ text: entity.value, at: apply(place, entity.insertPoint) });
			continue;
		}

		const pieces = localPieces(entity);
		if (pieces.length === 0) skip(result, entity.objectName);
		for (const { type, points: own } of pieces) {
			const points = own.map((point) => apply(transform, point));
			// A damaged file can hold numbers that are no place on earth.
			if (points.every(({ x, y }) => Math.abs(x) < FARTHEST && Math.abs(y) < FARTHEST)) result.strokes.push({ layer, type, points, symbol });
			else skip(result, entity.objectName);
		}
	}
}

/** Where a symbol goes. Usually one place, but it can also be repeated in rows and columns. */
function insertTransforms(insert: Insert): Transform[] {
	const base = insert.block?.blockEntity?.basePoint ?? { x: 0, y: 0 };
	const moveBaseToOrigin: Transform = { ...IDENTITY, e: -base.x, f: -base.y };
	const place = placement(insert.insertPoint, insert.rotation, insert.xScale, insert.yScale);
	const turn = placement({ x: 0, y: 0 }, insert.rotation, 1, 1);
	const places: Transform[] = [];
	for (let row = 0; row < Math.max(1, insert.rowCount); row++) {
		for (let column = 0; column < Math.max(1, insert.columnCount); column++) {
			const step = apply(turn, { x: column * insert.columnSpacing, y: row * insert.rowSpacing });
			const moved = { ...place, e: place.e + step.x, f: place.f + step.y };
			places.push(combine(facing(insert.normal), combine(moved, moveBaseToOrigin)));
		}
	}
	return places;
}

/**
 * DWG can store an entity as seen from below: its "normal" then points down
 * (z = -1) and its x axis runs the other way. In a floor plan that is a mirror.
 */
function facing(normal: { z: number }): Transform {
	return normal.z < 0 ? MIRROR_X : IDENTITY;
}

interface Piece {
	type: string;
	points: Point[];
}

/** The entity as chains of points. Most are one chain. Empty = not a line or curve. */
function localPieces(entity: Entity): Piece[] {
	if (entity instanceof LwPolyline || entity instanceof Polyline2D) {
		return polylinePieces(verticesOf(entity), entity.isClosed)
			.map(({ type, points }) => ({ type, points: face(entity.normal, points) }));
	}
	if (entity instanceof MLine) return multilinePieces(entity);
	const points = localPoints(entity);
	return points && points.length > 1 ? [{ type: entity.objectName, points }] : [];
}

/** The entity's own points, before the symbol around it is placed. Null = not a line or curve. */
function localPoints(entity: Entity): Point[] | null {
	// Lines, ellipses and splines are always stored in real coordinates, so
	// their normal does not mirror them. The other types need facing().
	if (entity instanceof Line) return [entity.startPoint, entity.endPoint];

	// Arc extends Circle in this library, so it has to be checked first.
	if (entity instanceof Arc) {
		const sweep = counterClockwiseSweep(entity.startAngle, entity.endAngle);
		return face(entity.normal, arcPoints(entity.center, { x: entity.radius, y: 0 }, 1, entity.startAngle, sweep));
	}
	if (entity instanceof Circle) {
		return face(entity.normal, arcPoints(entity.center, { x: entity.radius, y: 0 }, 1, 0, Math.PI * 2));
	}
	if (entity instanceof Ellipse) {
		const sweep = counterClockwiseSweep(entity.startParameter, entity.endParameter);
		const ratio = entity.normal.z < 0 ? -entity.radiusRatio : entity.radiusRatio;
		return arcPoints(entity.center, entity.majorAxisEndPoint, ratio, entity.startParameter, sweep);
	}
	if (entity instanceof Polyline3D) return entity.getPoints();
	if (entity instanceof Spline) {
		// Some splines only store the points they pass through.
		if (entity.controlPoints.length === 0 && !entity.updateFromFitPoints()) return null;
		const { success, points } = entity.tryPolygonalVertexes(SPLINE_POINTS);
		return success ? points : null;
	}
	return null;
}

function face(normal: { z: number }, points: Point[]): Point[] {
	const transform = facing(normal);
	return points.map((point) => apply(transform, point));
}

interface Bend {
	location: Point;
	bulge: number;
}

/** AutoCAD has a new and an old kind of polyline. Files from other programs often hold the old one. */
function verticesOf(polyline: LwPolyline | Polyline2D): Bend[] {
	if (polyline instanceof LwPolyline) return polyline.vertices;
	return ([...polyline.vertices] as unknown as (Bend & { flags: number })[])
		.filter(({ location, flags }) => location && !(Number(flags) & CONTROL_POINT));
}

/** Splits a polyline where it bends sharply, because a door is often one polyline: the panel and then the swing. */
function polylinePieces(vertices: Bend[], isClosed: boolean): Piece[] {
	const pieces: Piece[] = [];
	let straight: Point[] = [];
	const finish = () => {
		if (straight.length > 1) pieces.push({ type: 'LWPOLYLINE', points: straight });
		straight = [];
	};
	const segments = isClosed ? vertices.length : vertices.length - 1;
	for (let i = 0; i < segments; i++) {
		const from = vertices[i];
		const to = vertices[(i + 1) % vertices.length];
		const points = bulgePoints(from.location, to.location, from.bulge);
		if (Math.abs(from.bulge) > DOOR_BULGE) {
			finish();
			pieces.push({ type: 'ARC', points });
		} else {
			straight.push(...(straight.length > 0 ? points.slice(1) : points));
		}
	}
	finish();
	return pieces;
}

/**
 * A multiline is one entity that draws several parallel lines, often the two
 * sides of a wall. Each vertex says how far to the side each line runs, and
 * where along the way it is interrupted, for example for a door.
 */
function multilinePieces({ vertices, flags }: MLine): Piece[] {
	const pieces: Piece[] = [];
	const segments = Number(flags) & CLOSED_MLINE ? vertices.length : vertices.length - 1;
	const sideways = (vertex: MLine['vertices'][number], line: number): Point => {
		const offset = vertex.segments[line]?.parameters[0] ?? 0;
		return { x: vertex.position.x + vertex.miter.x * offset, y: vertex.position.y + vertex.miter.y * offset };
	};
	for (let i = 0; i < segments; i++) {
		const next = vertices[(i + 1) % vertices.length];
		vertices[i].segments.forEach(({ parameters }, line) => {
			const from = sideways(vertices[i], line);
			const to = sideways(next, line);
			const length = Math.hypot(to.x - from.x, to.y - from.y);
			if (length === 0) return;
			const at = (along: number): Point =>
				({ x: from.x + ((to.x - from.x) * along) / length, y: from.y + ((to.y - from.y) * along) / length });
			// After the offset come distances where the line starts, stops, starts again, and so on.
			const [, ...switches] = parameters.length > 1 ? parameters : [0, 0];
			for (let k = 0; k < switches.length; k += 2) {
				const end = Math.min(length, switches[k + 1] ?? length);
				if (end > switches[k]) pieces.push({ type: 'LINE', points: [at(switches[k]), at(end)] });
			}
		});
	}
	return pieces;
}

function isHidden(entity: Entity): boolean {
	const layer = entity.layer;
	return entity.isInvisible || (!!layer && (!layer.isOn || (Number(layer.flags) & FROZEN) !== 0));
}

function skip(result: FlatDrawing, type: string) {
	result.notDrawn[type] = (result.notDrawn[type] ?? 0) + 1;
}