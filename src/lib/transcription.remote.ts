import { error } from '@sveltejs/kit';
import { command } from '$app/server';
import { createTranscriptionToken } from '#lib/server/elevenlabs.ts';
import { ServiceError } from '#lib/server/service-error.ts';
import { requireUser } from '#lib/server/session.ts';

/** Single-use token for one browser connection to ElevenLabs speech recognition. */
export const transcriptionToken = command(async () => {
	requireUser();
	try {
		return await createTranscriptionToken();
	} catch (cause) {
		if (cause instanceof ServiceError) error(502, cause.message);
		throw cause;
	}
});
