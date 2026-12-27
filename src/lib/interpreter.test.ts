import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MicrophoneEvents } from '#lib/audio/microphone.ts';
import type { Clip } from '#lib/audio/player.ts';
import type { LanguageCode } from '#lib/languages.ts';
import type { TranscriberEvents } from '#lib/transcriber.ts';
import type { TranslationRequest } from '#lib/translation.ts';
import type { TranslatorEvents } from '#lib/translator.ts';
import { Interpreter, type TurnMode } from './interpreter.svelte.ts';

vi.mock('#lib/scribe-connection.ts', () => ({ openScribeConnection: vi.fn() }));

const samples = new Float32Array([0.1]);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function setup(mode: TurnMode, languages: LanguageCode[] = ['de', 'en']) {
	const onError = vi.fn();
	const requests: { request: TranslationRequest; events: TranslatorEvents; signal: AbortSignal }[] =
		[];
	const microphone = {
		startSending: vi.fn(),
		stopSending: vi.fn(),
		pause: vi.fn(),
		resume: vi.fn(),
		close: vi.fn()
	};
	const transcriber = {
		begin: vi.fn(),
		resume: vi.fn(),
		send: vi.fn(),
		finish: vi.fn(),
		drop: vi.fn(),
		close: vi.fn()
	};
	let hear!: MicrophoneEvents;
	let scribe!: TranscriberEvents;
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
		createTranscriber: (_, events) => {
			scribe = events;
			return transcriber;
		},
		translate: async (request, events, signal) => {
			requests.push({ request, events, signal });
		}
	});
	interpreter.languages = languages;
	interpreter.mode = mode;
	await interpreter.start();
	return {
		interpreter,
		onError,
		requests,
		microphone,
		transcriber,
		hear,
		scribe,
		played,
		/** The latest request for a language. */
		to: (language: LanguageCode) =>
			requests.findLast(({ request }) => request.language === language)!.events,
		/** Holds the button for a second, lets go, and waits for the transcript. */
		say: async (text: string) => {
			interpreter.press();
			await wait(1000);
			interpreter.release();
			await wait(300);
			scribe.ended(text);
		},
		finishPlayback: async () => {
			endPlayback();
			await wait(0);
		}
	};
}

