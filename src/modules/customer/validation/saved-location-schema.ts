import { z } from 'zod';
import {
  serviceCitySchema,
  serviceStateSchema,
  isServicePinCode,
  SERVICE_CITY_ERROR,
} from '@/config/service-area';
import {
  areCoordinatesValid,
  isValidPostalCodeForCountry,
} from '@/modules/customer/domain/saved-location';

const savedLocationBaseSchema = z
  .object({
    label: z.enum(['HOME', 'WORK', 'OTHER']).default('HOME'),
    customLabel: z.string().trim().max(60).nullable().optional(),
    contactName: z.string().trim().max(100).nullable().optional(),
    contactMobile: z.string().trim().min(10).max(16).nullable().optional(),
    addressLine1: z.string().trim().min(3, 'Address line 1 is required').max(200),
    addressLine2: z.string().trim().max(200).nullable().optional(),
    landmark: z.string().trim().max(120).nullable().optional(),
    area: z.string().trim().max(100).nullable().optional(),
    city: serviceCitySchema,
    district: z.string().trim().max(80).nullable().optional(),
    state: serviceStateSchema,
    pinCode: z.string().trim().max(12).nullable().optional(),
    country: z.string().trim().min(2).max(2).default('IN'),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const createSavedLocationSchema = savedLocationBaseSchema
  .refine((data) => isServicePinCode(data.pinCode), {
    message: SERVICE_CITY_ERROR,
    path: ['pinCode'],
  })
  .refine(
    (data) => {
      if (!data.pinCode) return true;
      return isValidPostalCodeForCountry(data.pinCode, data.country);
    },
    { message: 'Invalid PIN / postal code for the selected country', path: ['pinCode'] }
  )
  .refine((data) => areCoordinatesValid(data.latitude, data.longitude), {
    message: 'Both latitude and longitude must be valid numbers provided together',
    path: ['latitude'],
  });

export const updateSavedLocationSchema = savedLocationBaseSchema
  .partial()
  .strict()
  .refine((data) => isServicePinCode(data.pinCode), {
    message: SERVICE_CITY_ERROR,
    path: ['pinCode'],
  })
  .refine(
    (data) => {
      if (!data.pinCode) return true;
      return isValidPostalCodeForCountry(data.pinCode, data.country ?? 'IN');
    },
    { message: 'Invalid PIN / postal code for the selected country', path: ['pinCode'] }
  )
  .refine((data) => areCoordinatesValid(data.latitude, data.longitude), {
    message: 'Both latitude and longitude must be valid numbers provided together',
    path: ['latitude'],
  });

export type CreateSavedLocationInput = z.infer<typeof createSavedLocationSchema>;
export type UpdateSavedLocationInput = z.infer<typeof updateSavedLocationSchema>;
