import {
	Arc, Circle, Ellipse, Hatch, Insert, Line, LwPolyline, MText, Spline, TextEntity,
	type BlockRecord, type Entity,
} from '@node-projects/acad-ts';
import { arcPoints, bulgePoints, counterClockwiseSweep } from './curves';
import { apply, combine, IDENTITY, MIRROR_X, placement, type Point, type Transform } from './transform';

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
			const placed = result.symbols.push({ name: target.name, parent: symbol }) - 1;
			visit(target, combine(transform, insertTransform(entity)), layer, placed, [...openBlocks, target], result);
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

		if (entity instanceof TextEntity || entity instanceof MText) {
			// Text is anchored at a corner in drawing coordinates, except that mirrored text needs facing().
			const place = entity instanceof TextEntity ? combine(transform, facing(entity.normal)) : transform;
			result.labels.push({ text: entity.value, at: apply(place, entity.insertPoint) });
			continue;
		}

		const points = localPoints(entity);
		if (!points || points.length < 2) {
			skip(result, entity.objectName);
			continue;
		}
		result.strokes.push({
			layer,
			type: entity.objectName,
			points: points.map((point) => apply(transform, point)),
			symbol,
		});
	}
}

function insertTransform(insert: Insert): Transform {
	const base = insert.block?.blockEntity?.basePoint ?? { x: 0, y: 0 };
	const moveBaseToOrigin: Transform = { ...IDENTITY, e: -base.x, f: -base.y };
	const place = placement(insert.insertPoint, insert.rotation, insert.xScale, insert.yScale);
	return combine(facing(insert.normal), combine(place, moveBaseToOrigin));
}

/**
 * DWG can store an entity as seen from below: its "normal" then points down
 * (z = -1) and its x axis runs the other way. In a floor plan that is a mirror.
 */
function facing(normal: { z: number }): Transform {
	return normal.z < 0 ? MIRROR_X : IDENTITY;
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
	if (entity instanceof LwPolyline) return face(entity.normal, polylinePoints(entity));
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

function polylinePoints(polyline: LwPolyline): Point[] {
	const vertices = polyline.vertices;
	const points: Point[] = vertices.length > 0 ? [vertices[0].location] : [];
	const segments = polyline.isClosed ? vertices.length : vertices.length - 1;
	for (let i = 0; i < segments; i++) {
		const from = vertices[i];
		const to = vertices[(i + 1) % vertices.length];
		points.push(...bulgePoints(from.location, to.location, from.bulge).slice(1));
	}
	return points;
}

function isHidden(entity: Entity): boolean {
	const layer = entity.layer;
	return entity.isInvisible || (!!layer && (!layer.isOn || (Number(layer.flags) & FROZEN) !== 0));
}

function skip(result: FlatDrawing, type: string) {
	result.notDrawn[type] = (result.notDrawn[type] ?? 0) + 1;
}