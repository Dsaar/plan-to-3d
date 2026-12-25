import { expect, it } from 'vitest';
import { readName } from './labels';

it('reads names in every way the files store them', () => {
	expect(readName('Kitchen')?.name).toBe('Kitchen');
	expect(readName('מטבח')?.name).toBe('מטבח');
	// Typed with the keyboard set to English.
	expect(readName('vurho')?.name).toBe('הורים');
	expect(readName('j/ahbv 3')?.name).toBe('ח.שינה 3');
	// The old DOS code page, stored from left to right.
	expect(readName('\u008d‰˜…‚\u008e ˜ƒ‡')?.name).toBe('חדר מגורים');
	expect(readName('\\fArial|b0;W.C.')?.name).toBe('W.C.');
});

it('knows a home from its outside and from the building', () => {
	expect(readName('Balcony')?.place).toBe('outside');
	expect(readName('Lobby')?.place).toBe('shared');
});

it('ignores texts that are not names', () => {
	expect(readName('h=120')).toBeNull();
	expect(readName('Socket for the kitchen hood at 200 cm')).toBeNull();
});