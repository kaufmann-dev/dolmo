import { ElevenLabsClient, ElevenLabsError } from '@elevenlabs/elevenlabs-js';
import { ELEVENLABS_API_KEY } from '$app/env/private';
import type { LanguageCode } from '#lib/languages.ts';
import { ServiceError } from '#lib/server/service-error.ts';

const SPEECH_MODEL = 'eleven_v4_turbo';
/** "George", a premade multilingual voice available to every ElevenLabs account. */
const VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb';

const client = new ElevenLabsClient({
	apiKey: ELEVENLABS_API_KEY,
	maxRetries: 1,
	timeoutInSeconds: 15
});

function failure(cause: unknown): ServiceError {
	console.error('ElevenLabs request failed:', cause);
	const status = cause instanceof ElevenLabsError ? cause.statusCode : undefined;
	if (status === 401 || status === 403) {
		return new ServiceError('ElevenLabs refused the request. Check the ElevenLabs API key.');
	}
	if (status === 429) {
		return new ServiceError('ElevenLabs is over its limit right now. Wait a moment and try again.');
	}
	return new ServiceError('ElevenLabs could not be reached. Please say it again.');
}

/** Single-use token with which the browser can open one speech recognition connection. */
export async function createTranscriptionToken(): Promise<string> {
	try {
		const { token } = await client.tokens.singleUse.create('realtime_scribe');
		return token;
	} catch (cause) {
		throw failure(cause);
	}
}

/** Speaks a text. Yields 16-bit PCM at `OUTPUT_SAMPLE_RATE` while it is still being made. */
export async function* speak(
	text: string,
	language: LanguageCode,
	signal: AbortSignal
): AsyncGenerator<Uint8Array> {
	try {
		const audio = await client.textToSpeech.stream(
			VOICE_ID,
			{
				text,
				modelId: SPEECH_MODEL,
				// The model knows languages without their script or region.
				languageCode: new Intl.Locale(language).language,
				outputFormat: 'pcm_24000'
			},
			{ abortSignal: signal }
		);
		yield* wholeSamples(audio);
	} catch (cause) {
		if (signal.aborted) throw cause;
		throw failure(cause);
	}
}

/** The network can cut a 16-bit sample in half. Moves such a half to the next chunk. */
async function* wholeSamples(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
	let half = new Uint8Array(0);
	for await (const chunk of chunks) {
		const bytes = new Uint8Array(half.length + chunk.length);
		bytes.set(half);
		bytes.set(chunk, half.length);
		const end = bytes.length - (bytes.length % 2);
		half = bytes.slice(end);
		if (end > 0) yield bytes.subarray(0, end);
	}
}
