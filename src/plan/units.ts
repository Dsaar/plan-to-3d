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

/** Trusts the size of the doors over what the file says, because files are often wrong. */
export function guessUnit(statedCode: number, swings: DoorSwing[]): UnitGuess {
	const stated = UNITS.find((unit) => unit.code === statedCode);
	const doorsIn = (unit: Unit) =>
		swings.filter(({ radius }) => radius * unit.cm >= DOOR_CM.min && radius * unit.cm <= DOOR_CM.max).length;
	const best = UNITS.reduce((a, b) => (doorsIn(b) > doorsIn(a) ? b : a));
	const count = doorsIn(best);

	if (count < 2) {
		return stated
			? { unit: stated, warning: null }
			: { unit: UNITS[1], warning: 'The file does not state its unit and has no doors to measure. Centimetres are a guess.' };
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