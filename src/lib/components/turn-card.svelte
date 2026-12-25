<script lang="ts">
	import PlayIcon from '@lucide/svelte/icons/play';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import LanguageFlag from '#lib/components/language-flag.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Interpreter, Turn } from '#lib/interpreter.svelte.ts';
	import { languageName } from '#lib/languages.ts';

	let { turn, interpreter }: { turn: Turn; interpreter: Interpreter } = $props();

	/** The spoken language has no translation, so it is not listed. */
	const translations = $derived(turn.translations.filter(({ text, failed }) => text || failed));
</script>

<article
	class="flex flex-col gap-3 rounded-3xl bg-card p-4 shadow-sm ring-1 ring-foreground/5 sm:p-5"
>
	{#if turn.originalLanguage}
		<header class="flex items-center gap-1.5 text-xs font-semibold">
			<LanguageFlag code={turn.originalLanguage} class="w-4" />
			{languageName(turn.originalLanguage)}
		</header>
	{/if}

	{#if turn.original}
		<p class="text-sm text-pretty text-muted-foreground">“{turn.original.trim()}”</p>
	{/if}

	{#if translations.length > 0}
		<ul class="flex flex-col gap-2">
			{#each translations as { language, text, failed } (language)}
				{@const speaking =
					interpreter.speaking?.turnId === turn.id && interpreter.speaking.language === language}
				<li
					class={[
						'flex items-start gap-3 rounded-2xl p-3 transition-colors motion-reduce:transition-none',
						speaking ? 'bg-primary/20 ring-1 ring-primary-ink/50' : 'bg-muted/60'
					]}
				>
					<div class="min-w-0 flex-1">
						<p
							class="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase"
						>
							<LanguageFlag code={language} class="w-4" />
							{#if speaking}
								<Volume2Icon class="size-3.5 text-foreground" aria-hidden="true" />
							{/if}
							{languageName(language)}
						</p>
						{#if text}
							<p class="mt-1 text-lg/snug text-pretty" lang={language}>{text.trim()}</p>
						{/if}
						{#if failed}
							<p class="mt-1 text-sm text-destructive">
								{text ? 'The rest of this translation is missing.' : 'This translation is missing.'}
							</p>
						{/if}
					</div>
					<Button
						variant="ghost"
						size="icon-lg"
						class="shrink-0 rounded-full"
						aria-label={`Replay ${languageName(language)}`}
						disabled={!interpreter.canReplay(turn.id, language)}
						onclick={() => interpreter.replay(turn.id, language)}
					>
						<PlayIcon />
					</Button>
				</li>
			{/each}
		</ul>
	{/if}
</article>
