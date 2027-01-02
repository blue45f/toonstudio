import { eq } from "drizzle-orm";

import { db, users } from "../../platform/database";
import { normalizePersistedAuthRole } from "./admin-roles";
import {
  allowsSyntheticDemoSession,
  ensureUserLifecycleSchema,
  isActivePersistedSessionUser,
} from "../../server/user-lifecycle";

export type AuthSessionRole = "admin" | "creator" | "operator" | "user";

export interface AuthSessionUser {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: AuthSessionRole;
}

const DEMO_SESSION_USERS: Readonly<Record<string, Omit<AuthSessionUser, "id">>> = {
  "demo-google": {
    name: "구글 데모 사용자",
    email: "demo.google@webdex.local",
    image: null,
    role: "user",
  },
  "demo-kakao": {
    name: "카카오 데모 사용자",
    email: "demo.kakao@webdex.local",
    image: null,
    role: "user",
  },
  "demo-naver": {
    name: "네이버 데모 사용자",
    email: "demo.naver@webdex.local",
    image: null,
    role: "user",
  },
};

/**
 * Resolves the public user projection for an already verified session id.
 *
 * The session middleware remains the credential boundary. This second lookup
 * deliberately returns only profile fields that the browser may hydrate and
 * rechecks lifecycle status to close the small suspend/delete race between
 * middleware authentication and controller execution.
 *
 * 권한은 변경 가능한 이메일이 아니라 DB에 저장된 role만 신뢰한다.
 */
export async function resolveAuthSessionUser(
  userId: string,
): Promise<AuthSessionUser | null> {
  if (allowsSyntheticDemoSession(userId) && Object.hasOwn(DEMO_SESSION_USERS, userId)) {
    const demo = DEMO_SESSION_USERS[userId];
    if (demo) return { id: userId, ...demo };
  }

  await ensureUserLifecycleSchema();
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      image: users.image,
      role: users.role,
      status: users.status,
      mergedIntoUserId: users.mergedIntoUserId,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user || !isActivePersistedSessionUser(user)) return null;

  const role = normalizeAuthSessionRole(user.role);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    role,
  };
}

export function normalizeAuthSessionRole(
  value: string | null | undefined,
): AuthSessionRole {
  return normalizePersistedAuthRole(value);
}
