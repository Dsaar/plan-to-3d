import { useEffect, useRef, useState } from 'react';

/** The browser says "left" at every border inside the page too. Only when no "over" follows did the file really leave. */
const LEAVE_DELAY = 100;

/**
 * Lets the user drop a file anywhere on the page. Returns whether one is being held over it.
 * With null, a file is refused. We still listen then, because the browser would open the file and leave our page.
 */
export function useFileDrop(onFile: ((file: File) => void) | null): boolean {
	const [isOver, setIsOver] = useState(false);
	// The listeners are attached once, and look up the current handler here.
	const onFileRef = useRef(onFile);
	useEffect(() => {
		onFileRef.current = onFile;
	});

	useEffect(() => {
		let leaving = 0;
		// Selected text can be dragged too, for example into a field. That is not ours.
		const hasFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

		const onOver = (event: DragEvent) => {
			if (!hasFile(event)) return;
			event.preventDefault();
			clearTimeout(leaving);
			event.dataTransfer!.dropEffect = onFileRef.current ? 'copy' : 'none';
			setIsOver(true);
		};
		const onLeave = () => {
			clearTimeout(leaving);
			leaving = window.setTimeout(() => setIsOver(false), LEAVE_DELAY);
		};
		const onDrop = (event: DragEvent) => {
			if (!hasFile(event)) return;
			event.preventDefault();
			clearTimeout(leaving);
			setIsOver(false);
			const file = event.dataTransfer!.files[0];
			if (file) onFileRef.current?.(file);
		};

		window.addEventListener('dragover', onOver);
		window.addEventListener('dragleave', onLeave);
		window.addEventListener('drop', onDrop);
		return () => {
			clearTimeout(leaving);
			window.removeEventListener('dragover', onOver);
			window.removeEventListener('dragleave', onLeave);
			window.removeEventListener('drop', onDrop);
		};
	}, []);

	return isOver && onFile !== null;
}
