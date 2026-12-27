import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import { allWalls, type Model } from '../edit/model';
import { boundsOf } from '../plan/sheets';
import { cornersOf } from '../plan/walls';
import { dimensionsOf, drawDimensions, overlaps, type Box } from './dimensions';
import { gripOf, planLayers, roomTexts, strokesPath, type Grip, type RoomText } from './draw';
import { pickAt, type Selection } from './pick';
import { fit, keepMiddle, mainBounds, pan, reveal, toDrawing, toScreen, zoomAt, type Size, type View } from './view';

interface Props {
	model: Model;
	/** The original drawing. Empty when the plan was restored from an earlier visit. */
	strokes: Stroke[];
	highlightedLayer: string | null;
	showLines: boolean;
	showDimensions: boolean;
	selection: Selection | null;
	/** Waiting for a click that says where to put a new door or window. */
	placing: boolean;
	/** Points are in drawing coordinates. `slack` is how far off a click may be, in cm. */
	onClick: (at: Point, slack: number) => void;
	/** The selected element is being dragged. Ends with a drop, or with a cancel. */
	onDrag: (from: Point, to: Point) => void;
	onDrop: () => void;
	onCancel: () => void;
	/** Buttons that belong to the plan. They stand over it, next to "Show all". */
	children: ReactNode;
}

/** A press that moves less than this many pixels is a click, not a drag. */
const CLICK_SLOP = 5;
/** How far from an element a press still counts, in pixels. A finger is less exact than a mouse. */
const SLACK = { mouse: 4, touch: 12 };
const GRIP = 10;
const NO_STROKES = { base: new Path2D(), highlight: new Path2D() };

