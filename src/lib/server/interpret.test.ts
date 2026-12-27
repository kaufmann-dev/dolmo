import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TranslationMessage, TranslationRequest } from '#lib/translation.ts';
import { ServiceError } from './service-error.ts';

const { translateText, speak } = vi.hoisted(() => ({ translateText: vi.fn(), speak: vi.fn() }));
vi.mock('#lib/server/anthropic.ts', () => ({ translateText }));
vi.mock('#lib/server/elevenlabs.ts', () => ({ speak }));
const { interpret } = await import('./interpret.ts');

async function run(
	parts: string[],
	{ text = 'Hallo', error }: { text?: string; error?: Error } = {}
) {
	translateText.mockImplementation(async function* () {
		yield* parts;
		if (error) throw error;
	});
	const messages: TranslationMessage[] = [];
	const request: TranslationRequest = { text, language: 'en', context: [] };
	await interpret(request, (message) => messages.push(message), new AbortController().signal);
	return messages;
}

describe('interpret', () => {
	beforeEach(() => {
		speak.mockReset();
		speak.mockImplementation(async function* (text: string) {
			yield new TextEncoder().encode(text);
		});
	});

	it('speaks each sentence in order without waiting for the rest of the stream', async () => {
		let releaseSecond!: () => void;
		const secondReady = new Promise<void>((resolve) => (releaseSecond = resolve));
		const messages: TranslationMessage[] = [];

		translateText.mockImplementation(async function* () {
			yield 'Where is the train station? I';
			await secondReady;
			yield ' have to leave.';
		});

		const done = interpret(
			{ text: 'Wo ist der Bahnhof? Ich muss gehen.', language: 'en', context: [] },
			(message) => {
				messages.push(message);
				if (message.type === 'audio' && message.audio === btoa('Where is the train station?')) {
					releaseSecond();
				}
			},
			new AbortController().signal
		);

		await done;
		expect(messages.filter(({ type }) => type === 'audio')).toEqual([
			{ type: 'audio', audio: btoa('Where is the train station?') },
			{ type: 'audio', audio: btoa('I have to leave.') }
		]);
		expect(messages.flatMap((message) => (message.type === 'text' ? message.text : []))).toEqual([
			'Where is the train station? ',
			'I have to leave.'
		]);
		expect(messages.at(-1)).toEqual({ type: 'done' });
	});

	it('stays silent when Claude only repeats the original words', async () => {
		expect(await run(['Sounds good!'], { text: 'Sounds good.' })).toEqual([{ type: 'done' }]);
		expect(
			await run(['This app works really great. ', 'I spoke English and it repeated it.'], {
				text: 'This app works really great. I spoke English and it repeated it.'
			})
		).toEqual([{ type: 'done' }]);
		expect(speak).not.toHaveBeenCalled();
	});

	it('still speaks when only the leading sentence matches the original text', async () => {
		const messages = await run(['This app works really great. ', 'But I found a bug.'], {
			text: 'This app works really great. Aber ich habe einen Fehler gefunden.'
		});
		expect(messages.filter(({ type }) => type === 'audio')).toEqual([
			{ type: 'audio', audio: btoa('This app works really great.') },
			{ type: 'audio', audio: btoa('But I found a bug.') }
		]);
	});

	it('reports a failed translation or voice', async () => {
		expect(await run([], { error: new ServiceError('Claude declined.') })).toEqual([
			{ type: 'error', message: 'Claude declined.' }
		]);
		speak.mockImplementation(async function* () {
			yield* [];
			throw new ServiceError('No voice.');
		});
		expect(await run(['Hello.'])).toEqual([
			{ type: 'text', text: 'Hello.' },
			{ type: 'error', message: 'No voice.' }
		]);
	});
});
