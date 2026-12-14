export {
  createTripDisputeRepo as createTripDispute,
  listMyDisputesRepo as listMyDisputes,
  listAdminDisputesRepo as listAdminDisputes,
  updateAdminDisputeRepo as updateAdminDispute,
  createTripReviewRepo as createTripReview,
  listAdminReviewsRepo as listAdminReviews,
  moderateTripReviewRepo as moderateTripReview,
} from '@/modules/disputes/infrastructure/dispute-repository';
