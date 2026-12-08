export type AuditStatus = 'requested' | 'succeeded' | 'failed' | 'rejected';

export interface WorkspaceUser {
  id: string;
  email: string;
  googleSub: string | null;
  name: string | null;
  avatarUrl: string | null;
  sessionGeneration: number;
  storageQuotaBytes: number;
  maxUploadBytes: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface FolderRecord {
  id: string;
  userId: string;
  parentId: string | null;
  name: string;
  slug: string;
  category: string;
  color: string | null;
  isFavorite: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecord {
  id: string;
  userId: string;
  folderId: string | null;
  name: string;
  originalName: string;
  mimeType: string;
  detectedMime: string;
  extension: string;
  sizeBytes: number;
  checksumSha256: string;
  bucket: string;
  objectKey: string;
  currentVersionId: string | null;
  category: string;
  description: string | null;
  isFavorite: boolean;
  isPublished: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tags?: TagRecord[];
}

export interface FileVersionRecord {
  id: string;
  fileId: string;
  userId: string;
  versionNumber: number;
  objectKey: string;
  bucket: string;
  sizeBytes: number;
  checksumSha256: string;
  mimeType: string;
  notes: string | null;
  createdAt: string;
}

export interface TagRecord {
  id: string;
  userId: string;
  name: string;
  color: string | null;
  createdAt: string;
}

export interface UploadSessionRecord {
  id: string;
  userId: string;
  targetFileId: string | null;
  folderId: string | null;
  requestedFilename: string;
  normalizedFilename: string;
  declaredMime: string;
  declaredSizeBytes: number;
  bucket: string;
  stagingKey: string;
  finalKey: string;
  status: 'pending' | 'uploaded' | 'finalized' | 'abandoned' | 'failed' | 'expired';
  category: string;
  replaceFileId: string | null;
  idempotencyKey: string | null;
  errorSummary: string | null;
  expiresAt: string;
  finalizedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CertificateRecord {
  id: string;
  userId: string;
  title: string;
  category: string;
  issuingOrganization: string;
  issueDate: string;
  expirationDate: string | null;
  credentialId: string | null;
  credentialUrl: string | null;
  fileId: string | null;
  fileName?: string | null;
  description: string | null;
  tags: string[];
  isFavorite: boolean;
  isPublished: boolean;
  publishedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResumeRecord {
  id: string;
  userId: string;
  title: string;
  variant: string;
  targetRole: string | null;
  description: string | null;
  currentVersionId: string | null;
  publishedVersionId: string | null;
  isFavorite: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  versions?: ResumeVersionRecord[];
}

export interface ResumeVersionRecord {
  id: string;
  resumeId: string;
  userId: string;
  versionLabel: string;
  versionNumber: number;
  fileId: string;
  fileName?: string;
  fileSizeBytes?: number;
  notes: string | null;
  isPublished: boolean;
  publishedAt: string | null;
  createdAt: string;
}

export interface PublicationRecord {
  id: string;
  userId: string;
  resourceType: 'resume' | 'portfolio' | 'certificate_public_ref';
  resourceId: string;
  publicSlug: string;
  bucket: string;
  objectKey: string;
  sizeBytes: number;
  isActive: boolean;
  publishedByAuthTime: string;
  publishedAt: string;
  unpublishedAt: string | null;
  metadataJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioContentRecord {
  id: string;
  userId: string;
  sectionKey: string;
  itemKey: string;
  title: string;
  sortOrder: number;
  status: 'draft' | 'published' | 'archived';
  draftPayload: Record<string, unknown>;
  publishedPayload: Record<string, unknown> | null;
  isApprovedForPublic: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioVersionRecord {
  id: string;
  userId: string;
  versionNumber: number;
  snapshotJson: string;
  changeSummary: string;
  createdByAction: string;
  createdAt: string;
}

export interface RepositoryPreferenceRecord {
  id: string;
  userId: string;
  owner: string;
  repo: string;
  fullName: string;
  isFavorite: boolean;
  defaultWorkBranch: string | null;
  protectedBranches: string[];
  notes: string | null;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  userId: string | null;
  operationId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  status: AuditStatus;
  ipHash: string | null;
  userAgentSummary: string | null;
  errorSummary: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface StorageBreakdown {
  activeFilesBytes: number;
  previousVersionsBytes: number;
  trashedBytes: number;
  pendingUploadsBytes: number;
  publicationsBytes: number;
  totalTrackedBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  usedPercent: number;
  warningLevel: 'ok' | 'notice' | 'warning' | 'critical' | 'exceeded';
  maxUploadBytes: number;
}

export interface IntegrationStatusItem {
  id: 'auth' | 'd1' | 'r2_private' | 'r2_public' | 'github' | 'vercel';
  name: string;
  configured: boolean;
  connected: boolean | null;
  mode: 'live' | 'local-sqlite' | 'unconfigured' | 'error';
  summary: string;
  missingVars: string[];
  setupHint: string;
  docsPath: string;
  lastCheckedAt?: string;
}
