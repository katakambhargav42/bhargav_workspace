'use client';

import * as React from 'react';
import { useTheme } from 'next-themes';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast-provider';
import { formatBytes } from '@/lib/utils';
import type { AppPreferences } from '@/server/settings/service';
import type { StorageBreakdown } from '@/types/workspace';

export function SettingsPreferences() {
  const { data, isLoading } = useQuery<{
    preferences: AppPreferences;
    storage: StorageBreakdown;
  }>({
    queryKey: ['settings-preferences'],
    queryFn: async () => {
      const res = await fetch('/api/settings');
      if (!res.ok) throw new Error('Failed to load settings');
      return res.json();
    },
  });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Workspace Settings
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Configure appearance, Code Studio defaults, storage quota warnings, and retention
          policies.
        </p>
      </div>

      {isLoading || !data ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <PreferencesForm
          key={`${data.storage.quotaBytes}-${data.storage.maxUploadBytes}-${data.preferences.theme}`}
          initialPreferences={data.preferences}
          storage={data.storage}
        />
      )}
    </div>
  );
}

function PreferencesForm({
  initialPreferences,
  storage,
}: {
  initialPreferences: AppPreferences;
  storage: StorageBreakdown;
}) {
  const { setTheme } = useTheme();
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [form, setForm] = React.useState<AppPreferences>(initialPreferences);
  const [quotaGb, setQuotaGb] = React.useState(
    String(Math.round(storage.quotaBytes / (1024 * 1024 * 1024))),
  );
  const [maxUploadMb, setMaxUploadMb] = React.useState(
    String(Math.round(storage.maxUploadBytes / (1024 * 1024))),
  );
  const [saving, setSaving] = React.useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          storageQuotaBytes: Math.max(1, Number(quotaGb)) * 1024 * 1024 * 1024,
          maxUploadBytes: Math.max(1, Number(maxUploadMb)) * 1024 * 1024,
        }),
      });
      const b = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(b.error?.message || 'Save failed');
      setTheme(form.theme);
      notify({ title: 'Workspace preferences saved', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['settings-preferences'] });
    } catch (err) {
      notify({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Appearance & Drive</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-theme">Color Theme</Label>
            <Select
              value={form.theme}
              onValueChange={(v) => setForm({ ...form, theme: v as AppPreferences['theme'] })}
            >
              <SelectTrigger id="pref-theme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="system">System</SelectItem>
                <SelectItem value="light">Light (#F8FAFC)</SelectItem>
                <SelectItem value="dark">Dark (#090F1C)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-drive-view">Default Drive Layout</Label>
            <Select
              value={form.driveViewMode}
              onValueChange={(v) => setForm({ ...form, driveViewMode: v as 'grid' | 'list' })}
            >
              <SelectTrigger id="pref-drive-view">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="list">List Table</SelectItem>
                <SelectItem value="grid">Card Grid</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Code Studio Defaults</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-ed-theme">Editor Theme</Label>
            <Select
              value={form.editorTheme}
              onValueChange={(v) =>
                setForm({ ...form, editorTheme: v as AppPreferences['editorTheme'] })
              }
            >
              <SelectTrigger id="pref-ed-theme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="vs-dark">Dark (VS Dark)</SelectItem>
                <SelectItem value="vs">Light</SelectItem>
                <SelectItem value="hc-black">High Contrast</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-ed-font">Font Size (px)</Label>
            <Input
              id="pref-ed-font"
              type="number"
              min={11}
              max={24}
              value={form.editorFontSize}
              onChange={(e) =>
                setForm({ ...form, editorFontSize: Number(e.target.value) || 14 })
              }
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
            <Label htmlFor="pref-ed-wrap">Word Wrap</Label>
            <Switch
              id="pref-ed-wrap"
              checked={form.editorWordWrap}
              onCheckedChange={(v) => setForm({ ...form, editorWordWrap: v })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Storage Quota & Retention Policy</CardTitle>
          <CardDescription>
            Current tracked usage: {formatBytes(storage.totalTrackedBytes)}. Application quotas
            track workspace objects and do not act as a Cloudflare billing cap.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-quota-gb">Tracked Quota (GB)</Label>
            <Input
              id="pref-quota-gb"
              type="number"
              min={1}
              max={100}
              value={quotaGb}
              onChange={(e) => setQuotaGb(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-max-upload-mb">Max Upload (MB)</Label>
            <Input
              id="pref-max-upload-mb"
              type="number"
              min={1}
              max={250}
              value={maxUploadMb}
              onChange={(e) => setMaxUploadMb(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-trash-days">Trash Retention (Days)</Label>
            <Input
              id="pref-trash-days"
              type="number"
              min={1}
              max={365}
              value={form.trashRetentionDays}
              onChange={(e) =>
                setForm({ ...form, trashRetentionDays: Number(e.target.value) || 30 })
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pref-audit-days">Audit Retention (Days)</Label>
            <Input
              id="pref-audit-days"
              type="number"
              min={7}
              max={365}
              value={form.auditLogRetentionDays}
              onChange={(e) =>
                setForm({ ...form, auditLogRetentionDays: Number(e.target.value) || 90 })
              }
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          <Save className="size-4" aria-hidden="true" />
          <span>{saving ? 'Saving…' : 'Save Preferences'}</span>
        </Button>
      </div>
    </form>
  );
}
