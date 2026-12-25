import { SvelteMap } from 'svelte/reactivity';
import { Microphone, MicrophoneError, type MicrophoneEvents } from '#lib/audio/microphone.ts';
import { Clip, Player } from '#lib/audio/player.ts';
import type { LanguageCode } from '#lib/languages.ts';
import type { Voice } from '#lib/live.ts';
import { nextTrack, type Track } from '#lib/playback-order.ts';
import { Translator, type TranslatorEvents } from '#lib/translator.ts';

/** Keeps sending briefly after the button is released, so the last syllable is not cut off. */
const RELEASE_TAIL_MS = 250;
/** Shorter presses are accidental taps. */
const MIN_PRESS_MS = 400;
/** The microphone stays off this long after playback, so the end of Dolmo's voice is not heard. */
const ECHO_TAIL_MS = 300;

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

type ActiveTrack = Track & { language: LanguageCode; translation: Translation; clip: Clip };

export type InterpreterDevices = {
	createContext: () => AudioContext;
	openMicrophone: (
		context: AudioContext,
		events: MicrophoneEvents
	) => Promise<Pick<Microphone, 'startSending' | 'stopSending' | 'pause' | 'resume' | 'close'>>;
	createPlayer: (context: AudioContext) => Pick<Player, 'play' | 'stop'>;
	createTranslator: (
		request: { language: LanguageCode; voice: Voice },
		events: TranslatorEvents
	) => Pick<Translator, 'send' | 'endTurn' | 'close'>;
};

const browserDevices: InterpreterDevices = {
	createContext: () => new AudioContext(),
	openMicrophone: (context, events) => Microphone.open(context, events),
	createPlayer: (context) => new Player(context),
	createTranslator: (request, events) => new Translator(request, events)
};

/**
 * One conversation on a shared device. During a turn, everything the microphone hears goes to one
 * translator per language. Translations are spoken after the speaker has finished, one language
 * after another. In hands-free mode the microphone is off while Dolmo speaks; otherwise one
 * language's translation would be translated back into the others.
 */
export class Interpreter {
	status = $state<Status>('idle');
	turns = $state<Turn[]>([]);
	languages = $state<LanguageCode[]>([]);
	mode = $state<TurnMode>('hold');
	voice = $state<Voice>('speaker');
	/** The translation being spoken right now. */
	speaking = $state.raw<{ turnId: number; language: LanguageCode } | null>(null);
	/** Why the last start attempt failed, shown next to the Start button. */
	startError = $state<string | null>(null);

	readonly #devices: InterpreterDevices;
	readonly #onError: (message: string) => void;
	#context: AudioContext | null = null;
	#player: ReturnType<InterpreterDevices['createPlayer']> | null = null;
	#microphone: Awaited<ReturnType<InterpreterDevices['openMicrophone']>> | null = null;
	#translators: Partial<Record<LanguageCode, ReturnType<InterpreterDevices['createTranslator']>>> =
		{};
	/** Languages of the turn in progress until all are settled, in the order they were selected. */
	#tracks: ActiveTrack[] = [];
	/** Audio of every translation in this conversation, for replays. */
	#clips = new SvelteMap<string, Clip>();
	#turnCount = 0;
	#pressedAt = 0;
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
		this.#player = this.#devices.createPlayer(context);

		void context.resume();

		let microphone;
		try {
			microphone = await this.#devices.openMicrophone(context, {
				audio: (samples) => {
					// A translator that failed is left alone until the next turn.
					for (const { language, translation } of this.#tracks) {
						if (!translation.failed) this.#translators[language]?.send(samples);
					}
				},
				speechStart: () => {
					if (this.mode === 'hands-free') this.#beginTurn();
				},
				speechEnd: () => {
					if (this.mode === 'hands-free') this.#endTurn();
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
		for (const language of this.languages) {
			this.#translators[language] = this.#devices.createTranslator(
				{ language, voice: this.voice },
				this.#eventsFor(language)
			);
		}
		this.status = 'ready';
	}

