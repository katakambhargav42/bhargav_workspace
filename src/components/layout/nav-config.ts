import {
  Activity,
  Award,
  Clock,
  Code2,
  FileText,
  FolderKanban,
  GitBranch,
  Globe,
  HardDrive,
  LayoutDashboard,
  Plug,
  Rocket,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  matchPrefixes?: string[];
  keywords?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const WORKSPACE_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      {
        title: 'Dashboard',
        href: '/dashboard',
        icon: LayoutDashboard,
        keywords: ['home', 'overview', 'summary', 'command center'],
      },
      {
        title: 'Cloud Drive',
        href: '/drive',
        icon: HardDrive,
        matchPrefixes: ['/drive'],
        keywords: ['files', 'folders', 'upload', 'storage', 'r2'],
      },
      {
        title: 'Documents',
        href: '/documents',
        icon: FileText,
        keywords: ['docs', 'pdf', 'docx', 'files'],
      },
      {
        title: 'Certificates',
        href: '/certificates',
        icon: Award,
        keywords: ['vault', 'marksheets', 'diploma', 'btech', 'credentials'],
      },
      {
        title: 'Resumes',
        href: '/resumes',
        icon: FolderKanban,
        keywords: ['cv', 'versions', 'publish', 'variants'],
      },
    ],
  },
  {
    label: 'Collections',
    items: [
      {
        title: 'Favorites',
        href: '/favorites',
        icon: Star,
        keywords: ['starred', 'pinned'],
      },
      {
        title: 'Recent',
        href: '/recent',
        icon: Clock,
        keywords: ['latest', 'history'],
      },
      {
        title: 'Trash',
        href: '/trash',
        icon: Trash2,
        keywords: ['deleted', 'restore', 'bin'],
      },
    ],
  },
  {
    label: 'Engineering',
    items: [
      {
        title: 'GitHub',
        href: '/github',
        icon: GitBranch,
        matchPrefixes: ['/github'],
        keywords: ['repositories', 'branches', 'commits', 'pull requests', 'issues'],
      },
      {
        title: 'Code Studio',
        href: '/editor',
        icon: Code2,
        keywords: ['monaco', 'ide', 'code', 'edit', 'commit'],
      },
      {
        title: 'Deployments',
        href: '/deployments',
        icon: Rocket,
        keywords: ['vercel', 'builds', 'production', 'preview'],
      },
      {
        title: 'Portfolio CMS',
        href: '/portfolio',
        icon: Globe,
        keywords: ['cms', 'bhargavkatakam', 'public', 'projects'],
      },
    ],
  },
  {
    label: 'System',
    items: [
      {
        title: 'Activity & Security',
        href: '/activity',
        icon: Activity,
        keywords: ['audit', 'logs', 'events'],
      },
      {
        title: 'Settings',
        href: '/settings',
        icon: Settings,
        keywords: ['preferences', 'quota', 'theme'],
      },
      {
        title: 'Integrations',
        href: '/settings/integrations',
        icon: Plug,
        keywords: ['cloudflare', 'r2', 'd1', 'github', 'vercel', 'oauth'],
      },
      {
        title: 'Security Center',
        href: '/settings/security',
        icon: ShieldCheck,
        keywords: ['sessions', 'revoke', 'backup', '2fa'],
      },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = WORKSPACE_NAV_GROUPS.flatMap((group) => group.items);
