'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Plug } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast-provider';
import type { IntegrationStatusItem } from '@/types/workspace';

export function IntegrationsView() {
  const { notify } = useToast();
  const [liveItems, setLiveItems] = React.useState<IntegrationStatusItem[] | null>(null);
  const [testing, setTesting] = React.useState(false);

  const { data, isLoading } = useQuery<{ integrations: IntegrationStatusItem[] }>({
    queryKey: ['integrations-inventory'],
    queryFn: async () => {
      const res = await fetch('/api/settings/integrations');
      if (!res.ok) throw new Error('Failed to load integrations');
      return res.json();
    },
  });

  const handleTestAll = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/settings/integrations', { method: 'POST' });
      const b = (await res.json()) as { integrations?: IntegrationStatusItem[] };
      if (!res.ok || !b.integrations) throw new Error('Connection diagnostics failed');
      setLiveItems(b.integrations);
      notify({ title: 'Live connection diagnostics complete', variant: 'success' });
    } catch (err) {
      notify({
        title: 'Diagnostics error',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setTesting(false);
    }
  };

  const items = liveItems ?? data?.integrations ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Integrations & Diagnostics
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Verify live service connections. Credentials are managed exclusively via{' '}
            <code className="font-mono">.env.local</code> or Vercel Environment Variables and are
            never exposed here.
          </p>
        </div>
        <Button onClick={() => void handleTestAll()} disabled={testing}>
          <Activity className={`size-4 ${testing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{testing ? 'Testing Connections…' : 'Test Live Connections'}</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => (
            <Card key={item.id}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plug className="size-4 text-primary" aria-hidden="true" />
                    <CardTitle>{item.name}</CardTitle>
                  </div>
                  <Badge
                    variant={
                      item.connected === true
                        ? 'success'
                        : item.connected === false
                          ? 'destructive'
                          : item.configured
                            ? 'secondary'
                            : 'outline'
                    }
                  >
                    {item.connected === true ? (
                      <>
                        <CheckCircle2 className="size-3" aria-hidden="true" />
                        <span>Connected</span>
                      </>
                    ) : item.connected === false ? (
                      <>
                        <AlertTriangle className="size-3" aria-hidden="true" />
                        <span>Error</span>
                      </>
                    ) : item.configured ? (
                      item.mode
                    ) : (
                      'Unconfigured'
                    )}
                  </Badge>
                </div>
                <CardDescription className="mt-1">{item.summary}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 text-xs">
                <p className="text-muted-foreground">{item.setupHint}</p>
                {item.missingVars.length > 0 ? (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {item.missingVars.map((envVar) => (
                      <code
                        key={envVar}
                        className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]"
                      >
                        {envVar}
                      </code>
                    ))}
                  </div>
                ) : null}
                <p className="text-[11px] text-muted-foreground">Guide: {item.docsPath}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
