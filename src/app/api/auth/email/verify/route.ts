import { NextRequest, NextResponse } from 'next/server';
import { verifyEmailSchema, verifyEmailWithToken } from '@/modules/identity';
import { extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = validateInput(verifyEmailSchema, body);
    await verifyEmailWithToken(parsed.token, extractRequestMeta(request));
    return NextResponse.json({ verified: true }, { status: 200 });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
