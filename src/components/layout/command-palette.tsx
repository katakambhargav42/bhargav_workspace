'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Award,
  FileText,
  Folder,
  GitBranch,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ALL_NAV_ITEMS } from './nav-config';

interface SearchResultItem {
  id: string;
  type: 'file' | 'folder' | 'certificate' | 'resume' | 'repository' | 'page';
  title: string;
  subtitle: string;
  href: string;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState('');
  const [debouncedQuery, setDebouncedQuery] = React.useState('');
  const [remoteState, setRemoteState] = React.useState<{
    query: string;
    items: SearchResultItem[];
  }>({ query: '', items: [] });
  const [activeIndex, setActiveIndex] = React.useState(0);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setQuery('');
        setDebouncedQuery('');
        setRemoteState({ query: '', items: [] });
        setActiveIndex(0);
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange],
  );

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        handleOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleOpenChange]);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [query]);

  const pageMatches = React.useMemo<SearchResultItem[]>(() => {
    const q = debouncedQuery.toLowerCase();
    return ALL_NAV_ITEMS.filter((item) => {
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q) ||
        item.keywords?.some((k) => k.includes(q))
      );
    })
      .slice(0, debouncedQuery ? 6 : 8)
      .map((item) => ({
        id: `page:${item.href}`,
        type: 'page',
        title: item.title,
        subtitle: item.href,
        href: item.href,
      }));
  }, [debouncedQuery]);

  React.useEffect(() => {
    if (!open || !debouncedQuery) {
      return;
    }

    const controller = new AbortController();
    fetch(`/api/search?q=${encodeURIComponent(debouncedQuery)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data: { items?: SearchResultItem[] }) => {
        setRemoteState({ query: debouncedQuery, items: data.items ?? [] });
        setActiveIndex(0);
      })
      .catch(() => {
        // Ignore aborted or transient lookup errors
      });

    return () => controller.abort();
  }, [debouncedQuery, open]);

  const loading = open && Boolean(debouncedQuery) && remoteState.query !== debouncedQuery;

  const combined = React.useMemo(() => {
    const results =
      open && debouncedQuery && remoteState.query === debouncedQuery ? remoteState.items : [];
    const seen = new Set<string>();
    const list: SearchResultItem[] = [];
    for (const item of [...results, ...pageMatches]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        list.push(item);
      }
    }
    return list;
  }, [open, debouncedQuery, remoteState, pageMatches]);

  const navigateTo = React.useCallback(
    (href: string) => {
      handleOpenChange(false);
      router.push(href);
    },
    [handleOpenChange, router],
  );

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (combined.length > 0 ? (prev + 1) % combined.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        combined.length > 0 ? (prev - 1 + combined.length) % combined.length : 0,
      );
    } else if (event.key === 'Enter' && combined[activeIndex]) {
      event.preventDefault();
      navigateTo(combined[activeIndex].href);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl gap-0 p-0">
        <DialogTitle className="sr-only">Workspace Command Palette</DialogTitle>
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search files, folders, certificates, resumes, repositories, or pages…"
            aria-label="Global workspace search"
            className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:outline-none"
            autoFocus
          />
          {loading ? (
            <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : null}
        </div>
        <div className="max-h-96 overflow-y-auto overscroll-contain p-2">
          {combined.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              No matching workspace items or pages found.
            </div>
          ) : (
            <ul role="listbox" aria-label="Search results" className="flex flex-col gap-0.5">
              {combined.map((item, idx) => {
                const Icon =
                  item.type === 'folder'
                    ? Folder
                    : item.type === 'certificate'
                      ? Award
                      : item.type === 'repository'
                        ? GitBranch
                        : item.type === 'page'
                          ? Sparkles
                          : FileText;
                const isActive = idx === activeIndex;
                return (
                  <li key={item.id} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      onClick={() => navigateTo(item.href)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                        isActive
                          ? 'bg-accent-soft text-accent-soft-foreground'
                          : 'text-foreground hover:bg-surface-subtle'
                      }`}
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{item.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                      </div>
                      <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground capitalize">
                        {item.type}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between border-t border-border bg-surface-subtle/60 px-4 py-2 text-xs text-muted-foreground">
          <span>Use Up/Down arrows to navigate, Enter to open</span>
          <span>Esc to close</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
