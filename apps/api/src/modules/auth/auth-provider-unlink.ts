import {
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";

import { accounts, db, sessions, users } from "../../platform/database";
import type { OAuthProviderId } from "../../server/oauth";
import {
  getUserAuthBlock,
  normalizeSessionVersion,
} from "../../server/user-lifecycle";
import { revokeAppleRefreshTokenForSubject } from "./apple-refresh-token";

/**
 * 로그인 수단 연결 해제. 마지막 수단은 해제할 수 없고, 해제하면
 * 세션 버전을 올려 모든 기기에서 로그아웃시킨다. Apple 연결을 끊을
 * 때는 저장된 refresh token으로 Apple 쪽 인가도 해지한다. 해지
 * 실패는 해제를 되돌리지 않고 상태 기록·워커 재시도에 맡긴다.
 */
export async function unlinkProviderAccount(
  userId: string,
  provider: OAuthProviderId,
): Promise<{ changed: boolean; sessionVersion: number }> {
  const result = await db.transaction(async (transaction) => {
    const [user] = await transaction
      .select({
        passwordHash: users.passwordHash,
        status: users.status,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user || getUserAuthBlock(user)) {
      throw new UnauthorizedException({ error: "다시 로그인해 주세요." });
    }
    const links = await transaction
      .select({
        provider: accounts.provider,
        providerAccountId: accounts.providerAccountId,
      })
      .from(accounts)
      .where(eq(accounts.userId, userId));
    const target = links.find((entry) => entry.provider === provider);
    if (!target) {
      return {
        changed: false,
        sessionVersion: normalizeSessionVersion(user.sessionVersion),
        appleSubject: null as string | null,
      };
    }
    const methodCount = links.length + (user.passwordHash ? 1 : 0);
    if (methodCount <= 1) {
      throw new HttpException(
        {
          code: "LAST_LOGIN_METHOD",
          error: "마지막 로그인 수단은 해제할 수 없어요. 다른 로그인 수단을 먼저 연결해 주세요.",
        },
        HttpStatus.CONFLICT,
      );
    }
    await transaction
      .delete(accounts)
      .where(and(
        eq(accounts.userId, userId),
        eq(accounts.provider, provider),
      ));
    const [updated] = await transaction
      .update(users)
      .set({ sessionVersion: sql<number>`${users.sessionVersion} + 1` })
      .where(eq(users.id, userId))
      .returning({ sessionVersion: users.sessionVersion });
    await transaction.delete(sessions).where(eq(sessions.userId, userId));
    return {
      changed: true,
      sessionVersion: normalizeSessionVersion(updated?.sessionVersion),
      appleSubject: provider === "apple" ? target.providerAccountId : null,
    };
  });

  if (result.changed && result.appleSubject) {
    await revokeAppleRefreshTokenForSubject(result.appleSubject);
  }
  return { changed: result.changed, sessionVersion: result.sessionVersion };
}
