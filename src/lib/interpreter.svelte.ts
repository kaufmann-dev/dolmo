import { SvelteMap } from 'svelte/reactivity';
import { Microphone, MicrophoneError, type MicrophoneEvents } from '#lib/audio/microphone.ts';
import { Clip, Player } from '#lib/audio/player.ts';
import { sameLanguage, type LanguageCode } from '#lib/languages.ts';
import { nextTrack, type Track } from '#lib/playback-order.ts';
import type { SegmentEnd } from '#lib/scribe-connection.ts';
import { Transcriber, type TranscriberEvents } from '#lib/transcriber.ts';
import { MAX_CONTEXT_TURNS, type TranslationRequest } from '#lib/translation.ts';
import { translate } from '#lib/translator.ts';

/** Keeps sending briefly after the button is released, so the last syllable is not cut off. */
const RELEASE_TAIL_MS = 250;
/** Shorter presses are accidental taps. */
const MIN_PRESS_MS = 400;
/** The microphone stays off this long after playback, so the end of Dolmo's voice is not heard. */
const ECHO_TAIL_MS = 300;

const DID_NOT_CATCH = {
	hold: "Didn't catch that. Hold the button and try again.",
	'hands-free': "Didn't catch that. Please say it again."
};

/**
 * `hold`: people hold a button while they speak. `hands-free`: Dolmo listens all the time and
 * notices when someone starts and stops speaking.
 */
export type TurnMode = 'hold' | 'hands-free';

export type Status = 'idle' | 'starting' | 'ready' | 'hearing' | 'translating' | 'speaking';

export type Translation = { language: LanguageCode; text: string; failed: boolean };

/** What one person said, and its translations. The spoken language's translation stays empty. */
export type Turn = {
	id: number;
	original: string;
	originalLanguage: string | null;
	translations: Translation[];
};

type ActiveTrack = Track & {
	language: LanguageCode;
	clip: Clip;
	/** Aborts this language's in-flight translation request, when one was started. */
	cancel: (() => void) | null;
};

/** The translations of one text into the target languages. */
type Job = { text: string; failed: boolean };

export type InterpreterDevices = {
	createContext: () => AudioContext;
	openMicrophone: (
		context: AudioContext,
		events: MicrophoneEvents
	) => Promise<Pick<Microphone, 'startSending' | 'stopSending' | 'pause' | 'resume' | 'close'>>;
	createPlayer: (context: AudioContext) => Pick<Player, 'play' | 'stop'>;
	createTranscriber: (
		segmentEnd: SegmentEnd,
		events: TranscriberEvents
	) => Pick<Transcriber, 'begin' | 'resume' | 'send' | 'finish' | 'drop' | 'close'>;
	translate: typeof translate;
};

const browserDevices: InterpreterDevices = {
	createContext: () => new AudioContext(),
	openMicrophone: (context, events) => Microphone.open(context, events),
	createPlayer: (context) => new Player(context),
	createTranscriber: (segmentEnd, events) => new Transcriber(segmentEnd, events),
	translate
};

/**
 * One conversation on a shared device. A turn is written down while someone speaks. Then one request
 * per language translates it, already when the speaker has probably finished; if they go on, those
 * translations are dropped. They are spoken after the turn, one language after another. In
 * hands-free mode the microphone is off while Dolmo speaks; otherwise one language's translation
 * would be translated back into the others.
 */
export class Interpreter {
	status = $state<Status>('idle');
	turns = $state<Turn[]>([]);
	languages = $state<LanguageCode[]>([]);
	mode = $state<TurnMode>('hold');
	/** The translation being spoken right now. */
	speaking = $state.raw<{ turnId: number; language: LanguageCode } | null>(null);
	/** Why the last start attempt failed, shown next to the Start button. */
	startError = $state<string | null>(null);

