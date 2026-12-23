import type { TgToTdExportPackage } from "../ai/story-cut-splitter-suite";
import type { PageState } from "../project/page-state";
import { studioNewPageWidth, studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { uid } from "../workspace/studio-id";

const SHOT_TAGS: Readonly<Record<TgToTdExportPackage["cuts"][number]["cameraShotSize"], string>> = {
  ExtremeCloseUp: "ecu", CloseUpShot: "cu", BustShot: "mcu", WaistShot: "ms", KneeShot: "mws", FullShot: "ws", LongShot: "ews",
};
const ANGLE_TAGS: Readonly<Record<TgToTdExportPackage["cuts"][number]["cameraAngle"], string>> = {
  BirdEyesAngle: "high", HighAngle: "high", EyeLevelAngle: "eye-level", LowAngle: "low", WormsEyeAngle: "worms-eye",
};

/** 기존 그림·레이어를 건드리지 않고 편집 가능한 콘티 페이지를 뒤에 추가한다. */
export function appendStoryPanels(
  pages: readonly PageState[], story: TgToTdExportPackage, canvasWidth: number,
): { readonly pages: PageState[]; readonly firstPageId: string } {
  if (!story.cuts.length || story.cuts.length > 60 || story.totalCuts !== story.cuts.length
    || new Set(story.cuts.map((cut) => cut.cutNumber)).size !== story.cuts.length
    || story.cuts.some((cut) => !Number.isInteger(cut.cutNumber) || cut.cutNumber < 1
      || typeof cut.storyboardContent !== "string" || !cut.storyboardContent.trim() || cut.storyboardContent.length > 100_000)) {
    throw new Error("스토리보드 컷 정보가 올바르지 않아요.");
  }
  const width = studioPageCanvasWidth({ canvasW: canvasWidth });
  const generated = story.cuts.map((cut): PageState => {
    const contentWidth = width - 64;
    const lineCount = cut.storyboardContent.split("\n").reduce((count, line) => count + Math.max(1, Math.ceil(line.length / Math.max(8, Math.floor(contentWidth / 22)))), 0);
    const height = Math.max(1200, Math.ceil(lineCount * 34 + 180));
    const cues = [
      `인물: ${cut.characterNames.join(", ") || "미지정"}`, `포즈: ${cut.recommendedPose}`,
      `표정: ${cut.recommendedExpression}`, `카메라: ${cut.cameraShotSize} / ${cut.cameraAngle} / ${cut.cameraPosition} / ${cut.cameraLens}`,
      `배경: ${cut.backgroundPreset}`, `조명: ${cut.lightingPreset}`, `생성 프롬프트: ${cut.cutPrompt}`,
    ].join("\n");
    return {
      id: uid(), name: `${story.storyTitle || "스토리"} · ${cut.cutNumber}컷`,
      bg: "#ffffff", bgGrad: null, ...studioNewPageWidth(width), canvasH: height,
      shotType: cut.cameraAngle === "BirdEyesAngle" ? "birds-eye" : SHOT_TAGS[cut.cameraShotSize], cameraAngle: ANGLE_TAGS[cut.cameraAngle],
      note: `[스토리보드 ${cut.markerCode}]\n${cut.storyboardContent}\n\n${cues}`,
      elements: [
        { id: uid(), type: "text", name: "스토리보드 컷 제목", text: `${cut.cutNumber}컷 · ${story.storyTitle}`, x: 32, y: 32, width: contentWidth, fontSize: 28, fill: "#18181b", fontStyle: "bold", rotation: 0 },
        { id: uid(), type: "text", name: "스토리보드 원문", text: cut.storyboardContent, x: 32, y: 108, width: contentWidth, fontSize: 22, fill: "#18181b", lineHeight: 1.5, rotation: 0 },
      ],
    };
  });
  const first = generated[0];
  if (!first) throw new Error("추가할 컷이 없어요.");
  return { pages: [...pages, ...generated], firstPageId: first.id };
}

interface ImportContext {
  readonly story: TgToTdExportPackage;
  readonly canvasWidth: number;
  readonly readPages: () => readonly PageState[];
  readonly canEdit: () => boolean;
  readonly commitPages: (pages: PageState[]) => boolean;
  readonly onApplied: (firstPageId: string) => void;
}

/** 현재 캔버스 bridge의 권한·저장·실행 취소 명령으로 한 번만 확정한다. */
export function importStoryPanels(context: ImportContext): boolean {
  if (!context.canEdit()) return false;
  const planned = appendStoryPanels(context.readPages(), context.story, context.canvasWidth);
  if (!context.canEdit() || !context.commitPages(planned.pages)) return false;
  context.onApplied(planned.firstPageId);
  return true;
}
