import * as React from 'react';
import { cn } from '@/lib/utils';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          'flex min-h-24 w-full rounded-lg border border-border-strong bg-input px-3 py-2 text-sm text-foreground shadow-2xs transition-[border-color,background-color] duration-150 placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-55',
          className,
        )}
        {...props}
      />
    );
  },
);
Textarea.displayName = 'Textarea';
