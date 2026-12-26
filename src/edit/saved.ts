import type { Model } from './model';

/** What stays in the browser after a refresh. Never the DWG itself, and nothing leaves the computer. */
export interface SavedPlan {
	fileName: string;
	/** What we were unsure about when we read the drawing. */
	warnings: string[];
	/** The plan as we read it, to compare with and to go back to. */
	original: Model;
	model: Model;
}

const KEY = 'plan-to-3d';
/** Raise this when the shape of the data changes, so an old plan is not misread. */
const VERSION = 1;

/** False = the browser refused, for example because it is full or in private mode. */
export function savePlan({ model, ...rest }: SavedPlan): boolean {
	try {
		// An unchanged plan is stored once, so after loading it is still known to be unchanged.
		const plan = { ...rest, model: model === rest.original ? null : model };
		localStorage.setItem(KEY, JSON.stringify({ version: VERSION, plan }));
		return true;
	} catch {
		return false;
	}
}

export function loadPlan(): SavedPlan | null {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		if (saved?.version !== VERSION) return null;
		return { ...saved.plan, model: saved.plan.model ?? saved.plan.original };
	} catch {
		return null;
	}
}

export function forgetPlan(): void {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// Nothing was saved then.
	}
}