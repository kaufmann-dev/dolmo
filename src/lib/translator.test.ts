import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveConnectionEvents } from '#lib/live-connection.ts';
import { IDLE_MS, QUIET_MS, Translator } from './translator.ts';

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

	it('settles once nothing has arrived for a while after the turn', async () => {
		const { translator, events, connections } = setup();
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
		connections[0].events.message(text('Hallo'));
		await vi.advanceTimersByTimeAsync(QUIET_MS - 1);

		expect(events.translated).toHaveBeenCalledWith('Hallo');
		expect(events.settled).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(events.settled).toHaveBeenCalledTimes(1);
	});

	it('uses the same connection for the next turn, and a new one after a long pause', async () => {
		const { translator, open, connections } = setup();
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(QUIET_MS);
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(QUIET_MS);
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
		await vi.advanceTimersByTimeAsync(QUIET_MS);

		expect(events.failed).not.toHaveBeenCalled();
		expect(connections[0].log).toEqual(['audio', 'audio', 'end', 'close']);
		translator.send(chunk);
		expect(open).toHaveBeenCalledTimes(2);
	});

	it('reports a connection lost during a turn, but not between turns', async () => {
		const { translator, events, connections } = setup();
		translator.send(chunk);
		translator.endTurn();
		await vi.advanceTimersByTimeAsync(QUIET_MS);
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
