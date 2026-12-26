import type { Model } from './model';

/** Every step is a whole model. They share the parts that did not change, so this costs little memory. */
export interface History {
	past: Model[];
	present: Model;
	future: Model[];
}

const MAX_STEPS = 200;

export function startHistory(model: Model): History {
	return { past: [], present: model, future: [] };
}

/** `merge` folds the change into the previous step, for example while an arrow key is held down. */
export function record(history: History, model: Model, merge = false): History {
	if (model === history.present) return history;
	const past = merge && history.past.length > 0 ? history.past : [...history.past, history.present].slice(-MAX_STEPS);
	return { past, present: model, future: [] };
}

export function undo(history: History): History {
	const model = history.past.at(-1);
	if (!model) return history;
	return { past: history.past.slice(0, -1), present: model, future: [history.present, ...history.future] };
}

export function redo({ past, present, future }: History): History {
	if (future.length === 0) return { past, present, future };
	return { past: [...past, present], present: future[0], future: future.slice(1) };
}