import { useEffect, useMemo, useRef } from 'react';
import type { Stroke } from '../dwg/flatten';
import type { Point } from '../dwg/transform';
import type { Plan } from '../plan/recognise';
import { boundsOf } from '../plan/sheets';
import { cornersOf } from '../plan/walls';
import { planLayers, roomTexts, strokesPath } from './draw';
import { pickAt, type Selection } from './pick';
import { fit, mainBounds, pan, toDrawing, toScreen, zoomAt, type View } from './view';

interface Props {
	plan: Plan;
	highlightedLayer: string | null;
	showLines: boolean;
	selection: Selection | null;
	onSelect: (selection: Selection | null) => void;
}

/** A press that moves less than this many pixels is a click, not a drag. */
const CLICK_SLOP = 5;

/** Draws the plan on a canvas. Drag to pan, scroll or pinch to zoom, click to select. */
export function PlanView({ plan, highlightedLayer, showLines, selection, onSelect }: Props) {
	const { strokes } = plan;
	const canvasRef = useRef<HTMLCanvasElement>(null);
	// The camera lives in a ref, not in state: it changes on every mouse move
	// and only the canvas needs to know, so React should not re-render.
	const viewRef = useRef<View | null>(null);
	const redrawRef = useRef(() => { });

	// Start with the apartment in view, or with everything if we found no apartment.
	const bounds = useMemo(() => {
		const own = [...plan.walls.filter((wall) => wall.home), ...plan.parapets];
		if (own.length > 0) return boundsOf(own.flatMap(cornersOf));
		return mainBounds(plan.strokes.flatMap((s) => s.points));
	}, [plan]);
	const paths = useMemo(() => {
		const isOn = (stroke: Stroke) => stroke.layer === highlightedLayer;
		return {
			base: strokesPath(strokes.filter((stroke) => !isOn(stroke))),
			highlight: strokesPath(strokes.filter(isOn)),
		};
	}, [strokes, highlightedLayer]);
	const layers = useMemo(() => planLayers(plan, selection), [plan, selection]);
	const texts = useMemo(() => roomTexts(plan), [plan]);

	// A new drawing starts fitted to the screen.
	useEffect(() => {
		viewRef.current = null;
	}, [strokes]);

	useEffect(() => {
		const canvas = canvasRef.current!;
		const context = canvas.getContext('2d')!;
		let frame = 0;

		function draw() {
			frame = 0;
			const { clientWidth: width, clientHeight: height } = canvas;
			const ratio = window.devicePixelRatio || 1;
			canvas.width = width * ratio;
			canvas.height = height * ratio;
			const view = (viewRef.current ??= fit(bounds, width, height));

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
			context.textAlign = 'center';
			context.lineJoin = 'round';
			for (const { at, lines, width: room } of texts) {
				const p = toScreen(view, at);
				lines.forEach((line, i) => {
					context.font = `${i === 0 ? 600 : 400} 13px system-ui, sans-serif`;
					if (context.measureText(line).width > room * view.scale) return;
					const y = p.y + i * 17 - 2;
					context.lineWidth = 4;
					context.strokeStyle = '#ffffffd9';
					context.strokeText(line, p.x, y);
					context.fillStyle = '#0f172a';
					context.fillText(line, p.x, y);
				});
			}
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
	}, [bounds, paths, layers, texts, showLines, highlightedLayer]);

	useEffect(() => {
		const canvas = canvasRef.current!;
		const pointers = new Map<number, Point>();
		/** Where the press began, for as long as it can still be a click. */
		let press: Point | null = null;
		const position = (event: MouseEvent): Point => {
			const box = canvas.getBoundingClientRect();
			return { x: event.clientX - box.left, y: event.clientY - box.top };
		};
		const change = (update: (view: View) => View) => {
			if (viewRef.current) viewRef.current = update(viewRef.current);
			redrawRef.current();
		};

		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			// A trackpad pinch arrives as a wheel event with ctrlKey and small steps.
			const speed = event.ctrlKey ? 0.01 : 0.0015;
			change((view) => zoomAt(view, position(event), Math.exp(-event.deltaY * speed)));
		};
		const onDown = (event: PointerEvent) => {
			canvas.setPointerCapture(event.pointerId);
			pointers.set(event.pointerId, position(event));
			press = pointers.size === 1 ? position(event) : null;
		};
		const onMove = (event: PointerEvent) => {
			const before = pointers.get(event.pointerId);
			if (!before) return;
			const after = position(event);
			if (press && Math.hypot(after.x - press.x, after.y - press.y) < CLICK_SLOP) return;
			press = null;
			pointers.set(event.pointerId, after);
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
			if (press && view && event.type === 'pointerup') {
				// Allow a few pixels of slack, so thin walls are easy to hit.
				onSelect(pickAt(plan, toDrawing(view, press), 4 / view.scale));
			}
			press = null;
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
	}, [plan, onSelect]);

	function showAll() {
		viewRef.current = null;
		redrawRef.current();
	}

	return (
		<div className="plan">
			<canvas ref={canvasRef} aria-label="Floor plan" />
			<button type="button" onClick={showAll}>Show all</button>
		</div>
	);
}