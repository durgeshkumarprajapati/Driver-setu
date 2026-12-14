import { NextRequest, NextResponse } from 'next/server';
import { resetPasswordSchema, resetPasswordWithToken } from '@/modules/identity';
import { clearSessionCookie, extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = validateInput(resetPasswordSchema, body);
    await resetPasswordWithToken(parsed, extractRequestMeta(request));

    const response = NextResponse.json({ reset: true }, { status: 200 });
    clearSessionCookie(response);
    return response;
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
