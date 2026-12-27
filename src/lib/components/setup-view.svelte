<script lang="ts">
	import AudioLinesIcon from '@lucide/svelte/icons/audio-lines';
	import CheckIcon from '@lucide/svelte/icons/check';
	import HandIcon from '@lucide/svelte/icons/hand';
	import MicIcon from '@lucide/svelte/icons/mic';
	import PinIcon from '@lucide/svelte/icons/pin';
	import UsersIcon from '@lucide/svelte/icons/users';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Toggle } from '#lib/components/ui/toggle/index.js';
	import LanguageGrid from '#lib/components/language-grid.svelte';
	import { scrollEdges } from '#lib/scroll-edges.ts';
	import type { Interpreter } from '#lib/interpreter.svelte.ts';
	import type { LanguagePins } from '#lib/language-pins.svelte.ts';
	import { languageName, MAX_PINNED_LANGUAGES } from '#lib/languages.ts';

	let { interpreter, pins }: { interpreter: Interpreter; pins: LanguagePins } = $props();

	const modes = [
		{
			value: 'hold',
			label: 'Hold to talk',
			icon: HandIcon,
			hint: 'Hold the button while you speak. Dolmo translates when you let go.'
		},
		{
			value: 'hands-free',
			label: 'Hands-free',
			icon: MicIcon,
			hint: 'Dolmo listens all the time and translates when the speaker pauses.'
		}
	] as const;

	const voices = [
		{
			value: 'speaker',
			label: 'Speaker’s own',
			icon: UsersIcon,
			hint: 'Translations copy the voice of whoever is speaking. Make sure everyone agrees.'
		},
		{
			value: 'fixed',
			label: 'One voice',
			icon: AudioLinesIcon,
			hint: 'Every translation is spoken in the same voice.'
		}
	] as const;

	const ready = $derived(interpreter.languages.length >= 2);
	const summary = $derived(interpreter.languages.map((code) => languageName(code)).join(', '));
</script>

{#snippet choice<T extends string>(
	title: string,
	options: readonly { value: T; label: string; icon: typeof MicIcon; hint: string }[],
	selected: T,
	select: (value: T) => void
)}
	<div class="flex flex-col gap-3">
		<h2 class="text-base font-semibold">{title}</h2>
		<div class="grid grid-cols-2 gap-3" role="group" aria-label={title}>
			{#each options as option (option.value)}
				<Toggle
					class="gap-2 rounded-lg bg-card px-2 text-foreground hover:bg-card hover:tint-muted aria-pressed:bg-card aria-pressed:tint-selected aria-pressed:hover:tint-primary-soft-strong"
					bind:pressed={() => selected === option.value, () => select(option.value)}
				>
					<option.icon />
					{option.label}
				</Toggle>
			{/each}
		</div>
		<p class="text-xs text-muted-foreground">
			{options.find((option) => option.value === selected)?.hint}
		</p>
	</div>
{/snippet}

<section class="flex min-h-0 flex-1 flex-col" aria-label="Set up the conversation">
	<div class="scroll-edges min-h-0 flex-1 overflow-y-auto" {@attach scrollEdges}>
		<div class="mx-auto flex w-full max-w-2xl flex-col gap-10 px-4 pt-6 pb-10">
			<div class="flex flex-col gap-2">
				<h1 class="text-xl font-semibold text-balance">Who is at the table?</h1>
				<p class="text-sm text-pretty text-muted-foreground">
					Add every language spoken here. Dolmo says each translation out loud in all the others.
				</p>
			</div>

			<div class="grid gap-x-3 gap-y-10 sm:grid-cols-2">
				{@render choice(
					'How people talk',
					modes,
					interpreter.mode,
					(mode) => (interpreter.mode = mode)
				)}
				{@render choice('Voice', voices, interpreter.voice, (voice) => (interpreter.voice = voice))}
			</div>

			<div class="flex flex-col gap-3">
				<div class="flex min-h-8 items-center justify-between gap-3 pointer-coarse:min-h-11">
					<h2 class="text-base font-semibold">Languages</h2>
					{#if !pins.editing}
						<div class="flex items-center gap-3">
							<p class="text-xs text-muted-foreground tabular-nums">
								{interpreter.languages.length} selected
							</p>
							<Button variant="secondary" size="sm" onclick={() => (pins.editing = true)}>
								<PinIcon />
								Pin
							</Button>
						</div>
					{/if}
				</div>
				<LanguageGrid
					bind:selected={
						() => interpreter.languages, (languages) => (interpreter.languages = languages)
					}
					{pins}
				/>
				<p class="text-xs text-muted-foreground">
					{pins.editing
						? 'Pinned languages come first. Tap a pinned language to unpin it.'
						: 'Numbers show the order translations are spoken in. Tap a selected language to remove it.'}
				</p>
			</div>
		</div>
	</div>

	<div class="shrink-0 bg-background pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
		<div class="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4">
			{#if !pins.editing && interpreter.startError}
				<Alert.Root variant="destructive">
					<Alert.Title>Dolmo could not start</Alert.Title>
					<Alert.Description>{interpreter.startError}</Alert.Description>
				</Alert.Root>
			{/if}
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				{#if pins.editing}
					<p class="min-w-0 truncate text-sm text-muted-foreground tabular-nums">
						Tap languages to pin them · {pins.codes.length} of {MAX_PINNED_LANGUAGES} pinned
					</p>
					<Button size="lg" onclick={() => (pins.editing = false)}>
						<CheckIcon />
						Done
					</Button>
				{:else}
					<p class="min-w-0 truncate text-sm text-muted-foreground">
						{ready ? summary : 'Pick at least two languages to start.'}
					</p>
					<Button size="lg" disabled={!ready} onclick={() => interpreter.start()}>
						<MicIcon />
						Start conversation
					</Button>
				{/if}
			</div>
		</div>
	</div>
</section>
