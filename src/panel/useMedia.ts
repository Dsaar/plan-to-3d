import { useCallback, useSyncExternalStore } from 'react';

/** Too small for two views and a full top bar. Low counts too: a phone lying on its side. */
export const SMALL = '(max-width: 700px), (max-height: 500px)';
/** Narrow and upright. The panel is then a sheet at the bottom, instead of a column at the side. */
export const SHEET = '(max-width: 500px), (max-width: 700px) and (orientation: portrait)';
/** No mouse, so nothing to drop a file with. */
export const TOUCH = '(hover: none)';

/** Whether a media query is true now. Renders again when that changes, for example when a phone is turned. */
export function useMedia(query: string): boolean {
	const subscribe = useCallback((onChange: () => void) => {
		const media = window.matchMedia(query);
		media.addEventListener('change', onChange);
		return () => media.removeEventListener('change', onChange);
	}, [query]);
	return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
