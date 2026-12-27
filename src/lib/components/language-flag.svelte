<script lang="ts">
	import { languageFlag } from '#lib/flags.ts';
	import { cn } from '#lib/utils.js';

	let { code, class: className }: { code: string; class?: string } = $props();

	const src = $derived(languageFlag(code));
</script>

{#if src}
	<img
		{src}
		alt=""
		loading="lazy"
		class={cn(
			// The outline keeps the white parts of a flag apart from the surface below it.
			'aspect-[4/3] w-6 rounded-xs object-cover outline-1 -outline-offset-1 outline-foreground/15',
			className
		)}
	/>
{/if}
