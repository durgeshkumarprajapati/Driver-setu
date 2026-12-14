import type { CustomerPreferencesDto } from '@/modules/customer/domain/customer-preferences';
import {
  getCustomerPreferencesByUserId,
  updateCustomerPreferencesByUserId,
} from '@/modules/customer/infrastructure/customer-repository';
import type { UpdateCustomerPreferencesInput } from '@/modules/customer/validation/customer-preferences-schema';

export async function getCustomerPreferences(userId: string): Promise<CustomerPreferencesDto> {
  return getCustomerPreferencesByUserId(userId);
}

export async function updateCustomerPreferences(
  userId: string,
  input: UpdateCustomerPreferencesInput
): Promise<CustomerPreferencesDto> {
  return updateCustomerPreferencesByUserId(userId, input);
}
