/**
 * membership/index.ts
 *
 * 팬 멤버십(월 구독 티어) 도메인 공개 API.
 */
import { registerRevenueSourceProvider } from "../revenue/revenue-registry";
import { membershipRevenueProvider } from "./models/membership-revenue-provider";

export {
  MAX_TIERS_PER_CREATOR,
  MEMBERSHIP_PERKS,
  MEMBERSHIP_PERK_IDS,
  TIER_DESCRIPTION_MAX_LENGTH,
  TIER_NAME_MAX_LENGTH,
  TIER_PRICE_MAX_KRW,
  TIER_PRICE_MIN_KRW,
  canViewMembershipPost,
  formatMembershipKrw,
  isMemberOfCreator,
  isSubscriptionActive,
  nextBillingDate,
  sumMonthlyRecurring,
  validateTierInput,
} from "./models/membership-model";
export type {
  MembershipPerk,
  MembershipPost,
  MembershipSubscription,
  MembershipTier,
  NewTierInput,
  SubscriptionStatus,
} from "./models/membership-model";
export {
  MEMBERSHIP_STORE_EVENT,
  MembershipStoreWriteError,
  cancelSubscription,
  createMembershipPost,
  createTier,
  getTier,
  listMembershipPosts,
  listSubscriptions,
  listSubscriptionsByCreator,
  listSubscriptionsByMember,
  listTiers,
  listTiersByCreator,
  subscribeMembershipStore,
  subscribeToTier,
  updateTier,
} from "./models/membership-store";
export {
  assignTeamSubscriptionTier,
  cancelTeamSubscription,
  confirmMembershipSubscriptionPayment,
  createMembershipSubscriptionOrder,
  getTeamSubscriptionStatus,
  listTeamSubscriptionCharges,
  listTeamSubscriptionTiers,
  membershipApiErrorMessage,
  recordTeamSubscriptionLedgerCharge,
  setTeamSubscriptionStatus,
  teamSubscriptionStatusMessage,
  teamSubscriptionTierSummary,
} from "./membership-api";
export type {
  MembershipSubscriptionOrder,
  MembershipSubscriptionOrderRequest,
  TeamSubscriptionBillingMode,
  TeamSubscriptionCharge,
  TeamSubscriptionStatus,
  TeamSubscriptionStatusValue,
  TeamSubscriptionTier,
  TeamSubscriptionTierId,
} from "./membership-api";
export { MembershipTierEditor } from "./components/MembershipTierEditor";
export { MembershipTierCard } from "./components/MembershipTierCard";
export { MembershipJoinDialog } from "./components/MembershipJoinDialog";
export { MyMembershipCard } from "./components/MyMembershipCard";
export { CreatorMembershipPage } from "./pages/CreatorMembershipPage";
export { MyMembershipsPage } from "./pages/MyMembershipsPage";
export { membershipRevenueProvider } from "./models/membership-revenue-provider";

// 수익원 레지스트리에 멤버십 제공자를 등록한다 (수익 대시보드 집계용).
registerRevenueSourceProvider(membershipRevenueProvider);
