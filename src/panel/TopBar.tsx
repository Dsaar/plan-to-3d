import type { useEditor } from '../edit/useEditor';
import { Icon } from './Icon';
import { OpenButton } from './OpenButton';

export type Views = 'plan' | 'both' | 'space';
const VIEW_NAMES: Record<Views, string> = { plan: '2D', both: '2D + 3D', space: '3D' };

interface Props {
	editor: ReturnType<typeof useEditor>;
	views: Views;
	onViews: (views: Views) => void;
	onFile: (file: File) => void;
	onStartOver: () => void;
}

/** What belongs to the whole plan: which file it is, what you look at, undo and redo. */
export function TopBar({ editor, views, onViews, onFile, onStartOver }: Props) {
	const { opened, isChanged, isSaved } = editor;
	if (!opened) return null;
	return (
		<>
			<div className="file">
				<div>
					<b><bdi>{opened.fileName}</bdi></b>
					<small className={isSaved ? '' : 'bad'}>
						{isChanged && 'With your changes. '}
						{isSaved ? 'Saved in this browser only' : 'This browser cannot save it, so a refresh loses it'}
					</small>
				</div>
				<button type="button" title="Removes the plan and your changes from this browser" onClick={onStartOver}>Start over</button>
			</div>
			<div className="switch" role="group" aria-label="Views">
				{(Object.keys(VIEW_NAMES) as Views[]).map((name) => (
					<button key={name} type="button" aria-pressed={views === name} onClick={() => onViews(name)}>{VIEW_NAMES[name]}</button>
				))}
			</div>
			<div className="actions">
				<button type="button" className="square" aria-label="Undo" title="Undo" onClick={editor.undo} disabled={!editor.canUndo}>
					<Icon name="undo" size={18} />
				</button>
				<button type="button" className="square" aria-label="Redo" title="Redo" onClick={editor.redo} disabled={!editor.canRedo}>
					<Icon name="redo" size={18} />
				</button>
				{isChanged && (
					<button type="button" onClick={() => editor.apply(() => ({ model: opened.original, notice: null }))}>Back to the original</button>
				)}
				<OpenButton onFile={onFile}>Open a plan</OpenButton>
			</div>
		</>
	);
}
