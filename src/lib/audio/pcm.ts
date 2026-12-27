/** Sample rate of the speech sent to speech recognition. */
export const INPUT_SAMPLE_RATE = 16_000;
/** Sample rate of spoken translations, set as the output format in `#lib/server/elevenlabs.ts`. */
export const OUTPUT_SAMPLE_RATE = 24_000;

/** Encodes samples between -1 and 1 as base64 16-bit little-endian PCM. */
export function encodePcm(samples: Float32Array): string {
	const view = new DataView(new ArrayBuffer(samples.length * 2));
	for (const [index, sample] of samples.entries()) {
		const clamped = Math.max(-1, Math.min(1, sample));
		view.setInt16(index * 2, Math.round(clamped * 0x7fff), true);
	}
	let binary = '';
	for (const byte of new Uint8Array(view.buffer)) binary += String.fromCharCode(byte);
	return btoa(binary);
}

/** Decodes base64 16-bit little-endian PCM to samples between -1 and 1. */
export function decodePcm(base64: string): Float32Array<ArrayBuffer> {
	const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
	const view = new DataView(bytes.buffer);
	const samples = new Float32Array(Math.floor(bytes.length / 2));
	for (let index = 0; index < samples.length; index++) {
		samples[index] = view.getInt16(index * 2, true) / 0x8000;
	}
	return samples;
}
