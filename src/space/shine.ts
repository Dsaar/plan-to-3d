import { BufferGeometry, LinearMipmapLinearFilter, type ShaderMaterial } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { Point } from '../dwg/transform';
import { geometryOf } from './meshes';
import type { Solid } from './solids';

/*
 * Varnished wood and tiles reflect the windows a little. A thin sheet lies just above
 * the floors, with a blurred mirror image on it. It hardly shows when you look
 * straight down, and it gets stronger when you look along the floor, as in reality.
 */

/** In metres above the floor. Far enough apart not to flicker, and too thin to see. */
const LIFT = 0.006;

const SHADER = {
	name: 'FloorShine',
	// `Reflector` fills these in.
	uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
	vertexShader: /* glsl */`
		uniform mat4 textureMatrix;
		varying vec4 vMirror;
		varying vec3 vToEye;
		void main() {
			vMirror = textureMatrix * vec4(position, 1.0);
			vToEye = cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz;
			gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
		}`,
	fragmentShader: /* glsl */`
		uniform sampler2D tDiffuse;
		varying vec4 vMirror;
		varying vec3 vToEye;
		void main() {
			vec2 spot = vMirror.xy / vMirror.w;
			// The floor is not a mirror: take the average of the smaller copies around this spot.
			vec3 image = vec3(0.0);
			for (int i = 0; i < 9; i++) {
				vec2 step = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0);
				image += min(textureLod(tDiffuse, spot + step * vec2(0.006, 0.012), 2.5).rgb, vec3(4.0));
			}
			float along = 1.0 - normalize(vToEye).y;
			gl_FragColor = vec4(image / 9.0, 0.03 + 0.4 * pow(along, 3.0));
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}`,
};

/** Made once. Only its shape changes with the plan, because a new mirror for each edit would be slow. */
export function createShine(): Reflector {
	const sheet = new Reflector(new BufferGeometry(), { textureWidth: 512, textureHeight: 512, shader: SHADER });
	sheet.rotation.x = -Math.PI / 2;
	sheet.position.y = LIFT;
	(sheet.material as ShaderMaterial).transparent = true;
	const image = sheet.getRenderTarget().texture;
	image.generateMipmaps = true;
	image.minFilter = LinearMipmapLinearFilter;
	return sheet;
}

/** Lays the sheet over the finished floors of the apartment. */
export function layShine(sheet: Reflector, solids: Solid[], origin: Point) {
	const prisms = solids.filter(({ look }) => look === 'floor' || look === 'tileFloor').flatMap((solid) => solid.prisms);
	sheet.geometry.dispose();
	// `Reflector` expects a sheet that stands up, and we lay it down.
	sheet.geometry = prisms.length > 0 ? geometryOf(prisms, origin).rotateX(Math.PI / 2) : new BufferGeometry();
}