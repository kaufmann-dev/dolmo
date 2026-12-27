/** Sample rate Gemini expects for speech it hears. */
export const INPUT_SAMPLE_RATE = 16_000;
/** Sample rate of the speech Gemini returns. */
export const OUTPUT_SAMPLE_RATE = 24_000;

/** Gemini's silence is not always exactly zero, but stays well below this; speech is far above it. */
const SILENCE_PEAK = 128 / 0x8000;

/** Whether nothing can be heard in these samples. */
export function isSilent(samples: Float32Array): boolean {
	return samples.every((sample) => Math.abs(sample) <= SILENCE_PEAK);
}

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
