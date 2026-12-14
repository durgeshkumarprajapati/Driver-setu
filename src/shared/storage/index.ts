import { createHash, createHmac, randomUUID } from 'node:crypto';
import { getEnv } from '@/shared/env';
import { AppError, ValidationError } from '@/shared/errors';

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedDocumentMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const DEFAULT_SIGNED_URL_TTL_SECONDS = 120;

export interface PrivateDocumentMetadata {
  ownerId: string;
  documentType:
    'DRIVING_LICENSE' | 'IDENTITY_PROOF' | 'POLICE_CLEARANCE' | 'VEHICLE_RC' | 'INSURANCE';
  mimeType: AllowedDocumentMimeType;
  sizeBytes: number;
  storageKey: string;
}

export function validatePrivateDocumentUpload(input: {
  mimeType: string;
  sizeBytes: number;
}): void {
  if (!(ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(input.mimeType)) {
    throw new ValidationError('Unsupported document file type', {
      allowedMimeTypes: [...ALLOWED_DOCUMENT_MIME_TYPES],
    });
  }
  if (input.sizeBytes <= 0 || input.sizeBytes > MAX_DOCUMENT_SIZE_BYTES) {
    throw new ValidationError('Document size must be between 1 byte and 5 MB', {
      maxSizeBytes: MAX_DOCUMENT_SIZE_BYTES,
    });
  }
}

export function buildPrivateStorageKey(
  ownerId: string,
  documentType: PrivateDocumentMetadata['documentType'],
  fileExtension: string
): string {
  const sanitizedExt = fileExtension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
  return `private/${documentType.toLowerCase()}/${ownerId}/${randomUUID()}.${sanitizedExt}`;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * Generates an AWS Signature Version 4 presigned URL compatible with AWS S3 and Cloudflare R2.
 */
export function createS3PresignedUrl(params: {
  method: 'GET' | 'PUT';
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  objectKey: string;
  endpoint?: string;
  expiresInSeconds?: number;
  contentType?: string;
  now?: Date;
}): string {
  const expires = Math.min(
    Math.max(params.expiresInSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS, 30),
    300
  );
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;

  const baseEndpoint = params.endpoint
    ? new URL(params.endpoint)
    : new URL(`https://s3.${params.region}.amazonaws.com`);

  const normalizedKey = params.objectKey.replace(/^\/+/, '');
  const canonicalUri = `/${encodeRfc3986(params.bucket)}/${normalizedKey
    .split('/')
    .map(encodeRfc3986)
    .join('/')}`;

  const queryParams: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${params.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders':
      params.contentType && params.method === 'PUT' ? 'content-type;host' : 'host',
  };

  const canonicalQuery = Object.keys(queryParams)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(queryParams[k]!)}`)
    .join('&');

  const canonicalHeaders =
    params.contentType && params.method === 'PUT'
      ? `content-type:${params.contentType}\nhost:${baseEndpoint.host}\n`
      : `host:${baseEndpoint.host}\n`;

  const signedHeaders = queryParams['X-Amz-SignedHeaders'];
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return `${baseEndpoint.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export interface SignedObjectUrlResult {
  url: string;
  provider: string;
  expiresInSeconds: number;
}

export function createPrivateSignedObjectUrl(params: {
  method: 'GET' | 'PUT';
  storageKey: string;
  contentType?: string;
  expiresInSeconds?: number;
}): SignedObjectUrlResult {
  const env = getEnv();
  const expiresInSeconds = Math.min(
    Math.max(params.expiresInSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS, 30),
    300
  );

  if (env.STORAGE_PROVIDER === 's3-private') {
    if (!env.STORAGE_ACCESS_KEY_ID || !env.STORAGE_SECRET_ACCESS_KEY) {
      throw new AppError(
        'INTERNAL_ERROR',
        'S3 private storage is enabled but credentials are missing.',
        500
      );
    }
    const url = createS3PresignedUrl({
      method: params.method,
      bucket: env.STORAGE_BUCKET,
      region: env.STORAGE_REGION,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
      objectKey: params.storageKey,
      endpoint: env.STORAGE_ENDPOINT,
      expiresInSeconds,
      contentType: params.contentType,
    });
    return { url, provider: 's3-private', expiresInSeconds };
  }

  // Local-private dev/test adapter (never writes to serverless local filesystem)
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const sig = sha256Hex(
    `${params.method}:${params.storageKey}:${exp}:${env.SESSION_SECRET ?? 'dev'}`
  ).slice(0, 24);
  return {
    url: `${env.NEXT_PUBLIC_APP_URL}/api/storage/local-private?key=${encodeURIComponent(params.storageKey)}&exp=${exp}&sig=${sig}`,
    provider: 'local-private',
    expiresInSeconds,
  };
}
