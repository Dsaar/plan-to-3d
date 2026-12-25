import type { Point } from '../dwg/transform';
import type { Wall } from '../plan/walls';

/** The wall under a point, or null. Where walls overlap, the shorter one wins, as it is harder to hit. */
export function wallAt(walls: Wall[], p: Point, slack: number): number | null {
	let found: number | null = null;
	let shortest = Infinity;
	walls.forEach(({ from, to, thickness }, i) => {
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		// Unit vector along the wall, then the point's distance along and across it.
		const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
		const along = (p.x - from.x) * ux + (p.y - from.y) * uy;
		const across = Math.abs(-(p.x - from.x) * uy + (p.y - from.y) * ux);
		if (along < -slack || along > length + slack || across > thickness / 2 + slack || length >= shortest) return;
		found = i;
		shortest = length;
	});
	return found;
}