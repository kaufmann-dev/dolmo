import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePcm } from '#lib/audio/pcm.ts';
import type { LiveConnectionEvents } from '#lib/live-connection.ts';
import { IDLE_MS, SILENCE_MS, STALL_MS, Translator } from './translator.ts';

vi.mock('#lib/live-connection.ts', () => ({ openLiveConnection: vi.fn() }));

const chunk = new Float32Array([0.1]);

function setup() {
	const connections: { events: LiveConnectionEvents; log: string[] }[] = [];
	const open = vi.fn(async (_: unknown, events: LiveConnectionEvents) => {
		const log: string[] = [];
		connections.push({ events, log });
		return {
			sendAudio: () => log.push('audio'),
			endAudio: () => log.push('end'),
			close: () => log.push('close')
		};
	});
	const events = {
		audio: vi.fn(),
		translated: vi.fn(),
		heard: vi.fn(),
		settled: vi.fn(),
		failed: vi.fn()
	};
	const translator = new Translator({ language: 'de', voice: 'speaker' }, events, open);
	return { translator, events, open, connections };
}

const text = (value: string) =>
	({ serverContent: { outputTranscription: { text: value } } }) as Parameters<
		LiveConnectionEvents['message']
	>[0];
/** A quarter of a second, the size in which Gemini sends audio. */
const audio = (level: number) =>
	({
		serverContent: {
			modelTurn: {
				parts: [{ inlineData: { data: encodePcm(new Float32Array(6000).fill(level)) } }]
			}
		}
	}) as Parameters<LiveConnectionEvents['message']>[0];
const SILENT_MESSAGES = SILENCE_MS / 250;
const goAway = { goAway: { timeLeft: '50s' } } as Parameters<LiveConnectionEvents['message']>[0];

describe('Translator', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('sends audio from before the connection was ready, in order', async () => {
		const { translator, connections } = setup();

		translator.send(chunk);
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(0);

		expect(connections[0].log).toEqual(['audio', 'audio', 'end']);
	});

	it('settles after enough silence, although Gemini never stops sending it', async () => {
		const { translator, events, connections } = setup();
		const receive = (level: number, times = 1) => {
			for (let i = 0; i < times; i++) connections[0].events.message(audio(level));
		};
		translator.send(chunk);
		await vi.advanceTimersByTimeAsync(0);
		receive(0, SILENT_MESSAGES * 2);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(0);
		receive(0, SILENT_MESSAGES - 1);
		receive(0.5);
		receive(0.002, SILENT_MESSAGES - 1);
		expect(events.settled).not.toHaveBeenCalled();

		receive(0, SILENT_MESSAGES);
		expect(events.settled).toHaveBeenCalledTimes(1);
	});

	it('passes on speech with short pauses, but no other silence', async () => {
		const { translator, events, connections } = setup();
		translator.send(chunk);
		await vi.advanceTimersByTimeAsync(0);
		for (const level of [0, 0, 0.5, 0, 0, 0, 0.5, 0]) connections[0].events.message(audio(level));

		expect(events.audio.mock.calls.map(([samples]) => samples[0] > 0)).toEqual([true, false, true]);
	});

	it('settles when Gemini sends nothing at all', async () => {
		const { translator, events, connections } = setup();
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(STALL_MS - 1);
		connections[0].events.message(text('Hallo'));
		await vi.advanceTimersByTimeAsync(STALL_MS - 1);

		expect(events.translated).toHaveBeenCalledWith('Hallo');
		expect(events.settled).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(events.settled).toHaveBeenCalledTimes(1);
	});

	it('does not end the audio when the speaker goes on before the connection is ready', async () => {
		const { translator, connections } = setup();
		translator.send(chunk);
		translator.endTurn();
		translator.send(chunk);
		await vi.advanceTimersByTimeAsync(0);

		expect(connections[0].log).toEqual(['audio', 'audio']);
	});

	it('uses the same connection for the next turn, and a new one after a long pause', async () => {
		const { translator, open, connections } = setup();
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(STALL_MS);
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(STALL_MS);
		expect(open).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(IDLE_MS);
		expect(connections[0].log.at(-1)).toBe('close');
		translator.send(chunk);
		expect(open).toHaveBeenCalledTimes(2);
	});

	it('finishes the turn before leaving a connection that Gemini is about to close', async () => {
		const { translator, events, open, connections } = setup();
		translator.send(chunk);
		await vi.advanceTimersByTimeAsync(0);
		connections[0].events.message(goAway);
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(STALL_MS);

		expect(events.failed).not.toHaveBeenCalled();
		expect(connections[0].log).toEqual(['audio', 'audio', 'end', 'close']);
		translator.send(chunk);
		expect(open).toHaveBeenCalledTimes(2);
	});

	it('reports a connection lost during a turn, but not between turns', async () => {
		const { translator, events, connections } = setup();
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(STALL_MS);
		connections[0].events.closed();
		expect(events.failed).not.toHaveBeenCalled();

		translator.send(chunk);
		await vi.advanceTimersByTimeAsync(0);
		connections[1].events.closed();
		expect(events.failed).toHaveBeenCalledTimes(1);
	});

	it('passes on why the server refused a connection', async () => {
		const { translator, events, open } = setup();
		open.mockRejectedValueOnce({ body: { message: 'Check the Gemini API key.' } });
		translator.send(chunk);
		await vi.advanceTimersByTimeAsync(0);

		expect(events.failed).toHaveBeenCalledWith('Check the Gemini API key.');
	});

	it('ignores what still arrives from a closed connection', async () => {
		const { translator, events, connections } = setup();
		translator.send(chunk);
		await vi.advanceTimersByTimeAsync(0);
		translator.close();
		translator.send(chunk);
		connections[0].events.message(text('late'));

		expect(events.translated).not.toHaveBeenCalled();
	});
});