describe('Interpreter', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('speaks only after the speaker has finished, and skips the spoken language', async () => {
		const { interpreter, requests, to, hear, scribe, played, finishPlayback } =
			await setup('hands-free');
		hear.speechStart();
		scribe.heard('Guten Tag', 'de');
		scribe.almostEnded('Guten Tag');
		expect(requests.map(({ request }) => request.language)).toEqual(['en']);
		to('en').text('Hello');
		to('en').audio(samples);
		expect(interpreter.status).toBe('hearing');
		expect(played).toHaveLength(0);

		scribe.ended('Guten Tag.');
		expect(interpreter.speaking).toEqual({ turnId: 1, language: 'en' });
		to('en').done();
		await finishPlayback();
		expect(interpreter.status).toBe('ready');
		expect(played).toHaveLength(1);
		expect(interpreter.turns[0]).toMatchObject({
			original: 'Guten Tag.',
			originalLanguage: 'de',
			translations: [
				{ language: 'de', text: '' },
				{ language: 'en', text: 'Hello' }
			]
		});
	});

	it('uses an early translation only if the text stays the same', async () => {
		const { interpreter, requests, to, hear, scribe, played } = await setup('hands-free');
		hear.speechStart();
		scribe.almostEnded('Can you come');
		to('de').text('Kannst du kommen');
		to('de').audio(samples);
		scribe.heard('Can you come tomorrow', 'en');
		expect(requests.every(({ signal }) => signal.aborted)).toBe(true);
		expect(interpreter.turns[0].translations).toEqual([]);

		scribe.ended('Can you come tomorrow?');
		expect(requests).toHaveLength(3);
		expect(requests[2].request).toMatchObject({
			language: 'de',
			text: 'Can you come tomorrow?'
		});
		expect(played).toHaveLength(0);
		to('de').audio(samples);
		expect(interpreter.speaking?.language).toBe('de');
	});

	it('continues the turn when the speaker goes on before Dolmo speaks', async () => {
		const { interpreter, requests, transcriber, hear, scribe } = await setup('hands-free');
		hear.speechStart();
		scribe.ended('Good morning.');
		expect(interpreter.status).toBe('translating');
		scribe.heard('Good morning. How', 'en');
		expect(interpreter.status).toBe('hearing');
		expect(requests[0].signal.aborted).toBe(true);
		hear.speechEnd({ long: true });
		expect(transcriber.finish).toHaveBeenCalledTimes(1);
		scribe.ended('Good morning. How are you?');
		expect(interpreter.turns).toHaveLength(1);
		expect(requests.at(-1)?.request.text).toBe('Good morning. How are you?');
	});

	it('keeps its translations when only a noise follows', async () => {
		const { interpreter, requests, to, hear, scribe } = await setup('hands-free');
		hear.speechStart();
		scribe.ended('Good morning.');
		hear.speechEnd({ long: true });
		hear.speechStart();
		to('de').audio(samples);
		expect(interpreter.status).toBe('hearing');
		hear.speechEnd({ long: false });
		scribe.ended('Good morning.');
		expect(requests).toHaveLength(2);
		expect(interpreter.status).toBe('speaking');
	});

	it('speaks several translations one after another', async () => {
		const { interpreter, to, say, finishPlayback } = await setup('hold', ['de', 'en', 'uk']);
		await say('Megadeth');
		to('uk').audio(samples);
		expect(interpreter.speaking?.language).toBe('uk');
		to('en').audio(samples);
		for (const language of ['de', 'en', 'uk'] as const) to(language).done();
		await finishPlayback();
		expect(interpreter.speaking?.language).toBe('en');
		await finishPlayback();
		expect(interpreter.status).toBe('ready');
	});

	it('keeps the microphone off while Dolmo speaks hands-free', async () => {
		const { to, microphone, transcriber, hear, scribe, finishPlayback } = await setup('hands-free');
		hear.speechStart();
		scribe.ended('Hallo');
		expect(microphone.pause).not.toHaveBeenCalled();
		to('en').audio(samples);
		expect(microphone.pause).toHaveBeenCalled();
		expect(transcriber.drop).toHaveBeenCalled();

		to('de').done();
		to('en').done();
		await finishPlayback();
		expect(microphone.resume).not.toHaveBeenCalled();
		await wait(300);
		expect(microphone.resume).toHaveBeenCalledTimes(1);
	});

	it('hears an answer while a slow language is still missing, and keeps that for a replay', async () => {
		const { interpreter, to, say, scribe, finishPlayback } = await setup('hold');
		await say('Hallo');
		to('en').audio(samples);
		to('en').done();
		await finishPlayback();
		expect(interpreter.status).toBe('ready');

		const late = to('de');
		interpreter.press();
		expect(interpreter.turns).toHaveLength(2);
		late.text('Hallo');
		late.audio(samples);
		late.done();
		expect(interpreter.status).toBe('hearing');
		expect(interpreter.turns[0].translations[0].text).toBe('Hallo');
		await wait(1000);
		interpreter.release();
		await wait(300);
		scribe.ended('');
		expect(interpreter.canReplay(1, 'de')).toBe(true);
	});

	it('still speaks a language that comes late', async () => {
		const { interpreter, to, say, finishPlayback } = await setup('hold');
		await say('Bonjour');
		to('en').audio(samples);
		to('en').done();
		await finishPlayback();
		to('de').audio(samples);
		expect(interpreter.speaking).toEqual({ turnId: 1, language: 'de' });
	});

	it('sends earlier turns along as context', async () => {
		const { requests, to, say } = await setup('hold');
		await say('Das ist Anna.');
		to('en').text('This is Anna. ');
		to('de').done();
		to('en').done();
		await say('Sie kommt aus Wien.');
		const contexts = requests.slice(2).map(({ request }) => request.context);
		expect(contexts).toEqual([
			[{ original: 'Das ist Anna.', translation: undefined }],
			[{ original: 'Das ist Anna.', translation: 'This is Anna.' }]
		]);
	});

	it('says when it did not understand, but ignores noises', async () => {
		const { interpreter, onError, hear, scribe } = await setup('hands-free');
		for (const long of [false, true]) {
			hear.speechStart();
			hear.speechEnd({ long });
			scribe.ended('');
			expect(interpreter.turns).toHaveLength(0);
			expect(interpreter.status).toBe('ready');
			expect(onError).toHaveBeenCalledTimes(long ? 1 : 0);
		}
	});

	it('lets a press interrupt Dolmo without mixing the turns', async () => {
		const { interpreter, to, say } = await setup('hold');
		await say('Hallo');
		to('en').audio(samples);
		expect(interpreter.status).toBe('speaking');
		interpreter.press();
		await wait(0);
		expect(interpreter.status).toBe('hearing');
		expect(interpreter.turns).toHaveLength(2);
	});

	it('lets a press interrupt a replay', async () => {
		const { interpreter, to, say, finishPlayback } = await setup('hold');
		await say('Hallo');
		to('en').audio(samples);
		to('de').done();
		to('en').done();
		await finishPlayback();
		interpreter.replay(1, 'en');
		expect(interpreter.status).toBe('speaking');
		interpreter.press();
		await wait(0);
		expect(interpreter.status).toBe('hearing');
	});

	it('treats a tap as an accident', async () => {
		const { interpreter, onError } = await setup('hold');
		interpreter.press();
		await wait(100);
		interpreter.release();
		expect(interpreter.status).toBe('ready');
		expect(interpreter.turns).toHaveLength(0);
		expect(onError).toHaveBeenCalledExactlyOnceWith('Hold the button while you speak.');
	});

	it('fails one language without holding up the others', async () => {
		const { interpreter, onError, to, say } = await setup('hold');
		await say('Bonjour');
		to('de').failed('declined');
		to('en').audio(samples);
		expect(onError).toHaveBeenCalledExactlyOnceWith('declined');
		expect(interpreter.speaking?.language).toBe('en');
		expect(interpreter.turns[0].translations.map(({ failed }) => failed)).toEqual([true, false]);
	});

	it('recovers when the connection is lost right after the button is released', async () => {
		const { interpreter, onError, scribe } = await setup('hold');
		interpreter.press();
		scribe.heard('Hallo', null);
		await wait(1000);
		interpreter.release();
		scribe.failed('lost');
		await wait(300);
		expect(onError).toHaveBeenCalledExactlyOnceWith('lost');
		expect(interpreter.status).toBe('ready');
		expect(interpreter.turns[0].translations.every(({ failed }) => failed)).toBe(true);
	});

	it('cancels everything when the conversation ends', async () => {
		const { interpreter, requests, transcriber, say } = await setup('hold');
		await say('Hallo');
		interpreter.stop();
		expect(requests.every(({ signal }) => signal.aborted)).toBe(true);
		expect(transcriber.close).toHaveBeenCalled();
		expect(interpreter.status).toBe('idle');
	});

	it('skips regional and script variants of the spoken language', async () => {
		const { requests, hear, scribe } = await setup('hands-free', ['pt-BR', 'en']);
		hear.speechStart();
		scribe.heard('Bom dia', 'pt');
		scribe.ended('Bom dia.');
		expect(requests.map(({ request }) => request.language)).toEqual(['en']);
	});

	it('cancels the spoken language when Scribe reports it after translation starts', async () => {
		const { interpreter, requests, to, say, scribe, played, finishPlayback } = await setup('hold');
		await say('Sounds good.');
		expect(requests.map(({ request }) => request.language)).toEqual(['de', 'en']);
		const [deRequest, enRequest] = requests;
		enRequest.events.text('Sounds good.');

		// Final language arrives from committed_transcript_with_timestamps while requests are in flight.
		scribe.heard('Sounds good.', 'en');
		expect(enRequest.signal.aborted).toBe(true);
		expect(deRequest.signal.aborted).toBe(false);
		expect(interpreter.turns[0].translations).toEqual([
			{ language: 'de', text: '', failed: false },
			{ language: 'en', text: '', failed: false }
		]);

		// Late events on the aborted request are ignored.
		enRequest.events.audio(samples);
		enRequest.events.done();
		expect(played).toHaveLength(0);

		to('de').text('Klingt gut.');
		to('de').audio(samples);
		to('de').done();
		expect(interpreter.speaking).toEqual({ turnId: 1, language: 'de' });
		await finishPlayback();
		expect(interpreter.status).toBe('ready');
		expect(played).toHaveLength(1);
		expect(interpreter.canReplay(1, 'en')).toBe(false);
	});

	it('switches tracks when Scribe corrects an earlier language guess', async () => {
		const { interpreter, requests, to, hear, scribe, finishPlayback } = await setup('hands-free');
		hear.speechStart();
		scribe.heard('Okay', 'en');
		scribe.almostEnded('Okay');
		expect(requests.map(({ request }) => request.language)).toEqual(['de']);

		scribe.heard('Okay.', 'de');
		expect(requests[0].signal.aborted).toBe(true);
		expect(requests.map(({ request }) => request.language)).toEqual(['de', 'en']);

		scribe.ended('Okay.');
		to('en').text('Okay.');
		to('en').audio(samples);
		to('en').done();
		expect(interpreter.speaking).toEqual({ turnId: 1, language: 'en' });
		await finishPlayback();
		expect(interpreter.status).toBe('ready');
	});
});