/** Draws the plan on a canvas. Drag the selected element to move it, drag anywhere else to pan. */
export function PlanView(props: Props) {
	const { model, strokes, highlightedLayer, showLines, showDimensions, selection } = props;
	const canvasRef = useRef<HTMLCanvasElement>(null);
	// The camera lives in a ref, not in state: it changes on every mouse move
	// and only the canvas needs to know, so React should not re-render.
	const viewRef = useRef<View | null>(null);
	/** The space that this view was made for. */
	const sizeRef = useRef<Size>({ width: 0, height: 0 });
	/** The user zoomed or panned. Until then, the whole plan has to stay in view. */
	const isMovedRef = useRef(false);
	const redrawRef = useRef(() => { });
	// The pointer handlers below are attached once, and look up the current props here.
	// Attaching them again for each new model would interrupt a drag.
	const propsRef = useRef(props);
	useEffect(() => {
		propsRef.current = props;
	});

	// Start with the apartment in view, or with everything if we found no apartment.
	const bounds = useMemo(() => {
		const own = allWalls(model).filter((wall) => wall.home || model.parapets.includes(wall));
		const shown = own.length > 0 ? own : model.walls;
		if (shown.length > 0) return boundsOf(shown.flatMap(cornersOf));
		return mainBounds(strokes.flatMap((s) => s.points));
	}, [model, strokes]);
	const paths = useMemo(() => {
		if (strokes.length === 0) return NO_STROKES;
		const isOn = (stroke: Stroke) => stroke.layer === highlightedLayer;
		return {
			base: strokesPath(strokes.filter((stroke) => !isOn(stroke))),
			highlight: strokesPath(strokes.filter(isOn)),
		};
	}, [strokes, highlightedLayer]);
	const layers = useMemo(() => planLayers(model, selection), [model, selection]);
	const texts = useMemo(() => roomTexts(model), [model]);
	const dimensions = useMemo(() => (showDimensions
		? dimensionsOf(model, selection)
		// What is selected always shows its size.
		: dimensionsOf(model, selection).filter(({ selected }) => selected)), [model, selection, showDimensions]);
	const grip = useMemo(() => gripOf(model, selection), [model, selection]);

	useEffect(() => {
		const canvas = canvasRef.current!;
		const context = canvas.getContext('2d')!;
		let frame = 0;

		function draw() {
			frame = 0;
			const { clientWidth: width, clientHeight: height } = canvas;
			// Hidden while only the 3D view is shown.
			if (width === 0 || height === 0) return;
			const ratio = window.devicePixelRatio || 1;
			canvas.width = width * ratio;
			canvas.height = height * ratio;
			const before = sizeRef.current;
			const isResized = width !== before.width || height !== before.height;
			let view = viewRef.current;
			if (!view || (isResized && !isMovedRef.current)) view = fit(bounds, width, height);
			else if (isResized) {
				view = keepMiddle(view, before, { width, height });
				// On a phone, tapping an element opens the sheet, which takes space away from the plan.
				if (grip) view = reveal(view, grip.at, { width, height });
			}
			viewRef.current = view;
			sizeRef.current = { width, height };

			context.setTransform(
				view.scale * ratio, 0,
				0, -view.scale * ratio,
				view.offsetX * ratio, view.offsetY * ratio,
			);
			for (const { path, colour, rule = 'nonzero' } of layers) {
				context.fillStyle = colour;
				context.fill(path, rule);
			}
			if (showLines) {
				// Dividing by the scale keeps lines equally thin at every zoom level.
				context.lineWidth = 0.6 / view.scale;
				context.strokeStyle = highlightedLayer === null ? '#64748b66' : '#94a3b844';
				context.stroke(paths.base);
				context.lineWidth = 1.8 / view.scale;
				context.strokeStyle = '#1d4ed8';
				context.stroke(paths.highlight);
			}

			// Text is drawn in screen pixels, so it stays readable and is not mirrored.
			context.setTransform(ratio, 0, 0, ratio, 0, 0);
			const taken: Box[] = [];
			// The sizes of the selected element come first, so everything else makes way for them.
			drawDimensions(context, view, dimensions.filter(({ selected }) => selected), taken);
			drawRoomTexts(context, view, texts, taken);
			drawDimensions(context, view, dimensions.filter(({ selected }) => !selected), taken);
			if (grip) drawGrip(context, view, grip);
		}

		// Many moves can arrive between two screen refreshes. Draw once for all.
		const redraw = () => {
			if (!frame) frame = requestAnimationFrame(draw);
		};
		redrawRef.current = redraw;

		const resize = new ResizeObserver(redraw);
		resize.observe(canvas);
		redraw();
		return () => {
			resize.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [bounds, paths, layers, texts, dimensions, grip, showLines, highlightedLayer]);

	useEffect(() => {
		const canvas = canvasRef.current!;
		const pointers = new Map<number, Point>();
		/** Where the press began, for as long as it can still be a click. */
		let press: Point | null = null;
		/** Where the selected element was picked up, in the drawing. Null = this press pans. */
		let held: Point | null = null;
		let dragging = false;

		const position = (event: MouseEvent): Point => {
			const box = canvas.getBoundingClientRect();
			return { x: event.clientX - box.left, y: event.clientY - box.top };
		};
		const slackOf = (event: PointerEvent) => (event.pointerType === 'touch' ? SLACK.touch : SLACK.mouse);
		const change = (update: (view: View) => View) => {
			if (viewRef.current) viewRef.current = update(viewRef.current);
			isMovedRef.current = true;
			redrawRef.current();
		};
		const isOnSelected = (event: PointerEvent): boolean => {
			const { model, selection, placing } = propsRef.current;
			const view = viewRef.current;
			const grip = gripOf(model, selection);
			if (!view || !grip || placing) return false;
			const p = position(event);
			const centre = toScreen(view, grip.at);
			if (Math.hypot(p.x - centre.x, p.y - centre.y) < GRIP + slackOf(event)) return true;
			return pickAt(model, toDrawing(view, p), slackOf(event) / view.scale)?.id === selection!.id;
		};
		const stopDragging = (keep: boolean) => {
			if (dragging) propsRef.current[keep ? 'onDrop' : 'onCancel']();
			dragging = false;
			held = null;
		};

		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			// A trackpad pinch arrives as a wheel event with ctrlKey and small steps.
			const speed = event.ctrlKey ? 0.01 : 0.0015;
			change((view) => zoomAt(view, position(event), Math.exp(-event.deltaY * speed)));
		};
		const onDown = (event: PointerEvent) => {
			canvas.setPointerCapture(event.pointerId);
			// Leave the number field that may still have the focus, so its value counts.
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
			pointers.set(event.pointerId, position(event));
			press = pointers.size === 1 ? position(event) : null;
			// A second finger means zoom, so put back what the first one was moving.
			if (pointers.size > 1) stopDragging(false);
			else if (viewRef.current && isOnSelected(event)) held = toDrawing(viewRef.current, press!);
		};
		const onMove = (event: PointerEvent) => {
			const before = pointers.get(event.pointerId);
			if (!before) {
				canvas.style.cursor = propsRef.current.placing ? 'crosshair' : isOnSelected(event) ? 'move' : '';
				return;
			}
			const after = position(event);
			if (press && Math.hypot(after.x - press.x, after.y - press.y) < CLICK_SLOP) return;
			press = null;
			pointers.set(event.pointerId, after);
			if (held && viewRef.current) {
				dragging = true;
				propsRef.current.onDrag(held, toDrawing(viewRef.current, after));
				return;
			}
			const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
			if (!other) {
				change((view) => pan(view, after.x - before.x, after.y - before.y));
				return;
			}
			// Two fingers: zoom around the finger that is not moving.
			const distance = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
			change((view) => zoomAt(view, other, distance(after) / distance(before)));
		};
		const onUp = (event: PointerEvent) => {
			pointers.delete(event.pointerId);
			const view = viewRef.current;
			const isUp = event.type === 'pointerup';
			if (press && view && isUp) propsRef.current.onClick(toDrawing(view, press), slackOf(event) / view.scale);
			press = null;
			stopDragging(isUp);
		};

		// React's onWheel cannot call preventDefault, so listen on the canvas itself.
		canvas.addEventListener('wheel', onWheel, { passive: false });
		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);
		return () => {
			canvas.removeEventListener('wheel', onWheel);
			canvas.removeEventListener('pointerdown', onDown);
			canvas.removeEventListener('pointermove', onMove);
			canvas.removeEventListener('pointerup', onUp);
			canvas.removeEventListener('pointercancel', onUp);
		};
	}, []);

	function showAll() {
		viewRef.current = null;
		isMovedRef.current = false;
		redrawRef.current();
	}

	return (
		<>
			<canvas ref={canvasRef} aria-label="Floor plan" />
			<div className="tools">
				{props.children}
				<button type="button" className="show-all" onClick={showAll}>Show all</button>
			</div>
		</>
	);
}

