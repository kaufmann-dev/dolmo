import { createRequire } from 'node:module';
import path from 'node:path';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// Speech detection loads its audio worklet, model and WebAssembly runtime by URL (`/vad/`).
const vadDist = path.dirname(createRequire(import.meta.url).resolve('@ricky0123/vad-web'));
const onnxDist = path.dirname(
	createRequire(path.join(vadDist, 'index.js')).resolve('onnxruntime-web/wasm')
);

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
				experimental: { async: true }
			},
			adapter: adapter(),
			experimental: { remoteFunctions: true }
		}),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			emitTsDeclarations: true
		}),

		viteStaticCopy({
			targets: [
				`${vadDist}/vad.worklet.bundle.min.js`,
				`${vadDist}/silero_vad_v6.onnx`,
				`${onnxDist}/ort-wasm-simd-threaded.{mjs,wasm}`
			].map((src) => ({ src, dest: 'vad', rename: { stripBase: true } }))
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
