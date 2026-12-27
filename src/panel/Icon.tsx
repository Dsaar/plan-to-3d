/** Lines on a field of 24 by 24. Drawn here, so there is no icon library to load. */
const PATHS = {
	logo: 'M3 3h18v18h-8v-4M3 3v18h5M3 12h8',
	undo: 'M8 4 3 9l5 5M3 9h11a5.5 5.5 0 0 1 0 11h-3',
	redo: 'm16 4 5 5-5 5M21 9H10a5.5 5.5 0 0 0 0 11h3',
	menu: 'M4 7h16M4 12h16M4 17h16',
	close: 'M6 6l12 12M18 6 6 18',
	plus: 'M12 5v14M5 12h14',
	bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
	file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M12 18v-6M9.5 14.5 12 12l2.5 2.5',
};

interface Props {
	name: keyof typeof PATHS;
	size?: number;
	/** Without it, the icon has the colour of the text around it. */
	colour?: string;
}

/** Only decoration for a screen reader. A button that shows nothing else needs its own `aria-label`. */
export function Icon({ name, size = 16, colour = 'currentColor' }: Props) {
	return (
		<svg className="icon" width={size} height={size} viewBox="0 0 24 24" stroke={colour} aria-hidden="true">
			<path d={PATHS[name]} />
		</svg>
	);
}
