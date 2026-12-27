<script lang="ts">
	import { PinInput as InputOTPPrimitive } from 'bits-ui';
	import { cn } from '#lib/utils.js';

	let {
		ref = $bindable(null),
		cell,
		class: className,
		...restProps
	}: InputOTPPrimitive.CellProps = $props();
</script>

<InputOTPPrimitive.Cell
	{cell}
	bind:ref
	data-slot="input-otp-slot"
	class={cn(
		'relative flex size-10 items-center justify-center border-y border-r border-background bg-input text-sm outline-none first:rounded-l-md first:border-l last:rounded-r-md aria-invalid:border-destructive data-[active=true]:z-10 data-[active=true]:border-ring pointer-coarse:size-11',
		className
	)}
	{...restProps}
>
	{#snippet child({ props })}
		<div {...props} data-active={cell.isActive}>
			{cell.char}
			{#if cell.hasFakeCaret}
				<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
					<div class="h-4 w-px bg-foreground"></div>
				</div>
			{/if}
		</div>
	{/snippet}
</InputOTPPrimitive.Cell>
