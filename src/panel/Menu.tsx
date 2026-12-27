import { useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

/** The menu of the small top bar. A <dialog> like in Ask.tsx, so Esc closes it and the page behind it is blocked. */
export function Menu({ children }: { children: (close: () => void) => ReactNode }) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const close = () => dialogRef.current!.close();
	return (
		<>
			<button type="button" className="square" aria-label="Menu" onClick={() => dialogRef.current!.showModal()}>
				<Icon name="menu" size={22} />
			</button>
			<dialog
				ref={dialogRef}
				className="menu"
				aria-label="Menu"
				// The dialog has no edge of its own, so a click on the dialog itself is a click beside its content.
				onClick={(event) => { if (event.target === event.currentTarget) close(); }}
			>
				<div>{children(close)}</div>
			</dialog>
		</>
	);
}
