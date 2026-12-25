import { describe, expect, it } from 'vitest';
import { nextTrack } from './playback-order.ts';

const silent = { audible: false, settled: true, played: false };
const pending = { audible: false, settled: false, played: false };
const arriving = { audible: true, settled: false, played: false };
const complete = { audible: true, settled: true, played: false };
const played = { audible: true, settled: true, played: true };

describe('nextTrack', () => {
	it('plays a translation that is still arriving', () => {
		expect(nextTrack([arriving, pending])).toBe(arriving);
	});

	it('does not wait for an earlier language without audio', () => {
		expect(nextTrack([pending, complete])).toBe(complete);
	});

	it('plays languages that are ready in the order they were selected', () => {
		const second = { ...complete };
		expect(nextTrack([played, complete, second])).toBe(complete);
	});

	it('waits for a late language after the others were played', () => {
		expect(nextTrack([played, pending])).toBe('wait');
	});

	it('is done when every language was played or stayed silent', () => {
		expect(nextTrack([silent, played])).toBe('done');
		expect(nextTrack([silent, silent])).toBe('done');
	});
});
