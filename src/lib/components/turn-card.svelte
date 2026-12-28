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

<article class="flex flex-col gap-3">
	<div class="flex flex-col gap-1">
		{#if turn.originalLanguage}
			<header class="flex items-center gap-2 text-xs text-muted-foreground">
				<LanguageFlag code={turn.originalLanguage} class="w-4" />
				{languageName(turn.originalLanguage)}
			</header>
		{/if}
		{#if turn.original}
			<p class="text-sm text-pretty">“{turn.original.trim()}”</p>
		{/if}
	</div>

	{#if translations.length > 0}
		<ul class="flex flex-col gap-2">
			{#each translations as { language, text, failed } (language)}
				{const speaking = $derived(
					interpreter.speaking?.turnId === turn.id && interpreter.speaking.language === language
				)}
				<li class={['flex items-start gap-3 rounded-lg bg-card p-4', speaking && 'tint-selected']}>
					<div class="flex min-w-0 flex-1 flex-col gap-1">
						<p
							class={[
								'flex items-center gap-2 text-xs',
								speaking ? 'font-medium' : 'text-muted-foreground'
							]}
						>
							<LanguageFlag code={language} class="w-4" />
							{languageName(language)}
							{#if speaking}
								<Volume2Icon class="size-4" aria-hidden="true" />
							{/if}
						</p>
						{#if text}
							<!-- Large, because people read it across the table. -->
							<p class="text-lg/snug text-pretty" lang={language}>{text.trim()}</p>
						{/if}
						{#if failed}
							<p class="text-sm text-destructive">
								{text ? 'The rest of this translation is missing.' : 'This translation is missing.'}
							</p>
						{/if}
					</div>
					<Button
						variant="ghost"
						size="icon"
						class="-my-1 -mr-2"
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
