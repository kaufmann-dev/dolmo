import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodePcm } from '#lib/audio/pcm.ts';
import { translate } from './translator.ts';

const request = { text: 'Hallo', language: 'en' as const, context: [] };

function respond(chunks: string[], status = 200) {
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
			controller.close();
		}
	});
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(body, { status }))
	);
}

async function run(signal = new AbortController().signal) {
	const events = { text: vi.fn(), audio: vi.fn(), done: vi.fn(), failed: vi.fn() };
	await translate(request, events, signal);
	return events;
}

describe('translate', () => {
	afterEach(() => void vi.unstubAllGlobals());

	it('reads text and audio, wherever the network cuts the lines', async () => {
		const audio = encodePcm(new Float32Array([0, 0.5]));
		const lines = `{"type":"text","text":"Hello"}\n{"type":"audio","audio":"${audio}"}\n{"type":"done"}\n`;
		respond([lines.slice(0, 12), lines.slice(12, 50), lines.slice(50)]);
		const events = await run();
		expect(events.text).toHaveBeenCalledExactlyOnceWith('Hello');
		expect(events.audio.mock.calls[0][0]).toHaveLength(2);
		expect(events.done).toHaveBeenCalledTimes(1);
		expect(events.failed).not.toHaveBeenCalled();
	});

	it('fails when the answer is cut off', async () => {
		respond(['{"type":"text","text":"Hel"}\n']);
		const events = await run();
		expect(events.failed).toHaveBeenCalledTimes(1);
		expect(events.done).not.toHaveBeenCalled();
	});

	it('passes on what went wrong', async () => {
		respond(['{"type":"error","message":"Claude is over its limit."}\n']);
		expect((await run()).failed).toHaveBeenCalledExactlyOnceWith('Claude is over its limit.');
		respond(['{"message":"Sign in to use Dolmo."}'], 401);
		expect((await run()).failed).toHaveBeenCalledExactlyOnceWith('Sign in to use Dolmo.');
	});

	it('stays quiet after it was cancelled', async () => {
		respond(['{"type":"text","text":"Hello"}\n']);
		const events = await run(AbortSignal.abort());
		for (const event of Object.values(events)) expect(event).not.toHaveBeenCalled();
	});
});
