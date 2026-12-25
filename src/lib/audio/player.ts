import { OUTPUT_SAMPLE_RATE } from '#lib/audio/pcm.ts';

/** Head start for the first chunk, so scheduling never falls behind the audio clock. */
const LEAD_SECONDS = 0.05;

/** One spoken translation. It can be played while its audio is still arriving, and replayed. */
export class Clip {
	readonly chunks: Float32Array<ArrayBuffer>[] = [];
	/** Called after a chunk is added and when the clip is finished. */
	onChange: (() => void) | null = null;
	#finished = false;

	get finished(): boolean {
		return this.#finished;
	}

	add(samples: Float32Array<ArrayBuffer>): void {
		if (samples.length === 0) return;
		this.chunks.push(samples);
		this.onChange?.();
	}

	finish(): void {
		this.#finished = true;
		this.onChange?.();
	}

	/** More audio follows after all, because the speaker went on. */
	reopen(): void {
		this.#finished = false;
	}
}

/** Plays one clip at a time, without gaps between its chunks. */
export class Player {
	readonly #context: AudioContext;
	#stop: (() => void) | null = null;

	constructor(context: AudioContext) {
		this.#context = context;
	}

	/** Resolves when the clip has finished and was heard to the end, or when playback is stopped. */
	play(clip: Clip): Promise<void> {
		this.stop();
		return new Promise((done) => {
			const sources = new Set<AudioBufferSourceNode>();
			let scheduled = 0;
			let nextStart = 0;

			const end = () => {
				clip.onChange = null;
				this.#stop = null;
				for (const source of sources) {
					source.onended = null;
					source.stop();
				}
				done();
			};

			const schedule = () => {
				for (; scheduled < clip.chunks.length; scheduled++) {
					const samples = clip.chunks[scheduled];
					const buffer = this.#context.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
					buffer.copyToChannel(samples, 0);
					const source = this.#context.createBufferSource();
					source.buffer = buffer;
					source.connect(this.#context.destination);
					source.onended = () => {
						sources.delete(source);
						if (sources.size === 0 && clip.finished) end();
					};
					nextStart = Math.max(nextStart, this.#context.currentTime + LEAD_SECONDS);
					source.start(nextStart);
					nextStart += buffer.duration;
					sources.add(source);
				}
				if (sources.size === 0 && clip.finished) end();
			};

			this.#stop = end;
			clip.onChange = schedule;
			schedule();
		});
	}

	stop(): void {
		this.#stop?.();
	}
}
