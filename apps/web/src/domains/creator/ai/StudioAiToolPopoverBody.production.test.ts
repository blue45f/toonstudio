import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

const popover = read("./StudioAiToolPopoverBody.tsx");
const workflow = read("./StudioProductionWorkflowPanel.tsx");
const episodeGateway = read("./StudioAiEpisodeProductionGateway.tsx");
const episodeLoader = read("./studio-ai-episode-production-loader.ts");
const suiteGateway = read("./StudioAiSuperSuiteGateway.tsx");
const suiteLoader = read("./studio-ai-super-suite-loader.ts");

describe("StudioAiToolPopoverBody webtoon AI production wiring", () => {
  it("keeps both advanced modals off the initial studio chunk, behind intent-owned gateways", () => {
    // The popover owns neither a dialog lifetime nor a lazy boundary; the gateways do.
    expect(popover).not.toContain("import(");
    expect(popover).not.toContain("useState(");
    expect(episodeLoader).toContain('import("./StudioAiEpisodeProductionModal")');
    expect(episodeLoader).toContain("createStudioIntentLazyLoader");
    expect(episodeGateway).toContain("lazyRetry(");
    expect(episodeGateway).toContain("studioAiEpisodeProductionModalLoader.load");
    expect(suiteLoader).toContain('import("./StudioAiSuperSuiteModal")');
    expect(suiteLoader).toContain("createStudioIntentLazyLoader");
    expect(suiteGateway).toContain("studioAiSuperSuiteModalLoader.load");
  });

  it("launches episode production and the super suite through intent, with chunk warm-up", () => {
    expect(popover).toContain(
      "onOpenEpisodeProduction={() => requestStudioAiEpisodeProductionOpen()}"
    );
    expect(popover).toContain(
      "onPreloadEpisodeProduction={preloadStudioAiEpisodeProductionModal}"
    );
    expect(popover).toContain("requestStudioAiSuperSuiteOpen()");
    expect(popover).toContain("onPreloadSuperSuite={preloadStudioAiSuperSuiteModal}");
    expect(popover).toContain(
      "<StudioAiEpisodeProductionGateway onApplyPlan={applyEpisodeProductionPlan} />"
    );
    const gatewayProps = popover.match(/<StudioAiSuperSuiteGateway\b([\s\S]*?)\/>/u)?.[1] ?? "";
    expect(gatewayProps).toMatch(/\bonApplyPrompt\s*=\s*\{\s*applySuperSuitePrompt\s*\}/u);
    const blockingExpression = gatewayProps.match(/\bstoryEditingBlocked\s*=\s*\{([^{}]+)\}/u)?.[1] ?? "";
    expect(blockingExpression.split("||").map((term) => term.trim()).sort()).toEqual([
      "toolBelt.masterEditMode", "toolBelt.activeSurfaceReviewLocked",
      "toolBelt.pageEditLocked", "toolBelt.collaborationDocumentLocked",
    ].sort());
    const modalProps = suiteGateway.match(/<StudioAiSuperSuiteModal\b([\s\S]*?)\/>/u)?.[1] ?? "";
    expect(modalProps).toMatch(/\bstoryEditingBlocked\s*=\s*\{\s*storyEditingBlocked\s*\}/u);
  });

  it("keeps AI controls above the canvas and exposes truthful recovery entry points", () => {
    expect(popover).toContain('data-studio-ai-pointer-shield="true"');
    expect(popover).toContain("const textAiReady =");
    expect(popover).toContain("serverLoginRequired");
    expect(popover).toContain("configured={textAiReady}");
    expect(popover).toContain('data-studio-ai-translation-launcher="true"');
    expect(popover).toContain('data-studio-ai-localization-qa-launcher="true"');
    expect(popover).toContain("<StudioAdvancedAiTools");
  });

  it("번역·검수 묶음에 기기 안 '그림 속 글자 번역' 진입 버튼을 두고 키 문구로 OCR 화면을 연다", () => {
    expect(popover).toContain('import "../lettering/studio-dialogue-ocr-i18n";');
    expect(popover).toContain('surface: "translate" | "qa" | "review" | "ocr"');
    expect(popover).toContain('onClick={() => openTranslationSurface("ocr")}');
    expect(popover).toContain('data-studio-ai-comic-ocr-launcher="true"');
    expect(popover).toContain('t("studio.aiToolPopover.comicOcr", "그림 속 글자 번역")');
    expect(popover).toContain('t("studio.aiToolPopover.comicOcrHint", "기기 안에서 읽고, 지우고, 식자해요")');
    expect(popover).toContain('t("studio.aiToolPopover.comicOcrOpened", "그림 속 글자 번역 화면을 열었어요.")');
  });

  it("그림 레이어 AI 지우기·채우기·넓히기 진입 버튼은 인스펙터에 열기를 요청하고 결과를 알린다", () => {
    expect(popover).toContain('import "./studio-free-image-layer-edit-i18n";');
    expect(workflow).toContain('data-studio-ai-layer-edit-launcher="true"');
    expect(popover).toContain('requestStudioFreeLayerEdit("remove", Date.now(), { wakeInspector: false })');
    expect(popover).toContain("studioFreeLayerEditRouteNoticeKey(routed.outcome)");
    expect(popover).toContain("onOpenLayerEdit={openLayerEdit}");
    expect(workflow).toContain("onClick={onOpenLayerEdit}");
  });

  it("그림 레이어 AI 입체 명암 진입 버튼은 자동 명암(AI 입체)에 열기를 요청하고 결과를 알린다", () => {
    expect(popover).toContain('import "../shading/studio-shading-depth-i18n";');
    expect(workflow).toContain('data-studio-ai-shading-depth-launcher="true"');
    expect(popover).toContain('requestStudioShadingAssistOpen("depth", Date.now(), { wakeInspector: false })');
    expect(popover).toContain("studioShadingAssistRouteNoticeKey(routed.outcome)");
    expect(popover).toContain("onOpenShadingDepth={openShadingDepth}");
    expect(workflow).toContain("onClick={onOpenShadingDepth}");
    // 모델·워커는 버튼을 눌러도 이 묶음에 들어오지 않는다(형태 읽기를 눌러야 동적 import).
    expect(popover).not.toContain("onnx-depth");
  });

  it("hands the complete approved episode into the editable scenario production flow", () => {
    expect(popover).toContain("createStudioAiComicComposerHandoff(plan)");
    expect(popover).toContain("requestStudioAiComicComposerOpen(handoff)");
    expect(popover).toContain("handoff.totalCuts");
    expect(popover).not.toContain("applyEpisodeBatchPrompt");
  });
});


describe("닫힌 작업 패널의 제작 도구 진입", () => {
  it("상시 데스크톱·모바일 헤더가 정본 열기 경로를 소유하고 인스펙터가 대기 요청을 재검사한다", () => {
    const header = read("../studio-cuttoon-editor/StudioDrawingClarityBar.tsx");
    const inspector = read("../useStudioInspectorAsideModel.ts");
    expect(header).toContain("useStudioImageToolInspectorWake(s.studioMobileEditingDockHandlers.openInspectorRoute)");
    expect(header.indexOf("useStudioImageToolInspectorWake(s.")).toBeLessThan(header.indexOf("if (!clarity) return null"));
    expect(inspector).toContain("useStudioInspectorImageToolRequests({");
  });
});
