import { createHmac } from "node:crypto";

import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";
import { z } from "zod";

import { rateLimit } from "@toonstudio/contracts/rate-limit";
import {
  STUDIO_VOICE_TURN_CLOUDFLARE_MONTHLY_FREE_TIER_GB,
  STUDIO_VOICE_TURN_DEFAULT_MONTHLY_FREE_CAP_GB,
  STUDIO_VOICE_TURN_FREE_TIER_MAX_TTL_SECONDS,
  STUDIO_VOICE_TURN_MAX_MONTHLY_FREE_CAP_GB,
  StudioVoiceIcePolicyResponseSchema,
  StudioVoiceIceUrlSchema,
  StudioVoiceTurnQuotaGuardSchema,
  type StudioVoiceIcePolicyResponse,
  type StudioVoiceTurnQuotaGuard,
} from "@toonstudio/contracts/studio-voice-ice-policy-contract";

import { CreatorService } from "./creator.service";

const STUDIO_VOICE_ICE_MAX_URLS_PER_KIND = 8;
const STUDIO_VOICE_TURN_MIN_SHARED_SECRET_BYTES = 32;
const STUDIO_VOICE_TURN_MIN_TTL_SECONDS = 60;
const STUDIO_VOICE_TURN_DEFAULT_TTL_SECONDS = 600;
/**
 * Cloudflare Calls TURN 월 무료 구간은 1,000 GB(이후 $0.05/GB).
 * 10진 GB(1e9 B) 환산은 GiB(2^30 B)보다 보수적이므로 한도 도달을 먼저 차단해
 * 초과 과금 0원을 수학적으로 보장한다.
 */
export const STUDIO_VOICE_BYTES_PER_GB = 1_000_000_000;

/** STUN 미설정 시 기본값. 100% 무제한 무료 Cloudflare STUN이다. */
export const STUDIO_VOICE_DEFAULT_STUN_URL = "stun:stun.cloudflare.com:3478";

export const STUDIO_VOICE_TURN_MONTHLY_FREE_TIER_GB =
  STUDIO_VOICE_TURN_CLOUDFLARE_MONTHLY_FREE_TIER_GB;
export const STUDIO_VOICE_TURN_DEFAULT_FREE_CAP_GB =
  STUDIO_VOICE_TURN_DEFAULT_MONTHLY_FREE_CAP_GB;
export const STUDIO_VOICE_TURN_MAX_FREE_CAP_GB =
  STUDIO_VOICE_TURN_MAX_MONTHLY_FREE_CAP_GB;
export const STUDIO_VOICE_TURN_MAX_FREE_TIER_TTL_SECONDS =
  STUDIO_VOICE_TURN_FREE_TIER_MAX_TTL_SECONDS;

export type StudioVoiceIceMediaKind = "voice" | "screen-share";

const OptionalEnvironmentStringSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined),
  z.string().optional()
);

/**
 * 무료 한도 STUN/TURN 0원 방어 환경 설정 스키마.
 * - STUN(`stun:stun.cloudflare.com:3478`)은 무제한 무료 우선 경로다.
 * - TURN은 기본 800 GB/월(무료 1,000 GB의 80%, 최대 950 GB 클램프),
 *   단기 자격 TTL 최대 900초(15분), 사용량 미확인/한도 도달 시 자동 STUN 강등(fail-closed)을 강제한다.
 */
const StudioVoiceIceEnvironmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    STUDIO_VOICE_STUN_URLS: OptionalEnvironmentStringSchema,
    STUDIO_VOICE_TURN_URLS: OptionalEnvironmentStringSchema,
    STUDIO_VOICE_TURN_SHARED_SECRET: OptionalEnvironmentStringSchema,
    STUDIO_VOICE_TURN_TTL_SECONDS: OptionalEnvironmentStringSchema,
    STUDIO_VOICE_TURN_FREE_TIER_ONLY: OptionalEnvironmentStringSchema,
    STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB: OptionalEnvironmentStringSchema,
    STUDIO_VOICE_TURN_MONTHLY_USED_GB: OptionalEnvironmentStringSchema,
    STUDIO_VOICE_TURN_MONTHLY_USED_BYTES: OptionalEnvironmentStringSchema,
  })
  .strict();

