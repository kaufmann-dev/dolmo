<script lang="ts" module>
	import { tv, type VariantProps } from 'tailwind-variants';

	export const bubbleVariants = tv({
		base: 'gap-1 data-[align=end]:self-end max-w-[80%] data-[variant=ghost]:max-w-full group-data-[align=end]/message:self-end group/bubble relative flex w-fit min-w-0 flex-col',
		variants: {
			variant: {
				default:
					'*:data-[slot=bubble-content]:bg-primary *:data-[slot=bubble-content]:text-primary-foreground [&>[data-slot=bubble-content]:is(button,a):hover]:bg-primary-strong',
				secondary:
					'*:data-[slot=bubble-content]:bg-secondary *:data-[slot=bubble-content]:text-secondary-foreground [&>[data-slot=bubble-content]:is(button,a):hover]:bg-accent',
				muted:
					'*:data-[slot=bubble-content]:bg-muted [&>[data-slot=bubble-content]:is(button,a):hover]:bg-accent',
				tinted:
					'*:data-[slot=bubble-content]:bg-primary-soft *:data-[slot=bubble-content]:text-primary-soft-foreground [&>[data-slot=bubble-content]:is(button,a):hover]:bg-primary-soft-strong',
				outline:
					'*:data-[slot=bubble-content]:bg-background *:data-[slot=bubble-content]:border [&>[data-slot=bubble-content]:is(button,a):hover]:bg-muted [&>[data-slot=bubble-content]:is(button,a):hover]:text-foreground',
				ghost:
					'*:data-[slot=bubble-content]:rounded-none *:data-[slot=bubble-content]:bg-transparent *:data-[slot=bubble-content]:p-0 [&>[data-slot=bubble-content]:is(button,a):hover]:bg-muted [&>[data-slot=bubble-content]:is(button,a):hover]:text-foreground border-none',
				destructive:
					'*:data-[slot=bubble-content]:bg-destructive-tag *:data-[slot=bubble-content]:text-destructive-tag-foreground'
			}
		},
		defaultVariants: {
			variant: 'default'
		}
	});

	export type BubbleVariant = VariantProps<typeof bubbleVariants>['variant'];
</script>

<script lang="ts">
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		variant = 'default',
		align = 'start',
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
		variant?: BubbleVariant;
		align?: 'start' | 'end';
	} = $props();
</script>

<div
	bind:this={ref}
	data-slot="bubble"
	data-variant={variant}
	data-align={align}
	class={cn(bubbleVariants({ variant }), className)}
	{...restProps}
>
	{@render children?.()}
</div>
