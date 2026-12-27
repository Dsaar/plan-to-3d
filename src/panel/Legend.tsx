import type { Opening } from '../plan/openings';
import { COLOURS } from '../view/draw';

const KEYS: [Opening['kind'] | 'parapet', string][] = [
	['door', 'Door'], ['window', 'Window'], ['passage', 'Open gap'], ['parapet', 'Parapet'],
];

/** What the colours on the plan mean. They come from the drawing code itself, so they always match. */
export function Legend() {
	return (
		<p className="legend">
			{KEYS.map(([key, name]) => <span key={key}><i style={{ background: COLOURS[key] }} /> {name}</span>)}
		</p>
	);
}