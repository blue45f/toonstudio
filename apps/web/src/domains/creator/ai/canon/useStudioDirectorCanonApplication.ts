import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { ScenarioPreviewItem } from "../../workspace/scenario-layout";
import { buildAutoBoundCanonUpdates, buildCanonApplicationUpdates } from "../studio-ai-director-plan-gate";
import type { CanonPanelUsage, CharacterCanonSheet } from "./studio-character-canon";
import { CanonScenePromptLimitError } from "./studio-character-canon-prompt";

interface CanonUpdate {
  readonly index: number;
  readonly nextImagePrompt: string;
  readonly sheets: readonly CharacterCanonSheet[];
}

/** 선택 컷 전체를 먼저 컴파일해야 한 컷의 한도 실패가 다른 컷의 승인을 해제하지 않는다. */
export function useStudioDirectorCanonApplication(input: {
  readonly busy: boolean;
  readonly items: readonly ScenarioPreviewItem[];
  readonly selectedIndexes: readonly number[];
  readonly matchedBindings: readonly { readonly panelIndex: number; readonly sheet: CharacterCanonSheet }[];
  readonly sessionId?: string;
  readonly sessionTitle: string;
  readonly storyText: string;
  readonly onChangeScene: (index: number, patch: Partial<ScenarioPreviewItem>) => void;
  readonly onApplied: () => void;
  readonly recordUsage: (usage: Omit<CanonPanelUsage, "id" | "injectedAt">) => void;
}) {
  const bt = useBilingual("canon.application");
  const [error, setError] = useState<string | null>(null);
  const sessionLabel = input.sessionTitle || input.storyText.split("\n")[0]?.trim().slice(0, 40) || bt("AI 코믹 디렉터", "AI comic director");

  const apply = (prepare: () => readonly CanonUpdate[]): boolean => {
    if (input.busy) return false;
    let updates: readonly CanonUpdate[];
    try {
      updates = prepare();
    } catch (cause) {
      setError(cause instanceof CanonScenePromptLimitError
        ? `${bt("캐릭터 기준을 합친 프롬프트가 한도를 넘었어요. 컷 설명이나 적용할 캐릭터 수를 줄여 주세요. 원고·승인·후보는 그대로 유지했어요.", "The combined character prompt exceeds the limit. Shorten the scene description or apply fewer characters. Your script, approvals, and candidates are unchanged.")} (${cause.length}/${cause.limit})`
        : cause instanceof Error ? cause.message : bt("캐릭터 기준을 반영하지 못했어요. 원고는 그대로 유지했어요.", "Could not apply the character guide. Your script is unchanged."));
      return false;
    }
    setError(null);
    if (updates.length === 0) return false;
    for (const update of updates) {
      input.onChangeScene(update.index, {
        imagePrompt: update.nextImagePrompt, approvedImageCandidateId: undefined, approvalRevision: undefined,
      });
      for (const sheet of update.sheets) {
        input.recordUsage({ characterId: sheet.id, sessionId: input.sessionId ?? "", sessionLabel,
          panelIndex: update.index, panelSummary: input.items[update.index]?.summary ?? "" });
      }
    }
    input.onApplied();
    return true;
  };

  return {
    error,
    applyCanonToSelected: (sheets: readonly CharacterCanonSheet[]) => apply(() => (
      buildCanonApplicationUpdates({ items: input.items, indexes: input.selectedIndexes, sheets })
        .map((update) => ({ ...update, sheets }))
    )),
    autoBindMatchedCanon: () => apply(() => (
      buildAutoBoundCanonUpdates({ items: input.items, bindings: input.matchedBindings })
        .map((update) => ({ ...update, sheets: [update.sheet] }))
    )),
  };
}
