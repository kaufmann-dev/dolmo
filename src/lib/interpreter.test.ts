import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MicrophoneEvents } from '#lib/audio/microphone.ts';
import type { Clip } from '#lib/audio/player.ts';
import type { LanguageCode } from '#lib/languages.ts';
import type { Translator, TranslatorEvents } from '#lib/translator.ts';
import { Interpreter, type TurnMode } from './interpreter.svelte.ts';

vi.mock('#lib/live-connection.ts', () => ({ openLiveConnection: vi.fn() }));

const samples = new Float32Array([0.1]);

async function setup(mode: TurnMode, languages: LanguageCode[] = ['de', 'en']) {
	const onError = vi.fn();
	const translators = {} as Record<
		string,
		TranslatorEvents & Pick<Translator, 'send' | 'endTurn' | 'close'>
	>;
	const microphone = {
		startSending: vi.fn(),
		stopSending: vi.fn(),
		pause: vi.fn(),
		resume: vi.fn(),
		close: vi.fn()
	};
	let hear!: MicrophoneEvents;
	const played: Clip[] = [];
	let endPlayback = () => {};
	const interpreter = new Interpreter(onError, {
		createContext: () => ({ resume: async () => {}, close: async () => {} }) as AudioContext,
		openMicrophone: async (_, events) => {
			hear = events;
			return microphone;
		},
		createPlayer: () => ({
			play: (clip) => {
				played.push(clip);
				return new Promise<void>((done) => (endPlayback = done));
			},
			stop: () => endPlayback()
		}),
		createTranslator: ({ language }, events) =>
			(translators[language] = { ...events, send: vi.fn(), endTurn: vi.fn(), close: vi.fn() })
	});
	interpreter.languages = languages;
	interpreter.mode = mode;
	await interpreter.start();
	return {
		interpreter,
		onError,
		translators,
		microphone,
		hear,
		played,
		finishPlayback: async () => {
			endPlayback();
			await vi.advanceTimersByTimeAsync(0);
		}
	};
}