export interface StudioVoiceIceConfiguration {
  readonly stunUrls: readonly string[];
  readonly turnUrls: readonly string[];
  readonly turnSharedSecret: string | null;
  readonly turnConfigAttempted: boolean;
  readonly turnConfigValid: boolean;
  readonly turnFreeTierOnly: boolean;
  readonly turnMonthlyFreeCapGb: number;
  readonly turnTtlSeconds: number;
  readonly trackedMonthlyRelayBytes: number | null;
  readonly production: boolean;
}

export const STUDIO_VOICE_ICE_CONFIGURATION = Symbol(
  "STUDIO_VOICE_ICE_CONFIGURATION"
);

function parseStunUrls(value: string | undefined): readonly string[] {
  if (!value) return [];
  const urls = [...new Set(value.split(/[\s,]+/u).map((url) => url.trim()).filter(Boolean))];
  if (urls.length > STUDIO_VOICE_ICE_MAX_URLS_PER_KIND) {
    throw new Error(`Studio STUN 주소는 최대 ${STUDIO_VOICE_ICE_MAX_URLS_PER_KIND}개까지 설정할 수 있어요.`);
  }
  for (const url of urls) {
    StudioVoiceIceUrlSchema.parse(url);
    if (!/^(?:stun|stuns):/i.test(url)) {
      throw new Error("STUDIO_VOICE_STUN_URLS에 stun: 계열이 아닌 주소가 포함되어 있어요.");
    }
  }
  return Object.freeze(urls);
}

function parseTurnUrlsFailClosed(value: string | undefined): readonly string[] | null {
  if (!value) return [];
  const urls = [...new Set(value.split(/[\s,]+/u).map((url) => url.trim()).filter(Boolean))];
  if (urls.length === 0 || urls.length > STUDIO_VOICE_ICE_MAX_URLS_PER_KIND) {
    return null;
  }
  for (const url of urls) {
    const parsed = StudioVoiceIceUrlSchema.safeParse(url);
    if (!parsed.success || !/^(?:turn|turns):/i.test(parsed.data)) {
      return null;
    }
  }
  return Object.freeze(urls);
}

function parseBooleanFlag(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) return defaultValue;
  const normalized = value.toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return defaultValue;
}

function parseMonthlyFreeCapGb(value: string | undefined): number {
  if (value === undefined) return STUDIO_VOICE_TURN_DEFAULT_FREE_CAP_GB;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    // 비정상·음수 한도 입력은 fail-closed(0 GB)로 TURN 발급을 완전히 차단한다.
    return 0;
  }
  return Number(Math.min(STUDIO_VOICE_TURN_MAX_FREE_CAP_GB, parsed).toFixed(4));
}

function parseClampedTurnTtlSeconds(value: string | undefined): number {
  if (value === undefined) return STUDIO_VOICE_TURN_DEFAULT_TTL_SECONDS;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return STUDIO_VOICE_TURN_DEFAULT_TTL_SECONDS;
  }
  return Math.max(
    STUDIO_VOICE_TURN_MIN_TTL_SECONDS,
    Math.min(STUDIO_VOICE_TURN_MAX_FREE_TIER_TTL_SECONDS, Math.floor(parsed))
  );
}

function parseTrackedMonthlyRelayBytes(
  usedBytesRaw: string | undefined,
  usedGbRaw: string | undefined
): number | null {
  if (usedBytesRaw !== undefined) {
    const parsed = Number(usedBytesRaw);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.ceil(parsed);
  }
  if (usedGbRaw !== undefined) {
    const parsed = Number(usedGbRaw);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.ceil(parsed * STUDIO_VOICE_BYTES_PER_GB);
  }
  return null;
}

