<script lang="ts">
	import AudioLinesIcon from '@lucide/svelte/icons/audio-lines';
	import CheckIcon from '@lucide/svelte/icons/check';
	import HandIcon from '@lucide/svelte/icons/hand';
	import MicIcon from '@lucide/svelte/icons/mic';
	import PinIcon from '@lucide/svelte/icons/pin';
	import UsersIcon from '@lucide/svelte/icons/users';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import LanguageGrid from '#lib/components/language-grid.svelte';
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
		<h2 class="text-sm font-medium text-muted-foreground">{title}</h2>
		<div class="grid grid-cols-2 gap-2" role="group" aria-label={title}>
			{#each options as option (option.value)}
				<Button
					variant={selected === option.value ? 'default' : 'outline'}
					class="h-11 gap-2 rounded-2xl"
					aria-pressed={selected === option.value}
					onclick={() => select(option.value)}
				>
					<option.icon class="size-4" />
					{option.label}
				</Button>
			{/each}
		</div>
		<p class="text-sm text-muted-foreground">
			{options.find((option) => option.value === selected)?.hint}
		</p>
	</div>
{/snippet}

<section class="flex min-h-0 flex-1 flex-col" aria-label="Set up the conversation">
	<div class="min-h-0 flex-1 overflow-y-auto">
		<div class="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 pt-8 pb-6">
			<div class="flex flex-col gap-2">
				<h1 class="text-2xl font-semibold tracking-tight text-balance">Who is at the table?</h1>
				<p class="text-pretty text-muted-foreground">
					Add every language spoken here. Dolmo says each translation out loud in all the others.
				</p>
			</div>

			{@render choice(
				'How people talk',
				modes,
				interpreter.mode,
				(mode) => (interpreter.mode = mode)
			)}
			{@render choice('Voice', voices, interpreter.voice, (voice) => (interpreter.voice = voice))}

			<div class="flex flex-col gap-3">
				<div class="flex min-h-7 items-center justify-between gap-3">
					<h2 class="text-sm font-medium text-muted-foreground">Languages</h2>
					{#if !pins.editing}
						<div class="flex items-center gap-3">
							<p class="text-sm text-muted-foreground tabular-nums">
								{interpreter.languages.length} selected
							</p>
							<Button
								variant="ghost"
								size="sm"
								class="-mr-3 gap-1.5 rounded-full text-muted-foreground"
								onclick={() => (pins.editing = true)}
							>
								<PinIcon class="size-3.5" />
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

	<div
		class="shrink-0 border-t bg-background/90 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur"
	>
		<div class="mx-auto flex w-full max-w-2xl flex-col gap-3">
			{#if pins.editing}
				<p class="truncate text-center text-sm text-muted-foreground tabular-nums">
					Tap languages to pin them · {pins.codes.length} of {MAX_PINNED_LANGUAGES} pinned
				</p>
				<Button
					size="lg"
					class="h-14 w-full rounded-2xl text-base"
					onclick={() => (pins.editing = false)}
				>
					<CheckIcon class="size-5" />
					Done
				</Button>
			{:else}
				<p class="truncate text-center text-sm text-muted-foreground">
					{ready ? summary : 'Pick at least two languages to start.'}
				</p>
				{#if interpreter.startError}
					<Alert.Root variant="destructive">
						<Alert.Title>Dolmo could not start</Alert.Title>
						<Alert.Description>{interpreter.startError}</Alert.Description>
					</Alert.Root>
				{/if}
				<Button
					size="lg"
					class="h-14 w-full rounded-2xl text-base"
					disabled={!ready}
					onclick={() => interpreter.start()}
				>
					<MicIcon class="size-5" />
					Start conversation
				</Button>
			{/if}
		</div>
	</div>
</section>
