import {
	AgXToneMapping, CircleGeometry, Color, DirectionalLight, Group, Mesh, MeshBasicMaterial, MOUSE, NeutralToneMapping, PCFShadowMap,
	PerspectiveCamera, PMREMGenerator, Raycaster, Scene, ShadowMaterial, TOUCH, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { Point } from '../dwg/transform';
import { allWalls, type Model } from '../edit/model';
import { createDaylight } from '../light/daylight';
import { isInside } from '../plan/outline';
import { boundsOf } from '../plan/sheets';
import { cornersOf } from '../plan/walls';
import { overlaps, type Box } from '../view/dimensions';
import { roomTexts } from '../view/draw';
import type { Selection } from '../view/pick';
import { CEILING, EYE, SLAB } from './heights';
import { dressMaterials, elementHit, geometryOf, MATERIALS, meshesOf, toPlan, toSpace } from './meshes';
import { drawSky } from './sky';
import { createShine, layShine } from './shine';
import { highlightOf, solidsOf, type Solid } from './solids';
import { standIn, widestWindow } from './viewpoint';

/** From where we look: around the apartment, straight down on it, or standing in one of its rooms. */
export type Camera = { kind: 'around' | 'above' } | { kind: 'inside'; roomId: string };

/** The element under a click, and where it was hit, in cm on the plan. */
export interface Picked {
	element: Selection;
	at: Point;
}

export interface Stage {
	setModel(model: Model): void;
	setSelection(selection: Selection | null): void;
	setCamera(camera: Camera): void;
	dispose(): void;
}

type Size = Pick<Box, 'width' | 'height'>;
/** How big a label is with the name, and with only the area. */
interface LabelSizes {
	full: Size;
	short: Size;
}

/** A press that moves less than this many pixels is a click, not a turn. */
const CLICK_SLOP = 5;
/** Field of view from top to bottom, in degrees. A tiny one from far away hardly shows any perspective, like the plan. */
const FIELD = { around: 45, above: 8 };
/** Inside a room, what matters is how much you see from left to right. */
const FIELD_INSIDE = { across: 80, min: 50, max: 78 };

/** The buttons lie over the top of the view. Keep this many pixels free there, and the same at the bottom. */
const BUTTONS = 60;

/** The way to the sun. In a room it stands lower, so it shines in through the windows. The plan does not say where north is, so this is only for show. */
const SUN = { outside: new Vector3(-0.45, 1, 0.5).normalize(), inside: new Vector3(-0.45, 0.62, 0.66).normalize() };
const SUN_COLOUR: [number, number, number] = [7, 6.6, 6];
/** Like an eye, the camera opens up in a dark room. These are its limits. */
const EXPOSURE = { outside: 0.57, balcony: 0.95, room: 1.7, min: 0.6, max: 22 };
/** Around the point you stand on, in metres. A smaller area gives sharper shadows. */
const SHADOWS_INSIDE = 9;

// The selected element itself. Pulled forward a little, so it wins from the wall that it covers.
const HIGHLIGHT = new MeshBasicMaterial({ color: '#2563eb', transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
// A faint copy that also shows through walls, so you can find it from any side.
const GHOST = new MeshBasicMaterial({ color: '#2563eb', transparent: true, opacity: 0.18, depthWrite: false, depthTest: false, toneMapped: false });

/**
 * Everything three.js: scene, light, camera and mouse. It gets the model from outside and
 * never changes it. A frame is only drawn when something changed, so it costs nothing at rest.
 */
export function createStage(
	container: HTMLElement, first: Model, onPick: (picked: Picked | null) => void,
): Stage {
	let model = first;
	let solids: Solid[] = [];
	let selection: Selection | null = null;
	let view: Camera = { kind: 'around' };
	/** What has to be built again before the next frame. A drag can send several models per frame, and only the last one counts. */
	let stale = { model: true, selection: true, camera: true };
	let frame = 0;

	const renderer = new WebGLRenderer({ antialias: true });
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = PCFShadowMap;
	// The shadows stay the same while you look around. We ask for new ones when something moved.
	renderer.shadowMap.autoUpdate = false;
	const labels = new CSS2DRenderer();
	labels.domElement.className = 'labels';
	container.append(renderer.domElement, labels.domElement);

	const corners = shownWalls(first).flatMap(cornersOf);
	const bounds = boundsOf(corners);
	// Stays the same for as long as the plan is open. Otherwise an edit would move the whole apartment.
	const origin = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
	const size = { x: (bounds.maxX - bounds.minX) / 100, y: (bounds.maxY - bounds.minY) / 100 };

	/** Everything stands within this many metres of the middle, also after moving some walls. */
	const reach = Math.max(...allWalls(first).flatMap(cornersOf).map((corner) => toSpace(corner, CEILING, origin).length())) + 5;
	const scene = new Scene();
	const sky = drawSky();
	const backdrop = new Color('#e4e9ec');
	const sun = new DirectionalLight();
	sun.color.setRGB(...SUN_COLOUR);
	sun.castShadow = true;
	sun.shadow.mapSize.set(2048, 2048);
	// Without these, a wall gives a striped shadow on itself.
	sun.shadow.normalBias = 0.04;
	sun.shadow.bias = -0.0004;
	const ground = new Mesh(new CircleGeometry(reach * 2, 48).rotateX(-Math.PI / 2), new ShadowMaterial({ opacity: 0.22 }));
	ground.position.y = -SLAB / 100;
	ground.receiveShadow = true;
	scene.add(sun, sun.target, ground);

	dressMaterials();
	const generator = new PMREMGenerator(renderer);
	const reflections = generator.fromEquirectangular(sky).texture;
	generator.dispose();
	const shiny = [MATERIALS.glass, MATERIALS.frame];
	for (const material of shiny) material.envMap = reflections;
	const daylight = createDaylight(scene, origin, redraw);
	let building = new Group();
	const shine = createShine();
	let highlight = new Group();
	let names = new Group();
	scene.add(building, shine, highlight, names);

	const camera = new PerspectiveCamera();
	/** Where we put the camera. While it is still there, the user has not turned or zoomed. */
	const placed = new Vector3();
	const controls = new OrbitControls(camera, renderer.domElement);
	controls.enableDamping = true;
	controls.dampingFactor = 0.12;
	controls.addEventListener('change', redraw);

	function redraw() {
		if (!frame) frame = requestAnimationFrame(draw);
	}

	function draw() {
		frame = 0;
		const { clientWidth: width, clientHeight: height } = container;
		// Hidden, for example because a phone shows the 2D plan.
		if (width === 0 || height === 0) return;
		if (stale.model) {
			solids = solidsOf(model);
			replace(building, (building = meshesOf(solids, origin)));
			layShine(shine, solids, origin);
			replace(names, (names = namesOf(model, origin)));
			stepOutOfWall();
		}
		if (stale.model || stale.selection) replace(highlight, (highlight = highlightMeshes(model, selection, origin)));
		if (stale.camera) placeCamera();
		const isInside = view.kind === 'inside';
		names.visible = !isInside;
		ground.visible = !isInside;
		// It draws the room a second time, so only where you can see it.
		shine.visible = isInside && shine.geometry.hasAttribute('position');
		scene.background = isInside ? sky : backdrop;
		// Turns the wide range of real light into colours for a screen. In a room, the window is a hundred times
		// as light as a corner, and AgX keeps some detail in both. Outside, the other one keeps the colours fresh.
		renderer.toneMapping = isInside ? AgXToneMapping : NeutralToneMapping;
		// The roof keeps the sun out of the rooms. From outside we leave it off, to look in.
		building.children.forEach((child) => {
			if (child.userData.look === 'roof') child.visible = isInside;
		});
		if (stale.model || stale.camera) placeSun();
		if (stale.model) askForLight();
		daylight.show(isInside ? 'inside' : 'outside');
		setExposure();
		// Between the walls of a room, shapes that shine through them are only confusing.
		highlight.children.forEach((child) => {
			child.visible = !isInside || (child as Mesh).material !== GHOST;
		});
		if (stale.model || stale.camera) measureNames();

		// After a turn the view glides on for a moment. This also asks for the next frame.
		controls.update();
		if (stale.camera) placed.copy(camera.position);
		stale = { model: false, selection: false, camera: false };
		setDepth();
		renderer.render(scene, camera);
		labels.render(scene, camera);
		hideOverlaps();
	}

	function placeSun() {
		const isInside = view.kind === 'inside';
		const range = isInside ? SHADOWS_INSIDE : reach;
		sun.target.position.copy(isInside ? camera.position : new Vector3());
		sun.position.copy(sun.target.position).addScaledVector(isInside ? SUN.inside : SUN.outside, 2 * reach);
		const lens = sun.shadow.camera;
		[lens.left, lens.right, lens.bottom, lens.top] = [-range, range, -range, range];
		[lens.near, lens.far] = [0, 4 * reach];
		lens.updateProjectionMatrix();
		renderer.shadowMap.needsUpdate = true;
	}

	function askForLight() {
		const rooms = model.rooms.filter(({ home, kind }) => home && kind === 'room')
			.map((room) => ({ id: room.id, shape: room, hasWindow: widestWindow(room, model.walls) !== null }));
		const requestFor = ({ x, y, z }: Vector3, hasRoof: boolean) =>
			({ solids, hasRoof, sun: { x, y: -z, up: y }, sunColour: SUN_COLOUR, rooms });
		daylight.update({ outside: requestFor(SUN.outside, false), inside: requestFor(SUN.inside, true) });
	}

	function setExposure() {
		const brightness = view.kind === 'inside' ? daylight.brightnessOf(view.roomId) : null;
		// Without a value it is a balcony, or a room whose light is still being calculated.
		const exposure = brightness === null
			? EXPOSURE[view.kind === 'inside' ? 'balcony' : 'outside']
			: Math.min(EXPOSURE.max, Math.max(EXPOSURE.min, EXPOSURE.room / brightness));
		renderer.toneMappingExposure = exposure;
		// The reflections are of the sky, and would become far too bright in a dark room.
		for (const material of shiny) material.envMapIntensity = EXPOSURE.outside / exposure;
	}

	/**
	 * Labels may not lie over each other. First every room gets its area, the biggest room first.
	 * Then the names are added where there is still space. Zoom in to see the others.
	 */
	function hideOverlaps() {
		const rooms = (names.children as CSS2DObject[]).map(({ element, position, userData }) => {
			const { x, y } = position.clone().project(camera);
			const at = { x: (x * container.clientWidth) / 2, y: (-y * container.clientHeight) / 2 };
			const { full, short } = userData as LabelSizes;
			return { element, full: { ...at, ...full }, box: { ...at, ...short } };
		});
		const shown: typeof rooms = [];
		for (const room of rooms) {
			const isFree = !shown.some(({ box }) => overlaps(room.box, box));
			room.element.style.opacity = isFree ? '1' : '0';
			if (isFree) shown.push(room);
		}
		for (const room of shown) {
			const isFree = !shown.some((other) => other !== room && overlaps(room.full, other.box));
			(room.element.firstElementChild as HTMLElement).hidden = !isFree;
			if (isFree) room.box = room.full;
		}
	}

	/** Asking the page for a size is slow, so do it once for each label: with the name, and with only the area. */
	function measureNames() {
		labels.render(scene, camera);
		for (const label of names.children as CSS2DObject[]) {
			const { element } = label;
			const name = element.firstElementChild as HTMLElement;
			// A label behind the camera is switched off, and would then have no size.
			element.style.display = '';
			const [full, short] = [false, true].map((hidden) => {
				name.hidden = hidden;
				return { width: element.offsetWidth, height: element.offsetHeight };
			});
			label.userData = { full, short } satisfies LabelSizes;
		}
	}

	/** Takes the old group out of the scene and puts the new one in. The graphics card does not clean up by itself. */
	function replace(old: Group, next: Group) {
		old.traverse((child) => {
			if (child instanceof Mesh) child.geometry.dispose();
			if (child instanceof CSS2DObject) child.element.remove();
		});
		scene.remove(old);
		scene.add(next);
	}

	function placeCamera() {
		const inside = view.kind === 'inside';
		const above = view.kind === 'above';
		setField();
		controls.enableRotate = !above;
		controls.enablePan = controls.enableZoom = !inside;
		controls.zoomToCursor = !inside;
		controls.mouseButtons.LEFT = above ? MOUSE.PAN : MOUSE.ROTATE;
		controls.touches.ONE = above ? TOUCH.PAN : TOUCH.ROTATE;
		// Turning around a point just in front of your eyes is the same as looking around. Dragging then pulls the room along.
		controls.rotateSpeed = inside ? -0.35 : 0.8;
		controls.minDistance = inside ? 0 : 1;
		controls.maxDistance = inside ? Infinity : 40 * Math.max(size.x, size.y);
		// From outside you stay above the ground, and in a room you can look up and down.
		[controls.minPolarAngle, controls.maxPolarAngle] = inside ? [0.15 * Math.PI, 0.85 * Math.PI] : [0, 0.48 * Math.PI];

		if (view.kind === 'inside') {
			const { roomId } = view;
			const room = model.rooms.find(({ id }) => id === roomId);
			if (!room) return;
			const { at, towards } = standIn(room, room.kind === 'balcony' ? [] : model.walls);
			camera.position.copy(toSpace(at, EYE, origin));
			// In a small room, look down a little, or you only see a piece of wall.
			const distance = Math.hypot(towards.x - at.x, towards.y - at.y);
			const direction = toSpace(towards, EYE - 15 - Math.max(0, 350 - distance) * 0.2, origin).sub(camera.position).normalize();
			controls.target.copy(camera.position).addScaledVector(direction, 0.01);
		} else {
			controls.target.set(0, 0, 0);
			// In both views north is away from you, as on the plan.
			if (above) camera.position.set(0, 1, 0.00001);
			else camera.position.set(-0.3, 0.95, 0.7);
			camera.position.setLength(distanceToFit());
		}
	}

	/** How far away the camera has to be to see every wall, when it looks at the middle from where it is now. */
	function distanceToFit(): number {
		camera.lookAt(0, 0, 0);
		const toCamera = camera.quaternion.clone().invert();
		const upwards = Math.tan((camera.fov * Math.PI) / 360) * Math.max(0.5, 1 - (2 * BUTTONS) / container.clientHeight);
		const sideways = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * 0.94;
		return Math.max(...corners.flatMap((corner) => [0, CEILING].map((height) => {
			// Seen by the camera: x goes to the right, y goes up and z comes towards it.
			const { x, y, z } = toSpace(corner, height, origin).applyQuaternion(toCamera);
			return z + Math.max(Math.abs(x) / sideways, Math.abs(y) / upwards);
		})));
	}

	function setField() {
		const { clientWidth: width, clientHeight: height } = container;
		camera.aspect = width / height;
		if (view.kind === 'inside') {
			const across = Math.tan((FIELD_INSIDE.across * Math.PI) / 360);
			const field = (Math.atan(across / camera.aspect) * 360) / Math.PI;
			camera.fov = Math.min(FIELD_INSIDE.max, Math.max(FIELD_INSIDE.min, field));
		} else {
			camera.fov = FIELD[view.kind];
		}
		// Surfaces close to each other flicker when `near` is much smaller than it has to be.
		camera.updateProjectionMatrix();
	}

	/**
	 * The graphics card spreads a limited number of depth steps between `near` and `far`. The closer
	 * these two lie around the building, the better it knows which of two surfaces is in front.
	 */
	function setDepth() {
		const distance = camera.position.length();
		camera.near = view.kind === 'inside' ? 0.05 : Math.max(0.1, distance - reach);
		camera.far = distance + reach;
		camera.updateProjectionMatrix();
	}
	/** Standing in a room while its wall is moved over you: stand somewhere else in that room. */
	function stepOutOfWall() {
		if (view.kind !== 'inside') return;
		const { roomId } = view;
		const room = model.rooms.find(({ id }) => id === roomId);
		if (room && !isInside(room, toPlan(camera.position, origin))) stale.camera = true;
	}

	const resize = new ResizeObserver(() => {
		const { clientWidth: width, clientHeight: height } = container;
		if (width === 0 || height === 0) return;
		// More than 2 pixels per dot is not visible, but costs a phone a lot.
		renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
		renderer.setSize(width, height);
		labels.setSize(width, height);
		setField();
		// Show the whole apartment again, but never take away a view that the user chose.
		if (camera.position.distanceTo(placed) < 1e-6) stale.camera = true;
		redraw();
	});
	resize.observe(container);

	let press: { x: number; y: number } | null = null;
	const onDown = (event: PointerEvent) => {
		press = event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
	};
	const onUp = (event: PointerEvent) => {
		if (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_SLOP) return;
		press = null;
		const box = renderer.domElement.getBoundingClientRect();
		const spot = new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
		const ray = new Raycaster();
		ray.setFromCamera(spot, camera);
		const hit = elementHit(ray, building);
		onPick(hit && { element: hit.element, at: toPlan(hit.point, origin) });
	};
	renderer.domElement.addEventListener('pointerdown', onDown);
	renderer.domElement.addEventListener('pointerup', onUp);

	return {
		setModel(next) {
			model = next;
			stale.model = true;
			redraw();
		},
		setSelection(next) {
			selection = next;
			stale.selection = true;
			redraw();
		},
		setCamera(next) {
			view = next;
			stale.camera = true;
			redraw();
		},
		dispose() {
			cancelAnimationFrame(frame);
			resize.disconnect();
			controls.dispose();
			daylight.dispose();
			sky.dispose();
			reflections.dispose();
			sun.dispose();
			for (const group of [building, highlight, names]) replace(group, new Group());
			shine.geometry.dispose();
			shine.dispose();
			renderer.dispose();
			renderer.domElement.remove();
			labels.domElement.remove();
		},
	};
}

/** The same choice as in the 2D plan: the apartment, or everything if we found no apartment. */
function shownWalls(model: Model) {
	const own = allWalls(model).filter((wall) => wall.home || model.parapets.includes(wall));
	return own.length > 0 ? own : allWalls(model);
}

function highlightMeshes(model: Model, selection: Selection | null, origin: Point): Group {
	const group = new Group();
	const prisms = selection ? highlightOf(model, selection) : [];
	if (prisms.length > 0) group.add(...[HIGHLIGHT, GHOST].map((material) => new Mesh(geometryOf(prisms, origin), material)));
	return group;
}

/** The names and areas of the rooms, with the same text and in the same place as on the plan. */
function namesOf(model: Model, origin: Point): Group {
	const group = new Group();
	const texts = roomTexts(model).sort((a, b) => b.area - a.area);
	for (const { at, lines } of texts) {
		const element = document.createElement('div');
		element.append(...lines.map((line) => {
			const row = document.createElement('div');
			row.dir = 'auto';
			row.textContent = line;
			return row;
		}));
		const label = new CSS2DObject(element);
		label.position.copy(toSpace(at, CEILING / 4, origin));
		group.add(label);
	}
	return group;
}