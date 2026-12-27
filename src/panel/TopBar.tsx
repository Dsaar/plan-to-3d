import type { useEditor } from '../edit/useEditor';
import { Icon } from './Icon';
import { Menu } from './Menu';
import { OpenButton } from './OpenButton';

export type Views = 'plan' | 'both' | 'space';
const VIEW_NAMES: Record<Views, string> = { plan: '2D', both: '2D + 3D', space: '3D' };

interface Props {
	editor: ReturnType<typeof useEditor>;
	views: Views;
	/** One row for a phone, with everything that is not used often in a menu. */
	isSmall: boolean;
	onViews: (views: Views) => void;
	onFile: (file: File) => void;
	onStartOver: () => void;
}

/** What belongs to the whole plan: which file it is, what you look at, undo and redo. */
export function TopBar({ editor, views, isSmall, onViews, onFile, onStartOver }: Props) {
	const { opened, isChanged, isSaved } = editor;
	if (!opened) return null;
	const names = (Object.keys(VIEW_NAMES) as Views[]).filter((name) => !isSmall || name !== 'both');
	const backToOriginal = () => editor.apply(() => ({ model: opened.original, notice: null }));

	// The same parts in both layouts, only in another place.
	const file = (
		<div>
			<b><bdi>{opened.fileName}</bdi></b>
			<small className={isSaved ? '' : 'bad'}>
				{isChanged && 'With your changes. '}
				{isSaved ? 'Saved in this browser only' : 'This browser cannot save it, so a refresh loses it'}
			</small>
		</div>
	);
	const choice = (
		<div className="switch" role="group" aria-label="Views">
			{names.map((name) => (
				<button key={name} type="button" aria-pressed={views === name} onClick={() => onViews(name)}>{VIEW_NAMES[name]}</button>
			))}
		</div>
	);
	const steps = (
		<>
			<button type="button" className="square" aria-label="Undo" title="Undo" onClick={editor.undo} disabled={!editor.canUndo}>
				<Icon name="undo" size={18} />
			</button>
			<button type="button" className="square" aria-label="Redo" title="Redo" onClick={editor.redo} disabled={!editor.canRedo}>
				<Icon name="redo" size={18} />
			</button>
		</>
	);

	if (isSmall) {
		return (
			<>
				<Menu>
					{(close) => (
						<>
							{file}
							<OpenButton onFile={(chosen) => { close(); onFile(chosen); }}>Open a plan</OpenButton>
							{isChanged && <button type="button" onClick={() => { close(); backToOriginal(); }}>Back to the original</button>}
							<button type="button" onClick={() => { close(); onStartOver(); }}>Start over</button>
						</>
					)}
				</Menu>
				{choice}
				{steps}
			</>
		);
	}
	return (
		<>
			<div className="file">
				{file}
				<button type="button" title="Removes the plan and your changes from this browser" onClick={onStartOver}>Start over</button>
			</div>
			{choice}
			<div className="actions">
				{steps}
				{isChanged && <button type="button" onClick={backToOriginal}>Back to the original</button>}
				<OpenButton onFile={onFile}>Open a plan</OpenButton>
			</div>
		</>
	);
}
