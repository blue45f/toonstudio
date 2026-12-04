/**
 * 루나(AiCreativeDirectorPanel) 오프라인·비로그인 ₩0 로컬 스마트 코치 및
 * 스토리 연구실(/story-lab) · 스튜디오 콘티 프로젝트 즉시 핸드오프 브리지.
 *
 * 중요 원칙:
 * - 서버 무료 AI/개인 키 응답(클라우드 루나)과 로컬 결정적 코치를 명확히 분리 표기하여
 *   클라우드 응답을 위장하지 않는다.
 * - 루나 응답이나 로컬 코치 브리프를 1클릭으로 8항목 기획서 또는 6컷 콘티 프로젝트로 연결한다.
 */
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import {
  runFreeAiZeroBillAssist,
  type FreeAiZeroBillAssistResponse,
  type FreeAiZeroBillModeId,
} from "@/shared/ai/free-ai-zero-bill-cascade";
import { parseWorkspace, STORY_FIELDS } from "@/shared/lib/creator-resources";
import {
  creatorStoryDraftStorageKey,
  creatorWorkspaceStorageKey,
  editStoryDraft,
  parseStoryDraft,
} from "@/shared/lib/creator-workspace-persistence";

import {
  buildAiQuickBlueprint,
  openAiQuickBlueprintInStudio,
  type AiBlueprintLocale,
  type AiBlueprintToneId,
} from "../ai-quick-blueprint/ai-quick-blueprint-engine";
import type { AiDirectorSuggestionId } from "./ai-creative-director";

const SUGGESTION_TO_ZERO_BILL_MODE: Readonly<Record<AiDirectorSuggestionId, FreeAiZeroBillModeId>> = {
  "story-expand": "idea-remix",
  "character-analysis": "character-bible-forge",
  "scene-composition": "script-to-cuts",
  "direction-style": "scroll-pacing-auditor",
  localize: "localization-glossary-check",
};

export interface LocalSmartCoachBrief {
  readonly suggestionId: AiDirectorSuggestionId;
  readonly headline: string;
  readonly bullets: readonly string[];
  readonly markdown: string;
  readonly model: string;
}

export async function runLunaLocalSmartCoach(
  suggestionId: AiDirectorSuggestionId,
  idea: string,
): Promise<LocalSmartCoachBrief> {
  const mode = SUGGESTION_TO_ZERO_BILL_MODE[suggestionId];
  const offlineFetch: typeof fetch = async () => new Response(null, { status: 503 });
  const response: FreeAiZeroBillAssistResponse = await runFreeAiZeroBillAssist(
    { mode, inputText: idea.trim() },
    { fetchImpl: offlineFetch },
  );
  const markdown = [
    `### ${response.headlineKo}`,
    ...response.bulletsKo.map((item) => `- ${item}`),
  ].join("\n");

  return {
    suggestionId,
    headline: response.headlineKo,
    bullets: response.bulletsKo,
    markdown,
    model: response.model,
  };
}

function inferToneFromPrompt(text: string): AiBlueprintToneId {
  const lower = text.toLowerCase();
  if (/추격|던전|검술|전투|배틀|각성|헌터|chase|battle|sword|action/u.test(lower)) return "action";
  if (/비밀|단서|범인|미스터리|추리|타임루프|secret|clue|mystery|loop/u.test(lower)) return "mystery";
  if (/유머|개그|야근|고양이|코미디|일상|funny|comedy|cat|overtime/u.test(lower)) return "comedy";
  return "romance";
}

export function handoffDirectorDraftToStoryLab(options: {
  readonly idea: string;
  readonly answerContent: string;
  readonly language: string;
}): string {
  const locale: AiBlueprintLocale = options.language.toLowerCase().startsWith("ko") ? "ko" : "en";
  const seedIdea = options.idea.trim() || options.answerContent.split("\n")[0]?.trim() || "";
  const toneId = inferToneFromPrompt(`${seedIdea} ${options.answerContent}`);
  const blueprint = buildAiQuickBlueprint({
    idea: seedIdea,
    formatId: "webtoon-6",
    toneId,
    locale,
  });

  const ownerKey = getAuthUserId() ?? "guest";
  const wsKey = creatorWorkspaceStorageKey(ownerKey);
  const draftKey = creatorStoryDraftStorageKey(ownerKey);
  try {
    const savedWorkspace = parseWorkspace(window.localStorage.getItem(wsKey));
    let nextDraft = parseStoryDraft(window.sessionStorage.getItem(draftKey));
    for (const field of STORY_FIELDS) {
      const baseValue = blueprint.storyWorksheet[field];
      const value = field === "turn" && options.answerContent.trim()
        ? `${baseValue}\n\n[디렉터 노트]\n${options.answerContent.trim().slice(0, 600)}`
        : baseValue;
      if (value) {
        nextDraft = editStoryDraft(nextDraft, savedWorkspace.story, field, value);
      }
    }
    if (nextDraft) {
      window.sessionStorage.setItem(draftKey, JSON.stringify(nextDraft));
    }
  } catch {
    // 저장소 제한 환경에서도 쿼리 파라미터로 안전하게 전달한다.
  }
  return `/story-lab?idea=${encodeURIComponent(blueprint.title)}`;
}

export function handoffDirectorDraftToContiStudio(options: {
  readonly idea: string;
  readonly answerContent: string;
  readonly language: string;
}): string {
  const locale: AiBlueprintLocale = options.language.toLowerCase().startsWith("ko") ? "ko" : "en";
  const seedIdea = options.idea.trim() || options.answerContent.split("\n")[0]?.trim() || "";
  const toneId = inferToneFromPrompt(`${seedIdea} ${options.answerContent}`);
  const baseBlueprint = buildAiQuickBlueprint({
    idea: seedIdea,
    formatId: "webtoon-6",
    toneId,
    locale,
  });

  const bulletLines = options.answerContent
    .split("\n")
    .map((line) => line.replace(/^[-*•\d.)\s#]+/u, "").trim())
    .filter((line) => line.length >= 6);

  const enrichedBlueprint: typeof baseBlueprint = bulletLines.length >= 2
    ? {
        ...baseBlueprint,
        cuts: baseBlueprint.cuts.map((cut, index) => {
          const hintLine = bulletLines[index];
          return hintLine
            ? { ...cut, scene: `${cut.scene} (${hintLine.slice(0, 90)})`.slice(0, 240) }
            : cut;
        }),
      }
    : baseBlueprint;

  const created = openAiQuickBlueprintInStudio(window.localStorage, enrichedBlueprint, {
    target: window,
  });
  return created.href;
}
