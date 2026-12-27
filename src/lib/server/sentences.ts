/** Shorter pieces wait for the next sentence, so that "Dr." is not spoken on its own. */
const MIN_LENGTH = 20;

/**
 * Cuts text that is still being written into pieces of one or more whole sentences, each as soon as
 * the next sentence begins. Joined together, the pieces are the text again.
 */
export async function* sentences(
	text: AsyncIterable<string>,
	language: string
): AsyncGenerator<string> {
	const segmenter = new Intl.Segmenter(language, { granularity: 'sentence' });
	let rest = '';
	for await (const part of text) {
		rest += part;
		let piece = '';
		// The last segment can still grow.
		for (const { segment } of [...segmenter.segment(rest)].slice(0, -1)) {
			piece += segment;
			if (piece.trim().length < MIN_LENGTH) continue;
			yield piece;
			rest = rest.slice(piece.length);
			piece = '';
		}
	}
	if (rest) yield rest;
}
