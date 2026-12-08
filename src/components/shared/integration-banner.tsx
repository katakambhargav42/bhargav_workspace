import Link from 'next/link';
import { AlertCircle, Plug, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface IntegrationBannerProps {
  title: string;
  description: string;
  missingVars?: string[];
  docsHint?: string;
  onRetry?: () => void;
  variant?: 'setup' | 'error';
}

export function IntegrationBanner({
  title,
  description,
  missingVars = [],
  docsHint,
  onRetry,
  variant = 'setup',
}: IntegrationBannerProps) {
  const Icon = variant === 'error' ? AlertCircle : Plug;
  return (
    <Card className="border-border bg-surface">
      <CardHeader className="flex flex-row items-start gap-3 pb-3">
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${
            variant === 'error'
              ? 'bg-destructive-soft text-destructive-foreground'
              : 'bg-warning-soft text-warning-foreground'
          }`}
        >
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <CardTitle>{title}</CardTitle>
          <CardDescription className="mt-1">{description}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {missingVars.length > 0 ? (
          <div className="rounded-lg border border-border bg-surface-subtle p-3">
            <p className="text-xs font-medium text-foreground">Required environment variables</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {missingVars.map((envVar) => (
                <code
                  key={envVar}
                  className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-xs text-foreground"
                >
                  {envVar}
                </code>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/settings/integrations">View Integration Setup</Link>
          </Button>
          {docsHint ? <span className="text-xs text-muted-foreground">{docsHint}</span> : null}
          {onRetry ? (
            <Button variant="ghost" size="sm" onClick={onRetry}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
