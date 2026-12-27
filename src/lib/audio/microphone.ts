import type { MicVAD } from '@ricky0123/vad-web';
import { resolve } from '$app/paths';

/** Frames of 32 ms sent together, about 0.1 s. */
const FRAMES_PER_CHUNK = 3;
/** Speech is detected slightly late, so this much audio from before is sent along (0.8 s). */
const LEAD_IN_FRAMES = 25;

export type MicrophoneEvents = {
	/** A chunk of 16 kHz speech, only between `startSending` and `stopSending`. */
	audio: (samples: Float32Array) => void;
	speechStart: () => void;
	/** Not `long`: most likely a noise, but it can also be a short "yes". */
	speechEnd: (speech: { long: boolean }) => void;
};

/** The microphone was not available, most likely because access was denied. */
export class MicrophoneError extends Error {}

function concat(frames: Float32Array[]): Float32Array {
	const samples = new Float32Array(frames.reduce((length, frame) => length + frame.length, 0));
	let offset = 0;
	for (const frame of frames) {
		samples.set(frame, offset);
		offset += frame.length;
	}
	return samples;
}

/**
 * The microphone as 16 kHz audio, with speech detection that runs in the browser. Audio leaves
 * this class only while it is sending.
 */
export class Microphone {
	readonly #events: MicrophoneEvents;
	#vad!: MicVAD;
	#stream!: MediaStream;
	#sending = false;
	#frames: Float32Array[] = [];

	private constructor(events: MicrophoneEvents) {
		this.#events = events;
	}

	static async open(context: AudioContext, events: MicrophoneEvents): Promise<Microphone> {
		const microphone = new Microphone(events);
		try {
			microphone.#stream = await navigator.mediaDevices.getUserMedia({
				audio: {
					echoCancellation: true,
					noiseSuppression: true,
					autoGainControl: true,
					channelCount: 1
				}
			});
		} catch (cause) {
			throw new MicrophoneError('The microphone is not available.', { cause });
		}

		try {
			// Loaded on demand: the library is browser-only and must not run during server rendering.
			const { MicVAD } = await import('@ricky0123/vad-web');
			// Copied there by `viteStaticCopy` in vite.config.ts.
			const assets = `${resolve('')}vad/`;
			microphone.#vad = await MicVAD.new({
				model: 'v6',
				baseAssetPath: assets,
				onnxWASMBasePath: assets,
				audioContext: context,
				getStream: async () => microphone.#stream,
				// Pausing keeps the microphone open, so that listening resumes at once.
				pauseStream: async () => {},
				resumeStream: async (stream) => stream,
				onFrameProcessed: (_, frame) => microphone.#handleFrame(frame),
				onSpeechStart: events.speechStart,
				onSpeechEnd: () => events.speechEnd({ long: true }),
				onVADMisfire: () => events.speechEnd({ long: false })
			});
		} catch (cause) {
			microphone.#stopTracks();
			throw cause;
		}
		return microphone;
	}

	#handleFrame(frame: Float32Array): void {
		this.#frames.push(frame);
		if (!this.#sending) {
			this.#frames = this.#frames.slice(-LEAD_IN_FRAMES);
		} else if (this.#frames.length >= FRAMES_PER_CHUNK) {
			this.#flush();
		}
	}

	#flush(): void {
		if (this.#frames.length > 0) this.#events.audio(concat(this.#frames));
		this.#frames = [];
	}

	/** Starts sending. With `leadIn`, the moment before the call is sent first. */
	startSending({ leadIn }: { leadIn: boolean }): void {
		if (this.#sending) return;
		this.#sending = true;
		if (leadIn) this.#flush();
		else this.#frames = [];
	}

	stopSending(): void {
		if (!this.#sending) return;
		this.#flush();
		this.#sending = false;
	}

	/** Stops hearing anything until `resume`, and forgets speech heard so far. */
	pause(): void {
		this.#frames = [];
		void this.#vad.pause();
	}

	resume(): void {
		void this.#vad.start();
	}

	/** Releases the microphone for good. */
	close(): void {
		this.#sending = false;
		void this.#vad.destroy();
		this.#stopTracks();
	}

	#stopTracks(): void {
		for (const track of this.#stream.getTracks()) track.stop();
	}
}
