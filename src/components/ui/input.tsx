import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        className={cn(
          'flex h-9 w-full rounded-lg border border-border-strong bg-input px-3 py-1.5 text-sm text-foreground shadow-2xs transition-[border-color,background-color] duration-150 placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-55',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
