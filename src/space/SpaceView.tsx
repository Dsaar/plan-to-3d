import { useEffect, useRef, useState } from 'react';
import type { Model } from '../edit/model';
import type { Selection } from '../view/pick';
import { createStage, type Camera, type Picked, type Stage } from './stage';

interface Props {
	model: Model;
	selection: Selection | null;
	/** Null = a click beside the building. */
	onPick: (picked: Picked | null) => void;
}

/** The 3D view. It shows the same model as the plan and passes on what the user clicks. */
export default function SpaceView({ model, selection, onPick }: Props) {
	const containerRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<Stage | null>(null);
	const [chosen, setCamera] = useState<Camera>({ kind: 'around' });
	const [failed, setFailed] = useState(false);
	// The stage is made once, so it looks up the current handler here.
	const onPickRef = useRef(onPick);
	useEffect(() => {
		onPickRef.current = onPick;
	});

	const rooms = model.rooms.filter(({ home }) => home);
	// An edit can take away the room you stand in.
	const isGone = chosen.kind === 'inside' && !rooms.some(({ id }) => id === chosen.roomId);
	const camera: Camera = isGone ? { kind: 'around' } : chosen;
	const roomId = camera.kind === 'inside' ? camera.roomId : '';

	useEffect(() => {
		try {
			stageRef.current = createStage(containerRef.current!, model, (picked) => onPickRef.current(picked));
		} catch {
			setFailed(true);
		}
		return () => {
			stageRef.current?.dispose();
			stageRef.current = null;
		};
		// Only once. The effects below pass on every change.
	}, []);
	useEffect(() => stageRef.current?.setModel(model), [model]);
	useEffect(() => stageRef.current?.setSelection(selection), [selection]);
	// `chosen` is a new object after each click, so pressing "Around" again goes back to the first view.
	useEffect(() => stageRef.current?.setCamera(camera), [chosen, isGone]);

	if (failed) return <p className="no-space">This browser cannot show 3D, because WebGL is switched off or missing. The plan still works.</p>;
	return (
		<>
			<div className="space-canvas" ref={containerRef} aria-label="3D view" />
			<div className="tools">
				<button type="button" aria-pressed={camera.kind === 'around'} onClick={() => setCamera({ kind: 'around' })}>Around</button>
				<button type="button" aria-pressed={camera.kind === 'above'} onClick={() => setCamera({ kind: 'above' })}>From above</button>
				<select
					aria-label="Stand in a room"
					value={roomId}
					onChange={(event) => setCamera(event.target.value ? { kind: 'inside', roomId: event.target.value } : { kind: 'around' })}
				>
					<option value="">Stand in a room…</option>
					{rooms.map(({ id, name, kind }) => <option key={id} value={id}>{name ?? (kind === 'balcony' ? 'Balcony' : 'Room')}</option>)}
				</select>
			</div>
		</>
	);
}