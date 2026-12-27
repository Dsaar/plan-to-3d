import type { EditRoom, Model } from '../edit/model';
import type { Selection } from '../view/pick';
import { nameOf } from '../view/rooms';

interface Props {
	model: Model;
	selection: Selection | null;
	onSelect: (selection: Selection) => void;
}

/** The rooms with their areas, the total, and then the balconies, which do not count in the total. */
export function Rooms({ model, selection, onSelect }: Props) {
	const own = model.rooms.filter((room) => room.home);
	const closed = own.filter((room) => !room.mixed);
	const total = closed.filter(({ kind }) => kind === 'room').reduce((sum, { area }) => sum + area, 0);
	if (own.length === 0) return <p>We found no closed rooms in this drawing.</p>;

	const list = (kind: EditRoom['kind']) => own.filter((room) => room.kind === kind).map((room) => (
		<li key={room.id}>
			<button type="button" aria-pressed={selection?.id === room.id} onClick={() => onSelect({ kind: 'room', id: room.id })}>
				<span><bdi>{nameOf(room)}</bdi>{room.mixed && <small> not in the total</small>}</span> <span>{room.area.toFixed(2)} m²</span>
			</button>
		</li>
	));
	return (
		<>
			<ul className="list">{list('room')}</ul>
			<p className="total"><b>Rooms together</b> <b>{total.toFixed(2)} m²</b></p>
			<ul className="list">{list('balcony')}</ul>
			<p className="hint">
				Areas are measured to the inner faces of the walls. The total leaves out
				balconies{closed.length < own.length ? ' and the pink spaces' : ''}.
			</p>
		</>
	);
}