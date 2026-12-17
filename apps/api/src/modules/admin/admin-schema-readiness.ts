/**
 * 관리자 런타임 스키마 준비 상태 확인에 필요한 정본 테이블 컬럼과 인덱스 목록.
 * 스키마 변경은 배포 마이그레이션과 빈 DB 부트스트랩이 소유하며 런타임은 준비 상태만 확인한다.
 */
export const ADMIN_READINESS_COLUMNS = {
  creator_profile: ["id", "userId", "displayName", "profile", "payoutChannel", "payoutHandle", "isVerifiedCreator", "createdAt", "updatedAt"],
  monetization_plan: ["id", "code", "name", "description", "intervalDays", "currency", "priceCents", "perks", "isActive", "createdAt", "updatedAt"],
  creator_campaign: ["id", "creatorId", "titleId", "planId", "title", "description", "targetAmountCents", "raisedAmountCents", "isActive", "startsAt", "endsAt", "createdAt", "updatedAt"],
  revenue_ledger: ["id", "payerId", "recipientId", "planId", "campaignId", "kind", "status", "amountCents", "currency", "metadata", "reviewedBy", "reviewedAt", "reviewNote", "settledAt", "createdAt"],
  admin_audit_logs: ["id", "adminId", "adminEmail", "action", "targetType", "targetId", "details", "createdAt"],
  admin_banned_words: ["id", "word", "category", "createdBy", "createdAt"],
  admin_promos: ["id", "code", "discountType", "discountValue", "maxUses", "usedCount", "isActive", "expiresAt", "createdAt"],
  admin_announcements: ["id", "title", "content", "level", "placement", "targetRole", "isActive", "startsAt", "endsAt", "createdBy", "createdAt"],
  admin_security_policies: ["id", "ipAddress", "reason", "action", "createdBy", "createdAt"],
  admin_content_reports: ["id", "reporterId", "targetType", "targetId", "reason", "status", "resolvedBy", "resolvedAt", "resolutionNote", "createdAt"],
} as const;

export const ADMIN_READINESS_INDEXES = [
  ["idx_admin_audit_logs_createdat", "admin_audit_logs"],
  ["idx_admin_audit_logs_action", "admin_audit_logs"],
  ["idx_admin_announcements_active", "admin_announcements"],
  ["idx_admin_reports_status", "admin_content_reports"],
  ["idx_revenue_ledger_createdat", "revenue_ledger"],
  ["idx_revenue_ledger_status_createdat", "revenue_ledger"],
  ["idx_revenue_ledger_reviewedat", "revenue_ledger"],
  ["idx_revenue_ledger_settledat", "revenue_ledger"],
] as const;
