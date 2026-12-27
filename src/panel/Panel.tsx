import { useState } from 'react';
import { flushSync } from 'react-dom';
import type { useEditor } from '../edit/useEditor';
import type { Choices } from '../plan/recognise';
import { Drawing, type ReadDrawing, type Shown } from './Drawing';
import { Rooms } from './Rooms';
import { Selected } from './Selected';
import { countWarnings, Problems, Warnings } from './Warnings';
import type { Setting } from './sortWarnings';

const TABS = { rooms: 'Rooms', warnings: 'Warnings', drawing: 'Drawing' };
type Tab = keyof typeof TABS;

interface Props {
	editor: ReturnType<typeof useEditor>;
	drawing: ReadDrawing | null;
	shown: Shown;
	onShown: (shown: Shown) => void;
	onChoices: (change: Choices) => void;
}

/** The side panel. What is selected comes first, then real problems, then the tabs. */
export function Panel({ editor, drawing, shown, onShown, onChoices }: Props) {
	const [tab, setTab] = useState<Tab>('rooms');
	const { opened, model, selection } = editor;
	if (!opened || !model) return null;
	const { warnings: read } = opened;
	const { problems, toCheck } = countWarnings(model, read);

	function linkFor(setting: Setting) {
		if (!drawing || (setting === 'sheet' && drawing.plan.sheets.length < 2)) return null;
		return () => {
			// The field is only on the page after this, so do not wait for the next render.
			flushSync(() => setTab('drawing'));
			document.getElementById(setting)?.focus();
		};
	}

	return (
		<aside>
			<Selected model={model} selection={selection} onEdit={editor.apply} />
			<Problems model={model} read={read} linkFor={linkFor} />
			<div className="tabs" role="group" aria-label="Panel">
				{(Object.keys(TABS) as Tab[]).map((name) => (
					<button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>
						{TABS[name]}
						{name === 'warnings' && problems + toCheck > 0 && (
							<span className={problems > 0 ? 'count bad' : 'count'}>{problems + toCheck}</span>
						)}
					</button>
				))}
			</div>
			<section className="tab">
				{tab === 'rooms' && <Rooms model={model} selection={selection} onSelect={editor.select} />}
				{tab === 'warnings' && <Warnings read={read} linkFor={linkFor} />}
				{tab === 'drawing' && <Drawing drawing={drawing} shown={shown} onShown={onShown} onChoices={onChoices} />}
			</section>
		</aside>
	);
}