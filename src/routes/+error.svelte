<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import Logo from '#lib/components/logo.svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	const messages: Record<number, { title: string; description: string }> = {
		403: {
			title: 'No access',
			description: 'Your account is not allowed to open this page.'
		},
		404: {
			title: 'Page not found',
			description: 'This page does not exist. Check the address or go back to Dolmo.'
		}
	};

	const content = $derived(
		messages[page.status] ?? {
			title: 'Something went wrong',
			description: 'Dolmo ran into a problem on its side. Try again in a moment.'
		}
	);
</script>

<svelte:head>
	<title>{content.title} · Dolmo</title>
</svelte:head>

<div class="flex min-h-dvh items-center justify-center px-4 py-10">
	<main class="flex w-full max-w-80 flex-col gap-6">
		<Logo class="size-10" />
		<div class="flex flex-col gap-2">
			<p class="text-xs text-muted-foreground tabular-nums">Error {page.status}</p>
			<h1 class="text-2xl font-semibold">{content.title}</h1>
			<p class="text-sm text-muted-foreground">{content.description}</p>
		</div>
		<Button href={resolve('/(app)')} class="w-full">Back to Dolmo</Button>
	</main>
</div>
