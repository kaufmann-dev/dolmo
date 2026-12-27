import { resolve } from '$app/paths';
import { decodePcm } from '#lib/audio/pcm.ts';
import type { TranslationMessage, TranslationRequest } from '#lib/translation.ts';

/** Gives up when nothing arrives for this long. The server gives up earlier than that. */
export const STALL_MS = 25_000;

const LOST = 'The connection to Dolmo was lost. Please say it again.';

export type TranslatorEvents = {
	/** Part of the translation. */
	text: (text: string) => void;
	/** Part of the spoken translation. */
	audio: (samples: Float32Array<ArrayBuffer>) => void;
	/** The translation is complete. Without any text, the turn was in this language already. */
	done: () => void;
	/** The translation is missing or cut short. */
	failed: (message: string) => void;
};

/**
 * Translates one turn into one language. Either `done` or `failed` comes last, and nothing comes
 * after the signal is aborted.
 */
export async function translate(
	request: TranslationRequest,
	events: TranslatorEvents,
	signal: AbortSignal
): Promise<void> {
	const stalled = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const awaitMore = () => {
		clearTimeout(timer);
		timer = setTimeout(() => stalled.abort(), STALL_MS);
	};

	try {
		awaitMore();
		const response = await fetch(resolve('/api/translate'), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(request),
			signal: AbortSignal.any([signal, stalled.signal])
		});
		if (!response.ok || !response.body) {
			const { message } = await response.json().catch(() => ({}));
			if (!signal.aborted) events.failed(typeof message === 'string' ? message : LOST);
			return;
		}
		for await (const line of lines(response.body)) {
			if (signal.aborted) return;
			awaitMore();
			const message = JSON.parse(line) as TranslationMessage;
			if (message.type === 'text') events.text(message.text);
			else if (message.type === 'audio') events.audio(decodePcm(message.audio));
			else if (message.type === 'done') return events.done();
			else return events.failed(message.message);
		}
		if (!signal.aborted) events.failed(LOST);
	} catch (cause) {
		if (signal.aborted) return;
		console.error('Translation request failed:', cause);
		events.failed(LOST);
	} finally {
		clearTimeout(timer);
	}
}

/** Reads with a reader, because Safari cannot iterate over a stream. */
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let rest = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return;
		const parts = (rest + decoder.decode(value, { stream: true })).split('\n');
		rest = parts.pop() ?? '';
		yield* parts;
	}
}
