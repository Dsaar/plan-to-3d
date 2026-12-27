import type { ReadReport } from '../dwg/worker';
import { LINKED_DRAWING } from '../dwg/transform';
import type { Plan } from '../plan/recognise';

/** What a warning asks of the user: something is missing, something was guessed, or something was only left out. */
export type Group = 'problem' | 'check' | 'unread';

/** The choice in the Drawing tab that can put a wrong guess right. */
export type Setting = 'unit' | 'sheet';

export interface Warning {
	text: string;
	group: Group;
	setting?: Setting;
}

/** The warnings come as plain sentences, so a few words of each tell what it is about. */
const RULES: { has: string; group: Group; setting?: Setting }[] = [
	{ has: 'links to other files', group: 'problem' },
	{ has: 'come from AutoCAD Architecture', group: 'problem' },
	{ has: 'no lines in this drawing', group: 'problem', setting: 'sheet' },
	{ has: 'could not find any walls', group: 'problem', setting: 'sheet' },
	{ has: 'but no closed rooms', group: 'problem', setting: 'sheet' },
	{ has: 'seem to be curved', group: 'problem' },
	{ has: 'found the name but not the closed walls', group: 'problem' },
	{ has: 'does not state its unit', group: 'check', setting: 'unit' },
	{ has: 'The file says', group: 'check', setting: 'unit' },
	{ has: 'more than one possible plan', group: 'check', setting: 'sheet' },
	{ has: 'Another copy of the plan', group: 'check', setting: 'sheet' },
	{ has: 'on hidden layers', group: 'unread' },
	{ has: 'Not used yet', group: 'unread' },
];

/** A sentence that we do not know counts as a guess to check, so a new warning can never go unseen. */
export function groupOf(text: string): Warning {
	const rule = RULES.find(({ has }) => text.includes(has));
	return { text, group: rule?.group ?? 'check', setting: rule?.setting };
}

/** Everything a person should know about how the drawing was read. */
export function warningsFor(plan: Plan, { hidden, notDrawn }: ReadReport): string[] {
	const warnings = [...plan.warnings];
	if (hidden > 0) warnings.push(`${hidden.toLocaleString()} entities are on hidden layers and were left out.`);
	const count = (isWanted: (type: string) => boolean) =>
		Object.entries(notDrawn).reduce((sum, [type, n]) => sum + (isWanted(type) ? n : 0), 0);
	const linked = count((type) => type === LINKED_DRAWING);
	if (linked > 0) {
		warnings.unshift(`${linked} part(s) of this drawing are links to other files, and those are not in the DWG. In AutoCAD, bind them (XREF, then Bind) and save it again.`);
	}
	const special = count((type) => /^AEC_|PROXY/.test(type));
	if (special > 0) {
		warnings.unshift(`${special} object(s) come from AutoCAD Architecture or another add-on, and we cannot read their shape. They can be walls or doors. The command EXPORTTOAUTOCAD turns them into plain lines.`);
	}
	const unused = Object.entries(notDrawn).filter(([type]) => type !== LINKED_DRAWING).sort((a, b) => b[1] - a[1]);
	if (unused.length > 0) warnings.push(`Not used yet: ${unused.map(([type, count]) => `${count} ${type}`).join(', ')}.`);
	return warnings;
}