<script lang="ts">
	import MicIcon from '@lucide/svelte/icons/mic';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import type { Status } from '#lib/interpreter.svelte.ts';

	let { status }: { status: Status } = $props();

	/** The strong fill means that people can talk now. */
	const open = $derived(status === 'ready' || status === 'hearing');
</script>

<!-- The outer circle shows only while Dolmo hears someone. -->
<span
	class={[
		'grid size-28 place-items-center rounded-full',
		status === 'hearing' && 'bg-primary-soft'
	]}
	aria-hidden="true"
>
	<span
		class={[
			'grid size-20 place-items-center rounded-full',
			open
				? 'bg-primary text-primary-foreground group-hover/listen:bg-primary-strong'
				: 'bg-primary-soft text-primary-soft-foreground group-hover/listen:bg-primary-soft-strong'
		]}
	>
		{#if status === 'speaking'}
			<Volume2Icon class="size-8" />
		{:else if status === 'starting' || status === 'translating'}
			<Spinner class="size-8" />
		{:else}
			<MicIcon class="size-8" />
		{/if}
	</span>
</span>
