import { describe, expect, it } from 'vitest';
import { decodePcm, encodePcm } from './pcm.ts';

describe('PCM encoding', () => {
	it('writes 16-bit little-endian samples and clips what is too loud', () => {
		const bytes = [...atob(encodePcm(new Float32Array([0, 1, -1, 2])))].map((char) =>
			char.charCodeAt(0)
		);

		expect(bytes).toEqual([0x00, 0x00, 0xff, 0x7f, 0x01, 0x80, 0xff, 0x7f]);
	});

	it('reads back what it wrote', () => {
		const samples = decodePcm(encodePcm(new Float32Array([0, 0.5, -0.25])));

		expect(samples[0]).toBe(0);
		expect(samples[1]).toBeCloseTo(0.5, 3);
		expect(samples[2]).toBeCloseTo(-0.25, 3);
	});
});