function isStrongTurnSharedSecret(secret: string | undefined): secret is string {
  if (!secret) return false;
  return Buffer.byteLength(secret, "utf8") >= STUDIO_VOICE_TURN_MIN_SHARED_SECRET_BYTES;
}

export function resolveStudioVoiceIceConfiguration(
  environment: NodeJS.ProcessEnv
): StudioVoiceIceConfiguration {
  const parsed = StudioVoiceIceEnvironmentSchema.parse({
    NODE_ENV: environment.NODE_ENV,
    STUDIO_VOICE_STUN_URLS: environment.STUDIO_VOICE_STUN_URLS,
    STUDIO_VOICE_TURN_URLS: environment.STUDIO_VOICE_TURN_URLS,
    STUDIO_VOICE_TURN_SHARED_SECRET: environment.STUDIO_VOICE_TURN_SHARED_SECRET,
    STUDIO_VOICE_TURN_TTL_SECONDS: environment.STUDIO_VOICE_TURN_TTL_SECONDS,
    STUDIO_VOICE_TURN_FREE_TIER_ONLY: environment.STUDIO_VOICE_TURN_FREE_TIER_ONLY,
    STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB:
      environment.STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB,
    STUDIO_VOICE_TURN_MONTHLY_USED_GB: environment.STUDIO_VOICE_TURN_MONTHLY_USED_GB,
    STUDIO_VOICE_TURN_MONTHLY_USED_BYTES:
      environment.STUDIO_VOICE_TURN_MONTHLY_USED_BYTES,
  });
  const configuredStunUrls = parseStunUrls(parsed.STUDIO_VOICE_STUN_URLS);
  const turnConfigAttempted = Boolean(
    parsed.STUDIO_VOICE_TURN_URLS || parsed.STUDIO_VOICE_TURN_SHARED_SECRET
  );
  const parsedTurnUrls = parseTurnUrlsFailClosed(parsed.STUDIO_VOICE_TURN_URLS);
  const hasStrongSecret = isStrongTurnSharedSecret(parsed.STUDIO_VOICE_TURN_SHARED_SECRET);
  const turnConfigValid = Boolean(
    turnConfigAttempted &&
      parsedTurnUrls !== null &&
      parsedTurnUrls.length > 0 &&
      hasStrongSecret
  );

  return Object.freeze({
    stunUrls:
      configuredStunUrls.length > 0
        ? configuredStunUrls
        : Object.freeze([STUDIO_VOICE_DEFAULT_STUN_URL]),
    turnUrls: turnConfigValid && parsedTurnUrls ? parsedTurnUrls : Object.freeze([]),
    turnSharedSecret:
      turnConfigValid && parsed.STUDIO_VOICE_TURN_SHARED_SECRET
        ? parsed.STUDIO_VOICE_TURN_SHARED_SECRET
        : null,
    turnConfigAttempted,
    turnConfigValid,
    turnFreeTierOnly: parseBooleanFlag(parsed.STUDIO_VOICE_TURN_FREE_TIER_ONLY, true),
    turnMonthlyFreeCapGb: parseMonthlyFreeCapGb(
      parsed.STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB
    ),
    turnTtlSeconds: parseClampedTurnTtlSeconds(parsed.STUDIO_VOICE_TURN_TTL_SECONDS),
    trackedMonthlyRelayBytes: parseTrackedMonthlyRelayBytes(
      parsed.STUDIO_VOICE_TURN_MONTHLY_USED_BYTES,
      parsed.STUDIO_VOICE_TURN_MONTHLY_USED_GB
    ),
    production: parsed.NODE_ENV === "production",
  });
}

function bytesToTrackedGb(bytes: number | null | undefined): number | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  return Number((bytes / STUDIO_VOICE_BYTES_PER_GB).toFixed(6));
}

function safeSafetyCeilingGb(rawCapGb: number): number {
  if (!Number.isFinite(rawCapGb) || rawCapGb < 0) return 0;
  return Number(Math.min(STUDIO_VOICE_TURN_MAX_FREE_CAP_GB, rawCapGb).toFixed(4));
}

