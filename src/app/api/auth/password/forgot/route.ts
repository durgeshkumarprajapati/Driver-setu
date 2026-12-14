import { NextRequest, NextResponse } from 'next/server';
import { forgotPasswordSchema, requestPasswordReset } from '@/modules/identity';
import { extractRequestMeta } from '@/modules/identity/infrastructure/http';
import { toErrorResponse } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = validateInput(forgotPasswordSchema, body);
    const result = await requestPasswordReset(parsed.email, extractRequestMeta(request));
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