/** The name and the area of each room. A line that does not fit is left out until you zoom in. */
function drawRoomTexts(context: CanvasRenderingContext2D, view: View, texts: RoomText[], taken: Box[]) {
	context.textAlign = 'center';
	context.textBaseline = 'alphabetic';
	context.lineJoin = 'round';
	for (const { at, lines, left, right } of texts) {
		const p = toScreen(view, at);
		const [start, end] = [toScreen(view, { x: left, y: at.y }).x, toScreen(view, { x: right, y: at.y }).x];
		const measured = lines.map((line, i) => {
			const font = `${i === 0 ? 600 : 400} 13px system-ui, sans-serif`;
			context.font = font;
			return { line, font, y: p.y + i * 17 - 2, width: context.measureText(line).width };
		}).filter(({ width }) => width <= end - start);
		// Move sideways just far enough to stay off the walls, with all lines still below each other.
		const half = Math.max(0, ...measured.map(({ width }) => width)) / 2;
		const x = Math.min(end - half, Math.max(start + half, p.x));
		for (const { line, font, y, width } of measured) {
			const box = { x, y: y - 4, width, height: 16 };
			if (taken.some((other) => overlaps(box, other))) continue;
			taken.push(box);
			context.font = font;
			context.lineWidth = 4;
			context.strokeStyle = '#ffffffd9';
			context.strokeText(line, x, y);
			context.fillStyle = '#0f172a';
			context.fillText(line, x, y);
		}
	}
}

/** A round handle with an arrow on both sides. */
function drawGrip(context: CanvasRenderingContext2D, view: View, { at, direction }: Grip) {
	const { x, y } = toScreen(view, at);
	context.save();
	context.translate(x, y);
	context.rotate(Math.atan2(-direction.y, direction.x));
	context.beginPath();
	context.arc(0, 0, GRIP, 0, 2 * Math.PI);
	context.fillStyle = '#fff';
	context.fill();
	context.lineWidth = 2;
	context.strokeStyle = '#1d4ed8';
	context.stroke();
	context.beginPath();
	for (const side of [-1, 1]) {
		context.moveTo(side * 2, 0);
		context.lineTo(side * 6, 0);
		context.moveTo(side * 3.5, -2.5);
		context.lineTo(side * 6, 0);
		context.lineTo(side * 3.5, 2.5);
	}
	context.stroke();
	context.restore();
}
