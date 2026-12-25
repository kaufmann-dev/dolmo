import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from '#lib/languages.ts';

export const LIVE_MODEL = 'gemini-4-live-translate';
/** Live translation accepts ephemeral tokens on this API version only. */
export const LIVE_API_VERSION = 'v1beta';

/** `speaker` copies the voice of whoever is speaking; `fixed` uses one preset voice. */
export const VOICES = ['speaker', 'fixed'] as const;

export type Voice = (typeof VOICES)[number];

export const LiveTokenRequest = z.object({
	language: z.enum(SUPPORTED_LANGUAGES),
	voice: z.enum(VOICES)
});

export type LiveTokenRequest = z.infer<typeof LiveTokenRequest>;
