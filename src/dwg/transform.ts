/** How we count a symbol that is only a link to another file. Kept here, because the page may not load the DWG reader itself. */
export const LINKED_DRAWING = 'linked drawing';

export interface Point {
	x: number;
	y: number;
}

/**
 * A 2D transform, stored as six numbers:
 *   x' = a*x + c*y + e
 *   y' = b*x + d*y + f
 */
export interface Transform {
	a: number; b: number;
	c: number; d: number;
	e: number; f: number;
}

export const IDENTITY: Transform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Flips left and right. */
export const MIRROR_X: Transform = { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function apply(t: Transform, p: Point): Point {
	return { x: t.a * p.x + t.c * p.y + t.e, y: t.b * p.x + t.d * p.y + t.f };
}

/** The transform that applies `inner` first and `outer` second. */
export function combine(outer: Transform, inner: Transform): Transform {
	return {
		a: outer.a * inner.a + outer.c * inner.b,
		b: outer.b * inner.a + outer.d * inner.b,
		c: outer.a * inner.c + outer.c * inner.d,
		d: outer.b * inner.c + outer.d * inner.d,
		e: outer.a * inner.e + outer.c * inner.f + outer.e,
		f: outer.b * inner.e + outer.d * inner.f + outer.f,
	};
}

/** Scale, then rotate (radians), then move to `at`: how a DWG places a symbol. */
export function placement(at: Point, rotation: number, scaleX: number, scaleY: number): Transform {
	const cos = Math.cos(rotation);
	const sin = Math.sin(rotation);
	return {
		a: cos * scaleX, b: sin * scaleX,
		c: -sin * scaleY, d: cos * scaleY,
		e: at.x, f: at.y,
	};
}