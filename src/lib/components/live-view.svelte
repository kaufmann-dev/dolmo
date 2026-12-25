<script lang="ts">
	import MicIcon from '@lucide/svelte/icons/mic';
	import SkipForwardIcon from '@lucide/svelte/icons/skip-forward';
	import SquareIcon from '@lucide/svelte/icons/square';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import ListenButton from '#lib/components/listen-button.svelte';
	import ListeningOrb from '#lib/components/listening-orb.svelte';
	import TurnCard from '#lib/components/turn-card.svelte';
	import type { Interpreter, Status, Turn } from '#lib/interpreter.svelte.ts';

	let { interpreter }: { interpreter: Interpreter } = $props();

	const statusLabels: Record<Status, string> = {
		idle: 'Stopped',
		starting: 'Starting',
		ready: 'Listening',
		hearing: 'Hearing you',
		translating: 'Translating',
		speaking: 'Speaking'
	};

	const hold = $derived(interpreter.mode === 'hold');
	/** A turn shows as soon as it has any text. */
	const turns = $derived(
		interpreter.turns.filter(
			(turn) => turn.original || turn.translations.some(({ text, failed }) => text || failed)
		)
	);

	/** Keeps a turn in view while its text grows. */
	function followText(turn: Turn) {
		return (node: HTMLElement) => {
			void turn.original;
			for (const translation of turn.translations) void translation.text;
			node.scrollIntoView({ block: 'nearest' });
		};
	}

	// Without this the screen would lock during a conversation, and the microphone with it. The
	// browser drops the lock whenever the page is hidden.
	let wakeLock: WakeLockSentinel | undefined;

	async function keepScreenOn() {
		if (document.visibilityState !== 'visible') return;
		try {
			wakeLock = await navigator.wakeLock?.request('screen');
		} catch {
			// Refused, for example in battery saver mode. The conversation works without it.
		}
	}
</script>

<svelte:document onvisibilitychange={keepScreenOn} />

<section
	class="flex min-h-0 flex-1 flex-col"
	aria-label="Conversation"
	{@attach () => {
		void keepScreenOn();
		return () => void wakeLock?.release();
	}}
>
	<div class="min-h-0 flex-1 overflow-y-auto">
		<div class="mx-auto w-full max-w-2xl px-4 pt-4 pb-6">
			{#if turns.length === 0}
				<Empty.Root class="mt-10 border-0">
					<Empty.Header>
						<Empty.Media variant="icon"><MicIcon /></Empty.Media>
						<Empty.Title>Start talking</Empty.Title>
						<Empty.Description class="text-pretty">
							{#if hold}
								Hold the button, say something, and let go. Dolmo says it in the other languages.
							{:else}
								Say something. When you pause, Dolmo says it in the other languages.
							{/if}
						</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{:else}
				<ol class="flex flex-col gap-3" aria-label="Translations">
					{#each turns as turn (turn.id)}
						<li {@attach followText(turn)}>
							<TurnCard {turn} {interpreter} />
						</li>
					{/each}
				</ol>
			{/if}
		</div>
	</div>

	<div
		class="shrink-0 border-t bg-background/90 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur"
	>
		<div class="mx-auto grid w-full max-w-2xl grid-cols-[1fr_auto_1fr] items-center gap-2 px-4">
			<div class="justify-self-start">
				{#if interpreter.status === 'speaking'}
					<Button
						variant="outline"
						class="h-11 rounded-full px-4"
						onclick={() => interpreter.skip()}
					>
						<SkipForwardIcon />
						Skip
					</Button>
				{/if}
			</div>
			{#if hold}
				<ListenButton {interpreter} />
			{:else}
				<div class="flex flex-col items-center gap-1.5">
					<ListeningOrb status={interpreter.status} />
					<p class="text-sm font-medium" aria-live="polite">{statusLabels[interpreter.status]}</p>
				</div>
			{/if}
			<div class="justify-self-end">
				<Button
					variant="secondary"
					class="h-11 rounded-full px-4"
					onclick={() => interpreter.stop()}
				>
					<SquareIcon />
					Stop
				</Button>
			</div>
		</div>
	</div>
</section>
