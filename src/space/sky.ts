import { CanvasTexture, EquirectangularReflectionMapping, SRGBColorSpace } from 'three';

/** The sky and the haze below the horizon, as a panorama drawn in code. The glass and the metal reflect it too. */
export function drawSky(): CanvasTexture {
	const canvas = document.createElement('canvas');
	canvas.width = 16;
	canvas.height = 512;
	const context = canvas.getContext('2d')!;
	// From straight up, at 0, to straight down, at 1. The horizon is in the middle.
	const colours = context.createLinearGradient(0, 0, 0, canvas.height);
	const stops: [number, string][] = [
		[0, '#6fa3d8'], [0.3, '#9cc3e6'], [0.45, '#cfe1ef'], [0.495, '#eaf0f3'], [0.505, '#d9dedf'], [0.56, '#dcdfde'], [1, '#e6e7e4'],
	];
	for (const [at, colour] of stops) colours.addColorStop(at, colour);
	context.fillStyle = colours;
	context.fillRect(0, 0, canvas.width, canvas.height);
	const sky = new CanvasTexture(canvas);
	sky.mapping = EquirectangularReflectionMapping;
	sky.colorSpace = SRGBColorSpace;
	return sky;
}