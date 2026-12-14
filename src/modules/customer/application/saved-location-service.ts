import type { SavedLocationDto } from '@/modules/customer/domain/saved-location';
import {
  createSavedLocationForUser,
  deleteSavedLocationForUser,
  getSavedLocationForUser,
  listSavedLocationsForUser,
  setDefaultSavedLocationForUser,
  updateSavedLocationForUser,
} from '@/modules/customer/infrastructure/saved-location-repository';
import type {
  CreateSavedLocationInput,
  UpdateSavedLocationInput,
} from '@/modules/customer/validation/saved-location-schema';

export async function listCustomerSavedLocations(userId: string): Promise<SavedLocationDto[]> {
  return listSavedLocationsForUser(userId);
}

export async function getCustomerSavedLocation(
  userId: string,
  locationId: string
): Promise<SavedLocationDto> {
  return getSavedLocationForUser(userId, locationId);
}

export async function createCustomerSavedLocation(
  userId: string,
  input: CreateSavedLocationInput
): Promise<SavedLocationDto> {
  return createSavedLocationForUser(userId, input);
}

export async function updateCustomerSavedLocation(
  userId: string,
  locationId: string,
  input: UpdateSavedLocationInput
): Promise<SavedLocationDto> {
  return updateSavedLocationForUser(userId, locationId, input);
}

export async function deleteCustomerSavedLocation(
  userId: string,
  locationId: string
): Promise<void> {
  return deleteSavedLocationForUser(userId, locationId);
}

export async function setDefaultCustomerSavedLocation(
  userId: string,
  locationId: string
): Promise<SavedLocationDto> {
  return setDefaultSavedLocationForUser(userId, locationId);
}
