import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

/*
 * Wood, tiles and plaster, drawn in code. So there is nothing to download, and no
 * licence to think about. Every texture is almost white: it only makes the colour of
 * the material a little lighter or darker. The shapes in the 3D view have texture
 * coordinates in metres, so a texture of `metres` wide has its true size.
 */

export interface Surface {
	/** The colours. */
	map?: Texture;
	/** Dark is low, light is high. It gives joints and plaster some relief without extra triangles. */
	bump: Texture;
}

/** Always the same "random" numbers, so the floor looks the same on every visit. */
function dice(seed: number): () => number {
	return () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
}

function draw(pixels: number, paint: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = pixels;
	paint(canvas.getContext('2d')!);
	return canvas;
}

function toTexture(canvas: HTMLCanvasElement, metres: number, isColour: boolean): Texture {
	const texture = new CanvasTexture(canvas);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.repeat.set(1 / metres, 1 / metres);
	// Keeps the floor sharp when you look along it.
	texture.anisotropy = 8;
	if (isColour) texture.colorSpace = SRGBColorSpace;
	return texture;
}

const grey = (level: number, alpha = 1) => `rgba(${level}, ${level}, ${level}, ${alpha})`;

/** Oak planks of 16 cm wide and 1.2 m long. */
export function wood(): Surface {
	const [pixels, metres, rows] = [1024, 2.4, 15];
	const height = pixels / rows;
	const length = pixels / 2;
	const random = dice(7);
	const planks = Array.from({ length: rows }, (_, row) => {
		const shift = random() * length;
		return [0, 1].map((i) => ({ x: shift + i * length, y: row * height, tone: random(), grain: Math.floor(random() * 1e6) + 1 }));
	}).flat();
	/** A plank that sticks out on the right comes back in on the left, so the texture can be repeated. */
	const each = (context: CanvasRenderingContext2D, paint: (plank: (typeof planks)[0], x: number) => void) => {
		for (const plank of planks) {
			for (const x of [plank.x, plank.x - pixels]) {
				context.save();
				context.beginPath();
				context.rect(x, plank.y, length, height);
				context.clip();
				paint(plank, x);
				context.restore();
			}
		}
	};
	const map = draw(pixels, (context) => each(context, ({ y, tone, grain }, x) => {
		const light = 205 + tone * 42;
		context.fillStyle = `rgb(${light}, ${light - 3 - tone * 4}, ${light - 8 - tone * 6})`;
		context.fillRect(x, y, length, height);
		const next = dice(grain);
		for (let i = 0; i < 34; i++) {
			const from = y + next() * height;
			const bend = (next() - 0.5) * 14;
			context.strokeStyle = next() < 0.7 ? `rgba(110, 72, 40, ${0.05 + next() * 0.13})` : `rgba(255, 244, 225, ${next() * 0.2})`;
			context.lineWidth = 0.6 + next() * 2.2;
			context.beginPath();
			context.moveTo(x, from);
			context.bezierCurveTo(x + length * 0.3, from + bend, x + length * 0.6, from - bend, x + length, from + bend * 0.5);
			context.stroke();
		}
		context.strokeStyle = 'rgba(60, 38, 20, 0.55)';
		context.lineWidth = 2;
		context.strokeRect(x, y, length, height);
	}));
	const bump = draw(pixels, (context) => each(context, (plank, x) => {
		context.fillStyle = grey(225 + plank.tone * 30);
		context.fillRect(x, plank.y, length, height);
		context.strokeStyle = grey(90);
		context.lineWidth = 3;
		context.strokeRect(x, plank.y, length, height);
	}));
	return { map: toTexture(map, metres, true), bump: toTexture(bump, metres, false) };
}

/** Stone tiles of 60 x 60 cm. */
export function tiles(): Surface {
	const [pixels, metres, across] = [1024, 2.4, 4];
	const size = pixels / across;
	const random = dice(11);
	const map = draw(pixels, (context) => {
		for (let i = 0; i < across * across; i++) {
			const [x, y] = [(i % across) * size, Math.floor(i / across) * size];
			context.fillStyle = grey(222 + random() * 16);
			context.fillRect(x, y, size, size);
			for (let spot = 0; spot < 260; spot++) {
				context.fillStyle = grey(random() < 0.5 ? 150 : 255, random() * 0.13);
				context.beginPath();
				context.ellipse(x + random() * size, y + random() * size, 2 + random() * 16, 1 + random() * 5, random() * 3, 0, 7);
				context.fill();
			}
			context.strokeStyle = grey(140);
			context.lineWidth = 2;
			context.strokeRect(x, y, size, size);
		}
	});
	const bump = draw(pixels, (context) => {
		context.fillStyle = grey(255);
		context.fillRect(0, 0, pixels, pixels);
		context.strokeStyle = grey(110);
		context.lineWidth = 3;
		for (let i = 0; i < across * across; i++) context.strokeRect((i % across) * size, Math.floor(i / across) * size, size, size);
	});
	return { map: toTexture(map, metres, true), bump: toTexture(bump, metres, false) };
}

/** Painted plaster is not perfectly flat. You only see it where light falls along the wall. */
export function plaster(): Surface {
	const random = dice(3);
	const bump = draw(256, (context) => {
		context.fillStyle = grey(128);
		context.fillRect(0, 0, 256, 256);
		for (let spot = 0; spot < 2600; spot++) {
			const [x, y, size] = [random() * 256, random() * 256, 1.5 + random() * 4];
			context.fillStyle = grey(random() < 0.5 ? 96 : 160, 0.25);
			for (const [dx, dy] of [[0, 0], [-256, 0], [0, -256], [-256, -256]]) {
				context.beginPath();
				context.arc(x + dx + 4, y + dy + 4, size, 0, 7);
				context.fill();
			}
		}
	});
	return { bump: toTexture(bump, 0.5, false) };
}