/**
 * 무료 한도 STUN/TURN 0원 방어 가드를 순수 판정한다.
 * - 월 릴레이 사용량이 안전 상한(기본 800 GB = 80%, 최대 950 GB 클램프)에 도달하거나
 * - 계측값이 없거나(unknown)·비정상(NaN/음수)이거나
 * - 대용량 화면 공유(`screen-share`) 요청이면
 *   즉시 TURN을 제거하고 무료 STUN 전용으로 강등한다(초과 과금 $0.00 보장).
 */
export function evaluateStudioVoiceTurnQuotaGuard(options: {
  configuration: StudioVoiceIceConfiguration;
  trackedMonthlyRelayBytes?: number | null;
  mediaKind?: StudioVoiceIceMediaKind;
}): StudioVoiceTurnQuotaGuard {
  const { configuration, mediaKind = "voice" } = options;
  const safetyCeilingGb = safeSafetyCeilingGb(configuration.turnMonthlyFreeCapGb);
  const rawTrackedBytes =
    options.trackedMonthlyRelayBytes !== undefined
      ? options.trackedMonthlyRelayBytes
      : configuration.trackedMonthlyRelayBytes;
  const trackedMonthlyUsedGb = bytesToTrackedGb(rawTrackedBytes);
  const utilizationRatio =
    trackedMonthlyUsedGb === null
      ? null
      : Number(
          Math.min(1, trackedMonthlyUsedGb / STUDIO_VOICE_TURN_MONTHLY_FREE_TIER_GB).toFixed(4)
        );

  const buildDecision = (decision: {
    turnAllowed: boolean;
    downgradedToStun: boolean;
    ttlClampedSeconds: number;
    reason: StudioVoiceTurnQuotaGuard["reason"];
  }): StudioVoiceTurnQuotaGuard =>
    StudioVoiceTurnQuotaGuardSchema.parse({
      freeTierOnly: configuration.turnFreeTierOnly,
      monthlyFreeTierLimitGb: STUDIO_VOICE_TURN_MONTHLY_FREE_TIER_GB,
      safetyCeilingGb,
      trackedMonthlyUsedGb,
      utilizationRatio,
      turnAllowed: decision.turnAllowed,
      downgradedToStun: decision.downgradedToStun,
      ttlClampedSeconds: decision.ttlClampedSeconds,
      reason: decision.reason,
      guaranteedOverageUsd: 0,
    });

  if (!configuration.turnConfigAttempted) {
    return buildDecision({
      turnAllowed: false,
      downgradedToStun: false,
      ttlClampedSeconds: 0,
      reason: "stun-only-default",
    });
  }

  if (mediaKind === "screen-share") {
    return buildDecision({
      turnAllowed: false,
      downgradedToStun: true,
      ttlClampedSeconds: 0,
      reason: "turn-downgraded-heavy-media",
    });
  }

  if (
    !configuration.turnConfigValid ||
    !configuration.turnSharedSecret ||
    configuration.turnUrls.length === 0
  ) {
    return buildDecision({
      turnAllowed: false,
      downgradedToStun: true,
      ttlClampedSeconds: 0,
      reason: "turn-downgraded-invalid-config",
    });
  }

  if (!(safetyCeilingGb > 0)) {
    return buildDecision({
      turnAllowed: false,
      downgradedToStun: true,
      ttlClampedSeconds: 0,
      reason: "turn-downgraded-budget-ceiling",
    });
  }

  if (trackedMonthlyUsedGb === null) {
    return buildDecision({
      turnAllowed: false,
      downgradedToStun: true,
      ttlClampedSeconds: 0,
      reason: "turn-downgraded-budget-unknown",
    });
  }

  if (!(trackedMonthlyUsedGb < safetyCeilingGb)) {
    return buildDecision({
      turnAllowed: false,
      downgradedToStun: true,
      ttlClampedSeconds: 0,
      reason: "turn-downgraded-budget-ceiling",
    });
  }

  const clampedTtl = Math.max(
    STUDIO_VOICE_TURN_MIN_TTL_SECONDS,
    Math.min(
      STUDIO_VOICE_TURN_MAX_FREE_TIER_TTL_SECONDS,
      Math.floor(configuration.turnTtlSeconds)
    )
  );

  return buildDecision({
    turnAllowed: true,
    downgradedToStun: false,
    ttlClampedSeconds: clampedTtl,
    reason: "turn-within-free-tier",
  });
}

