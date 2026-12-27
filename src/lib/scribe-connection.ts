import { encodePcm, INPUT_SAMPLE_RATE } from '#lib/audio/pcm.ts';
import { transcriptionToken } from '#lib/transcription.remote.ts';

const ENDPOINT = 'wss://api.elevenlabs.io/v1/speech-to-text/realtime';
const OPEN_TIMEOUT_MS = 10_000;

/**
 * `manual`: a segment ends when `commit` is called. `automatic`: Scribe decides itself when the
 * speaker has finished, and says early when this is likely.
 */
export type SegmentEnd = 'manual' | 'automatic';

export type ScribeMessage = {
	message_type: string;
	text?: string;
	/** Missing or null as long as Scribe is not sure. */
	language_code?: string | null;
	/** Only in error messages, after which Scribe closes the connection. */
	error?: string;
};

export type ScribeConnection = {
	sendAudio: (samples: Float32Array) => void;
	commit: () => void;
	close: () => void;
};

export type OpenScribeConnection = (
	segmentEnd: SegmentEnd,
	events: { message: (message: ScribeMessage) => void; closed: () => void }
) => Promise<ScribeConnection>;

function connectionUrl(segmentEnd: SegmentEnd, token: string): string {
	const parameters = new URLSearchParams({
		model_id: 'scribe_v3_live',
		audio_format: `pcm_${INPUT_SAMPLE_RATE}`,
		// People take turns in different languages, and mix them within a sentence.
		multilang_mode: 'true',
		include_language_detection: 'true',
		commit_strategy: 'manual',
		token
	});
	if (segmentEnd === 'automatic') {
		parameters.set('commit_strategy', 'turn_prediction');
		parameters.set('eager_end_of_turn_threshold', '0.5');
		// Short answers such as "Yes." rarely look finished, so a short silence ends them.
		parameters.set('end_of_turn_silence_ms', '400');
		parameters.set('vad_silence_threshold_secs', '1.5');
	}
	return `${ENDPOINT}?${parameters}`;
}

/**
 * Opens a connection from the browser straight to ElevenLabs Scribe. Resolves when it is ready for
 * audio. The ElevenLabs SDK does not support turn prediction and multilingual mode.
 */
export const openScribeConnection: OpenScribeConnection = async (segmentEnd, events) => {
	const token = await transcriptionToken();
	const socket = new WebSocket(connectionUrl(segmentEnd, token));

	const send = (audio: string, commit: boolean) =>
		socket.send(
			JSON.stringify({
				message_type: 'input_audio_chunk',
				audio_base_64: audio,
				commit,
				sample_rate: INPUT_SAMPLE_RATE
			})
		);

	return new Promise((opened, failed) => {
		const timeout = setTimeout(() => {
			socket.close();
			failed(new Error('Scribe did not answer in time.'));
		}, OPEN_TIMEOUT_MS);

		socket.onmessage = ({ data }) => {
			const message = JSON.parse(data) as ScribeMessage;
			if (message.error) console.warn(`Scribe: ${message.message_type}: ${message.error}`);
			if (message.message_type === 'session_started') {
				clearTimeout(timeout);
				opened({
					sendAudio: (samples) => send(encodePcm(samples), false),
					commit: () => send('', true),
					close: () => socket.close()
				});
			} else {
				events.message(message);
			}
		};
		socket.onclose = ({ code, reason }) => {
			clearTimeout(timeout);
			// Has no effect if the connection was open.
			failed(new Error(`Scribe closed the connection (${code}): ${reason}`));
			events.closed();
		};
	});
};
