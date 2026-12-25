import { fromFrame, SAME_LINE, toFrame, type Direction, type Face, type Segment } from './faces';
import { insideFill, type FillArea } from './fills';

/** The space between two neighbouring parallel lines, for as long as nothing changes. In cm. */
export interface Strip {
	/** Index into the list of directions. */
	direction: number;
	low: number;
	high: number;
	start: number;
	end: number;
	/** The layers that draw the two lines. */
	lowLayers: string[];
	highLayers: string[];
	/** Hatched or coloured in. */
	filled: boolean;
	/** One of several equal strips side by side: stairs, tiles or decking. */
	repeats: boolean;
}

/** A line at one position along the sweep. It can be drawn on several layers at once. */
interface Line {
	across: number;
	layers: string[];
}

/** Walks along one direction and lists the space between every two neighbouring lines. */
export function findStrips(
	{ angle, faces }: Direction, direction: number, fills: FillArea[], maxWidth: number,
): Strip[] {
	const starts = [...faces].sort((a, b) => a.start - b.start);
	const cuts = [...new Set(faces.flatMap((face) => [face.start, face.end]))].sort((a, b) => a - b);
	const strips: Strip[] = [];
	let open = new Map<string, Strip>();
	let active: Face[] = [];
	let nextStart = 0;

	for (let i = 1; i < cuts.length; i++) {
		const [start, end] = [cuts[i - 1], cuts[i]];
		if (end - start < 0.05) continue;
		const middle = (start + end) / 2;
		active = active.filter((face) => face.end > middle);
		for (; nextStart < starts.length && starts[nextStart].start < middle; nextStart++) {
			if (starts[nextStart].end > middle) active.push(starts[nextStart]);
		}
		const lines = asLines(active);

		const now = new Map<string, Strip>();
		for (let j = 1; j < lines.length; j++) {
			const [low, high] = [lines[j - 1], lines[j]];
			const width = high.across - low.across;
			if (width > maxWidth) continue;
			// Three samples, because a pipe can leave a hole in the hatching.
			const filled = [0.2, 0.5, 0.8].filter((part) =>
				insideFill(fromFrame(middle, low.across + width * part, angle), fills)).length >= 2;
			const repeats = !filled && isRepeating(lines, j);
			const key = [low.across.toFixed(1), high.across.toFixed(1), filled, repeats, low.layers, '|', high.layers].join();
			const before = open.get(key);
			if (before && start - before.end < 0.1) {
				before.end = end;
				now.set(key, before);
				continue;
			}
			const strip: Strip = {
				direction, start, end, filled, repeats,
				low: low.across, high: high.across, lowLayers: low.layers, highLayers: high.layers,
			};
			strips.push(strip);
			now.set(key, strip);
		}
		open = now;
	}
	return strips;
}

function asLines(active: Face[]): Line[] {
	const lines: Line[] = [];
	for (const { across, layer } of [...active].sort((a, b) => a.across - b.across)) {
		const last = lines[lines.length - 1];
		if (!last || across - last.across >= SAME_LINE) lines.push({ across, layers: [layer] });
		else if (!last.layers.includes(layer)) last.layers.push(layer);
	}
	for (const line of lines) line.layers.sort();
	return lines;
}

/** True when the strip between lines j-1 and j is one of at least three equal strips in a row. */
function isRepeating(lines: Line[], j: number): boolean {
	const width = (k: number) => lines[k].across - lines[k - 1].across;
	const same = (k: number) => k >= 1 && k < lines.length && Math.abs(width(k) - width(j)) < 0.5;
	let run = 1;
	for (let k = j - 1; same(k); k--) run++;
	for (let k = j + 1; same(k); k++) run++;
	return run >= 3;
}

/**
 * Do several lines run right across the strip? The inside of a wall is empty,
 * apart from the odd pipe. Between two stair handrails there is a line per step.
 */
export function isCrossed(strip: Strip, angle: number, segments: Segment[]): boolean {
	const length = strip.end - strip.start;
	let crossings = 0;
	for (const { from, to } of segments) {
		const a = toFrame(from, angle);
		const b = toFrame(to, angle);
		if (Math.min(a.across, b.across) > strip.low - 1 || Math.max(a.across, b.across) < strip.high + 1) continue;
		const part = ((strip.low + strip.high) / 2 - a.across) / (b.across - a.across);
		const along = a.along + part * (b.along - a.along);
		if (along > strip.start + 5 && along < strip.end - 5) crossings++;
	}
	return crossings >= 4 && crossings / length > 1 / 40;
}

/** Do lines across the strip close it off at this point? */
export function isClosedAt(strip: Strip, along: number, angle: number, segments: Segment[]): boolean {
	let covered = 0;
	for (const { from, to } of segments) {
		const a = toFrame(from, angle);
		const b = toFrame(to, angle);
		if (Math.abs(a.along - along) > 1.5 || Math.abs(b.along - along) > 1.5) continue;
		covered += Math.max(0, Math.min(strip.high, Math.max(a.across, b.across)) - Math.max(strip.low, Math.min(a.across, b.across)));
	}
	return covered > 0.6 * (strip.high - strip.low);
}