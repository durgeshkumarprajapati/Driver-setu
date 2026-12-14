import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/modules/identity';
import { readKycDocumentFile } from '@/modules/driver/application/driver-kyc-file-service';
import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import { toErrorResponse } from '@/shared/errors';
import { buildInlineContentDisposition } from '@/shared/storage/kyc-file';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' };

/** The owning driver previews their own upload. Other drivers get 404 (existence is not revealed). */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ documentId: string }> }
) {
  try {
    const session = await requirePermission('kyc:upload_own');
    const { documentId } = await params;
    const driverProfileId = await getDriverProfileIdForUser(session.userId);
    const file = await readKycDocumentFile(documentId, { ownerDriverProfileId: driverProfileId });
    return new NextResponse(file.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': file.contentType,
        'Content-Length': String(file.bytes.byteLength),
        'Content-Disposition': buildInlineContentDisposition(file.fileName),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
