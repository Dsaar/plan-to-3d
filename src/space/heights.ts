import type { Opening } from '../plan/openings';

/*
 * A floor plan is flat, so it does not say how high things are. Only the ceiling
 * height was given to us. The rest are normal sizes, and the app says so.
 * All sizes are in cm, measured from the floor.
 */

export const CEILING = 260;
export const PARAPET = 105;
/** The part of the floor below the rooms that you see from outside. */
export const SLAB = 25;
/** The plate lies this much below the floors. At the same height, the graphics card would mix the two up. */
export const SLAB_GAP = 1;
/** Stone on top of a parapet. It has the same outline as the parapet. */
export const CAP = 3;
/** How high a standing person's eyes are. */
export const EYE = 160;

/** Where the hole in the wall begins and ends. */
export const OPENING_HEIGHTS: Record<Opening['kind'], { bottom: number; top: number }> = {
	door: { bottom: 0, top: 220 },
	passage: { bottom: 0, top: 220 },
	window: { bottom: 100, top: 220 },
};

/** A door of at least this width, in cm, does not swing. We show it as a sliding glass door. */
export const SLIDING = 150;