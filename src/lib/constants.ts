export const DEFAULT_DRIVE_CATEGORIES = [
  'Education',
  'Certifications',
  'Resumes',
  'Experience',
  'Internships',
  'Projects',
  'Personal Documents',
  'Identity Documents',
  'Backups',
  'Other',
] as const;

export type DriveCategory = (typeof DEFAULT_DRIVE_CATEGORIES)[number] | (string & {});

export const CERTIFICATE_CATEGORIES = [
  'Academic Certificate',
  'School & College Marksheet',
  'Diploma Document',
  'B.Tech Document',
  'Technical Certification',
  'Course Completion Certificate',
  'Internship Certificate',
  'Experience Certificate',
  'Award & Achievement',
] as const;

export type CertificateCategory = (typeof CERTIFICATE_CATEGORIES)[number];

export const RESUME_VARIANTS = [
  'General Software Engineer',
  'Full Stack Developer',
  'Java Developer',
  'Automation Test Engineer',
  'Internship Resume',
  'Custom Variant',
] as const;

export const PORTFOLIO_SECTIONS = [
  'profile',
  'skills',
  'projects',
  'experience',
  'education',
  'certifications',
  'achievements',
  'social_links',
  'seo',
  'settings',
] as const;

export type PortfolioSectionKey = (typeof PORTFOLIO_SECTIONS)[number];

export const DEFAULT_STORAGE_QUOTA_BYTES = 8 * 1024 * 1024 * 1024; // 8 GiB
export const DEFAULT_MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MiB
export const PRESIGNED_UPLOAD_TTL_SECONDS = 300; // 5 minutes
export const PRESIGNED_DOWNLOAD_TTL_SECONDS = 120; // 2 minutes
export const PUBLIC_RESUME_SIGNED_URL_TTL_SECONDS = 180; // 3 minutes
export const RECENT_AUTH_MAX_AGE_SECONDS = 3600; // 1 hour

export const QUOTA_WARNING_THRESHOLDS = [
  { percent: 70, level: 'notice' as const, label: '70% storage threshold reached' },
  { percent: 85, level: 'warning' as const, label: '85% storage threshold reached' },
  { percent: 95, level: 'critical' as const, label: '95% storage capacity reached' },
] as const;

export const ALLOWED_EXTENSIONS = [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'docx',
  'xlsx',
  'pptx',
  'txt',
  'csv',
  'zip',
] as const;

export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

export const EXTENSION_TO_MIME: Record<AllowedExtension, string[]> = {
  pdf: ['application/pdf'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  png: ['image/png'],
  webp: ['image/webp'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  txt: ['text/plain'],
  csv: ['text/csv', 'application/csv', 'text/plain'],
  zip: ['application/zip', 'application/x-zip-compressed'],
};

export const PREVIEWABLE_EXTENSIONS = new Set<string>(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'txt', 'csv']);

export const BLOCKED_EXTENSIONS = new Set<string>([
  'exe',
  'msi',
  'dll',
  'bat',
  'cmd',
  'sh',
  'bash',
  'ps1',
  'vbs',
  'js',
  'mjs',
  'cjs',
  'ts',
  'html',
  'htm',
  'xhtml',
  'svg',
  'xml',
  'jar',
  'apk',
  'app',
  'dmg',
  'deb',
  'rpm',
  'php',
  'py',
  'rb',
  'pl',
  'scr',
  'com',
]);

export const DEFAULT_PROTECTED_BRANCHES = ['main', 'master', 'production', 'prod'] as const;

export const SENSITIVE_COMMIT_PATHS = [
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.github/workflows/',
  '.pem',
  '.key',
  '.p12',
  'id_rsa',
  'id_ed25519',
] as const;

export const MAX_EDITOR_FILE_BYTES = 512 * 1024; // 512 KiB per editor file
export const MAX_COMMIT_TOTAL_BYTES = 4 * 1024 * 1024; // 4 MiB atomic commit payload budget
export const MAX_GITHUB_UPLOAD_REQUEST_BYTES = 4 * 1024 * 1024; // 4 MiB conservative Vercel Functions limit
export const MAX_GITHUB_SINGLE_FILE_BYTES = 3.5 * 1024 * 1024; // 3.5 MiB per file in direct multipart upload
export const MAX_GITHUB_UPLOAD_FILE_COUNT = 50;

export const GITHUB_BINARY_EXTENSIONS = new Set<string>([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'ico',
  'gif',
  'docx',
  'xlsx',
  'pptx',
  'zip',
]);

export const GITHUB_ALLOWED_UPLOAD_EXTENSIONS = new Set<string>([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'ico',
  'gif',
  'docx',
  'xlsx',
  'pptx',
  'zip',
  'html',
  'htm',
  'css',
  'scss',
  'js',
  'jsx',
  'ts',
  'tsx',
  'mjs',
  'cjs',
  'json',
  'md',
  'mdx',
  'txt',
  'csv',
  'java',
  'py',
  'c',
  'cpp',
  'cc',
  'h',
  'hpp',
  'sql',
  'yml',
  'yaml',
  'toml',
  'xml',
  'svg',
  'gitignore',
  'gitkeep',
  'example',
]);

export const GITHUB_SAFE_INLINE_PREVIEW_MIMES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  gif: 'image/gif',
};

export const DEFAULT_APP_PREFERENCES = {
  theme: 'system' as 'light' | 'dark' | 'system',
  driveViewMode: 'grid' as 'grid' | 'list',
  sidebarCollapsed: false,
  editorTheme: 'vs-dark' as 'vs-dark' | 'vs' | 'hc-black',
  editorFontSize: 14,
  editorWordWrap: true,
  trashRetentionDays: 30,
  maxFileVersionsToKeep: 10,
  auditLogRetentionDays: 90,
  quotaWarnAtPercent: 70,
  customCategories: [...DEFAULT_DRIVE_CATEGORIES] as string[],
};
