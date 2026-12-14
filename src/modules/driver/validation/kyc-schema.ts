import { z } from 'zod';
import { isExpiryRequired, parseExpiryDate } from '@/modules/driver/domain/document-expiry';

/** YYYY-MM-DD, a real date, today (IST) or later, at most 20 years ahead. */
export const expiryDateSchema = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    const r = parseExpiryDate(value, new Date());
    if (!r.ok) {
      ctx.addIssue({
        code: 'custom',
        message:
          r.issue === 'INVALID'
            ? 'Expiry date must be a valid date (YYYY-MM-DD)'
            : r.issue === 'IN_PAST'
              ? 'Expiry date cannot be in the past'
              : 'Expiry date cannot be more than 20 years ahead',
      });
    }
  });

/** Text fields of the multipart upload. The file itself is validated by content (magic bytes), not by this schema. */
export const submitKycDocumentSchema = z
  .object({
    documentType: z.enum([
      'DRIVING_LICENSE',
      'IDENTITY_PROOF',
      'ADDRESS_PROOF',
      'POLICE_CLEARANCE',
    ]),
    documentNumber: z.string().trim().min(4, 'Document reference number is required').max(40),
    /** Expiry date printed on the document. Required for a driving licence. */
    expiresAt: expiryDateSchema.optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (isExpiryRequired(d.documentType) && !d.expiresAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'Expiry date is required for a driving licence',
      });
    }
  });

export type SubmitKycDocumentInput = z.infer<typeof submitKycDocumentSchema>;
