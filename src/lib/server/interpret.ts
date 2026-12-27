import { translateText } from '#lib/server/anthropic.ts';
import { speak } from '#lib/server/elevenlabs.ts';
import { sentences } from '#lib/server/sentences.ts';
import { ServiceError } from '#lib/server/service-error.ts';
import type { TranslationMessage, TranslationRequest } from '#lib/translation.ts';

function comparableWords(text: string): string {
	return text
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[\p{P}\s]+/gu, '');
}

/**
 * Translates one turn into one language and speaks it, sentence by sentence. The text is sent as
 * soon as it is there. The audio follows in order, without holding up the text.
 */
export async function interpret(
	request: TranslationRequest,
	send: (message: TranslationMessage) => void,
	signal: AbortSignal
): Promise<void> {
	const failed = new AbortController();
	const stop = AbortSignal.any([signal, failed.signal]);

	const say = async (text: string) => {
		for await (const audio of speak(text, request.language, stop)) {
			send({ type: 'audio', audio: Buffer.from(audio).toString('base64') });
		}
	};

	try {
		const original = comparableWords(request.text);
		const held: string[] = [];
		let emitted = false;
		let spokenSoFar = '';
		let speech = Promise.resolve();

		const emit = (sentence: string) => {
			emitted = true;
			const text = sentence.trim();
			send({ type: 'text', text: sentence });
			speech = speech.then(() => say(text));
			// Reported below. Until then it must not count as unhandled.
			speech.catch(() => {});
		};

		for await (const sentence of sentences(translateText(request, stop), request.language)) {
			const words = comparableWords(sentence);
			if (!words) continue;
			if (!emitted) {
				spokenSoFar += words;
				// If Scribe did not detect a language on a very short turn and Claude repeats the
				// original words unchanged, keep it silent without delaying real translations.
				if (original.startsWith(spokenSoFar)) {
					held.push(sentence);
					continue;
				}
				for (const pending of held) emit(pending);
				held.length = 0;
			}
			emit(sentence);
		}
		await speech;
		send({ type: 'done' });
	} catch (cause) {
		failed.abort();
		if (signal.aborted) return;
		if (!(cause instanceof ServiceError)) console.error('Translation failed:', cause);
		const message =
			cause instanceof ServiceError
				? cause.message
				: 'The translation failed. Please say it again.';
		send({ type: 'error', message });
	}
}
