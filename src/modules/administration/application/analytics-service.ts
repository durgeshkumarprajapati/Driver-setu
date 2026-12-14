import { z } from 'zod';
import {
  defaultIncludeDemo,
  parseDateRange,
  RANGE_PRESETS,
} from '@/modules/administration/domain/analytics';
import { buildAnalyticsCsv } from '@/modules/administration/domain/report-csv';
import {
  getAnalyticsReportRepo,
  type AnalyticsReportDto,
} from '@/modules/administration/infrastructure/analytics-repository';
import { getEnv } from '@/shared/env';

export const analyticsQuerySchema = z
  .object({
    preset: z.enum(RANGE_PRESETS).optional(),
    from: z.string().max(10).optional(),
    to: z.string().max(10).optional(),
    includeDemo: z.enum(['0', '1', 'true', 'false']).optional(),
  })
  .strict();

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export function resolveIncludeDemo(raw: string | undefined): boolean {
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return defaultIncludeDemo(getEnv().APP_ENVIRONMENT);
}

export async function getAnalyticsReport(
  query: AnalyticsQuery,
  now: Date = new Date()
): Promise<AnalyticsReportDto> {
  const range = parseDateRange(query, now);
  return getAnalyticsReportRepo(range, resolveIncludeDemo(query.includeDemo));
}

export async function getAnalyticsCsv(
  query: AnalyticsQuery,
  now: Date = new Date()
): Promise<{ filename: string; csv: string }> {
  const report = await getAnalyticsReport(query, now);
  return {
    filename: `analytics-${report.range.from}-to-${report.range.to}.csv`,
    csv: buildAnalyticsCsv(report),
  };
}
