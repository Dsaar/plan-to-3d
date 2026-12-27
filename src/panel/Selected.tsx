import type { ReactNode } from 'react';
import {
	changeRoom, removeOpening, removeWall, setKind, setThickness, setWidth, type Edited,
} from '../edit/edits';
import { findOpening, findWall, type EditOpening, type EditRoom, type EditWall, type Model } from '../edit/model';
import type { Opening } from '../plan/openings';
import { lengthOf } from '../plan/walls';
import { OPENING_HEIGHTS } from '../space/heights';
import { formatCm } from '../view/dimensions';
import type { Selection } from '../view/pick';
import { nameOf, roomsBeside } from '../view/rooms';
import { Field } from './Field';
import { Icon } from './Icon';

type OnEdit = (edit: (model: Model) => Edited) => void;

const KIND_NAMES: Record<Opening['kind'], string> = { door: 'Door', window: 'Window', passage: 'Open gap' };

/** The exact measurements of whatever is selected, and the ways to change it. */
export function Selected({ model, selection, onEdit, children }: {
	model: Model;
	selection: Selection | null;
	onEdit: OnEdit;
	/** Buttons for the corner. */
	children?: ReactNode;
}) {
	return (
		<section className="selected">
			<small className="what">Selected</small>
			{children}
			<Details model={model} selection={selection} onEdit={onEdit} />
		</section>
	);
}

function Details({ model, selection, onEdit }: { model: Model; selection: Selection | null; onEdit: OnEdit }) {
	if (!selection) return <p>Click a wall, a door, a window or a room to measure and change it.</p>;
	const { id } = selection;
	const own = model.rooms.filter(({ home }) => home);
	const room = model.rooms.find((r) => r.id === id);
	if (room) return <RoomDetails room={room} onEdit={onEdit} />;
	const found = findOpening(model, id);
	if (found) {
		const { wall, opening: { at, width } } = found;
		return <OpeningDetails {...found} beside={roomsBeside(own, wall, at - width / 2, at + width / 2)} onEdit={onEdit} />;
	}
	const wall = findWall(model, id);
	return wall && (
		<WallDetails
			wall={wall}
			isParapet={model.parapets.includes(wall)}
			beside={roomsBeside(own, wall, 0, lengthOf(wall))}
			onEdit={onEdit}
		/>
	);
}

function WallDetails({ wall, isParapet, beside, onEdit }: { wall: EditWall; isParapet: boolean; beside: EditRoom[]; onEdit: OnEdit }) {
	const { id, openings, sure, edited, thickness } = wall;
	return (
		<>
			<Title edited={edited && 'Changed by you'}>{isParapet ? 'Parapet' : 'Wall'}</Title>
			{!sure && <p className="unsure">We are not sure this is a wall.</p>}
			<dl>
				<Size name="Length, along its centre line">{(lengthOf(wall) / 100).toFixed(2)} m</Size>
				{!isParapet && <Size name="Doors, windows and gaps">{openings.length || 'None'}</Size>}
				<Beside rooms={beside} />
			</dl>
			<Field label="Thickness" unit="cm" value={formatCm(thickness)} onCommit={(text) => onEdit((m) => setThickness(m, id, toNumber(text)))} />
			<p className="hint">Drag it to move it<span className="for-mouse">, or use the arrow keys: 1 cm, with Shift 10 cm</span>.</p>
			<button type="button" className="bad" onClick={() => onEdit((m) => removeWall(m, id))}>
				<Icon name="bin" />Delete {isParapet ? 'parapet' : 'wall'}
			</button>
		</>
	);
}

function OpeningDetails({ wall, opening, beside, onEdit }: { wall: EditWall; opening: EditOpening; beside: EditRoom[]; onEdit: OnEdit }) {
	const { id, kind, width, sure, edited } = opening;
	const { bottom, top } = OPENING_HEIGHTS[kind];
	return (
		<>
			<Title edited={edited && 'Set by you'}>{KIND_NAMES[kind]}</Title>
			{!sure && <p className="unsure">We are not sure about its type.</p>}
			<dl>
				<Size name="Thickness of its wall">{formatCm(wall.thickness)} cm</Size>
				<Beside rooms={beside} />
			</dl>
			<label className="field">
				Type
				<select value={kind} onChange={(event) => onEdit((m) => setKind(m, id, event.target.value as Opening['kind']))}>
					{Object.entries(KIND_NAMES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
				</select>
			</label>
			<Field label="Width" unit="cm" value={formatCm(width)} onCommit={(text) => onEdit((m) => setWidth(m, id, toNumber(text)))} />
			<p className="hint">
				In 3D it goes from {bottom} to {top} cm above the floor. That is our default, because the plan does not give heights.
			</p>
			<p className="hint">Drag it along the wall<span className="for-mouse">, or use the arrow keys</span>. The blue sizes show the free wall on both sides.</p>
			<button type="button" className="bad" onClick={() => onEdit((m) => removeOpening(m, id))}>
				<Icon name="bin" />Delete {KIND_NAMES[kind].toLowerCase()}
			</button>
		</>
	);
}

function RoomDetails({ room, onEdit }: { room: EditRoom; onEdit: OnEdit }) {
	const { id, name, area, kind, home } = room;
	return (
		<>
			<Title><bdi>{name ?? (kind === 'balcony' ? 'Balcony' : 'Room without a name')}</bdi></Title>
			<dl><Size name="Area">{area.toFixed(2)} m²</Size></dl>
			<Field label="Name" value={name ?? ''} onCommit={(text) => onEdit((m) => changeRoom(m, id, { name: text || null }))} />
			<label className="check">
				<input type="checkbox" checked={home} onChange={(event) => onEdit((m) => changeRoom(m, id, { home: event.target.checked }))} />
				Part of the apartment
			</label>
			<p className="hint">The area follows from the walls. Move a wall to change it.</p>
		</>
	);
}

function Title({ edited, children }: { edited?: string | false; children: ReactNode }) {
	return <h2>{children}{edited && <small> {edited}</small>}</h2>;
}

function Size({ name, children }: { name: string; children: ReactNode }) {
	return <div><dt>{name}</dt><dd>{children}</dd></div>;
}

function Beside({ rooms }: { rooms: EditRoom[] }) {
	if (rooms.length === 0) return null;
	// Each name on its own line, so a Hebrew name cannot reorder the one next to it.
	return <Size name="Beside it">{rooms.map((room) => <bdi key={room.id}>{nameOf(room)}</bdi>)}</Size>;
}

/** Also accepts a comma, as in 12,5. Anything else becomes NaN, which the edits refuse. */
function toNumber(text: string): number {
	return text === '' ? NaN : Number(text.replace(',', '.'));
}
