import type { Label } from '../dwg/flatten';
import type { Point } from '../dwg/transform';

export interface RoomLabel {
	name: string;
	at: Point;
	/** Does this kind of space belong to a home, to its outside, or to the whole building? */
	place: 'home' | 'outside' | 'shared';
}

/** Words that name a space, in Hebrew and English. They only give rooms their names, never their shape. */
const WORDS: [RoomLabel['place'], RegExp][] = [
	['shared', /לובי|מעלית|מדרגות|מבוא|\b(lobby|lift|elevator|stairs?|shaft)\b/i],
	['outside', /^(מרפסת|גג|גינה|חצר)(?![א-ת])|\b(balcony|terrace|patio|garden|deck|loggia)\b/i],
	['home', /שינה|הורים|ילדים|ילד|רחצה|מקלח|אמבט|שירותים|מטבח|מגורים|דיור|סלון|אוכל|ממ"?ד|ארונות|עבודה|כביסה|מסדרון|פרוזדור|מזווה|\b(bed ?(room)?|master|bath ?(room)?|shower|toilet|w\.?c|kitchen|living|lounge|dining|study|office|closet|wardrobe|laundry|pantry|hall|corridor|entrance)\b/i],
];

/** Longer texts are notes to the builder, not names. So are texts with these words: plan, by, detail, descent, point. */
const MAX_WORDS = 4;
const NOTE = /לפי|תכנון|תוכנית|פרט|ירידה|נק'/;

export function findRoomLabels(labels: Label[]): RoomLabel[] {
	return labels.flatMap(({ text, at }) => {
		const found = readName(text);
		return found ? [{ ...found, at }] : [];
	});
}

/** Tries each way the text may be encoded and keeps the first that contains a word we know. */
export function readName(text: string): Pick<RoomLabel, 'name' | 'place'> | null {
	const plain = withoutCodes(text);
	for (const read of [(s: string) => s, fromHebrewKeyboard, (s: string) => reverse(fromDosHebrew(s)), fromDosHebrew, reverse]) {
		const name = tidy(read(plain));
		if (name.split(' ').length > MAX_WORDS || NOTE.test(name)) continue;
		const known = WORDS.find(([, words]) => words.test(name));
		if (known) return { name, place: known[0] };
	}
	return null;
}

/** MTEXT mixes formatting codes into the text, such as \P for a new line. */
function withoutCodes(text: string): string {
	return text
		.replace(/\\P/g, ' ')
		.replace(/\\[A-Za-z][^;\\{}]*;/g, '')
		.replace(/\\[LlOoKk]/g, '')
		.replace(/[{}]/g, '');
}

const LATIN_KEYS = "ertyuiopasdfghjkl;zxcvbnm,./'";
const HEBREW_KEYS = 'קראטוןםפשדגכעיחלךףזסבהנמצתץ.,';

/** Hebrew typed while the keyboard was set to English, so `vurho` was meant to be הורים. */
function fromHebrewKeyboard(text: string): string {
	return [...text].map((letter) => HEBREW_KEYS[LATIN_KEYS.indexOf(letter)] ?? letter).join('');
}

/** What the bytes 0x80 to 0x9F look like when a program takes them for Western European text. */
const WESTERN = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const ALEF = 'א'.charCodeAt(0);

/** The old DOS code page 862 keeps the Hebrew letters at 0x80 to 0x9A. */
function fromDosHebrew(text: string): string {
	return [...text].map((letter) => {
		const code = letter.charCodeAt(0);
		const byte = WESTERN.includes(letter) ? 0x80 + WESTERN.indexOf(letter) : code;
		return byte >= 0x80 && byte <= 0x9a ? String.fromCharCode(ALEF + byte - 0x80) : letter;
	}).join('');
}

/** Old programs stored Hebrew in the order it appears on screen, from left to right. Numbers stay as they are. */
function reverse(text: string): string {
	return [...text].reverse().join('').replace(/\d+/g, (digits) => [...digits].reverse().join(''));
}

function tidy(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

const WET = /רחצה|מקלח|אמבט|שירותים|כביסה|\b(bath ?(room)?|shower|toilet|w\.?c|laundry)\b/i;
const DRY = /שינה|מטבח|מגורים|סלון|אוכל|\b(bed ?(room)?|kitchen|living|lounge|dining)\b/i;

/** Only used to choose between a wooden and a tiled floor. An open-plan space with several names stays wood. */
export function isWetRoom(name: string | null): boolean {
	return name !== null && WET.test(name) && !DRY.test(name);
}