	/** Ends the conversation and forgets it. */
	stop(): void {
		clearTimeout(this.#releaseTimer);
		clearTimeout(this.#echoTimer);
		this.#tracks = [];
		this.#player?.stop();
		this.#player = null;
		for (const translator of Object.values(this.#translators)) translator.close();
		this.#translators = {};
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
			this.#microphone?.stopSending();
			this.#abandonTurn();
			this.#onError('Hold the button while you speak.');
			return;
		}
		this.#releaseTimer = setTimeout(() => this.#endTurn(), RELEASE_TAIL_MS);
	}

	/** Stops whatever Dolmo is saying, including the languages still to come. */
	skip(): void {
		if (this.status !== 'speaking') return;
		if (this.#tracks.length > 0) {
			this.#abandonTurn();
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
		// The last turn was only waiting for languages that will most likely stay silent.
		if (this.status === 'ready' && this.#tracks.length > 0) this.#abandonTurn();
		if (this.status === 'ready') {
			this.turns.push({
				id: ++this.#turnCount,
				original: '',
				originalLanguage: null,
				translations: this.languages.map((language) => ({ language, text: '', failed: false }))
			});
			// Read back from the state, so that later changes to it are reactive.
			const turn = this.turns[this.turns.length - 1];
			this.#tracks = turn.translations.map((translation) => ({
				language: translation.language,
				translation,
				clip: new Clip(),
				audible: false,
				settled: false,
				played: false
			}));
		} else if (this.status === 'translating') {
			// The speaker goes on before Dolmo said anything: this is still the same turn.
			for (const track of this.#tracks) {
				if (track.translation.failed) continue;
				track.settled = false;
				track.clip.reopen();
			}
		} else {
			return;
		}
		this.status = 'hearing';
		this.#microphone?.startSending({ leadIn: this.mode === 'hands-free' });
	}

	#endTurn(): void {
		if (this.status !== 'hearing') return;
		this.#microphone?.stopSending();
		this.status = 'translating';
		for (const translator of Object.values(this.#translators)) translator.endTurn();
		this.#advance();
	}

	/** Moves the finished turn on: plays the next translation, waits for one, or closes the turn. */
	#advance(): void {
		if (this.#tracks.length === 0) return;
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
		const turn = this.turns[this.turns.length - 1];
		void this.#play(turn.id, next.language, next.clip).then((finished) => {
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
		if (this.mode === 'hands-free') this.#microphone?.pause();
		this.status = 'speaking';
		this.speaking = { turnId, language };
		await player.play(clip);
		if (this.#player !== player || this.#tracks !== tracks) return false;
		this.speaking = null;
		return true;
	}

	/** Gives up on what is still missing. Connections with output under way are replaced. */
	#abandonTurn(): void {
		for (const track of this.#tracks) {
			if (!track.settled) this.#translators[track.language]?.close();
		}
		this.#finishTurn();
	}

	#finishTurn(): void {
		const turn = this.turns[this.turns.length - 1];
		const tracks = this.#tracks;
		this.#tracks = [];
		for (const track of tracks) track.clip.finish();
		this.#player?.stop();
		this.speaking = null;

		const spoke = tracks.some((track) => track.played || track.audible);
		const failed = tracks.some((track) => track.translation.failed);
		if (!spoke && !failed && !turn.original.trim()) {
			this.turns.pop();
			if (this.mode === 'hold' && this.status === 'translating') {
				this.#onError("Didn't catch that. Hold the button and try again.");
			}
		}
		this.#becomeReady();
	}

	#becomeReady(): void {
		this.status = 'ready';
		if (this.mode !== 'hands-free') return;
		clearTimeout(this.#echoTimer);
		this.#echoTimer = setTimeout(() => this.#microphone?.resume(), ECHO_TAIL_MS);
	}

	#eventsFor(language: LanguageCode): TranslatorEvents {
		const withTrack = (action: (track: ActiveTrack) => void) => {
			const track = this.#tracks.find((candidate) => candidate.language === language);
			if (track) action(track);
		};
		return {
			audio: (samples) =>
				withTrack((track) => {
					track.audible = true;
					track.clip.add(samples);
					const turn = this.turns[this.turns.length - 1];
					this.#clips.set(clipKey(turn.id, language), track.clip);
					this.#advance();
				}),
			translated: (text) =>
				withTrack((track) => {
					track.translation.text += text;
				}),
			heard: (text, spoken) =>
				withTrack((track) => {
					// Every translator reports the original; the first one still working is enough.
					if (track !== this.#tracks.find(({ translation }) => !translation.failed)) return;
					const turn = this.turns[this.turns.length - 1];
					turn.original += text;
					turn.originalLanguage = spoken ?? turn.originalLanguage;
				}),
			settled: () =>
				withTrack((track) => {
					track.settled = true;
					track.clip.finish();
					this.#advance();
				}),
			failed: (message) =>
				withTrack((track) => {
					// One lost network fails every language; say so once.
					if (!this.#tracks.some(({ translation }) => translation.failed)) this.#onError(message);
					track.translation.failed = true;
					track.settled = true;
					track.clip.finish();
					this.#advance();
				})
		};
	}
}

function clipKey(turnId: number, language: LanguageCode): string {
	return `${turnId}:${language}`;
}
