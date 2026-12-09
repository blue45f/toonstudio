import { SHADING_ASSIST_MAX_PIXELS, type ShadingAssistRefusalReason } from "../studio-shading-assist";
import { studioShadingRegionCopy } from "./studio-shading-region-copy";

import type { StudioShadingCommitOutcome } from "./studio-shading-layer-commit-plan";

import type { useT } from "@/shared/lib/i18n";

type Translate = ReturnType<typeof useT>;

export function studioShadingCommitMessage(outcome: StudioShadingCommitOutcome, hasLight: boolean, t: Translate): string {
  if (outcome.ok) {
    if (outcome.kind === "bake") return t("studio.shadingDepth.status.baked", "합성했어요. 원본은 숨긴 레이어로 남겼어요.");
    return hasLight
      ? t("studio.shadingDepth.status.created", "그림자·빛 레이어를 만들었어요. 되돌리기 한 번으로 지워져요.")
      : t("studio.shadingDepth.status.createdShadowOnly", "그림자 레이어를 만들었어요. 되돌리기 한 번으로 지워져요.");
  }
  switch (outcome.reason) {
    case "changed": return t("studio.shadingDepth.status.changed", "형태를 읽은 뒤 그림이 바뀌었어요. 다시 읽어 주세요.");
    case "refused": return t("studio.shadingDepth.status.refused", "지금은 문서를 고칠 수 없어요(저장 중이거나 잠겨 있어요). 잠시 뒤 다시 눌러 주세요.");
    case "masterEdit": return t("studio.shadingDepth.error.masterEdit", "마스터 편집 중에는 명암을 넣을 수 없어요. 마스터 편집을 끝낸 뒤 다시 눌러 주세요.");
    case "clipped": return t("studio.shadingDepth.error.clipped", "아래로 클리핑된 그림은 원본을 함께 남길 수 없어요. 클리핑을 푼 뒤 다시 눌러 주세요.");
    case "clippedTarget": return t("studio.shadingDepth.error.clippedTarget", "아래로 클리핑된 그림에는 명암 레이어를 얹을 수 없어요. 클리핑을 풀거나 기준이 되는 그림에서 만들어 주세요.");
    case "locked": return t("studio.shadingDepth.error.locked", "잠긴 레이어에는 바로 합성할 수 없어요. 잠금을 풀거나 '명암 레이어 만들기'를 눌러 주세요.");
    default: return t("studio.shadingDepth.error.missing", "그림 레이어를 찾지 못했어요. 그림 레이어를 다시 선택해 주세요.");
  }
}

export function studioShadingRefusalMessage(reason: ShadingAssistRefusalReason, t: Translate): string {
  switch (reason) {
    case "invalid-region": return studioShadingRegionCopy("invalid");
    case "empty-region": return studioShadingRegionCopy("empty");
    case "no-opaque-pixels": return t("studio.shadingDepth.error.noOpaque", "칠한 곳이 없어 명암을 넣을 수 없어요. 그림이 있는 레이어를 선택해 주세요.");
    case "geometry-required": return t("studio.shadingDepth.error.geometryRequired", "AI 입체 형태를 아직 읽지 않았어요. 형태 읽기를 먼저 눌러 주세요.");
    case "source-too-large": return t("studio.shadingDepth.error.sourceTooLarge", { max: SHADING_ASSIST_MAX_PIXELS.toLocaleString() }, "그림이 너무 커서 명암을 넣을 수 없어요(최대 {max}픽셀). 그림을 줄이거나 나눈 뒤 써 주세요.");
    default: return t("studio.shadingDepth.error.unreadable", "그림 픽셀을 읽지 못했어요. 그림 파일을 다시 올려 주세요.");
  }
}
