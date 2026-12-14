import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/shared/errors';

export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export function jsonOk(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export function jsonError(err: unknown) {
  const mapped = toErrorResponse(err);
  return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
}
