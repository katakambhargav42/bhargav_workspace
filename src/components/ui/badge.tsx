import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-colors duration-150',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-accent-soft text-accent-soft-foreground',
        secondary: 'border-border bg-surface-subtle text-foreground',
        success: 'border-transparent bg-success-soft text-success-foreground',
        warning: 'border-transparent bg-warning-soft text-warning-foreground',
        destructive: 'border-transparent bg-destructive-soft text-destructive-foreground',
        outline: 'border-border-strong bg-transparent text-muted-foreground',
        teal: 'border-transparent bg-secondary/15 text-secondary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
