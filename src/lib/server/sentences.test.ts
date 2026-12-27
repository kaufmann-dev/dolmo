import { describe, expect, it } from 'vitest';
import { sentences } from './sentences.ts';

async function split(parts: string[], language = 'en') {
	async function* stream() {
		yield* parts;
	}
	return Array.fromAsync(sentences(stream(), language));
}

describe('sentences', () => {
	it('passes a sentence on as soon as the next one begins', async () => {
		expect(await split(['Where is the ', 'train station? I', ' have to leave ', 'soon.'])).toEqual([
			'Where is the train station? ',
			'I have to leave soon.'
		]);
	});

	it('keeps very short pieces together with what follows', async () => {
		expect(await split(['Hello. Dr. Miller is waiting for you. Please ', 'come in.'])).toEqual([
			'Hello. Dr. Miller is waiting for you. ',
			'Please come in.'
		]);
	});

	it('splits languages without spaces', async () => {
		const first = '昨日は友達と一緒に古い町をゆっくり歩きました。';
		expect(await split([first, 'とても楽しかったです。'], 'ja')).toEqual([
			first,
			'とても楽しかったです。'
		]);
	});

	it('returns nothing for no text', async () => {
		expect(await split([])).toEqual([]);
	});
});
