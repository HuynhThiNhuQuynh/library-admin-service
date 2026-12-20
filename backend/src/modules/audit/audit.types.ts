export const AUDIT_ACTIONS = [
  'ROLE_CHANGED',
  'ACCOUNT_BANNED',
  'ACCOUNT_UNBANNED',
  'ACCOUNT_DELETED',
  'MEMBERSHIP_CHANGED',
  'CONFIG_CHANGED',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditLogDto {
  id: number;
  userId: number;
  action: string;
  timestamp: string; // ISO 8601 UTC (hậu tố Z)
  ipAddress: string | null;
  details: string | null;
}

export interface AuditEntry {
  userId: number;
  action: AuditAction;
  ipAddress: string | null;
  details: string;
}

export interface AuditListQuery {
  page: number;
  limit: number;
  userId?: number;
  action?: AuditAction;
}
