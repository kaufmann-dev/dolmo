<script lang="ts">
	import Logo from '#lib/components/logo.svelte';
	import ModeToggle from '#lib/components/mode-toggle.svelte';
	import SignOutButton from '#lib/components/sign-out-button.svelte';
</script>

<header class="shrink-0 bg-background pt-[env(safe-area-inset-top)]">
	<div class="mx-auto flex h-14 w-full max-w-2xl items-center gap-2 px-4">
		<Logo class="size-6" />
		<span class="text-base font-semibold">Dolmo</span>
		<div class="-mr-2.5 ml-auto flex items-center">
			<ModeToggle />
			<SignOutButton />
		</div>
	</div>
</header>
