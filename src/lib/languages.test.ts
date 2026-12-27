import { describe, expect, it } from 'vitest';
import { normalizeLanguageCode, sameLanguage } from './languages.ts';

describe('languages', () => {
	it('normalizes ISO 639-1, ISO 639-3, and regional language codes', () => {
		expect(normalizeLanguageCode('en')).toBe('en');
		expect(normalizeLanguageCode('eng')).toBe('en');
		expect(normalizeLanguageCode('pt_BR')).toBe('pt');
		expect(normalizeLanguageCode('zh-Hans')).toBe('zh');
		expect(normalizeLanguageCode('und')).toBeNull();
		expect(normalizeLanguageCode('')).toBeNull();
		expect(normalizeLanguageCode('not a language')).toBeNull();
	});

	it('matches spoken languages across scripts, regions, and Norwegian variants', () => {
		expect(sameLanguage('en', 'en')).toBe(true);
		expect(sameLanguage('eng', 'en')).toBe(true);
		expect(sameLanguage('pt', 'pt-BR')).toBe(true);
		expect(sameLanguage('pt', 'pt-PT')).toBe(true);
		expect(sameLanguage('zh', 'zh-Hans')).toBe(true);
		expect(sameLanguage('zh', 'zh-Hant')).toBe(true);
		expect(sameLanguage('nb', 'no')).toBe(true);
		expect(sameLanguage('nn', 'no')).toBe(true);
		expect(sameLanguage('de', 'en')).toBe(false);
		expect(sameLanguage('yue', 'zh-Hant')).toBe(false);
		expect(sameLanguage('und', 'en')).toBe(false);
	});
});