	readonly #devices: InterpreterDevices;
	readonly #onError: (message: string) => void;
	#context: AudioContext | null = null;
	#player: ReturnType<InterpreterDevices['createPlayer']> | null = null;
	#microphone: Awaited<ReturnType<InterpreterDevices['openMicrophone']>> | null = null;
	#transcriber: ReturnType<InterpreterDevices['createTranscriber']> | null = null;
	/** Aborted when the conversation ends. */
	#conversation = new AbortController();
	/** The turn in progress, until its translations are spoken. */
	#turn: Turn | null = null;
	#job: Job | null = null;
	/** Languages of the current job, in the order they were selected. */
	#tracks: ActiveTrack[] = [];
	/** Audio of every translation in this conversation, for replays. */
	#clips = new SvelteMap<string, Clip>();
	#turnCount = 0;
	#pressedAt = 0;
	/** Hands-free: speech detection hears someone right now. */
	#talking = false;
	/** Hands-free: what was heard last was long enough to be more than a noise. */
	#spokeLong = false;
	#releaseTimer: ReturnType<typeof setTimeout> | undefined;
	#echoTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(onError: (message: string) => void, devices: InterpreterDevices = browserDevices) {
		this.#onError = onError;
		this.#devices = devices;
	}

	get running(): boolean {
		return this.status !== 'idle';
	}

	/** Starts a conversation. Must be called from a user gesture, so that audio may be played. */
	async start(): Promise<void> {
		if (this.running || this.languages.length < 2) return;
		this.status = 'starting';
		this.startError = null;
		this.turns = [];
		const context = this.#devices.createContext();
		this.#context = context;
		this.#conversation = new AbortController();
		this.#player = this.#devices.createPlayer(context);

		void context.resume();

		let microphone;
		try {
			microphone = await this.#devices.openMicrophone(context, {
				audio: (samples) => this.#transcriber?.send(samples),
				speechStart: () => {
					if (this.mode !== 'hands-free') return;
					this.#talking = true;
					this.#beginTurn();
				},
				speechEnd: ({ long }) => {
					if (this.mode !== 'hands-free') return;
					this.#talking = false;
					this.#spokeLong = long;
					if (this.status === 'hearing') this.#transcriber?.finish();
					// Scribe noticed the end of the turn before.
					else this.#microphone?.stopSending();
				}
			});
		} catch (cause) {
			console.error('Could not start listening:', cause);
			if (this.#context !== context) return;
			this.stop();
			this.startError =
				cause instanceof MicrophoneError
					? 'Dolmo needs microphone access. Allow it in your browser and try again.'
					: 'Speech detection could not be loaded. Check your connection and try again.';
			return;
		}
		// Stop was pressed while the microphone was opening.
		if (this.#context !== context) {
			microphone.close();
			return;
		}

		this.#microphone = microphone;
		this.#transcriber = this.#devices.createTranscriber(
			this.mode === 'hold' ? 'manual' : 'automatic',
			this.#transcriberEvents()
		);
		this.status = 'ready';
	}

	/** Ends the conversation and forgets it. */
	stop(): void {
		clearTimeout(this.#releaseTimer);
		clearTimeout(this.#echoTimer);
		this.#conversation.abort();
		this.#turn = null;
		this.#job = null;
		this.#tracks = [];
		this.#talking = false;
		this.#player?.stop();
		this.#player = null;
		this.#transcriber?.close();
		this.#transcriber = null;
		this.#microphone?.close();
		this.#microphone = null;
		void this.#context?.close();
		this.#context = null;
		this.#clips.clear();
		this.speaking = null;
		this.status = 'idle';
	}

	/** Hold mode: the button was pressed. Interrupts Dolmo if it is speaking. */
	press(): void {
		if (this.mode !== 'hold' || !this.#microphone) return;
		clearTimeout(this.#releaseTimer);
		if (this.status === 'hearing') return;
		if (this.status === 'speaking') this.skip();
		this.#pressedAt = performance.now();
		this.#beginTurn();
	}

	/** Hold mode: the button was released. */
	release(): void {
		if (this.mode !== 'hold' || this.status !== 'hearing') return;
		clearTimeout(this.#releaseTimer);
		if (performance.now() - this.#pressedAt < MIN_PRESS_MS) {
			this.#finishTurn();
			this.#onError('Hold the button while you speak.');
			return;
		}
		this.#releaseTimer = setTimeout(() => {
			this.#microphone?.stopSending();
			this.status = 'translating';
			this.#transcriber?.finish();
		}, RELEASE_TAIL_MS);
	}

	/** Stops whatever Dolmo is saying, including the languages still to come. */
	skip(): void {
		if (this.status !== 'speaking') return;
		if (this.#turn) {
			this.#finishTurn();
			return;
		}
		// A replay: a new list of tracks tells `#play` that it was cut short.
		this.#tracks = [];
		this.#player?.stop();
		this.speaking = null;
		this.#becomeReady();
	}

	/** Speaks an earlier translation again. */
	replay(turnId: number, language: LanguageCode): void {
		const clip = this.#clips.get(clipKey(turnId, language));
		if (this.status !== 'ready' || !clip) return;
		void this.#play(turnId, language, clip).then((finished) => {
			if (!finished) return;
			this.#becomeReady();
			this.#advance();
		});
	}

	canReplay(turnId: number, language: LanguageCode): boolean {
		return this.status === 'ready' && this.#clips.has(clipKey(turnId, language));
	}

	#beginTurn(): void {
		if (this.status === 'ready') {
			// The last turn was only waiting for slow languages. They can still be replayed.
			if (this.#turn) this.#finishTurn();
			this.turns.push({
				id: ++this.#turnCount,
				original: '',
				originalLanguage: null,
				translations: []
			});
			// Read back from the state, so that later changes to it are reactive.
			this.#turn = this.turns[this.turns.length - 1];
			this.#transcriber?.begin();
		} else if (this.status === 'translating' || this.status === 'hearing') {
			// The speaker goes on before Dolmo said anything: this is still the same turn.
			this.#transcriber?.resume();
		} else {
			return;
		}
		this.status = 'hearing';
		this.#microphone?.startSending({ leadIn: this.mode === 'hands-free' });
	}

	#transcriberEvents(): TranscriberEvents {
		return {
			heard: (text, language) => {
				const turn = this.#turn;
				if (!turn) return;
				const previousLanguage = turn.originalLanguage;
				turn.original = text;
				turn.originalLanguage = language ?? turn.originalLanguage;
				if (!this.#job) return;
				if (!sameText(text, this.#job.text)) {
					this.#cancelJob();
					if (this.mode !== 'hands-free' || this.status !== 'translating') return;
					this.status = 'hearing';
					// Only the last words came late: speech detection will not report another end.
					if (!this.#talking) this.#transcriber?.finish();
					return;
				}
				if (turn.originalLanguage !== previousLanguage) this.#syncSpokenLanguage();
			},
			almostEnded: (text) => this.#translate(text),
			ended: (text) => {
				// A button that is pressed again keeps the turn open.
				if (!this.#turn || (this.mode === 'hold' && this.status === 'hearing')) return;
				if (!text) {
					const missed = this.mode === 'hold' || this.#spokeLong;
					this.#finishTurn();
					if (missed) this.#onError(DID_NOT_CATCH[this.mode]);
					return;
				}
				this.#turn.original = text;
				this.status = 'translating';
				this.#translate(text);
				this.#advance();
			},
			failed: (message) => {
				if (!this.#turn) return;
				this.#cancelJob();
				this.#turn.translations = this.languages.map((language) => ({
					language,
					text: '',
					failed: true
				}));
				this.#finishTurn();
				this.#onError(message);
			}
		};
	}

	/** Translates the turn into every language except the spoken one, unless under way already. */
	#translate(text: string): void {
		const turn = this.#turn;
		if (!turn || (this.#job && sameText(text, this.#job.text))) return;
		this.#cancelJob();
		const job: Job = { text, failed: false };
		this.#job = job;
		turn.translations = this.languages.map((language) => ({ language, text: '', failed: false }));
		this.#tracks = this.languages.map((language) => ({
			language,
			clip: new Clip(),
			audible: false,
			settled: false,
			played: false,
			cancel: null
		}));

		for (const [index, track] of this.#tracks.entries()) {
			if (isSpokenLanguage(turn, track.language)) {
				track.settled = true;
				track.clip.finish();
			} else {
				this.#startTrack(turn, job, index);
			}
		}
	}

	#startTrack(turn: Turn, job: Job, index: number): void {
		const track = this.#tracks[index];
		const translation = turn.translations[index];
		const { language, clip } = track;
		const cancelled = new AbortController();
		const signal = AbortSignal.any([cancelled.signal, this.#conversation.signal]);
		track.cancel = () => cancelled.abort();

		const settle = () => {
			if (signal.aborted) return;
			track.settled = true;
			clip.finish();
			if (this.#job === job) this.#advance();
		};
		// These also work after the turn, for a translation that was too late to be spoken.
		void this.#devices.translate(
			{ text: job.text, language, context: this.#contextFor(language) },
			{
				text: (part) => {
					if (!signal.aborted) translation.text += part;
				},
				audio: (samples) => {
					if (signal.aborted) return;
					track.audible = true;
					clip.add(samples);
					this.#clips.set(clipKey(turn.id, language), clip);
					if (this.#job === job) this.#advance();
				},
				done: settle,
				failed: (message) => {
					if (signal.aborted) return;
					// One lost network fails every language; say so once.
					if (!job.failed) this.#onError(message);
					job.failed = true;
					translation.failed = true;
					settle();
				}
			},
			signal
		);
	}

	/**
	 * Updates an in-flight job when Scribe detects or revises the turn's language: cancels the
	 * spoken language so it is never spoken, and starts any language that had been skipped.
	 */
	#syncSpokenLanguage(): void {
		const turn = this.#turn;
		const job = this.#job;
		if (!turn || !job || !turn.originalLanguage) return;
		for (const [index, track] of this.#tracks.entries()) {
			const translation = turn.translations[index];
			if (isSpokenLanguage(turn, track.language)) {
				if (!track.cancel) continue;
				track.cancel();
				track.cancel = null;
				track.audible = false;
				track.settled = true;
				track.clip = new Clip();
				track.clip.finish();
				translation.text = '';
				translation.failed = false;
				this.#clips.delete(clipKey(turn.id, track.language));
			} else if (!track.cancel && !track.played) {
				track.settled = false;
				track.clip = new Clip();
				this.#startTrack(turn, job, index);
			}
		}
		this.#advance();
	}

	/** What was said before the current turn, as far as this language is concerned. */
	#contextFor(language: LanguageCode): TranslationRequest['context'] {
		return this.turns
			.slice(0, -1)
			.filter(({ original }) => original)
			.slice(-MAX_CONTEXT_TURNS)
			.map(({ original, translations }) => ({
				original,
				translation:
					translations.find((translation) => translation.language === language)?.text.trim() ||
					undefined
			}));
	}

	/** Drops translations of a text that has changed. */
	#cancelJob(): void {
		if (!this.#job || !this.#turn) return;
		for (const track of this.#tracks) track.cancel?.();
		this.#job = null;
		this.#tracks = [];
		this.#turn.translations = [];
		for (const language of this.languages) this.#clips.delete(clipKey(this.#turn.id, language));
	}

	/** Moves the finished turn on: plays the next translation, waits for one, or closes the turn. */
	#advance(): void {
		if (!this.#turn || !this.#job) return;
		if (this.status !== 'translating' && this.status !== 'ready') return;
		const next = nextTrack(this.#tracks);
		if (next === 'wait') {
			// Something was spoken already, so people can answer. The rest is played if it still comes.
			if (this.#tracks.some((track) => track.played)) this.#becomeReady();
			return;
		}
		if (next === 'done') {
			this.#finishTurn();
			return;
		}
		// The text is final now. Whatever the microphone still hears belongs to the next turn.
		this.#microphone?.stopSending();
		this.#transcriber?.drop();
		void this.#play(this.#turn.id, next.language, next.clip).then((finished) => {
			if (!finished) return;
			next.played = true;
			this.status = 'translating';
			this.#advance();
		});
	}

	/** Resolves false when the turn was abandoned or the conversation stopped meanwhile. */
	async #play(turnId: number, language: LanguageCode, clip: Clip): Promise<boolean> {
		const tracks = this.#tracks;
		const player = this.#player;
		if (!player) return false;
		clearTimeout(this.#echoTimer);
		if (this.mode === 'hands-free') this.#pauseMicrophone();
		this.status = 'speaking';
		this.speaking = { turnId, language };
		await player.play(clip);
		if (this.#player !== player || this.#tracks !== tracks) return false;
		this.speaking = null;
		return true;
	}

	/** Closes the turn. Translations still under way arrive for replays, but are not spoken. */
	#finishTurn(): void {
		clearTimeout(this.#releaseTimer);
		if (this.#turn && !this.#turn.original) this.turns.pop();
		this.#turn = null;
		this.#job = null;
		this.#tracks = [];
		this.#microphone?.stopSending();
		this.#transcriber?.drop();
		this.#player?.stop();
		this.speaking = null;
		// Speech detection reports a start only after an end, so it has to begin anew.
		if (this.#talking) this.#pauseMicrophone();
		this.#becomeReady();
	}

	#pauseMicrophone(): void {
		this.#talking = false;
		this.#microphone?.pause();
	}

	#becomeReady(): void {
		this.status = 'ready';
		if (this.mode !== 'hands-free') return;
		clearTimeout(this.#echoTimer);
		this.#echoTimer = setTimeout(() => this.#microphone?.resume(), ECHO_TAIL_MS);
	}
}

function isSpokenLanguage(turn: Turn, language: LanguageCode): boolean {
	return turn.originalLanguage !== null && sameLanguage(turn.originalLanguage, language);
}

function clipKey(turnId: number, language: LanguageCode): string {
	return `${turnId}:${language}`;
}

/** Ignores case, spaces and punctuation, except for what makes a question. */
function sameText(first: string, second: string): boolean {
	const [a, b] = [first, second].map((text) =>
		text.toLowerCase().replace(/(?![?？؟;])[\p{P}\s]/gu, '')
	);
	return a === b;
}
