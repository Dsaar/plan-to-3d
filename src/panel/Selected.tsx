import {
	changeRoom, removeOpening, removeWall, setKind, setThickness, setWidth, type Edited,
} from '../edit/edits';
import { findOpening, findWall, type EditOpening, type EditRoom, type EditWall, type Model } from '../edit/model';
import type { Opening } from '../plan/openings';
import { lengthOf } from '../plan/walls';
import { OPENING_HEIGHTS } from '../space/heights';
import { formatCm } from '../view/dimensions';
import { COLOURS } from '../view/draw';
import type { Selection } from '../view/pick';
import { Field } from './Field';

type OnEdit = (edit: (model: Model) => Edited) => void;

const KIND_NAMES: Record<Opening['kind'], string> = { door: 'Door', window: 'Window', passage: 'Open gap' };

/** The exact measurements of whatever is selected, and the ways to change it. */
export function Selected({ model, selection, onEdit }: { model: Model; selection: Selection | null; onEdit: OnEdit }) {
	return (
		<section>
			<h2>Selected</h2>
			<Details model={model} selection={selection} onEdit={onEdit} />
			<p className="legend">
				<Key colour={COLOURS.door}>Door</Key>
				<Key colour={COLOURS.window}>Window</Key>
				<Key colour={COLOURS.passage}>Open gap</Key>
				<Key colour={COLOURS.parapet}>Parapet</Key>
			</p>
		</section>
	);
}

function Details({ model, selection, onEdit }: { model: Model; selection: Selection | null; onEdit: OnEdit }) {
	if (!selection) return <p>Click a wall, a door, a window or a room to measure and change it.</p>;
	const { id } = selection;
	const room = model.rooms.find((r) => r.id === id);
	if (room) return <RoomDetails room={room} onEdit={onEdit} />;
	const found = findOpening(model, id);
	if (found) return <OpeningDetails {...found} onEdit={onEdit} />;
	const wall = findWall(model, id);
	return wall && <WallDetails wall={wall} isParapet={model.parapets.includes(wall)} onEdit={onEdit} />;
}

function WallDetails({ wall, isParapet, onEdit }: { wall: EditWall; isParapet: boolean; onEdit: OnEdit }) {
	const { id, openings, sure, edited, thickness } = wall;
	const inside = openings.length > 0 ? `, with ${openings.length} opening(s)` : '';
	return (
		<>
			<p>
				{isParapet ? 'Parapet' : 'Wall'}: {(lengthOf(wall) / 100).toFixed(2)} m long along its centre line, {formatCm(thickness)} cm
				thick{inside}.{sure ? '' : ' We are not sure this is a wall.'}{edited ? ' Changed by you.' : ''}
			</p>
			<Field label="Thickness" unit="cm" value={formatCm(thickness)} onCommit={(text) => onEdit((m) => setThickness(m, id, toNumber(text)))} />
			<p className="hint">Drag it to move it, or use the arrow keys: 1 cm, with Shift 10 cm.</p>
			<button type="button" onClick={() => onEdit((m) => removeWall(m, id))}>Delete {isParapet ? 'parapet' : 'wall'}</button>
		</>
	);
}

function OpeningDetails({ wall, opening, onEdit }: { wall: EditWall; opening: EditOpening; onEdit: OnEdit }) {
	const { id, kind, width, sure, edited } = opening;
	const { bottom, top } = OPENING_HEIGHTS[kind];
	return (
		<>
			<p>
				{KIND_NAMES[kind]}: {formatCm(width)} cm wide, in a wall {formatCm(wall.thickness)} cm
				thick.{sure ? '' : ' We are not sure about its type.'}{edited ? ' Set by you.' : ''}
			</p>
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
			<p className="hint">Drag it along the wall, or use the arrow keys. The blue sizes show the free wall on both sides.</p>
			<button type="button" onClick={() => onEdit((m) => removeOpening(m, id))}>Delete {KIND_NAMES[kind].toLowerCase()}</button>
		</>
	);
}

function RoomDetails({ room, onEdit }: { room: EditRoom; onEdit: OnEdit }) {
	const { id, name, area, kind, home } = room;
	return (
		<>
			<p>
				{/* bdi keeps a Hebrew name from reordering the number next to it. */}
				<bdi>{name ?? (kind === 'balcony' ? 'Balcony' : 'Room without a name')}</bdi>: {area.toFixed(2)} m².
			</p>
			<Field label="Name" value={name ?? ''} onCommit={(text) => onEdit((m) => changeRoom(m, id, { name: text || null }))} />
			<label className="check">
				<input type="checkbox" checked={home} onChange={(event) => onEdit((m) => changeRoom(m, id, { home: event.target.checked }))} />
				Part of the apartment
			</label>
			<p className="hint">The area follows from the walls. Move a wall to change it.</p>
		</>
	);
}

function Key({ colour, children }: { colour: string; children: string }) {
	return <span><i style={{ background: colour }} /> {children}</span>;
}

/** Also accepts a comma, as in 12,5. Anything else becomes NaN, which the edits refuse. */
function toNumber(text: string): number {
	return text === '' ? NaN : Number(text.replace(',', '.'));
}