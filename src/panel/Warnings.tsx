import type { EditRoom, Model } from '../edit/model';
import { CAP, CEILING, OPENING_HEIGHTS, PARAPET, SLIDING } from '../space/heights';
import { groupOf, type Setting, type Warning } from './sortWarnings';

const inMetres = (cm: number) => (cm / 100).toFixed(2);

const SETTING_NAMES: Record<Setting, string> = { unit: 'Change the unit', sheet: 'Choose another drawing' };

/** Opens the Drawing tab at that choice. Null = there is nothing to choose, for example after a refresh. */
type LinkFor = (setting: Setting) => (() => void) | null;

/** Rooms that an edit has opened up. They follow from the model, so undo takes the warning away again. */
function openRooms(model: Model): { lost: EditRoom[]; mixed: EditRoom[] } {
	return { lost: model.lost.filter(({ home }) => home), mixed: model.rooms.filter((room) => room.home && room.mixed) };
}

/** How many things need attention. Our defaults and what we did not read are always there, so they do not count. */
export function countWarnings(model: Model, read: string[]): { problems: number; toCheck: number } {
	const groups = read.map((text) => groupOf(text).group);
	const { lost, mixed } = openRooms(model);
	return {
		problems: lost.length + mixed.length + groups.filter((group) => group === 'problem').length,
		toCheck: groups.filter((group) => group === 'check').length,
	};
}

/** Real problems. They stand above the tabs, so they show whatever tab is open. */
export function Problems({ model, read, linkFor }: { model: Model; read: string[]; linkFor: LinkFor }) {
	const { lost, mixed } = openRooms(model);
	const found = read.map(groupOf).filter(({ group }) => group === 'problem');
	if (lost.length + mixed.length + found.length === 0) return null;
	return (
		<section className="problems" aria-label="Problems">
			{lost.map(({ id, name, kind }) => (
				<p key={id}>
					<b><bdi>{name ?? (kind === 'balcony' ? 'Balcony' : 'A room')}</bdi> is no longer closed off by walls,</b> so it has no area now.
					It is pink on the plan.
				</p>
			))}
			{mixed.map(({ id, name }) => (
				<p key={id}>
					<b><bdi>{name ?? 'A room'}</bdi> now runs on into the open air or into the rest of the building,</b> because the wall between
					them is gone. Its area counts all of it.
				</p>
			))}
			{found.map((warning) => <p key={warning.text}><Text warning={warning} linkFor={linkFor} /></p>)}
		</section>
	);
}

/** Everything else, in groups: what to check first, what is always so last. */
export function Warnings({ read, linkFor }: { read: string[]; linkFor: LinkFor }) {
	const all = read.map(groupOf);
	const list = (wanted: Warning['group']) => all.filter(({ group }) => group === wanted)
		.map((warning) => <li key={warning.text}><Text warning={warning} linkFor={linkFor} /></li>);
	const [toCheck, unread] = [list('check'), list('unread')];
	return (
		<div className="warnings">
			{toCheck.length > 0 && (
				<>
					<h3>Please check these guesses</h3>
					<ul>{toCheck}</ul>
				</>
			)}
			<h3>Our own defaults</h3>
			<ul>
				<li>
					A floor plan does not say how high things are. The ceiling is at {inMetres(CEILING)} m, as given for this project. These heights
					are our own defaults: doors {inMetres(OPENING_HEIGHTS.door.top)} m, windows from {inMetres(OPENING_HEIGHTS.window.bottom)} to{' '}
					{inMetres(OPENING_HEIGHTS.window.top)} m, parapets {inMetres(PARAPET)} m plus {CAP} cm of stone on top.
				</li>
				<li>
					Some things in 3D are only decoration, because the plan does not give them: colours, floors, frames, sills, skirting boards,
					door handles and where the sun stands.
				</li>
				<li>A door of {inMetres(SLIDING)} m or wider is shown as a sliding glass door. That is a guess from its width.</li>
			</ul>
			<h3>Not built in 3D</h3>
			<ul>
				<li>
					Stairs, lifts, furniture and kitchen or bathroom fittings are not built in 3D, even when the drawing shows them. Walls outside
					the apartment are plain grey.
				</li>
			</ul>
			{unread.length > 0 && (
				<>
					<h3>Not read</h3>
					<ul>{unread}</ul>
				</>
			)}
		</div>
	);
}

function Text({ warning: { text, setting }, linkFor }: { warning: Warning; linkFor: LinkFor }) {
	const open = setting && linkFor(setting);
	return <>{text}{open && <> <button type="button" className="link" onClick={open}>{SETTING_NAMES[setting]}</button></>}</>;
}