describe('Interpreter', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('speaks only after the speaker has finished, and skips the spoken language', async () => {
		const { interpreter, translators, hear, played, finishPlayback } = await setup('hands-free');
		hear.speechStart();
		hear.audio(samples);
		translators.de.heard('Guten Tag', 'de');
		translators.en.heard('Guten Tag', 'de');
		translators.en.translated('Hello');
		translators.en.audio(samples);
		expect(interpreter.status).toBe('hearing');
		expect(played).toHaveLength(0);

		hear.speechEnd();
		expect(interpreter.status).toBe('speaking');
		expect(interpreter.speaking).toEqual({ turnId: 1, language: 'en' });

		translators.de.settled();
		translators.en.settled();
		await finishPlayback();
		expect(interpreter.status).toBe('ready');
		expect(played).toHaveLength(1);
		expect(interpreter.turns[0]).toMatchObject({
			original: 'Guten Tag',
			originalLanguage: 'de',
			translations: [
				{ language: 'de', text: '' },
				{ language: 'en', text: 'Hello' }
			]
		});
	});

	it('speaks several translations one after another', async () => {
		const { interpreter, translators, hear, finishPlayback } = await setup('hands-free', [
			'de',
			'en',
			'uk'
		]);
		hear.speechStart();
		hear.speechEnd();
		translators.uk.audio(samples);
		expect(interpreter.speaking?.language).toBe('uk');
		translators.en.audio(samples);
		for (const { settled } of Object.values(translators)) settled();
		await finishPlayback();
		expect(interpreter.speaking?.language).toBe('en');
		await finishPlayback();
		expect(interpreter.status).toBe('ready');
	});

	it('keeps the microphone off while Dolmo speaks hands-free', async () => {
		const { translators, microphone, hear, finishPlayback } = await setup('hands-free');
		hear.speechStart();
		hear.speechEnd();
		expect(microphone.pause).not.toHaveBeenCalled();
		translators.en.audio(samples);
		expect(microphone.pause).toHaveBeenCalled();

		translators.de.settled();
		translators.en.settled();
		await finishPlayback();
		expect(microphone.resume).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(300);
		expect(microphone.resume).toHaveBeenCalledTimes(1);
	});

	it('continues the turn when the speaker goes on before Dolmo speaks', async () => {
		const { interpreter, translators, hear } = await setup('hands-free');
		hear.speechStart();
		hear.speechEnd();
		translators.de.settled();
		hear.speechStart();
		expect(interpreter.status).toBe('hearing');
		expect(interpreter.turns).toHaveLength(1);

		hear.speechEnd();
		translators.en.settled();
		expect(interpreter.status).toBe('translating');
	});

	it('hears an answer while a silent language is not settled yet', async () => {
		const { interpreter, translators, microphone, hear, finishPlayback } =
			await setup('hands-free');
		hear.speechStart();
		hear.speechEnd();
		translators.en.audio(samples);
		translators.en.settled();
		await finishPlayback();
		await vi.advanceTimersByTimeAsync(300);
		expect(interpreter.status).toBe('ready');
		expect(microphone.resume).toHaveBeenCalled();

		hear.speechStart();
		expect(interpreter.status).toBe('hearing');
		expect(interpreter.turns).toHaveLength(2);
		expect(translators.de.close).toHaveBeenCalledTimes(1);
	});

	it('still speaks a language that comes late', async () => {
		const { interpreter, translators, hear, finishPlayback } = await setup('hands-free');
		hear.speechStart();
		hear.speechEnd();
		translators.en.audio(samples);
		translators.en.settled();
		await finishPlayback();
		translators.de.audio(samples);

		expect(interpreter.speaking).toEqual({ turnId: 1, language: 'de' });
	});

	it('drops a turn in which nothing was said', async () => {
		const { interpreter, onError, translators, hear } = await setup('hands-free');
		hear.speechStart();
		hear.speechEnd();
		translators.de.settled();
		translators.en.settled();

		expect(interpreter.turns).toHaveLength(0);
		expect(interpreter.status).toBe('ready');
		expect(onError).not.toHaveBeenCalled();
	});

	it('lets a press interrupt Dolmo without mixing the turns', async () => {
		const { interpreter, translators } = await setup('hold');
		interpreter.press();
		await vi.advanceTimersByTimeAsync(1000);
		interpreter.release();
		await vi.advanceTimersByTimeAsync(300);
		translators.de.settled();
		translators.en.audio(samples);
		expect(interpreter.status).toBe('speaking');

		interpreter.press();
		await vi.advanceTimersByTimeAsync(0);
		expect(interpreter.status).toBe('hearing');
		expect(interpreter.turns).toHaveLength(2);
		// Its translation was still arriving, so that connection is replaced. The other one is kept.
		expect(translators.en.close).toHaveBeenCalledTimes(1);
		expect(translators.de.close).not.toHaveBeenCalled();
	});

	it('lets a press interrupt a replay', async () => {
		const { interpreter, translators, finishPlayback } = await setup('hold');
		interpreter.press();
		await vi.advanceTimersByTimeAsync(1000);
		interpreter.release();
		await vi.advanceTimersByTimeAsync(300);
		translators.en.audio(samples);
		translators.de.settled();
		translators.en.settled();
		await finishPlayback();

		interpreter.replay(1, 'en');
		expect(interpreter.status).toBe('speaking');
		interpreter.press();
		await vi.advanceTimersByTimeAsync(0);
		expect(interpreter.status).toBe('hearing');
	});

	it('treats a tap as an accident', async () => {
		const { interpreter, onError } = await setup('hold');
		interpreter.press();
		await vi.advanceTimersByTimeAsync(100);
		interpreter.release();

		expect(interpreter.status).toBe('ready');
		expect(interpreter.turns).toHaveLength(0);
		expect(onError).toHaveBeenCalledExactlyOnceWith('Hold the button while you speak.');
	});

	it('reports a lost network once and stops sending to it for the rest of the turn', async () => {
		const { interpreter, onError, translators, hear } = await setup('hands-free');
		hear.speechStart();
		hear.audio(samples);
		translators.de.failed('lost');
		translators.en.failed('lost');
		hear.audio(samples);
		hear.speechEnd();

		expect(onError).toHaveBeenCalledExactlyOnceWith('lost');
		expect(translators.en.send).toHaveBeenCalledTimes(1);
		expect(interpreter.status).toBe('ready');
		expect(interpreter.turns[0].translations.every(({ failed }) => failed)).toBe(true);
	});
});
