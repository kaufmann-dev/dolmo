import type { LiveServerMessage } from '@google/genai';
import { encodePcm, INPUT_SAMPLE_RATE } from '#lib/audio/pcm.ts';
import { LIVE_API_VERSION, LIVE_MODEL, type LiveTokenRequest } from '#lib/live.ts';
import { liveToken } from '#lib/live.remote.ts';

export type LiveConnection = {
	sendAudio: (samples: Float32Array) => void;
	/** Tells Gemini that the speaker has stopped, so it translates what is still pending. */
	endAudio: () => void;
	close: () => void;
};

export type LiveConnectionEvents = {
	message: (message: LiveServerMessage) => void;
	closed: () => void;
};

export type OpenConnection = (
	request: LiveTokenRequest,
	events: LiveConnectionEvents
) => Promise<LiveConnection>;

/** Opens a connection from the browser straight to Gemini. Resolves when it is ready for audio. */
export const openLiveConnection: OpenConnection = async (request, events) => {
	// Loaded on demand, because only a running conversation needs the SDK.
	const [{ GoogleGenAI }, token] = await Promise.all([import('@google/genai'), liveToken(request)]);
	const client = new GoogleGenAI({
		apiKey: token,
		httpOptions: { apiVersion: LIVE_API_VERSION }
	});
	// The token carries the whole setup, so only the model is named here.
	const session = await client.live.connect({
		model: LIVE_MODEL,
		callbacks: {
			onmessage: events.message,
			onclose: ({ code, reason }) => {
				if (code !== 1000) console.warn(`Gemini closed the connection (${code}): ${reason}`);
				events.closed();
			}
		}
	});
	return {
		sendAudio: (samples) =>
			session.sendRealtimeInput({
				audio: { data: encodePcm(samples), mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}` }
			}),
		endAudio: () => session.sendRealtimeInput({ audioStreamEnd: true }),
		close: () => session.close()
	};
};
