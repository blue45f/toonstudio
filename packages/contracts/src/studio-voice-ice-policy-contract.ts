import { z } from "zod";

const STUDIO_VOICE_ICE_URL_MAX_LENGTH = 2_048;
const STUDIO_VOICE_ICE_SERVER_MAX_URLS = 8;
const STUDIO_VOICE_ICE_POLICY_MAX_SERVERS = 4;

/** Cloudflare Calls TURN 월 무료 구간(1,000 GB) 및 0원 초과과금 안전 상한 상수. */
export const STUDIO_VOICE_TURN_CLOUDFLARE_MONTHLY_FREE_TIER_GB = 1_000;
export const STUDIO_VOICE_TURN_DEFAULT_MONTHLY_FREE_CAP_GB = 800;
export const STUDIO_VOICE_TURN_MAX_MONTHLY_FREE_CAP_GB = 950;
export const STUDIO_VOICE_TURN_FREE_TIER_MAX_TTL_SECONDS = 900;

const STUDIO_VOICE_ICE_URL_PATTERN =
  /^(stun|stuns|turn|turns):(?:\[[0-9a-f:.]+\]|(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?))(?::([1-9]\d{0,4}))?(?:\?transport=(udp|tcp))?$/iu;

function studioVoiceIceUrlParts(value: string): {
  scheme: "stun" | "stuns" | "turn" | "turns";
  port: number | null;
  transport: "udp" | "tcp" | null;
} | null {
  const match = STUDIO_VOICE_ICE_URL_PATTERN.exec(value);
  if (!match) return null;
  const scheme = match[1]?.toLowerCase() as
    | "stun"
    | "stuns"
    | "turn"
    | "turns";
  const port = match[2] ? Number(match[2]) : null;
  const transport = match[3]?.toLowerCase() as "udp" | "tcp" | undefined;
  if (port !== null && port > 65_535) return null;
  if ((scheme === "stuns" || scheme === "turns") && transport === "udp") {
    return null;
  }
  return { scheme, port, transport: transport ?? null };
}

export const StudioVoiceIceUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(STUDIO_VOICE_ICE_URL_MAX_LENGTH)
  .refine(
    (value) => studioVoiceIceUrlParts(value) !== null,
    "음성 연결 서버 주소는 사용자 정보나 임의 쿼리 없이 유효한 stun:, stuns:, turn:, turns: 형식이어야 해요."
  );

export const StudioVoiceIceServerSchema = z
  .object({
    urls: z.array(StudioVoiceIceUrlSchema).min(1).max(STUDIO_VOICE_ICE_SERVER_MAX_URLS),
    username: z.string().min(1).max(512).optional(),
    credential: z.string().min(1).max(2_048).optional(),
    credentialType: z.literal("password").optional(),
  })
  .strict()
  .superRefine((server, context) => {
    const hasUsername = server.username !== undefined;
    const hasCredential = server.credential !== undefined;
    const hasCredentialType = server.credentialType !== undefined;
    const hasTurnUrl = server.urls.some((url) => /^(?:turn|turns):/i.test(url));
    const hasStunUrl = server.urls.some((url) => /^(?:stun|stuns):/i.test(url));
    if (hasUsername !== hasCredential || hasCredential !== hasCredentialType) {
      context.addIssue({
        code: "custom",
        message: "TURN 사용자 이름, 자격 증명, 자격 증명 형식은 함께 제공되어야 해요.",
      });
    }
    if ((hasUsername || hasCredential || hasCredentialType) && !hasTurnUrl) {
      context.addIssue({
        code: "custom",
        message: "TURN 자격 증명은 turn: 또는 turns: 주소에만 사용할 수 있어요.",
      });
    }
    if (hasTurnUrl && !(hasUsername && hasCredential && hasCredentialType)) {
      context.addIssue({
        code: "custom",
        message: "TURN 주소에는 완전한 단기 자격 증명이 필요해요.",
      });
    }
    if (hasTurnUrl && hasStunUrl) {
      context.addIssue({
        code: "custom",
        message: "STUN과 TURN 주소는 별도 서버 항목으로 제공해야 해요.",
      });
    }
  });

export const StudioVoiceIceTransportPolicySchema = z.literal("all");

export const StudioVoiceTurnQuotaGuardReasonSchema = z.enum([
  "stun-only-default",
  "turn-within-free-tier",
  "turn-downgraded-budget-ceiling",
  "turn-downgraded-budget-unknown",
  "turn-downgraded-free-tier-only",
  "turn-downgraded-heavy-media",
  "turn-downgraded-invalid-config",
]);

