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
	['shared', /לובי|מעלית|מדרגות|מבוא|אשפה|מכונות|מונים|\b(lobby|lift|elevator|stairs?|shaft)\b/i],
	['outside', /^(מרפסת|גג|גינה|חצר|מסתור)(?![א-ת])|\b(balcony|terrace|patio|garden|deck|loggia|porch|verandah?|sit ?out|alfresco)\b/i],
	['home', /חדר|שינה|הורים|ילדים|ילד|רחצה|מקלח|אמבט|שירותים|שרותים|מטבח|מגורים|דיור|סלון|אוכל|ממ"?ד|ארונות|עבודה|כביסה|מסדרון|פרוזדור|הול|פינת|משרד|אורחים|מזווה|\b(bed ?(room)? ?\d*|room|master|en-?suite|foyer|vestibule|family|guest|bath ?(room)?|shower|toilet|w\.?c|kitchen|living|lounge|dining|study|office|closet|wardrobe|laundry|pantry|hall|corridor|entrance)\b/i],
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
	for (const read of [(s: string) => s, fromHebrewKeyboard, (s: string) => reverse(fromDosHebrew(s)), fromDosHebrew, fromWindowsHebrew, (s: string) => reverse(fromWindowsHebrew(s)), reverse]) {
		const name = withoutSizes(tidy(read(plain)));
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

/** Windows keeps the Hebrew letters at 0xE0 to 0xFA, where Western European text has accented letters: `îèáç` was meant to be מטבח. */
function fromWindowsHebrew(text: string): string {
	return text.replace(/[\u00e0-\u00fa]/g, (letter) => String.fromCharCode(ALEF + letter.charCodeAt(0) - 0xe0));
}

/** Old programs stored Hebrew in the order it appears on screen, from left to right. Numbers stay as they are. */
function reverse(text: string): string {
	return [...text].reverse().join('').replace(/\d+/g, (digits) => [...digits].reverse().join(''));
}

/** Many names come with the size of the room, such as `BEDROOM 11' x 15'` or `סלון 24.5 מ"ר`. We measure that ourselves. */
function withoutSizes(name: string): string {
	return tidy(name
		.replace(/\d[\d.,'"′″-]*\s*[x×*]\s*\d[\d.,'"′″-]*(\s*(cm|mm|m|ס"מ|מ')(?![a-zא-ת]))?/gi, ' ')
		.replace(/\d+([.,]\d+)?\s*(m²|m2|sq\.? ?m|מ"ר|מ''ר)/gi, ' '));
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

/** A bedroom, a kitchen or a living room. Such a space is never a balcony, whatever closes it off. */
export function isLivingSpace(name: string | null): boolean {
	return name !== null && DRY.test(name) && !/מרפסת|\b(balcony|terrace)\b/i.test(name);
}
