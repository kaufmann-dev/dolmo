import { error } from '@sveltejs/kit';
import { interpret } from '#lib/server/interpret.ts';
import { requireUser } from '#lib/server/session.ts';
import { TranslationRequest } from '#lib/translation.ts';
import type { RequestHandler } from './$types';

/** Translates one turn into one language. Answers with one `TranslationMessage` per line. */
export const POST: RequestHandler = async ({ request }) => {
	requireUser();
	const parsed = TranslationRequest.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, 'This cannot be translated.');

	const cancelled = new AbortController();
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			await interpret(
				parsed.data,
				(message) => {
					if (cancelled.signal.aborted) return;
					controller.enqueue(encoder.encode(`${JSON.stringify(message)}\n`));
				},
				cancelled.signal
			);
			if (!cancelled.signal.aborted) controller.close();
		},
		cancel: () => cancelled.abort()
	});
	return new Response(body, {
		headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' }
	});
};
