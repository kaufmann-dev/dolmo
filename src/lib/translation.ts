import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from '#lib/languages.ts';

/** Earlier turns sent along, so that words such as "it" or "she" are translated correctly. */
export const MAX_CONTEXT_TURNS = 6;

const MAX_TEXT_LENGTH = 20_000;
const spokenText = z.string().trim().min(1).max(MAX_TEXT_LENGTH);

/** Asks for one turn in one language. */
export const TranslationRequest = z.object({
	text: spokenText,
	language: z.enum(SUPPORTED_LANGUAGES),
	context: z
		.array(
			z.object({
				original: spokenText,
				/** Missing if the turn was in this language already, or its translation failed. */
				translation: spokenText.optional()
			})
		)
		.max(MAX_CONTEXT_TURNS)
});

export type TranslationRequest = z.infer<typeof TranslationRequest>;

/**
 * One line of the response of `/api/translate`. A response with `done` but without text means that
 * the turn is in this language already. One that ends without `done` or `error` was cut off.
 */
export type TranslationMessage =
	| { type: 'text'; text: string }
	/** Base64 16-bit PCM at `OUTPUT_SAMPLE_RATE`. */
	| { type: 'audio'; audio: string }
	| { type: 'done' }
	| { type: 'error'; message: string };
