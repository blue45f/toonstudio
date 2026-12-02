/**
 * monetization.routes.tsx
 *
 * 수익화 4종 라우트: 수익 대시보드, 얼리 액세스, 멤버십.
 */
import { defineAppRoutes } from "../app-route-definition";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const CreatorRevenueDashboardPage = lazyRetry(
  () => import("@/domains/monetization/revenue/pages/CreatorRevenueDashboardPage").then((m) => ({ default: m.CreatorRevenueDashboardPage })),
  "CreatorRevenueDashboardPage",
);
const CreatorEarlyAccessPage = lazyRetry(
  () => import("@/domains/monetization/paywall/pages/CreatorEarlyAccessPage").then((m) => ({ default: m.CreatorEarlyAccessPage })),
  "CreatorEarlyAccessPage",
);
const CreatorMembershipPage = lazyRetry(
  () => import("@/domains/monetization/membership/pages/CreatorMembershipPage").then((m) => ({ default: m.CreatorMembershipPage })),
  "CreatorMembershipPage",
);
const MyMembershipsPage = lazyRetry(
  () => import("@/domains/monetization/membership/pages/MyMembershipsPage").then((m) => ({ default: m.MyMembershipsPage })),
  "MyMembershipsPage",
);

export const monetizationRoutes = defineAppRoutes([
  { id: "monetization-creator-revenue", path: "/creator/revenue", element: <CreatorRevenueDashboardPage /> },
  { id: "monetization-creator-early-access", path: "/creator/early-access", element: <CreatorEarlyAccessPage /> },
  { id: "monetization-creator-membership", path: "/creator/membership", element: <CreatorMembershipPage /> },
  { id: "monetization-my-memberships", path: "/memberships", element: <MyMembershipsPage /> },
]);