function createEphemeralTurnCredential(options: {
  secret: string;
  userId: string;
  workId: string;
  issuedAtSeconds: number;
  expiresAtSeconds: number;
}): { username: string; credential: string; credentialType: "password" } {
  // Opaque identity uses HMAC-SHA256. The TURN REST password itself must stay
  // HMAC-SHA1(secret, username) for coturn `--use-auth-secret` compatibility
  // (draft-uberti-behave-turn-rest / coturn README.turnserver). This is a keyed
  // MAC required by the protocol, not unkeyed SHA-1 hashing of passwords.
  const opaqueScope = createHmac("sha256", options.secret)
    .update(
      `studio-voice-ice:v1:${options.workId}:${options.userId}:${options.issuedAtSeconds}`
    )
    .digest("base64url")
    .slice(0, 24);
  const username = `${options.expiresAtSeconds}:${opaqueScope}`;
  // codeql[js/weak-cryptographic-algorithm] TURN REST / coturn --use-auth-secret requires HMAC-SHA1(secret, username)
  const credential = createHmac("sha1", options.secret)
    .update(username)
    .digest("base64");
  return {
    username,
    credential,
    credentialType: "password",
  };
}

export function issueStudioVoiceIcePolicy(options: {
  configuration: StudioVoiceIceConfiguration;
  userId: string;
  workId: string;
  nowMs?: number;
  trackedMonthlyRelayBytes?: number | null;
  mediaKind?: StudioVoiceIceMediaKind;
}): StudioVoiceIcePolicyResponse {
  const { configuration, userId, workId } = options;
  const nowMs = options.nowMs ?? Date.now();
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new Error("ICE 정책 발급 시각이 올바르지 않아요.");
  }

  const issuedAtSeconds = Math.floor(nowMs / 1_000);
  const issuedAt = new Date(issuedAtSeconds * 1_000).toISOString();
  const turnQuotaGuard = evaluateStudioVoiceTurnQuotaGuard({
    configuration,
    trackedMonthlyRelayBytes: options.trackedMonthlyRelayBytes,
    mediaKind: options.mediaKind,
  });

  if (!turnQuotaGuard.turnAllowed || !configuration.turnSharedSecret) {
    return StudioVoiceIcePolicyResponseSchema.parse({
      version: 1,
      mode: "stun",
      transportPolicy: "all",
      iceServers: [{ urls: [...configuration.stunUrls] }],
      issuedAt,
      expiresAt: null,
      ttlSeconds: 0,
      turnQuotaGuard,
    });
  }

  const ttlSeconds = turnQuotaGuard.ttlClampedSeconds;
  const expiresAtSeconds = issuedAtSeconds + ttlSeconds;
  const ephemeral = createEphemeralTurnCredential({
    secret: configuration.turnSharedSecret,
    userId,
    workId,
    issuedAtSeconds,
    expiresAtSeconds,
  });

  return StudioVoiceIcePolicyResponseSchema.parse({
    version: 1,
    mode: "turn",
    transportPolicy: "all",
    iceServers: [
      { urls: [...configuration.stunUrls] },
      {
        urls: [...configuration.turnUrls],
        username: ephemeral.username,
        credential: ephemeral.credential,
        credentialType: ephemeral.credentialType,
      },
    ],
    issuedAt,
    expiresAt: new Date(expiresAtSeconds * 1_000).toISOString(),
    ttlSeconds,
    turnQuotaGuard,
  });
}

@Injectable()
export class StudioVoiceIcePolicyService {
  private trackedMonthlyRelayBytes: number | null;

