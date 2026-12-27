/**
 * Languages Dolmo can translate from and into, in order of international importance (English first).
 * Each one is supported by both ElevenLabs Scribe v3 Live, which hears it, and Eleven v4, which
 * speaks it: https://elevenlabs.io/docs/overview/models
 */
export const SUPPORTED_LANGUAGES = [
	'en',
	'zh-Hans',
	'zh-Hant',
	'es',
	'fr',
	'ar',
	'ru',
	'pt-BR',
	'pt-PT',
	'de',
	'ja',
	'hi',
	'it',
	'ko',
	'tr',
	'id',
	'vi',
	'nl',
	'pl',
	'uk',
	'fa',
	'sw',
	'bn',
	'ur',
	'th',
	'he',
	'el',
	'sv',
	'af',
	'ms',
	'fil',
	'ta',
	'ro',
	'cs',
	'hu',
	'fi',
	'da',
	'no',
	'ha',
	'am',
	'zu',
	'te',
	'mr',
	'pa',
	'gu',
	'kn',
	'ml',
	'ne',
	'si',
	'bg',
	'hr',
	'sr',
	'sk',
	'lt',
	'lv',
	'et',
	'sl',
	'ka',
	'hy',
	'az',
	'kk',
	'uz',
	'mn',
	'is',
	'mk',
	'be',
	'ca',
	'gl',
	'sd',
	'jv',
	'my',
	'km',
	'lo'
] as const;

export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number];

/** Most languages one user can pin to the top of the language grid. */
export const MAX_PINNED_LANGUAGES = 24;

/**
 * English name of each session language. Written out because the browser's `Intl.DisplayNames`
 * data varies and returns the bare code for names it lacks. `satisfies` makes a missing or extra
 * language a type error.
 */
const LANGUAGE_NAMES = {
	en: 'English',
	'zh-Hans': 'Chinese (Simplified)',
	'zh-Hant': 'Chinese (Traditional)',
	es: 'Spanish',
	fr: 'French',
	ar: 'Arabic',
	ru: 'Russian',
	'pt-BR': 'Portuguese (Brazil)',
	'pt-PT': 'Portuguese (Portugal)',
	de: 'German',
	ja: 'Japanese',
	hi: 'Hindi',
	it: 'Italian',
	ko: 'Korean',
	tr: 'Turkish',
	id: 'Indonesian',
	vi: 'Vietnamese',
	nl: 'Dutch',
	pl: 'Polish',
	uk: 'Ukrainian',
	fa: 'Persian',
	sw: 'Swahili',
	bn: 'Bengali',
	ur: 'Urdu',
	th: 'Thai',
	he: 'Hebrew',
	el: 'Greek',
	sv: 'Swedish',
	af: 'Afrikaans',
	ms: 'Malay',
	fil: 'Filipino',
	ta: 'Tamil',
	ro: 'Romanian',
	cs: 'Czech',
	hu: 'Hungarian',
	fi: 'Finnish',
	da: 'Danish',
	no: 'Norwegian',
	ha: 'Hausa',
	am: 'Amharic',
	zu: 'Zulu',
	te: 'Telugu',
	mr: 'Marathi',
	pa: 'Punjabi',
	gu: 'Gujarati',
	kn: 'Kannada',
	ml: 'Malayalam',
	ne: 'Nepali',
	si: 'Sinhala',
	bg: 'Bulgarian',
	hr: 'Croatian',
	sr: 'Serbian',
	sk: 'Slovak',
	lt: 'Lithuanian',
	lv: 'Latvian',
	et: 'Estonian',
	sl: 'Slovenian',
	ka: 'Georgian',
	hy: 'Armenian',
	az: 'Azerbaijani',
	kk: 'Kazakh',
	uz: 'Uzbek',
	mn: 'Mongolian',
	is: 'Icelandic',
	mk: 'Macedonian',
	be: 'Belarusian',
	ca: 'Catalan',
	gl: 'Galician',
	sd: 'Sindhi',
	jv: 'Javanese',
	my: 'Burmese',
	km: 'Khmer',
	lo: 'Lao'
} satisfies Record<LanguageCode, string>;

const displayNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** English name of a language code. Codes outside the session list fall back to the browser's data. */
export function languageName(code: string): string {
	return isSupportedLanguage(code) ? LANGUAGE_NAMES[code] : (displayNames.of(code) ?? code);
}

export function isSupportedLanguage(code: string): code is LanguageCode {
	return (SUPPORTED_LANGUAGES as readonly string[]).includes(code);
}

/** Normalizes a language tag (including ISO 639-3 from Scribe) to its base language subtag. */
export function normalizeLanguageCode(code: string | null | undefined): string | null {
	if (!code) return null;
	try {
		const language = new Intl.Locale(code.replaceAll('_', '-')).language;
		return language === 'und' ? null : language;
	} catch {
		return null;
	}
}

/** True when two codes refer to the same spoken language (ignoring region, script, or nb/nn). */
export function sameLanguage(first: string, second: string): boolean {
	const base = (code: string) => {
		const normalized = normalizeLanguageCode(code);
		return normalized === 'nb' || normalized === 'nn' ? 'no' : normalized;
	};
	const a = base(first);
	return a !== null && a === base(second);
}
