import type { MemberRole, MemberStatus } from "../admin-console-model";

export interface MemberRow {
  id: string;
  name: string | null;
  email: string | null;
  role: MemberRole;
  status: MemberStatus;
  isTestAccount?: boolean | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  deletedAt: string | null;
  createdAt: string | null;
  postCount: number;
  reviewCount: number;
}

export interface MemberListResponse {
  items: MemberRow[];
  meta: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
    generatedAt: string;
  };
}

export interface MemberDetails {
  user: {
    id: string;
    name: string | null;
    email: string | null;
    role: MemberRole;
    status: MemberStatus;
    isTestAccount?: boolean | null;
    suspendedAt: string | null;
    suspensionReason: string | null;
    deletedAt: string | null;
    createdAt: string | null;
    bio: string | null;
  };
  identity: {
    linkedProviders: string[];
    mergedIntoUserId: string | null;
    mergeHistory: Array<{
      id: string;
      sourceUserId: string;
      targetUserId: string | null;
      status: string;
      summary: Record<string, unknown> | null;
      createdAt: string | null;
      completedAt: string | null;
    }>;
  };
  activity: {
    reviewsCount: number;
    fanPostsCount: number;
    ratingsCount: number;
    totalPaidCents: number;
  };
}

export type PendingMemberAction =
  | { kind: "role"; member: MemberRow; role: MemberRole }
  | { kind: "status"; member: MemberRow; status: "active" | "suspended" }
  | { kind: "delete"; member: MemberRow }
  | { kind: "bulk"; memberIds: string[]; status: "active" | "suspended" };

export const MEMBER_ROLE_TONE: Record<MemberRole, string> = {
  admin: "bg-accent/15 text-accent",
  operator: "bg-good/15 text-good",
  creator: "bg-warn/15 text-warn",
  user: "bg-raised/70 text-fg-3",
};

export const MEMBER_STATUS_TONE: Record<MemberStatus, string> = {
  active: "bg-good/15 text-good",
  suspended: "bg-warn/15 text-warn",
  deleted: "bg-bad/15 text-bad",
  merged: "bg-cool/15 text-cool",
};

export const formatMemberDate = (value: string | null): string =>
  value ? new Date(value).toLocaleString() : "—";
