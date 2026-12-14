import type { CustomerProfileDto } from '@/modules/customer/domain/customer-profile';
import {
  getCustomerProfileByUserId,
  updateCustomerProfileByUserId,
} from '@/modules/customer/infrastructure/customer-repository';
import type { UpdateCustomerProfileInput } from '@/modules/customer/validation/customer-schema';

export async function getCustomerProfile(userId: string): Promise<CustomerProfileDto> {
  return getCustomerProfileByUserId(userId);
}

export async function updateCustomerProfile(
  userId: string,
  input: UpdateCustomerProfileInput
): Promise<CustomerProfileDto> {
  return updateCustomerProfileByUserId(userId, input);
}
