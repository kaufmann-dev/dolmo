<script lang="ts">
	import ListeningOrb from '#lib/components/listening-orb.svelte';
	import { Kbd } from '#lib/components/ui/kbd/index.js';
	import type { Interpreter, Status } from '#lib/interpreter.svelte.ts';

	let { interpreter }: { interpreter: Interpreter } = $props();

	const labels: Record<Status, string> = {
		idle: '',
		starting: 'Starting',
		ready: 'Hold to talk',
		hearing: 'Let go to translate',
		translating: 'Translating',
		speaking: 'Hold to interrupt'
	};

	function press() {
		if (interpreter.status === 'starting') return;
		navigator.vibrate?.(15);
		interpreter.press();
	}

	function release() {
		if (interpreter.status !== 'hearing') return;
		navigator.vibrate?.(15);
		interpreter.release();
	}

	// Space works anywhere on the page. Capturing it before any other control sees it keeps a
	// focused Stop or Replay button from firing as well; those still respond to Enter.
	function captureSpaceDown(event: KeyboardEvent) {
		if (event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey) return;
		event.preventDefault();
		event.stopPropagation();
		if (!event.repeat) press();
	}

	function captureSpaceUp(event: KeyboardEvent) {
		if (event.code !== 'Space') return;
		event.preventDefault();
		event.stopPropagation();
		release();
	}
</script>

<!-- Leaving the window while holding Space means its keyup never arrives, so blur releases too. -->
<svelte:window
	onkeydowncapture={captureSpaceDown}
	onkeyupcapture={captureSpaceUp}
	onblur={release}
/>

<div class="flex flex-col items-center gap-2">
	<button
		type="button"
		aria-label="Hold to talk"
		aria-keyshortcuts="Space"
		aria-pressed={interpreter.status === 'hearing'}
		disabled={interpreter.status === 'starting'}
		class="grid size-28 touch-none place-items-center rounded-full outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
		onpointerdown={(event) => {
			event.currentTarget.setPointerCapture(event.pointerId);
			press();
		}}
		onpointerup={release}
		onpointercancel={release}
		onlostpointercapture={release}
		oncontextmenu={(event) => event.preventDefault()}
		onkeydown={(event) => {
			if (event.key !== 'Enter') return;
			event.preventDefault();
			if (!event.repeat) press();
		}}
		onkeyup={(event) => {
			if (event.key === 'Enter') release();
		}}
	>
		<ListeningOrb status={interpreter.status} />
	</button>
	<div class="flex items-center gap-2">
		<p class="text-center text-sm font-medium whitespace-nowrap" aria-live="polite">
			{labels[interpreter.status]}
		</p>
		{#if interpreter.status === 'ready'}
			<Kbd class="hidden pointer-fine:inline-flex" aria-hidden="true">Space</Kbd>
		{/if}
	</div>
</div>