  constructor(
    @Inject(CreatorService)
    private readonly creatorService: CreatorService,
    @Inject(STUDIO_VOICE_ICE_CONFIGURATION)
    private readonly configuration: StudioVoiceIceConfiguration
  ) {
    this.trackedMonthlyRelayBytes = configuration.trackedMonthlyRelayBytes;
  }

  /** 외부 계측기(Cloudflare Calls GraphQL 등)의 월간 TURN 송신량(바이트)을 반영한다. */
  setTrackedMonthlyRelayBytes(totalBytes: number | null): void {
    if (totalBytes === null) {
      this.trackedMonthlyRelayBytes = null;
      return;
    }
    if (!Number.isFinite(totalBytes) || totalBytes < 0) {
      // 비정상 계측치는 fail-closed(미확인) 처리해 TURN 발급을 즉시 중단한다.
      this.trackedMonthlyRelayBytes = null;
      return;
    }
    this.trackedMonthlyRelayBytes = Math.ceil(totalBytes);
  }

  /** 세션에서 소모된 TURN 릴레이 바이트를 안전하게 누적한다. */
  recordMonthlyRelayBytes(deltaBytes: number): void {
    if (!Number.isFinite(deltaBytes) || deltaBytes < 0) {
      this.trackedMonthlyRelayBytes = null;
      return;
    }
    if (this.trackedMonthlyRelayBytes === null) return;
    this.trackedMonthlyRelayBytes += Math.ceil(deltaBytes);
  }

  getTurnQuotaGuard(
    mediaKind: StudioVoiceIceMediaKind = "voice"
  ): StudioVoiceTurnQuotaGuard {
    return evaluateStudioVoiceTurnQuotaGuard({
      configuration: this.configuration,
      trackedMonthlyRelayBytes: this.trackedMonthlyRelayBytes,
      mediaKind,
    });
  }

  async issueScreenShare(
    userId: string,
    workId: string
  ): Promise<StudioVoiceIcePolicyResponse> {
    if (
      !rateLimit(`studio-screen-ice:user:${userId}`, 60, 60 * 60_000) ||
      !rateLimit(`studio-screen-ice:work:${userId}:${workId}`, 12, 60_000)
    ) {
      throw new HttpException(
        "화면 공유 연결 설정 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
    const team = await this.creatorService.getWorkTeam(userId, workId);
    if (
      team.workId !== workId ||
      team.viewer.userId !== userId ||
      team.viewer.status !== "active" ||
      !team.viewer.capabilities.view
    ) {
      throw new ForbiddenException("이 작품의 화면 공유를 볼 권한이 없어요.");
    }
    return issueStudioVoiceIcePolicy({
      configuration: this.configuration,
      userId,
      workId,
      trackedMonthlyRelayBytes: this.trackedMonthlyRelayBytes,
      mediaKind: "screen-share",
    });
  }

  async issueVoice(
    userId: string,
    workId: string
  ): Promise<StudioVoiceIcePolicyResponse> {
    if (
      !rateLimit(`studio-voice-ice:user:${userId}`, 60, 60 * 60_000) ||
      !rateLimit(`studio-voice-ice:work:${userId}:${workId}`, 12, 60_000)
    ) {
      throw new HttpException(
        "음성 연결 설정 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
    const team = await this.creatorService.getWorkTeam(userId, workId);
    if (
      team.workId !== workId ||
      team.viewer.userId !== userId ||
      team.viewer.status !== "active" ||
      !team.viewer.capabilities.view
    ) {
      throw new ForbiddenException("이 작품의 음성 대화에 참여할 권한이 없어요.");
    }
    return issueStudioVoiceIcePolicy({
      configuration: this.configuration,
      userId,
      workId,
      trackedMonthlyRelayBytes: this.trackedMonthlyRelayBytes,
      mediaKind: "voice",
    });
  }
}

export const studioVoiceIceConfigurationProvider = {
  provide: STUDIO_VOICE_ICE_CONFIGURATION,
  useFactory: (): StudioVoiceIceConfiguration =>
    resolveStudioVoiceIceConfiguration(process.env),
};
