import { error } from '@sveltejs/kit';
import { ApiError, GoogleGenAI, Modality } from '@google/genai';
import { GEMINI_API_KEY } from '$app/env/private';
import { languageName, type LanguageCode } from '#lib/languages.ts';
import { LIVE_API_VERSION, LIVE_MODEL, type LiveTokenRequest } from '#lib/live.ts';

/** Preset voice used when the speakers' own voices are not copied. */
const FIXED_VOICE = 'Kore';

/**
 * Gemini rejects messages sent after the token expires, even in an open connection. Connections
 * last up to 60 minutes, so the token has to outlive that.
 */
const TOKEN_LIFETIME_MS = 65 * 60 * 1000;

const client = new GoogleGenAI({
	apiKey: GEMINI_API_KEY,
	httpOptions: { apiVersion: LIVE_API_VERSION }
});

/**
 * Without this, Gemini judges a turn as a whole: when someone starts in the target language and goes
 * on in another one, it mostly stays silent instead of translating the rest.
 */
function mixedSpeechInstruction(language: LanguageCode): string {
	const name = languageName(language);
	return (
		'Speakers may switch languages within one turn, even between two sentences. ' +
		`Translate every part that is not in ${name} into ${name}. ` +
		`Leave out the parts that are already in ${name}: never repeat them.`
	);
}

/**
 * Token with which the browser can open one connection that translates into `language`. The token
 * fixes the whole setup, so it is good for nothing else.
 */
export async function createLiveToken({ language, voice }: LiveTokenRequest): Promise<string> {
	let token;
	try {
		token = await client.authTokens.create({
			config: {
				uses: 1,
				expireTime: new Date(Date.now() + TOKEN_LIFETIME_MS).toISOString(),
				liveConnectConstraints: {
					model: LIVE_MODEL,
					config: {
						systemInstruction: mixedSpeechInstruction(language),
						responseModalities: [Modality.AUDIO],
						inputAudioTranscription: {},
						outputAudioTranscription: {},
						translationConfig: { targetLanguageCode: language, echoTargetLanguage: false },
						// Without a speech config Gemini copies the voice of whoever is speaking.
						...(voice === 'fixed' && {
							speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: FIXED_VOICE } } }
						})
					}
				}
			}
		});
	} catch (cause) {
		console.error('Gemini token request failed:', cause);
		if (cause instanceof ApiError && cause.status === 429) {
			error(502, 'Gemini is over its usage limit right now. Wait a moment and try again.');
		}
		if (cause instanceof ApiError && [400, 401, 403].includes(cause.status)) {
			error(502, 'Gemini refused the request. Check the Gemini API key.');
		}
		error(502, 'Gemini could not be reached.');
	}
	if (!token.name) error(502, 'Gemini returned no connection token.');
	return token.name;
}
