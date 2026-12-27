import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { useEditor } from '../edit/useEditor';
import type { Choices } from '../plan/recognise';
import { Drawing, type ReadDrawing, type Shown } from './Drawing';
import { Icon } from './Icon';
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
	/** On an upright phone the panel is a sheet, which shows one thing at a time and leaves the rest of the screen to the view. */
	isSheet: boolean;
	/** Only for the sheet: a tab is open. */
	isBrowsing: boolean;
	onBrowse: (isBrowsing: boolean) => void;
	onShown: (shown: Shown) => void;
	onChoices: (change: Choices) => void;
}

/** The side panel. What is selected comes first, then real problems, then the tabs. */
export function Panel({ editor, drawing, shown, isSheet, isBrowsing, onBrowse, onShown, onChoices }: Props) {
	const [tab, setTab] = useState<Tab>('rooms');
	const { opened, model, selection } = editor;
	const asideRef = useRef<HTMLElement>(null);
	// The sizes of what you select are at the top, so go there when the panel was scrolled down.
	useEffect(() => {
		// With the braces, because newer browsers return a promise here, and React would take that for a clean-up function.
		asideRef.current?.scrollTo(0, 0);
	}, [selection?.id]);
	if (!opened || !model) return null;
	const { warnings: read } = opened;
	const { problems, toCheck } = countWarnings(model, read);
	const count = problems + toCheck > 0 && <span className={problems > 0 ? 'count bad' : 'count'}>{problems + toCheck}</span>;

	// A sheet shows an open tab, or what is selected, or else only the names of the tabs.
	const showsTab = !isSheet || isBrowsing;
	const showsSelected = !isSheet || (!isBrowsing && selection !== null);
	const showsTabNames = !isSheet || !showsSelected;

	function linkFor(setting: Setting) {
		if (!drawing || (setting === 'sheet' && drawing.plan.sheets.length < 2)) return null;
		return () => {
			// The field is only on the page after this, so do not wait for the next render.
			flushSync(() => setTab('drawing'));
			document.getElementById(setting)?.focus();
		};
	}

	function chooseTab(name: Tab) {
		// A second tap on an open tab closes the sheet.
		if (isSheet) onBrowse(!(isBrowsing && tab === name));
		setTab(name);
	}

	return (
		<aside ref={asideRef} className={isSheet && isBrowsing ? 'open' : ''}>
			{showsSelected && (
				<Selected model={model} selection={selection} onEdit={editor.apply}>
					{isSheet && (
						<div className="corner">
							{/* The names of the tabs are out of sight now, but a real problem may not be. */}
							{problems > 0 && (
								<button type="button" className="square" aria-label="Show the warnings" onClick={() => chooseTab('warnings')}>{count}</button>
							)}
							<button type="button" className="square" aria-label="Close" onClick={() => editor.select(null)}>
								<Icon name="close" size={20} />
							</button>
						</div>
					)}
				</Selected>
			)}
			{showsTab && <Problems model={model} read={read} linkFor={linkFor} />}
			{showsTabNames && (
				<div className="tabs" role="group" aria-label="Panel">
					{(Object.keys(TABS) as Tab[]).map((name) => (
						<button key={name} type="button" aria-pressed={showsTab && tab === name} onClick={() => chooseTab(name)}>
							{TABS[name]}
							{name === 'warnings' && count}
						</button>
					))}
				</div>
			)}
			{showsTab && (
				<section className="tab">
					{tab === 'rooms' && (
						<Rooms model={model} selection={selection} onSelect={(room) => { editor.select(room); onBrowse(false); }} />
					)}
					{tab === 'warnings' && <Warnings read={read} linkFor={linkFor} />}
					{tab === 'drawing' && <Drawing drawing={drawing} shown={shown} onShown={onShown} onChoices={onChoices} />}
				</section>
			)}
		</aside>
	);
}
