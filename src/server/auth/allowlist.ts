export interface AllowlistCheckInput {
  email: string | null | undefined;
  emailVerified: boolean | null | undefined;
  sub: string | null | undefined;
  adminEmail: string | null | undefined;
  adminSub?: string | null | undefined;
}

export interface AllowlistCheckResult {
  allowed: boolean;
  reason?:
    | 'ADMIN_EMAIL_UNCONFIGURED'
    | 'MISSING_EMAIL'
    | 'EMAIL_NOT_VERIFIED'
    | 'EMAIL_MISMATCH'
    | 'SUBJECT_MISMATCH';
}

/**
 * Pure, fail-closed single-user allowlist evaluation.
 * Rejects access whenever ADMIN_EMAIL is unset, email is unverified, email mismatches,
 * or ADMIN_GOOGLE_SUB is configured and mismatches.
 */
export function evaluateOwnerAllowlist(input: AllowlistCheckInput): AllowlistCheckResult {
  const adminEmail = input.adminEmail?.trim().toLowerCase();
  if (!adminEmail) {
    return { allowed: false, reason: 'ADMIN_EMAIL_UNCONFIGURED' };
  }

  const candidateEmail = input.email?.trim().toLowerCase();
  if (!candidateEmail) {
    return { allowed: false, reason: 'MISSING_EMAIL' };
  }

  if (input.emailVerified !== true) {
    return { allowed: false, reason: 'EMAIL_NOT_VERIFIED' };
  }

  if (candidateEmail !== adminEmail) {
    return { allowed: false, reason: 'EMAIL_MISMATCH' };
  }

  const expectedSub = input.adminSub?.trim();
  if (expectedSub) {
    if (!input.sub || input.sub.trim() !== expectedSub) {
      return { allowed: false, reason: 'SUBJECT_MISMATCH' };
    }
  }

  return { allowed: true };
}
