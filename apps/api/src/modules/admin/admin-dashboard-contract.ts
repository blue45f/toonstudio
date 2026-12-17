export type DashboardResponse = {
  updatedAt: string;
  users: {
    total: number;
    activeLast7d: number;
    activeLast30d: number;
    admins: number;
    creators: number;
  };
  community: {
    fanPosts: number;
    fanReplies: number;
    reviewReplies: number;
    reviews: number;
    userActivity: number;
  };
  monetization: {
    planCount: number;
    activePlanCount: number;
    campaignCount: number;
    revenuePendingCents: number;
    revenueApprovedCents: number;
    revenuePaidCents: number;
    revenueRejectedCents: number;
    revenueRevokedCents: number;
    pendingEvents: number;
    approvedEvents: number;
    paidEvents: number;
    rejectedEvents: number;
    revokedEvents: number;
    periodDays: number;
  };
  currency: string;
};
