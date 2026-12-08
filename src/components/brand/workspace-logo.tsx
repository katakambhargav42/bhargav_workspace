import { cn } from '@/lib/utils';

interface WorkspaceLogoProps {
  className?: string;
  size?: number;
}

/**
 * Original geometric command-prism emblem for Bhargav Workspace.
 * Built strictly from simple geometric polygons/paths with no external assets.
 */
export function WorkspaceLogo({ className, size = 28 }: WorkspaceLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0', className)}
      aria-hidden="true"
    >
      <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--primary)" fillOpacity="0.12" />
      <rect
        x="2.75"
        y="2.75"
        width="26.5"
        height="26.5"
        rx="7.25"
        stroke="var(--primary)"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
      <polygon points="16,6 25,11 16,16 7,11" fill="var(--primary)" />
      <polygon points="7,13 15,17.5 15,26 7,21.5" fill="var(--primary)" fillOpacity="0.72" />
      <polygon points="25,13 17,17.5 17,26 25,21.5" fill="var(--secondary)" />
    </svg>
  );
}
