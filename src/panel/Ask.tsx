import { useEffect, useRef } from 'react';

export interface Question {
	title: string;
	text: string;
	/** What the button does, in words. */
	action: string;
	onYes: () => void;
}

/**
 * Asks before something that undo cannot bring back.
 * The browser's own <dialog> keeps the focus inside, closes with Esc and gives the focus back afterwards.
 */
export function Ask({ question, onClose }: { question: Question; onClose: () => void }) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	// Only `showModal` blocks the page behind it. It puts the focus on the first button, so Cancel comes first.
	useEffect(() => dialogRef.current!.showModal(), []);
	return (
		<dialog ref={dialogRef} aria-labelledby="ask-title" aria-describedby="ask-text" onClose={onClose}>
			<h2 id="ask-title">{question.title}</h2>
			<p id="ask-text">{question.text}</p>
			{/* A form with this method sends nothing. Its buttons only close the dialog. */}
			<form method="dialog">
				<button type="submit">Cancel</button>
				<button type="submit" className="danger" onClick={question.onYes}>{question.action}</button>
			</form>
		</dialog>
	);
}
