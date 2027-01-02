import { and, eq, sql } from "drizzle-orm";

import { sessions, users } from "../../platform/database";
import { AGE_CONFIRMATION_POLICY_VERSION } from "./age-confirmation";
import { consumeAuthOneTimeToken } from "./auth-one-time-token";

/** Consume the verification link, set the mailbox owner's password and revoke prior sessions atomically. */
export function confirmAuthEmailPassword(rawToken: string, passwordHash: string): Promise<string | null> {
  return consumeAuthOneTimeToken(
    "verify-email",
    rawToken,
    async (transaction, userId) => {
      const [updated] = await transaction
        .update(users)
        .set({
          emailVerified: new Date(),
          passwordHash,
          // 가입 신청 때 기록이 있으면 그대로 두고, 없으면 인증 확정 시점으로 남긴다.
          ageConfirmedAt: sql`coalesce(${users.ageConfirmedAt}, now())`,
          agePolicyVersion: sql`coalesce(${users.agePolicyVersion}, ${AGE_CONFIRMATION_POLICY_VERSION})`,
          sessionVersion: sql<number>`${users.sessionVersion} + 1`,
        })
        .where(and(eq(users.id, userId), eq(users.status, "active")))
        .returning({ id: users.id });
      if (!updated) return null;
      await transaction.delete(sessions).where(eq(sessions.userId, userId));
      return updated.id;
    },
  );
}
