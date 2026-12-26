import { useEffect, useState } from 'react';
import { stillExists, type Selection } from '../view/pick';
import type { Edited } from './edits';
import { record, redo, startHistory, undo, type History } from './history';
import type { Model } from './model';
import { forgetPlan, loadPlan, savePlan, type SavedPlan } from './saved';

/** Everything about the open plan that does not change while editing. */
type Opened = Omit<SavedPlan, 'model'>;

/** Holds the open plan, its undo steps and what is selected. Also keeps the saved copy up to date. */
export function useEditor() {
	const [restored] = useState(loadPlan);
	const [opened, setOpened] = useState<Opened | null>(restored);
	const [history, setHistory] = useState<History | null>(() => restored && startHistory(restored.model));
	/** The plan during a drag. It only becomes a step when the user lets go. */
	const [draft, setDraft] = useState<Model | null>(null);
	const [selection, setSelection] = useState<Selection | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [isSaved, setIsSaved] = useState(true);
	/** Goes up with every plan that is opened, but not with every edit. */
	const [planNumber, setPlanNumber] = useState(0);

	const present = history?.present ?? null;
	const model = draft ?? present;

	useEffect(() => {
		if (opened && present) setIsSaved(savePlan({ ...opened, model: present }));
	}, [opened, present]);

	function open(plan: SavedPlan) {
		setOpened(plan);
		setHistory(startHistory(plan.model));
		setPlanNumber(planNumber + 1);
		setDraft(null);
		select(null);
	}

	function close() {
		forgetPlan();
		setOpened(null);
		setHistory(null);
		setDraft(null);
		select(null);
	}

	function select(next: Selection | null) {
		setSelection(next);
		setNotice(null);
	}

	/** Makes an edit, always starting from the last finished step. */
	function apply(edit: (model: Model) => Edited, merge = false) {
		if (!history) return;
		const { model: next, notice: message, added } = edit(history.present);
		setHistory(record(history, next, merge));
		if (added) setSelection({ kind: 'opening', id: added });
		setNotice(message);
	}

	/** Shows what an edit would do, without making it a step yet. */
	function preview(edit: (model: Model) => Edited) {
		if (!history) return;
		const { model: next, notice: message } = edit(history.present);
		setDraft(next);
		setNotice(message);
	}

	function finishPreview(keep: boolean) {
		if (history && draft && keep) setHistory(record(history, draft));
		setDraft(null);
		if (!keep) setNotice(null);
	}

	function step(move: (history: History) => History) {
		if (!history) return;
		setHistory(move(history));
		setNotice(null);
	}

	return {
		opened, model, notice, isSaved, planNumber,
		selection: model && selection && stillExists(model, selection) ? selection : null,
		canUndo: (history?.past.length ?? 0) > 0,
		canRedo: (history?.future.length ?? 0) > 0,
		isChanged: opened !== null && present !== opened.original,
		open, close, select, apply, preview, finishPreview,
		undo: () => step(undo),
		redo: () => step(redo),
	};
}