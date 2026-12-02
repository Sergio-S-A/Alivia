import type { ActivityScope, AdminActivityPage } from './activity.ts';

export const ACTIVITY_EXPORT_LIMIT: number;

export function safeCell(value: unknown): unknown;

export function activityExportFilename(
  scope: ActivityScope,
  format: 'pdf' | 'xlsx',
  date?: Date,
): string;

export interface ActivityExportOptions {
  actorId?: string;
  category?: string;
  exportedBy: string;
  exportedAt?: Date;
}

export function buildAdminActivityExcel(
  data: AdminActivityPage,
  options: ActivityExportOptions,
): Promise<Buffer>;

export function buildAdminActivityPdf(
  data: AdminActivityPage,
  options: ActivityExportOptions,
): Promise<Buffer>;
