import { z } from 'zod';

export const createVehicleSchema = z
  .object({
    nickname: z.string().trim().min(2, 'Vehicle nickname is required').max(60),
    makeModel: z.string().trim().min(2, 'Make & model is required').max(80),
    registrationNumber: z.string().trim().min(6).max(20),
    transmission: z.enum(['MANUAL', 'AUTOMATIC']),
    category: z.enum(['HATCHBACK', 'SEDAN', 'SUV', 'LUXURY']),
    fuelType: z.enum(['PETROL', 'DIESEL', 'CNG', 'ELECTRIC', 'HYBRID']).default('PETROL'),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const updateVehicleSchema = createVehicleSchema.partial().strict();

export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export type UpdateVehicleInput = z.infer<typeof updateVehicleSchema>;
