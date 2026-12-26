import type { Point } from '../dwg/transform';
import { spaceAround } from '../edit/edits';
import { allWalls, type EditWall, type Model } from '../edit/model';
import { isInside } from '../plan/outline';
import { lengthOf, pointOn } from '../plan/walls';
import type { Selection } from './pick';
import { toScreen, type View } from './view';

/** One measurement on the plan: a thin line beside the wall, with its length in cm. */
export interface Dimension {
	/** On the face of the wall. */
	from: Point;
	to: Point;
	/** Points away from the wall, 1 long. */
	out: Point;
	text: string;
	kind: 'wall' | 'opening';
	selected: boolean;
}

/** Whole centimetres where the drawing has them, otherwise one decimal. Never rounded without saying so. */
export function formatCm(cm: number): string {
	return String(Number(cm.toFixed(1)));
}

/**
 * Walls are measured along their centre line, from corner to corner. That goes on
 * the outside of the apartment, and the widths of doors and windows on the inside.
 */
export function dimensionsOf(model: Model, selection: Selection | null): Dimension[] {
	const all = allWalls(model);
	const own = all.filter((wall) => wall.home || model.parapets.includes(wall));
	const dimensions = own.flatMap((wall): Dimension[] => {
		const side = outsideOf(wall, model);
		const measure = (start: number, end: number, onSide: number, kind: Dimension['kind'], selected: boolean): Dimension => {
			const half = (wall.thickness / 2) * onSide;
			const [a, b] = [pointOn(wall, start), pointOn(wall, start, onSide)];
			return {
				from: pointOn(wall, start, half), to: pointOn(wall, end, half), out: { x: b.x - a.x, y: b.y - a.y },
				text: formatCm(end - start), kind, selected,
			};
		};
		return [
			measure(0, lengthOf(wall), side, 'wall', selection?.id === wall.id),
			...wall.openings.flatMap((opening) => {
				const [start, end] = [opening.at - opening.width / 2, opening.at + opening.width / 2];
				const isSelected = selection?.id === opening.id;
				const width = measure(start, end, -side, 'opening', isSelected);
				if (!isSelected) return [width];
				// Also show how far it is from the next corner or opening on both sides.
				const space = spaceAround(wall, opening, all);
				return [width, measure(space.start, start, -side, 'opening', true), measure(end, space.end, -side, 'opening', true)]
					.filter(({ text }) => text !== '0');
			}),
		];
	});
	// Where two texts would overlap, the first one stays.
	const rank = ({ selected, kind }: Dimension) => (selected ? 0 : kind === 'wall' ? 1 : 2);
	return dimensions.sort((a, b) => rank(a) - rank(b) || Number(b.text) - Number(a.text));
}

/** The side of a wall with the fewest rooms on it. */
function outsideOf(wall: EditWall, { rooms }: Model): 1 | -1 {
	const indoors = rooms.filter(({ home, kind }) => home && kind === 'room');
	const count = (side: 1 | -1) => [0.1, 0.3, 0.5, 0.7, 0.9].filter((part) => {
		const p = pointOn(wall, lengthOf(wall) * part, side * (wall.thickness / 2 + 5));
		return indoors.some((room) => isInside(room, p));
	}).length;
	return count(1) <= count(-1) ? 1 : -1;
}

/** Space on the screen that a text takes up. */
export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

const COLOURS = { wall: '#475569', opening: '#9a3412', selected: '#1d4ed8' };
const TICK = 4;
/** Sizes that do not fit beside each other go in rows, this many pixels apart. */
const ROW = 18;
const ROWS = 6;

/** Draws in screen pixels, so the text stays readable at every zoom level. Skips what does not fit. */
export function drawDimensions(context: CanvasRenderingContext2D, view: View, dimensions: Dimension[], taken: Box[]) {
	context.textAlign = 'center';
	context.lineJoin = 'round';
	for (const { from, to, out, text, kind, selected } of dimensions) {
		const [a, b] = [toScreen(view, from), toScreen(view, to)];
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		context.font = `${selected ? 700 : 500} ${selected ? 13 : 11}px system-ui, sans-serif`;
		const textWidth = context.measureText(text).width;
		if (!selected && length < textWidth * (kind === 'wall' ? 1.3 : 0.8)) continue;

		// The screen has y pointing down, so the direction flips.
		const away = { x: out.x, y: -out.y };
		const at = (p: Point, distance: number) => ({ x: p.x + away.x * distance, y: p.y + away.y * distance });
		const angle = Math.atan2(b.y - a.y, b.x - a.x);
		const boxAt = (distance: number): Box => ({
			...at({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance + 9),
			width: Math.abs(Math.cos(angle)) * textWidth + Math.abs(Math.sin(angle)) * 13 + 4,
			height: Math.abs(Math.sin(angle)) * textWidth + Math.abs(Math.cos(angle)) * 13 + 4,
		});
		const isTaken = (distance: number) => taken.some((other) => overlaps(boxAt(distance), other));
		let offset = selected ? 16 : 9;
		// What is selected always shows its sizes, so those move further out until there is space.
		for (let row = 1; selected && row < ROWS && isTaken(offset); row++) offset += ROW;
		if (!selected && isTaken(offset)) continue;
		const middle = boxAt(offset);
		taken.push(middle);

		const colour = selected ? COLOURS.selected : COLOURS[kind];
		context.strokeStyle = colour;
		context.lineWidth = selected ? 1.5 : 1;
		context.beginPath();
		const [start, end] = [at(a, offset), at(b, offset)];
		context.moveTo(start.x, start.y);
		context.lineTo(end.x, end.y);
		for (const p of [a, b]) {
			const [inner, outer] = [at(p, offset - TICK), at(p, offset + TICK)];
			context.moveTo(inner.x, inner.y);
			context.lineTo(outer.x, outer.y);
		}
		context.stroke();

		context.save();
		context.translate(middle.x, middle.y);
		// Never upside down.
		context.rotate(angle > Math.PI / 2 + 0.01 ? angle - Math.PI : angle <= -Math.PI / 2 + 0.01 ? angle + Math.PI : angle);
		context.textBaseline = 'middle';
		context.lineWidth = 4;
		context.strokeStyle = '#ffffffe6';
		context.strokeText(text, 0, 0);
		context.fillStyle = colour;
		context.fillText(text, 0, 0);
		context.restore();
	}
}

export function overlaps(a: Box, b: Box): boolean {
	return Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2;
}