export const StudioVoiceTurnQuotaGuardSchema = z
  .object({
    freeTierOnly: z.boolean(),
    monthlyFreeTierLimitGb: z
      .number()
      .finite()
      .min(0)
      .max(STUDIO_VOICE_TURN_CLOUDFLARE_MONTHLY_FREE_TIER_GB),
    safetyCeilingGb: z
      .number()
      .finite()
      .min(0)
      .max(STUDIO_VOICE_TURN_MAX_MONTHLY_FREE_CAP_GB),
    trackedMonthlyUsedGb: z.number().finite().min(0).nullable(),
    utilizationRatio: z.number().finite().min(0).max(1).nullable(),
    turnAllowed: z.boolean(),
    downgradedToStun: z.boolean(),
    ttlClampedSeconds: z
      .number()
      .int()
      .min(0)
      .max(STUDIO_VOICE_TURN_FREE_TIER_MAX_TTL_SECONDS),
    reason: StudioVoiceTurnQuotaGuardReasonSchema,
    guaranteedOverageUsd: z.literal(0),
  })
  .strict()
  .superRefine((guard, context) => {
    if (guard.safetyCeilingGb > guard.monthlyFreeTierLimitGb) {
      context.addIssue({
        code: "custom",
        message: "TURN 무료 안전 상한은 월 무료 한도를 넘을 수 없어요.",
      });
    }
    if (!guard.turnAllowed && guard.ttlClampedSeconds !== 0) {
      context.addIssue({
        code: "custom",
        message: "TURN이 차단된 정책에서는 TTL 상한이 0초여야 해요.",
      });
    }
    if (guard.turnAllowed && guard.downgradedToStun) {
      context.addIssue({
        code: "custom",
        message: "TURN 허용과 STUN 강등은 동시에 참일 수 없어요.",
      });
    }
  });

export const StudioVoiceIcePolicyResponseSchema = z
  .object({
    version: z.literal(1),
    mode: z.enum(["direct", "stun", "turn"]),
    transportPolicy: StudioVoiceIceTransportPolicySchema.optional(),
    iceServers: z.array(StudioVoiceIceServerSchema).max(STUDIO_VOICE_ICE_POLICY_MAX_SERVERS),
    issuedAt: z.iso.datetime({ offset: true }),
    expiresAt: z.iso.datetime({ offset: true }).nullable(),
    ttlSeconds: z.number().int().min(0).max(86_400),
    turnQuotaGuard: StudioVoiceTurnQuotaGuardSchema.optional(),
  })
  .strict()
  .superRefine((policy, context) => {
    const allUrls = policy.iceServers.flatMap((server) => server.urls);
    const hasStunUrl = allUrls.some((url) => /^(?:stun|stuns):/i.test(url));
    const hasCredentialedTurn = policy.iceServers.some(
      (server) =>
        server.username !== undefined &&
        server.credential !== undefined &&
        server.urls.some((url) => /^(?:turn|turns):/i.test(url))
    );

    if (policy.turnQuotaGuard) {
      const guard = policy.turnQuotaGuard;
      if ((!guard.turnAllowed || guard.downgradedToStun) && (policy.mode === "turn" || hasCredentialedTurn)) {
        context.addIssue({
          code: "custom",
          message: "무료 한도 가드가 TURN을 차단한 상태에서는 TURN 서버를 포함할 수 없어요.",
        });
      }
      if (policy.mode === "turn" && guard.freeTierOnly && policy.ttlSeconds > STUDIO_VOICE_TURN_FREE_TIER_MAX_TTL_SECONDS) {
        context.addIssue({
          code: "custom",
          message: "무료 한도 TURN 자격 증명의 TTL은 900초를 넘을 수 없어요.",
        });
      }
    }

    if (policy.mode === "direct") {
      if (policy.iceServers.length > 0 || policy.expiresAt !== null || policy.ttlSeconds !== 0) {
        context.addIssue({
          code: "custom",
          message: "직접 연결 정책은 외부 서버나 만료 자격 증명을 포함할 수 없어요.",
        });
      }
      return;
    }

    if (policy.mode === "stun") {
      const onlyStunUrls = allUrls.every((url) => /^(?:stun|stuns):/i.test(url));
      if (
        !hasStunUrl ||
        !onlyStunUrls ||
        hasCredentialedTurn ||
        policy.expiresAt !== null ||
        policy.ttlSeconds !== 0
      ) {
        context.addIssue({
          code: "custom",
          message: "STUN 정책은 자격 증명 없는 STUN 주소만 포함해야 해요.",
        });
      }
      return;
    }

    if (!hasCredentialedTurn || policy.expiresAt === null || policy.ttlSeconds < 1) {
      context.addIssue({
        code: "custom",
        message: "TURN 정책에는 만료되는 TURN 자격 증명이 필요해요.",
      });
      return;
    }
    const issuedAt = Date.parse(policy.issuedAt);
    const expiresAt = Date.parse(policy.expiresAt);
    if (expiresAt <= issuedAt || expiresAt - issuedAt !== policy.ttlSeconds * 1_000) {
      context.addIssue({
        code: "custom",
        message: "TURN 정책의 발급 시각, 만료 시각, TTL이 서로 일치해야 해요.",
      });
    }
  });

export type StudioVoiceIceServer = z.infer<typeof StudioVoiceIceServerSchema>;
export type StudioVoiceIceTransportPolicy = z.infer<
  typeof StudioVoiceIceTransportPolicySchema
>;
export type StudioVoiceTurnQuotaGuardReason = z.infer<
  typeof StudioVoiceTurnQuotaGuardReasonSchema
>;
export type StudioVoiceTurnQuotaGuard = z.infer<
  typeof StudioVoiceTurnQuotaGuardSchema
>;
export type StudioVoiceIcePolicyResponse = z.infer<
  typeof StudioVoiceIcePolicyResponseSchema
>;
export type StudioVoiceIcePolicyMode = StudioVoiceIcePolicyResponse["mode"];
