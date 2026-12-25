/** One language of a turn, as far as playback is concerned. */
export type Track = {
	/** Some of its audio has arrived. */
	audible: boolean;
	/** Nothing more will arrive: the translation is complete, or the language stayed silent. */
	settled: boolean;
	/** It was played, or is not to be played anymore. */
	played: boolean;
};

/**
 * What to play next once the speaker has finished. Tracks are in the order the languages were
 * selected. A language without audio never holds up one that is ready, because the spoken language
 * itself stays silent.
 */
export function nextTrack<T extends Track>(tracks: readonly T[]): T | 'wait' | 'done' {
	const open = tracks.filter((track) => !track.played);
	const ready = open.find((track) => track.audible);
	if (ready) return ready;
	return open.every((track) => track.settled) ? 'done' : 'wait';
}
