import { NextResponse } from 'next/server';
import { AppError } from '@tectonic/core';
import { getReport, reportToCsv } from '@tectonic/core/services/reports.actions';
import { getSession } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

/**
 * GET /api/reports/[key]?format=csv|xls|json&from=&to=&asOf=
 * Tenant comes from the session cookie, never from the URL, so a forged
 * tenant slug cannot read another business's numbers. `xls` is CSV
 * content with an Excel mime type and .xls filename (labelled as such
 * in the UI); there is no binary XLSX writer in this build.
 */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in first' } }, { status: 401 });
  const url = new URL(req.url);
  const format = (url.searchParams.get('format') || 'json').toLowerCase();
  if (!['csv', 'xls', 'json'].includes(format)) {
    return NextResponse.json({ ok: false, error: { code: 'VALIDATION', message: 'format must be csv, xls or json' } }, { status: 400 });
  }
  const fields = url.searchParams.get('fields')?.split(',').filter(Boolean);
  try {
    const report = getReport(s.store, s.ctx, {
      key,
      from: url.searchParams.get('from') || undefined,
      to: url.searchParams.get('to') || undefined,
      asOf: url.searchParams.get('asOf') || undefined,
      entity: url.searchParams.get('entity') || undefined,
      groupBy: url.searchParams.get('groupBy') || undefined,
      fields: fields?.length ? fields : undefined,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv' || format === 'xls') {
      return new Response(reportToCsv(report), {
        headers: {
          'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.ms-excel',
          'content-disposition': `attachment; filename="${key.replace(/[^a-z0-9-]/gi, '') || 'report'}-${stamp}.${format}"`,
        },
      });
    }
    return NextResponse.json({ ok: true, data: report });
  } catch (e: any) {
    if (e instanceof AppError) {
      return NextResponse.json({ ok: false, error: { code: e.code, message: e.message, fields: e.fields } },
        { status: e.code === 'FORBIDDEN' ? 403 : e.code === 'NOT_FOUND' ? 404 : 400 });
    }
    console.error(e);
    return NextResponse.json({ ok: false, error: { code: 'VALIDATION', message: e?.message || 'Something went wrong' } }, { status: 400 });
  }
}
