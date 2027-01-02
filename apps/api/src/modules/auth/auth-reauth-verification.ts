import {
  BadRequestException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { Request, Response } from "express";

import { db, users } from "../../platform/database";
import type { UpstashCoordinationPort } from "../../platform/adapters/upstash-coordination/upstash-coordination.port";
import {
  hashPassword,
  isPasswordVerificationInputBounded,
  verifyPassword,
} from "../../server/password";
import { signSession } from "../../server/session";
import {
  ensureUserLifecycleSchema,
  getUserAuthBlock,
  normalizeSessionVersion,
} from "../../server/user-lifecycle";
import { applyAuthSessionCookie } from "../../session-cookie";
import { resolveAuthClientIp, type AuthClientIpPolicy } from "./auth-client-ip";
import {
  AUTH_RATE_LIMIT_POLICIES,
  AUTH_RATE_LIMIT_WINDOW_MS,
  createAuthRateLimitSubjectFingerprint,
  type AuthRateLimitAction,
  type AuthRateLimitSubjectKind,
  type LocalAuthRateLimiter,
} from "./auth-rate-limit";
import { assertSsoPasswordLoginAllowed } from "./auth-sso-password-guard";
import { authRateLimitExceeded } from "./auth.controller.helpers";

export async function enforceAuthRateLimit(params: {
  action: AuthRateLimitAction;
  req: Request;
  clientIpPolicy: AuthClientIpPolicy;
  rateLimitDistributed: boolean;
  localLimiter: LocalAuthRateLimiter;
  coordination?: UpstashCoordinationPort | null;
  secondarySubject?: string;
  secondaryKind?: Exclude<AuthRateLimitSubjectKind, "ip">;
}): Promise<void> {
  const {
    action,
    req,
    clientIpPolicy,
    rateLimitDistributed,
    localLimiter,
    coordination,
    secondarySubject,
    secondaryKind = "account",
  } = params;
  const policy = AUTH_RATE_LIMIT_POLICIES[action];
  const sourceIp = resolveAuthClientIp(req, clientIpPolicy);
  const subjects: Array<{
    kind: AuthRateLimitSubjectKind;
    value: string;
  }> = [{ kind: "ip", value: sourceIp }];
  if (secondarySubject?.trim()) {
    subjects.push({ kind: secondaryKind, value: secondarySubject.trim() });
  }

  for (const subject of subjects) {
    const fingerprint = createAuthRateLimitSubjectFingerprint(
      action,
      subject.value,
      subject.kind,
    );
    if (!rateLimitDistributed) {
      const decision = localLimiter.consume(
        fingerprint,
        policy.limit,
        AUTH_RATE_LIMIT_WINDOW_MS,
      );
      if (decision.status === "rate-limited") throw authRateLimitExceeded();
      if (decision.status === "saturated") {
        throw new ServiceUnavailableException({
          error: "인증 요청 한도 검증 용량이 일시적으로 부족해요.",
        });
      }
      continue;
    }

    if (!coordination) {
      throw new ServiceUnavailableException({
        error: "인증 요청 한도 검증 인프라가 준비되지 않았어요. 잠시 후 다시 시도해 주세요.",
      });
    }
    try {
      const decision = await coordination.consumeRateLimit({
        scope: "auth",
        subjectFingerprint: fingerprint,
        maximumRequests: policy.limit,
        windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
      });
      if (!decision.accepted) throw authRateLimitExceeded();
    } catch (error: unknown) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException({
        error: "인증 요청 한도 검증 인프라가 일시적으로 응답하지 않아요.",
      });
    }
  }
}

export async function reauthenticateWithPassword(params: {
  userId: string;
  password: string;
  response: Response;
  ssoPasswordGuard?: (userId: string) => Promise<boolean>;
}): Promise<{ ok: true; authenticatedAt: string }> {
  const { userId, password, response, ssoPasswordGuard } = params;
  await ensureUserLifecycleSchema();
  if (!isPasswordVerificationInputBounded(password)) {
    throw new BadRequestException({ error: "비밀번호를 확인해 주세요." });
  }
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) {
    throw new UnauthorizedException({ error: "다시 로그인해 주세요." });
  }
  const block = getUserAuthBlock(user);
  if (block) throw new HttpException({ error: block }, HttpStatus.FORBIDDEN);
  if (!user.passwordHash) {
    throw new HttpException(
      {
        code: "password_not_set",
        error: "비밀번호가 없는 계정이에요. 로그인 제공자로 다시 로그인해 주세요.",
      },
      HttpStatus.CONFLICT,
    );
  }
  await assertSsoPasswordLoginAllowed(user.id, ssoPasswordGuard);
  const credential = await verifyPassword(password, user.passwordHash);
  if (!credential.valid) {
    throw new HttpException(
      { error: "비밀번호를 확인해 주세요." },
      HttpStatus.UNAUTHORIZED,
    );
  }
  if (credential.needsRehash) {
    const upgradedHash = await hashPassword(password);
    await db
      .update(users)
      .set({ passwordHash: upgradedHash })
      .where(and(
        eq(users.id, user.id),
        eq(users.passwordHash, user.passwordHash),
      ));
  }
  const authenticatedAt = Date.now();
  const token = signSession(
    user.id,
    normalizeSessionVersion(user.sessionVersion),
    authenticatedAt,
    { authenticatedAt },
  );
  applyAuthSessionCookie(response, token);
  return { ok: true, authenticatedAt: new Date(authenticatedAt).toISOString() };
}
