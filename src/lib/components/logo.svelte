<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	let { class: className, ...restProps }: SVGAttributes<SVGSVGElement> = $props();
</script>

<!-- Dolmo mark from the logo family; in the app's accent, which follows its light/dark mode. -->
<svg
	xmlns="http://www.w3.org/2000/svg"
	viewBox="0 0 32 32"
	class={className}
	aria-hidden="true"
	{...restProps}
>
	<path
		fill-rule="evenodd"
		d="M4.5 3H16.5A11 11 0 0 1 16.5 25H10L4.5 30.5ZM9.5 11h3v6h-3ZM15 7h3v14h-3ZM20.5 11h3v6h-3Z"
		class="fill-primary"
	/>
</svg>
