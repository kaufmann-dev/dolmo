import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TranslationMessage } from '#lib/translation.ts';
import { ServiceError } from './service-error.ts';

const { translateText, speak } = vi.hoisted(() => ({ translateText: vi.fn(), speak: vi.fn() }));
vi.mock('#lib/server/anthropic.ts', () => ({ SAME_LANGUAGE: '=', translateText }));
vi.mock('#lib/server/elevenlabs.ts', () => ({ speak }));
const { interpret } = await import('./interpret.ts');

async function run(parts: string[], error?: Error) {
	translateText.mockImplementation(async function* () {
		yield* parts;
		if (error) throw error;
	});
	const messages: TranslationMessage[] = [];
	await interpret(
		{ text: 'Hallo', language: 'en', context: [] },
		(message) => messages.push(message),
		new AbortController().signal
	);
	return messages;
}

describe('interpret', () => {
	beforeEach(() => {
		speak.mockReset();
		speak.mockImplementation(async function* (text: string) {
			yield new TextEncoder().encode(text);
		});
	});

	it('speaks each sentence, in order', async () => {
		const messages = await run(['Where is the train station? I have', ' to leave.']);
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

	it('stays silent when the turn is in this language already', async () => {
		expect(await run(['='])).toEqual([{ type: 'done' }]);
		expect(speak).not.toHaveBeenCalled();
	});

	it('reports a failed translation or voice', async () => {
		expect(await run([], new ServiceError('Claude declined.'))).toEqual([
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
