import { redactCreatorSensitiveText } from "@toonstudio/contracts/studio-pii-redactor";

import type { completeAutomaticFreeText } from "../../workspace/server-ai-client";
import type {
  AiEnrichmentCandidate,
  AiEnrichmentCategory,
  AiEnrichmentResult,
  ReverseWorldviewReport,
} from "./reverse-analysis-types";

const MAX_PROMPT_DIGEST_CHARS = 4_000;
const ALLOWED_CATEGORIES: readonly AiEnrichmentCategory[] = [
  "faction-motive",
  "hidden-conflict",
  "foreshadow-reading",
  "branch-seed",
];

export type ReverseWorldviewAiOutcome =
  | { readonly ok: true; readonly enrichment: AiEnrichmentResult }
  | { readonly ok: false; readonly error: string; readonly redactedCount: number };

const SYSTEM_PROMPT = [
  "당신은 웹툰·웹소설 연재 원고의 역분석 결과를 검토하는 편집 보조예요.",
  "반드시 아래 JSON 객체만 출력하세요. 설명 문장이나 마크다운 코드 블록은 넣지 마세요.",
  '{"candidates":[{"category":"faction-motive|hidden-conflict|foreshadow-reading|branch-seed","title":"짧은 제목","summary":"1~2문장 가설","basedOnEpisodes":[1,2]}]}',
  "근거 없는 사실이나 신뢰도 백분율을 지어내지 말고, 모든 항목은 '추정 후보'로 간결하게 작성하세요.",
  "최대 6개 항목만 제안하세요.",
].join("\n");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildCompactDigest(report: ReverseWorldviewReport): string {
  const lines: string[] = [
    `작품: ${report.projectTitle}`,
    `분석 회차: ${report.episodeCount}화`,
    `인물: ${report.characters.slice(0, 12).map((c) => `${c.name}(대사${c.dialogueLineCount})`).join(", ")}`,
    `관계: ${report.relations.slice(0, 10).map((r) => `${r.fromName}-${r.toName}(${r.coOccurrenceCount})`).join(", ")}`,
    `세력: ${report.factions.slice(0, 8).map((f) => `${f.name}(${f.count})`).join(", ")}`,
    `장소: ${report.locations.slice(0, 8).map((l) => `${l.name}(${l.count})`).join(", ")}`,
    `미회수·확인 복선: ${report.foreshadows.filter((f) => f.status !== "paid").slice(0, 8).map((f) => `${f.keyword}[${f.openEpisodes.join(",")}]`).join(", ")}`,
    `충돌 후보: ${report.conflicts.slice(0, 6).map((c) => c.summary).join(" / ")}`,
  ];
  const raw = lines.join("\n");
  return raw.length <= MAX_PROMPT_DIGEST_CHARS ? raw : raw.slice(0, MAX_PROMPT_DIGEST_CHARS);
}

function extractJsonObjectText(raw: string): string {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) return raw.slice(start, end + 1);
  return raw.trim();
}

function parseAiCandidates(rawContent: string): readonly AiEnrichmentCandidate[] {
  const parsed: unknown = JSON.parse(extractJsonObjectText(rawContent));
  if (!isRecord(parsed) || !Array.isArray(parsed.candidates)) return [];
  const candidates: AiEnrichmentCandidate[] = [];
  parsed.candidates.slice(0, 6).forEach((item, index) => {
    if (!isRecord(item)) return;
    const categoryRaw = typeof item.category === "string" ? item.category : "";
    if (!(ALLOWED_CATEGORIES as readonly string[]).includes(categoryRaw)) return;
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 80) : "";
    const summary = typeof item.summary === "string" ? item.summary.trim().slice(0, 280) : "";
    if (!title || !summary) return;
    const episodes = Array.isArray(item.basedOnEpisodes)
      ? item.basedOnEpisodes.filter((num): num is number => typeof num === "number" && Number.isFinite(num) && num > 0).map((num) => Math.floor(num)).slice(0, 8)
      : [];
    candidates.push({
      id: `ai-candidate-${index + 1}`,
      category: categoryRaw as AiEnrichmentCategory,
      title,
      summary,
      basedOnEpisodes: episodes,
      basis: "inferred",
      source: "ai-candidate",
    });
  });
  return candidates;
}

export async function enrichReverseWorldviewWithAi(
  report: ReverseWorldviewReport,
  options: {
    readonly signal?: AbortSignal;
    readonly complete?: typeof completeAutomaticFreeText;
  } = {},
): Promise<ReverseWorldviewAiOutcome> {
  const digest = buildCompactDigest(report);
  const redacted = redactCreatorSensitiveText(digest);
  const completeFn = options.complete
    ?? (async (system: string, user: string, abort?: AbortSignal) =>
      (await import("../../workspace/server-ai-client")).completeAutomaticFreeText(system, user, abort));

  try {
    const response = await completeFn(SYSTEM_PROMPT, redacted.sanitizedText, options.signal);
    if (!response.ok) {
      return {
        ok: false,
        error: response.error || "AI 심층 해석을 연결하지 못했어요. 온디바이스 역분석 결과는 그대로 쓸 수 있어요.",
        redactedCount: redacted.redactedCount,
      };
    }
    const candidates = parseAiCandidates(response.data.content);
    if (candidates.length === 0) {
      return {
        ok: false,
        error: "AI 응답 형식을 읽지 못했어요. 온디바이스 역분석 결과는 그대로 유지돼요.",
        redactedCount: redacted.redactedCount,
      };
    }
    return {
      ok: true,
      enrichment: {
        providerLabel: response.data.provider === "user" ? "내 클라우드 AI" : "ToonStudio 자동 AI",
        model: response.data.model,
        redactedCount: redacted.redactedCount,
        candidates,
        disclaimer: "AI가 만든 비파괴 추정 후보예요. 정식 설정으로 쓰기 전에 원고 근거와 직접 대조해 주세요.",
      },
    };
  } catch {
    return {
      ok: false,
      error: "AI 응답을 해석하지 못했어요. 온디바이스 역분석 결과만 안전하게 유지돼요.",
      redactedCount: redacted.redactedCount,
    };
  }
}
