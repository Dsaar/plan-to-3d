import { expect, it } from 'vitest';
import type { Plan } from '../plan/recognise';
import recognise from '../plan/recognise.ts?raw';
import balconies from '../plan/balconies.ts?raw';
import units from '../plan/units.ts?raw';
import own from './sortWarnings.ts?raw';
import { groupOf, warningsFor } from './sortWarnings';
import { LINKED_DRAWING } from '../dwg/transform';

it('tells problems, guesses and things we did not read apart', () => {
	expect(groupOf('We found walls, but no closed rooms. The walls may be drawn in a way we do not know.').group).toBe('problem');
	expect(groupOf('3 wide opening(s) to a balcony have no door swing. We take them for sliding doors.').group).toBe('check');
	expect(groupOf('Not used yet: 319 DIMENSION.').group).toBe('unread');
});

it('never hides a sentence that it does not know', () => {
	expect(groupOf('Something new that nobody sorted yet.')).toEqual({ text: 'Something new that nobody sorted yet.', group: 'check', setting: undefined });
});

it('points to the setting that can correct a guess', () => {
	expect(groupOf('The file does not state its unit. 28 door swings are door-sized in centimetres, so we use that.').setting).toBe('unit');
	expect(groupOf('The file has more than one possible plan. Check that we picked the right one.').setting).toBe('sheet');
});

it('still knows every sentence that it looks for', () => {
	// The rules look for words. If someone rewrites a warning, this fails instead of putting it in the wrong group.
	const [rules, rest] = own.split('/** A sentence that we do not know');
	const wanted = [...rules.matchAll(/has: '([^']+)'/g)].map(([, words]) => words);
	expect(wanted).toHaveLength(13);
	for (const words of wanted) expect(recognise + balconies + units + rest).toContain(words);
});

it('puts parts that are missing from the file with the problems', () => {
	const report = { entityCount: 100, hidden: 5, notDrawn: { [LINKED_DRAWING]: 2, AEC_WALL: 3, DIMENSION: 7 } };
	const groups = warningsFor({ warnings: [] } as unknown as Plan, report).map((text) => groupOf(text).group);
	expect(groups).toEqual(['problem', 'problem', 'unread', 'unread']);
});