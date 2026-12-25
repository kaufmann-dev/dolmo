import { command } from '$app/server';
import { LiveTokenRequest } from '#lib/live.ts';
import { createLiveToken } from '#lib/server/gemini.ts';
import { requireUser } from '#lib/server/session.ts';

/** Single-use token for one browser connection to Gemini. */
export const liveToken = command(LiveTokenRequest, async (request) => {
	requireUser();
	return createLiveToken(request);
});
