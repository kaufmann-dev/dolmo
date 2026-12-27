import { normalizeLanguageCode } from '#lib/languages.ts';
import {
	openScribeConnection,
	type OpenScribeConnection,
	type ScribeConnection,
	type ScribeMessage,
	type SegmentEnd
} from '#lib/scribe-connection.ts';

/** How long to wait for the final text after `finish`, before the text so far has to do. */
export const FINISH_TIMEOUT_MS = { manual: 5000, automatic: 1500 } satisfies Record<
	SegmentEnd,
	number
>;

export type TranscriberEvents = {
	/** Everything heard in this turn so far. The latest words can still change. */
	heard: (text: string, language: string | null) => void;
	/** The speaker has probably finished, with this text. */
	almostEnded: (text: string) => void;
	/**
	 * The speaker has finished. The text is empty if nothing was understood. If they go on, `heard`
	 * follows, and another `ended` with the text of the whole turn.
	 */
	ended: (text: string) => void;
	/** The connection was lost during a turn. */
	failed: (message: string) => void;
};

/**
 * Writes down what people say, turn by turn. It reuses one connection as long as possible, but
 * ElevenLabs closes it after 15 seconds without audio. The next turn then opens a new one, and its
 * audio waits in order until that is ready.
 */
export class Transcriber {
	readonly #segmentEnd: SegmentEnd;
	readonly #events: TranscriberEvents;
	readonly #open: OpenScribeConnection;
	#connection: Promise<ScribeConnection> | null = null;
	/** Between `begin` and `drop`. */
	#active = false;
	/** Finished segments of this turn. */
	#segments: string[] = [];
	/** The segment that is still being heard. */
	#partial = '';
	#language: string | null = null;
	/** Scribe has, or is about to get, speech that it has not finished. */
	#pending = false;
	#finishing = false;
	/** Segments ended with `commit` whose text has not arrived yet. */
	#commits = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(
		segmentEnd: SegmentEnd,
		events: TranscriberEvents,
		open: OpenScribeConnection = openScribeConnection
	) {
		this.#segmentEnd = segmentEnd;
		this.#events = events;
		this.#open = open;
	}

	/** Starts a new turn. */
	begin(): void {
		this.drop();
		this.#active = true;
		this.#pending = true;
		this.#segments = [];
		this.#partial = '';
		this.#language = null;
		// Connects before the first audio is there.
		this.#use(() => {});
	}

	/** The speaker goes on after all, in the same turn. */
	resume(): void {
		clearTimeout(this.#timer);
		this.#finishing = false;
		this.#pending = true;
	}

	send(samples: Float32Array): void {
		if (this.#active) this.#use((connection) => connection.sendAudio(samples));
	}

	/** The speaker has stopped. `ended` follows, unless `resume` or `drop` comes first. */
	finish(): void {
		if (!this.#active) return;
		this.#finishing = true;
		if (this.#segmentEnd === 'manual') this.#commits++;
		this.#use((connection) => {
			if (this.#segmentEnd === 'manual') connection.commit();
			if (!this.#finishing) return;
			clearTimeout(this.#timer);
			this.#timer = setTimeout(() => {
				// What Scribe still has must not end up in the next turn.
				this.#disconnect();
				this.#end();
			}, FINISH_TIMEOUT_MS[this.#segmentEnd]);
		});
	}

	/** Ends the turn without waiting for anything more. */
	drop(): void {
		clearTimeout(this.#timer);
		this.#active = false;
		this.#finishing = false;
		if (this.#pending) this.#disconnect();
	}

	close(): void {
		this.drop();
		this.#disconnect();
	}

	get #text(): string {
		return [...this.#segments, this.#partial].filter(Boolean).join(' ');
	}

	#disconnect(): void {
		const connection = this.#connection;
		this.#connection = null;
		this.#pending = false;
		this.#commits = 0;
		connection?.then(
			(open) => open.close(),
			() => {}
		);
	}

	#use(action: (connection: ScribeConnection) => void): void {
		const connection = (this.#connection ??= this.#connect());
		connection
			.then((open) => {
				if (this.#connection === connection) action(open);
			})
			.catch((cause: unknown) => {
				if (this.#connection === connection) this.#lose(cause);
			});
	}

	#connect(): Promise<ScribeConnection> {
		const connection: Promise<ScribeConnection> = this.#open(this.#segmentEnd, {
			message: (message) => {
				if (this.#connection === connection) this.#handle(message);
			},
			closed: () => {
				if (this.#connection === connection) this.#lose();
			}
		});
		return connection;
	}

	#handle(message: ScribeMessage): void {
		if (message.error) {
			this.#lose(message);
			return;
		}
		const text = message.text?.trim() ?? '';
		switch (message.message_type) {
			case 'partial_transcript':
				if (!this.#active || !text) return;
				this.#pending = true;
				this.#partial = text;
				this.#hear(message.language_code);
				return;
			case 'eager_end_of_turn':
				if (!this.#active || !text) return;
				this.#partial = text;
				if (this.#updateLanguage(message.language_code)) {
					this.#events.heard(this.#text, this.#language);
				}
				this.#events.almostEnded(this.#text);
				return;
			case 'committed_transcript':
				this.#commit(text, message.language_code);
				return;
			case 'committed_transcript_with_timestamps':
				// The same text again, now with its final language.
				if (this.#active && message.language_code) this.#hear(message.language_code);
		}
	}

	#updateLanguage(language: string | null | undefined): boolean {
		const normalized = normalizeLanguageCode(language);
		if (!normalized || normalized === this.#language) return false;
		this.#language = normalized;
		return true;
	}

	#hear(language: string | null | undefined): void {
		this.#updateLanguage(language);
		this.#events.heard(this.#text, this.#language);
	}

	#commit(text: string, language?: string | null): void {
		this.#commits = Math.max(0, this.#commits - 1);
		if (!this.#active) return;
		if (text) this.#segments.push(text);
		this.#partial = '';
		const heardLanguage = this.#updateLanguage(language);
		if (this.#segmentEnd === 'manual') {
			// Scribe also ends long segments by itself, while the speaker goes on.
			if (this.#finishing && this.#commits === 0) {
				if (heardLanguage) this.#events.heard(this.#text, this.#language);
				this.#end();
			} else if (text || heardLanguage) {
				this.#events.heard(this.#text, this.#language);
			}
			return;
		}
		// Without any text, the speaker may only be about to start.
		if (this.#text || this.#finishing) {
			if (heardLanguage) this.#events.heard(this.#text, this.#language);
			this.#end();
		}
	}

	#end(): void {
		clearTimeout(this.#timer);
		this.#finishing = false;
		this.#pending = false;
		this.#events.ended(this.#text);
	}

	#lose(cause?: unknown): void {
		clearTimeout(this.#timer);
		// Between turns, or once the text is complete, the connection is not missed.
		const interrupted = this.#active && this.#pending;
		this.#disconnect();
		this.#finishing = false;
		if (!interrupted) return;
		this.#active = false;
		this.#events.failed(failureMessage(cause));
	}
}

/** Remote commands reject with the server's message in `body`; anything else is a lost network. */
function failureMessage(cause: unknown): string {
	if (cause && typeof cause === 'object') {
		if ('message_type' in cause && cause.message_type === 'quota_exceeded') {
			return 'The ElevenLabs credits are used up.';
		}
		if ('body' in cause) {
			const { message } = (cause.body ?? {}) as { message?: unknown };
			if (typeof message === 'string') return message;
		}
	}
	return 'The connection to ElevenLabs was lost. Please say it again.';
}
