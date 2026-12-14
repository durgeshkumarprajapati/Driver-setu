'use client';

import { useRef, useState } from 'react';
import { ExternalLink, FileCheck2, ShieldAlert, UploadCloud } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { istDateKey, isExpiryRequired } from '@/modules/driver/domain/document-expiry';
import type { DriverKycDocumentDto } from '@/modules/driver/infrastructure/driver-kyc-repository';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface DriverKycPanelProps {
  initialDocuments: DriverKycDocumentDto[];
}

type KycDocType = 'DRIVING_LICENSE' | 'IDENTITY_PROOF' | 'ADDRESS_PROOF' | 'POLICE_CLEARANCE';

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'application/pdf'];
const ALLOWED_EXT = /\.(jpe?g|png|pdf)$/i;

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function DriverKycPanel({ initialDocuments }: DriverKycPanelProps) {
  const t = useTranslations('kyc');
  const tExp = useTranslations('docExpiry');
  const tFiles = useTranslations('kycFiles');
  const locale = useLocale();
  const [documents, setDocuments] = useState<DriverKycDocumentDto[]>(initialDocuments);
  const [documentType, setDocumentType] = useState<KycDocType>('DRIVING_LICENSE');
  const [documentNumber, setDocumentNumber] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [expiresAt, setExpiresAt] = useState('');
  const expiryRequired = isExpiryRequired(documentType);
  const todayKey = istDateKey(new Date());
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(
      new Date(iso)
    );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function precheckFile(candidate: File | null): string | null {
    if (!candidate) return null;
    const typeOk =
      ALLOWED_EXT.test(candidate.name) &&
      (candidate.type === '' || ALLOWED_MIME.includes(candidate.type));
    if (!typeOk) return tFiles('errorType');
    if (candidate.size === 0) return tFiles('errorEmpty');
    if (candidate.size > MAX_FILE_BYTES) return tFiles('errorTooLarge');
    return null;
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null;
    setErrorMsg(null);
    setSuccessMsg(null);
    const problem = precheckFile(picked);
    setFileError(problem);
    setFile(problem ? null : picked);
    if (problem && fileInputRef.current) fileInputRef.current.value = '';
  }

  function serverErrorMessage(
    json: { error?: { message?: string; details?: { code?: string } } } | null
  ): string {
    switch (json?.error?.details?.code) {
      case 'KYC_FILE_TOO_LARGE':
        return tFiles('errorTooLarge');
      case 'KYC_FILE_TYPE_UNSUPPORTED':
      case 'KYC_FILE_TYPE_MISMATCH':
        return tFiles('errorType');
      case 'KYC_FILE_EMPTY':
        return tFiles('errorEmpty');
      case 'KYC_FILE_REQUIRED':
        return tFiles('errorRequired');
      default:
        return json?.error?.message ?? t('submitError');
    }
  }

  /** XHR (not fetch) so the browser reports upload progress. */
  function upload(body: FormData): Promise<{ status: number; json: unknown }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/driver/kyc');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) setProgress(Math.round((ev.loaded / ev.total) * 100));
      };
      xhr.onload = () => {
        let json: unknown = null;
        try {
          json = JSON.parse(xhr.responseText);
        } catch {
          json = null;
        }
        resolve({ status: xhr.status, json });
      };
      xhr.onerror = () => reject(new Error('network'));
      xhr.send(body);
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!file) {
      setFileError(tFiles('errorRequired'));
      return;
    }
    setSubmitting(true);
    setProgress(0);

    try {
      const body = new FormData();
      body.append('documentType', documentType);
      body.append('documentNumber', documentNumber);
      if (expiresAt) body.append('expiresAt', expiresAt);
      body.append('file', file);

      const res = await upload(body);
      const json = res.json as {
        document?: DriverKycDocumentDto;
        error?: { message?: string; details?: { code?: string } };
      } | null;

      if (res.status < 200 || res.status >= 300 || !json?.document) {
        setErrorMsg(serverErrorMessage(json));
        return;
      }

      setDocuments((prev) => [json.document!, ...prev]);
      setDocumentNumber('');
      setExpiresAt('');
      setFile(null);
      setFileError(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setSuccessMsg(t('submittedSuccess'));
    } catch {
      setErrorMsg(t('submitError'));
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="order-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UploadCloud className="h-4 w-4 text-primary" />
            <span>{t('submitTitle')}</span>
          </CardTitle>
          <CardDescription>{t('privateStorageNotice')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="kyc-type" className="text-sm font-medium text-foreground">
                {t('documentType')}
              </label>
              <select
                id="kyc-type"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value as KycDocType)}
                className={SELECT_CLASS}
              >
                <option value="DRIVING_LICENSE">{t('typeDRIVING_LICENSE')}</option>
                <option value="IDENTITY_PROOF">{t('typeIDENTITY_PROOF')}</option>
                <option value="ADDRESS_PROOF">{t('typeADDRESS_PROOF')}</option>
                <option value="POLICE_CLEARANCE">{t('typePOLICE_CLEARANCE')}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kyc-number" className="text-sm font-medium text-foreground">
                {t('documentNumber')}
              </label>
              <Input
                id="kyc-number"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder={t('documentNumberPlaceholder')}
                required
                minLength={4}
                maxLength={40}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kyc-expiry" className="text-sm font-medium text-foreground">
                {expiryRequired ? tExp('expiryLabelRequired') : tExp('expiryLabelOptional')}
              </label>
              <Input
                id="kyc-expiry"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                min={todayKey}
                required={expiryRequired}
                aria-describedby="kyc-expiry-hint"
              />
              <p id="kyc-expiry-hint" className="text-xs text-muted-foreground">
                {tExp('expiryHint')}
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kyc-file" className="text-sm font-medium text-foreground">
                {tFiles('fileLabel')}
              </label>
              <Input
                id="kyc-file"
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.pdf"
                onChange={handleFileChange}
                aria-describedby="kyc-file-hint"
                aria-invalid={fileError ? true : undefined}
                required
              />
              <p id="kyc-file-hint" className="text-xs text-muted-foreground">
                {tFiles('fileHint')}
              </p>
              {file ? (
                <p className="text-xs text-foreground break-all" data-testid="kyc-file-selected">
                  {tFiles('selectedFile', { name: file.name })}
                </p>
              ) : null}
              {fileError ? (
                <p role="alert" data-testid="kyc-file-error" className="text-xs text-destructive">
                  {fileError}
                </p>
              ) : null}
            </div>

            {errorMsg ? (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorMsg}
              </p>
            ) : null}
            {successMsg ? (
              <p
                role="status"
                className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700"
              >
                {successMsg}
              </p>
            ) : null}

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting
                ? progress !== null
                  ? tFiles('uploading', { percent: progress })
                  : t('submitting')
                : t('submitButton')}
            </Button>
            {submitting && progress !== null ? (
              <progress
                value={progress}
                max={100}
                aria-label={tFiles('uploadingLabel')}
                className="h-2 w-full"
              />
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card className="order-1 rounded-xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-primary" />
            <span>{t('myDocumentsTitle')}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {documents.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">{t('emptyDocs')}</p>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                data-testid={`kyc-doc-${doc.documentType}`}
                className={
                  doc.status === 'REJECTED'
                    ? 'rounded-lg border border-destructive bg-destructive/5 p-3 flex items-center justify-between gap-2'
                    : 'rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2'
                }
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-primary break-words">
                    {t(`type${doc.documentType}`)}
                  </p>
                  <p className="font-mono text-xs text-muted-foreground tabular-nums break-all">
                    {t('maskedNumberLabel')}: {doc.documentNumberMasked}
                  </p>
                  {doc.expiresAt ? (
                    <p
                      data-testid={`kyc-expiry-${doc.documentType}`}
                      className={
                        doc.expiry === 'EXPIRED'
                          ? 'text-xs font-medium text-destructive'
                          : doc.expiry === 'EXPIRING_SOON'
                            ? 'text-xs font-medium text-amber-700'
                            : 'text-xs text-muted-foreground'
                      }
                    >
                      {doc.expiry === 'EXPIRED'
                        ? tExp('expiredOn', { date: formatDate(doc.expiresAt) })
                        : tExp('expiresOn', { date: formatDate(doc.expiresAt) })}
                      {doc.expiry === 'EXPIRING_SOON' && doc.status === 'APPROVED'
                        ? ` · ${tExp('badgeExpiringSoon')}`
                        : ''}
                    </p>
                  ) : null}
                  {doc.hasFile ? (
                    <a
                      href={`/api/driver/kyc/documents/${doc.id}/file`}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`kyc-file-link-${doc.id}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      <span>{tFiles('viewMyFile')}</span>
                    </a>
                  ) : (
                    <Badge variant="outline" data-testid={`kyc-legacy-${doc.id}`}>
                      {tFiles('reuploadRequired')}
                    </Badge>
                  )}
                  {doc.rejectionReason ? (
                    <p className="flex items-center gap-1.5 text-xs text-destructive pt-0.5">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {t('rejectionReasonLabel')}: {doc.rejectionReason}
                      </span>
                    </p>
                  ) : null}
                </div>
                <Badge
                  className="shrink-0"
                  variant={
                    doc.status === 'APPROVED'
                      ? 'success'
                      : doc.status === 'REJECTED' || doc.status === 'EXPIRED'
                        ? 'destructive'
                        : 'gold'
                  }
                >
                  {doc.status === 'EXPIRED' ? tExp('badgeExpired') : t(`status${doc.status}`)}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
