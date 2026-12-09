import type { StudioTextAiProvenance } from "./studio-ai-response-parsing";

/** 저장된 생성 출처만 검증한다. 프롬프트나 인증값을 복원하지 않는다. */
export function hydrateStudioComicPlanningProvenance(value: unknown): StudioTextAiProvenance | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const bounded = (item: unknown, max: number): item is string => typeof item === "string" && item.length > 0 && item.length <= max;
  if (!bounded(raw.provider, 100) || !bounded(raw.model, 240) || raw.promptVersion !== 1
    || (raw.transport !== "server" && raw.transport !== "byok") || !bounded(raw.createdAt, 80) || !Number.isFinite(Date.parse(raw.createdAt))) return undefined;
  if (raw.requestId !== undefined && !bounded(raw.requestId, 240)) return undefined;
  let usage: StudioTextAiProvenance["usage"];
  if (raw.usage !== undefined) {
    if (!raw.usage || typeof raw.usage !== "object" || Array.isArray(raw.usage)) return undefined;
    const input = raw.usage as Record<string, unknown>;
    usage = {};
    for (const key of ["promptTokens", "completionTokens", "totalTokens"] as const) {
      const count = input[key];
      if (count !== undefined) {
        if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return undefined;
        usage[key] = count;
      }
    }
  }
  return { provider: raw.provider, model: raw.model, transport: raw.transport, promptVersion: 1, createdAt: raw.createdAt,
    ...(raw.requestId === undefined ? {} : { requestId: String(raw.requestId) }), ...(usage ? { usage } : {}) };
}
