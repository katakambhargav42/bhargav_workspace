'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import {
  ChevronRight,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  User,
} from 'lucide-react';
import { WorkspaceLogo } from '@/components/brand/workspace-logo';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { CommandPalette } from './command-palette';
import { WORKSPACE_NAV_GROUPS, type NavItem } from './nav-config';
import { ThemeToggle } from './theme-toggle';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface WorkspaceShellProps {
  children: React.ReactNode;
  user: {
    email: string;
    name: string | null;
    image: string | null;
  };
  breadcrumbs?: BreadcrumbItem[];
}

function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (pathname === item.href) return true;
  if (item.matchPrefixes?.some((prefix) => pathname.startsWith(`${prefix}/`))) {
    return true;
  }
  return false;
}

const subscribeStorage = (callback: () => void) => {
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
};

export function WorkspaceShell({ children, user, breadcrumbs }: WorkspaceShellProps) {
  const pathname = usePathname();
  const [collapsedOverride, setCollapsedOverride] = React.useState<boolean | null>(null);
  const storedCollapsed = React.useSyncExternalStore(
    subscribeStorage,
    () => {
      try {
        return window.localStorage.getItem('bw_sidebar_collapsed') === '1';
      } catch {
        return false;
      }
    },
    () => false,
  );
  const collapsed = collapsedOverride ?? storedCollapsed;
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsedOverride(next);
    try {
      window.localStorage.setItem('bw_sidebar_collapsed', next ? '1' : '0');
    } catch {
      // Ignore
    }
  };

  const derivedBreadcrumbs = React.useMemo<BreadcrumbItem[]>(() => {
    if (breadcrumbs && breadcrumbs.length > 0) return breadcrumbs;
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length === 0) return [{ label: 'Dashboard', href: '/dashboard' }];
    return segments.map((seg, idx) => ({
      label: decodeURIComponent(seg).replace(/-/g, ' '),
      href: idx < segments.length - 1 ? `/${segments.slice(0, idx + 1).join('/')}` : undefined,
    }));
  }, [breadcrumbs, pathname]);

  const renderNavLinks = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div className="flex flex-col gap-5 px-2.5 py-3">
      {WORKSPACE_NAV_GROUPS.map((group) => (
        <div key={group.label} className="flex flex-col gap-1">
          {!isCollapsed ? (
            <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
          ) : null}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isNavItemActive(pathname, item);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    title={isCollapsed ? item.title : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors',
                      active
                        ? 'bg-accent-soft text-accent-soft-foreground'
                        : 'text-sidebar-foreground/80 hover:bg-surface-subtle hover:text-foreground',
                      isCollapsed && 'justify-center px-0',
                    )}
                  >
                    <Icon
                      className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')}
                      aria-hidden="true"
                    />
                    {!isCollapsed ? <span className="truncate">{item.title}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {/* Desktop persistent collapsible sidebar */}
      <aside
        aria-label="Workspace navigation"
        className={cn(
          'hidden shrink-0 border-r border-sidebar-border bg-sidebar transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border px-3">
          <Link
            href="/dashboard"
            className={cn(
              'flex min-w-0 items-center gap-2.5 rounded-md py-1',
              collapsed && 'mx-auto',
            )}
            aria-label="Bhargav Workspace home"
          >
            <WorkspaceLogo size={28} />
            {!collapsed ? (
              <div className="min-w-0">
                <span className="block truncate text-sm font-semibold tracking-tight text-foreground">
                  Bhargav Workspace
                </span>
              </div>
            ) : null}
          </Link>
          {!collapsed ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {renderNavLinks(collapsed)}
        </nav>

        <div className="shrink-0 border-t border-sidebar-border p-2.5">
          {collapsed ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={toggleCollapsed}
              className="mx-auto flex"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            </Button>
          ) : (
            <div className="rounded-lg bg-surface-subtle/70 px-3 py-2 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Private Single-User Vault</p>
              <p className="mt-0.5 truncate">Your files. Your code. Your workspace.</p>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile navigation drawer */}
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent className="top-0 left-0 h-dvh max-h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 rounded-none border-r p-0">
          <DialogTitle className="sr-only">Workspace navigation menu</DialogTitle>
          <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
            <WorkspaceLogo size={26} />
            <span className="text-sm font-semibold">Bhargav Workspace</span>
          </div>
          <nav className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain">
            {renderNavLinks(false, () => setMobileOpen(false))}
          </nav>
        </DialogContent>
      </Dialog>

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass-chrome sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="size-5" aria-hidden="true" />
            </Button>

            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="flex items-center gap-1.5 text-sm">
                <li className="hidden sm:block">
                  <Link
                    href="/dashboard"
                    className="text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Workspace
                  </Link>
                </li>
                {derivedBreadcrumbs.map((crumb, index) => (
                  <li key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
                    <ChevronRight
                      className={cn(
                        'size-3.5 shrink-0 text-muted-foreground',
                        index === 0 && 'hidden sm:block',
                      )}
                      aria-hidden="true"
                    />
                    {crumb.href ? (
                      <Link
                        href={crumb.href}
                        className="truncate text-muted-foreground capitalize transition-colors hover:text-foreground"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className="truncate font-medium text-foreground capitalize">
                        {crumb.label}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border-strong bg-surface px-3 text-sm text-muted-foreground transition-colors hover:bg-surface-subtle hover:text-foreground"
              aria-label="Open global search and command palette"
            >
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">Search workspace…</span>
              <kbd className="hidden rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline">
                Ctrl&nbsp;K
              </kbd>
            </button>

            <ThemeToggle />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2 pr-2.5 pl-2"
                  aria-label="Owner profile menu"
                >
                  <span className="flex size-6 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-soft-foreground">
                    {(user.name?.[0] ?? user.email[0] ?? 'B').toUpperCase()}
                  </span>
                  <span className="hidden max-w-32 truncate text-xs font-medium sm:inline">
                    {user.name ?? 'Bhargav'}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>
                  <p className="truncate text-sm font-medium text-foreground">
                    {user.name ?? 'Katakam Bhargav'}
                  </p>
                  <p className="truncate text-xs font-normal text-muted-foreground">{user.email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings">
                    <User className="size-4" aria-hidden="true" />
                    <span>Workspace Preferences</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/settings/security">
                    <Shield className="size-4" aria-hidden="true" />
                    <span>Security & Sessions</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  onClick={() => signOut({ callbackUrl: '/login' })}
                >
                  <LogOut className="size-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main id="workspace-main" className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
