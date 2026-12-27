import type { LiveServerMessage } from '@google/genai';
import { decodePcm, isSilent, OUTPUT_SAMPLE_RATE } from '#lib/audio/pcm.ts';
import type { LiveTokenRequest } from '#lib/live.ts';
import {
	openLiveConnection,
	type LiveConnection,
	type OpenConnection
} from '#lib/live-connection.ts';

/**
 * Gemini has no message for "this translation is complete": it sends silent audio without end, also
 * when there is nothing to translate. After the speaker has stopped, a translation therefore counts
 * as complete after this much silence. Gemini starts to speak well within that time.
 */
export const SILENCE_MS = 1500;
/** Gives up on a translation when not even silence arrives for this long. */
export const STALL_MS = 5000;
/** Closes an unused connection before Gemini does so after 120 seconds. */
export const IDLE_MS = 90_000;

export type TranslatorEvents = {
	/** Part of the spoken translation, without the silence around it. */
	audio: (samples: Float32Array<ArrayBuffer>) => void;
	/** Part of the translation as text. */
	translated: (text: string) => void;
	/** Part of what the speaker said, in the original language if Gemini names it. */
	heard: (text: string, language: string | undefined) => void;
	/** The turn is complete: nothing more arrives until audio is sent again. */
	settled: () => void;
	/** The connection failed during a turn, so its translation is missing or cut short. */
	failed: (message: string) => void;
};

/**
 * Translates everything it hears into one language, and stays silent when it hears that language.
 * It opens a connection when there is something to send and reuses it for later turns. Whatever
 * ends a connection between turns, the next turn simply opens a new one.
 */
export class Translator {
	readonly #request: LiveTokenRequest;
	readonly #events: TranslatorEvents;
	readonly #open: OpenConnection;
	#connection: Promise<LiveConnection> | null = null;
	#phase: 'idle' | 'hearing' | 'finishing' = 'idle';
	/** Gemini announced that it will close this connection soon. */
	#expiring = false;
	/** Silence since the last sign of a translation, counted once the speaker has stopped. */
	#silenceMs = 0;
	/** The latest silent audio, passed on only if the translation goes on after it. */
	#pause: Float32Array<ArrayBuffer> | null = null;
	/** Some of this turn's translation was passed on. */
	#spoken = false;
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(
		request: LiveTokenRequest,
		events: TranslatorEvents,
		open: OpenConnection = openLiveConnection
	) {
		this.#request = request;
		this.#events = events;
		this.#open = open;
	}

	/** Sends speech. Audio waits in order until the connection is ready. */
	send(samples: Float32Array): void {
		clearTimeout(this.#timer);
		if (this.#phase === 'idle') {
			this.#pause = null;
			this.#spoken = false;
		}
		this.#phase = 'hearing';
		this.#use((connection) => connection.sendAudio(samples));
	}

	/** The speaker has stopped. `settled` follows when the translation is complete. */
	endTurn(): void {
		if (this.#phase === 'idle') {
			this.#events.settled();
			return;
		}
		this.#phase = 'finishing';
		this.#use((connection) => {
			// The speaker went on before the connection was ready.
			if (this.#phase !== 'finishing') return;
			connection.endAudio();
			this.#silenceMs = 0;
			this.#awaitMore();
		});
	}

	/** Drops the current turn and closes the connection, so that nothing more arrives from it. */
	close(): void {
		clearTimeout(this.#timer);
		this.#phase = 'idle';
		this.#expiring = false;
		const connection = this.#connection;
		this.#connection = null;
		connection?.then(
			(open) => open.close(),
			() => {}
		);
	}

	#use(action: (connection: LiveConnection) => void): void {
		const connection = (this.#connection ??= this.#connect());
		connection
			.then((open) => {
				if (this.#connection === connection) action(open);
			})
			.catch((cause: unknown) => {
				if (this.#connection === connection) this.#lose(cause);
			});
	}

	#connect(): Promise<LiveConnection> {
		const connection: Promise<LiveConnection> = this.#open(this.#request, {
			message: (message) => {
				if (this.#connection === connection) this.#handle(message);
			},
			closed: () => {
				if (this.#connection === connection) this.#lose();
			}
		});
		return connection;
	}

	#handle(message: LiveServerMessage): void {
		if (message.goAway) {
			this.#expiring = true;
			if (this.#phase === 'idle') this.close();
			return;
		}
		const content = message.serverContent;
		if (!content || this.#phase === 'idle') return;

		const { inputTranscription: input, outputTranscription: output } = content;
		if (input?.text || output?.text) this.#silenceMs = 0;
		if (input?.text) this.#events.heard(input.text, input.languageCode);
		if (output?.text) this.#events.translated(output.text);
		for (const part of content.modelTurn?.parts ?? []) {
			if (part.inlineData?.data) this.#handleAudio(decodePcm(part.inlineData.data));
		}

		if (this.#phase !== 'finishing') return;
		if (this.#silenceMs >= SILENCE_MS) this.#settle();
		else this.#awaitMore();
	}

	#handleAudio(samples: Float32Array<ArrayBuffer>): void {
		if (isSilent(samples)) {
			this.#silenceMs += (samples.length / OUTPUT_SAMPLE_RATE) * 1000;
			this.#pause = samples;
			return;
		}
		this.#silenceMs = 0;
		// Keeps a short pause between sentences, but not the time Gemini waited for the speaker.
		if (this.#pause && this.#spoken) this.#events.audio(this.#pause);
		this.#pause = null;
		this.#spoken = true;
		this.#events.audio(samples);
	}

	#awaitMore(): void {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => this.#settle(), STALL_MS);
	}

	#settle(): void {
		clearTimeout(this.#timer);
		this.#phase = 'idle';
		if (this.#expiring) this.close();
		else this.#timer = setTimeout(() => this.close(), IDLE_MS);
		this.#events.settled();
	}

	#lose(cause?: unknown): void {
		const interrupted = this.#phase !== 'idle';
		this.close();
		if (interrupted) this.#events.failed(connectionMessage(cause));
	}
}

/** Remote commands reject with the server's message in `body`; anything else is a lost network. */
function connectionMessage(cause: unknown): string {
	if (cause && typeof cause === 'object' && 'body' in cause) {
		const { message } = (cause.body ?? {}) as { message?: unknown };
		if (typeof message === 'string') return message;
	}
	return 'The connection to Gemini was lost. Please say it again.';
}
