import type { Stroke } from '../dwg/flatten';
import type { DoorSwing } from './doorSwings';

export interface Unit {
	name: string;
	/** Centimetres in one drawing unit. */
	cm: number;
	/** The code a DWG uses for this unit in $INSUNITS. */
	code: number;
}

export const UNITS: Unit[] = [
	{ name: 'millimetres', cm: 0.1, code: 4 },
	{ name: 'centimetres', cm: 1, code: 5 },
	{ name: 'metres', cm: 100, code: 6 },
	{ name: 'inches', cm: 2.54, code: 1 },
	{ name: 'feet', cm: 30.48, code: 2 },
];

export interface UnitGuess {
	unit: Unit;
	warning: string | null;
}

/** Almost every hinged door in a home is between these widths. */
const DOOR_CM = { min: 58, max: 112 };

/** Half of all the ink of a home lies within about this many cm. Measured on 14 drawings: 4 to 33 metres. */
const TYPICAL_SPREAD = 1100;
/** A stated unit that puts it closer together or further apart than this cannot be right. */
const SPREAD_CM = { min: 100, max: 10_000 };

/**
 * The smallest width, and the smallest height, that hold half of everything
 * drawn. Unlike the size of the whole drawing, a title block or a second plan
 * far away hardly changes it. Long lines count for more than short ones.
 */
export function spreadOf(strokes: Stroke[]): number {
	const ends = strokes.flatMap(({ points }) => points.slice(1).flatMap((to, i) => {
		const from = points[i];
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		return [{ ...from, length }, { ...to, length }];
	}));
	const half = ends.reduce((sum, { length }) => sum + length, 0) / 2;
	const smallest = (axis: 'x' | 'y') => {
		ends.sort((a, b) => a[axis] - b[axis]);
		let [first, sum, best] = [0, 0, Infinity];
		for (const end of ends) {
			sum += end.length;
			while (sum - ends[first].length >= half) sum -= ends[first++].length;
			if (sum >= half) best = Math.min(best, end[axis] - ends[first][axis]);
		}
		return best;
	};
	return Math.max(smallest('x'), smallest('y'));
}

/** Trusts the size of the doors over what the file says, because files are often wrong. */
export function guessUnit(statedCode: number, swings: DoorSwing[], spread: number): UnitGuess {
	const stated = UNITS.find((unit) => unit.code === statedCode);
	const doorsIn = (unit: Unit) =>
		swings.filter(({ radius }) => radius * unit.cm >= DOOR_CM.min && radius * unit.cm <= DOOR_CM.max).length;
	const best = UNITS.reduce((a, b) => (doorsIn(b) > doorsIn(a) ? b : a));
	const count = doorsIn(best);

	if (count < 2) {
		if (stated && spread * stated.cm > SPREAD_CM.min && spread * stated.cm < SPREAD_CM.max) return { unit: stated, warning: null };
		// Millimetres, centimetres and metres are so far apart that the size of the drawing tells them apart.
		const misfit = (unit: Unit) => Math.abs(Math.log((spread * unit.cm) / TYPICAL_SPREAD));
		const unit = UNITS.slice(0, 3).reduce((a, b) => (misfit(b) < misfit(a) ? b : a));
		return {
			unit,
			warning: stated
				? `The file says ${stated.name}, but then the plan has an impossible size. We take ${unit.name}. Check a length you know.`
				: `The file does not state its unit and we found no doors to measure. From the size of the drawing we take ${unit.name}. Check a length you know.`,
		};
	}
	if (!stated) {
		return {
			unit: best,
			warning: `The file does not state its unit. ${count} door swings are door-sized in ${best.name}, so we use that.`,
		};
	}
	if (stated !== best && doorsIn(stated) * 2 < count) {
		return {
			unit: best,
			warning: `The file says ${stated.name}, but its doors only make sense in ${best.name}, so we use that.`,
		};
	}
	return { unit: stated, warning: null };
}