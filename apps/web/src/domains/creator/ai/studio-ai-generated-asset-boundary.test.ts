import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const fileUrl = new URL("../StudioCuttoonEditorHost.tsx", import.meta.url);
const source = readStudioCuttoonEditorHostSource("host-relative");
const modalsSource = readFileSync(
  new URL("../canvas/StudioCanvasModalsBody.tsx", import.meta.url),
  "utf8",
);
const sourceFiles = [
  ts.createSourceFile(fileUrl.pathname, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
  ...[
    new URL("./studio-scenario-image-generation.ts", import.meta.url),
    new URL("../cuttoon-edit/studio-image-ai-executors.ts", import.meta.url),
  ].map((url) =>
    ts.createSourceFile(url.pathname, readFileSync(url, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  ),
];

function functionSource(name: string): string {
  function find(node: ts.Node): ts.FunctionDeclaration | undefined {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name
      && !node.parameters[0]?.type?.getText(node.getSourceFile()).includes("EditorForwardSlots")) return node;
    return ts.forEachChild(node, find);
  }
  for (const file of sourceFiles) {
    const match = find(file);
    if (match) return match.getText(file);
  }
  throw new Error(`Missing function ${name}`);
}

function expectInOrder(value: string, fragments: readonly string[]): void {
  let cursor = -1;
  for (const fragment of fragments) {
    const next = value.indexOf(fragment, cursor + 1);
    expect(next, `Expected ${JSON.stringify(fragment)} after index ${cursor}`).toBeGreaterThan(cursor);
    cursor = next;
  }
}

function expectProvenanceBeforeAwait(name: string, request = /\bawait /u): void {
  const value = functionSource(name);
  const captureIndex = value.indexOf("captureStudioAiGeneratedAssetProvenance");
  const firstAwaitIndex = value.search(request);
  expect(captureIndex, `${name} must capture request provenance`).toBeGreaterThanOrEqual(0);
  expect(firstAwaitIndex, `${name} must perform an asynchronous image request`).toBeGreaterThanOrEqual(0);
  expect(
    captureIndex,
    `${name} must capture provenance before the awaited image request`,
  ).toBeLessThan(firstAwaitIndex);
}

describe("Studio AI generated asset fail-closed boundary", () => {
  it("discards the pending notice action before closing and wires the named cancel handler", () => {
    expectInOrder(functionSource("cancelAiNotice"), [
      "aiNoticePendingActionRef.current = null",
      "setAiNoticeOpen(false)",
    ]);
    expect(modalsSource).toContain("<AiAssetNotice onCancel={cancelAiNotice}");
    expect(modalsSource).toContain("cancelAiNotice: () => void;");
    expect(modalsSource).not.toContain("setAiNoticeOpen={setAiNoticeOpen}");
  });

  it("uses the creator's image key when present, otherwise only the quota-limited free image route, and never an operator-paid fallback", () => {
    const value = functionSource("executeGenerateAsset");
    expectInOrder(value, [
      "const useFreeImage = !personalImageAi",
      "if (useFreeImage && serverAiStatus?.images?.configured !== true)",
      "setError(t(\"studio.hostStatus.apiKeyRequired\", \"설정에서 사용자 API 키를 등록한 뒤 다시 시도해 주세요.\"))",
      "return;",
      "studioFreeImageAiProviderContext(serverAiStatus?.images?.model)",
      "studioImageAiProviderContext(imageAiSettings)",
      "captureStudioAiGeneratedAssetProvenance(provider, \"generated\")",
      "beginTrackedStudioAiOperation",
      ".generateFreeServerBackgroundImage(providerPrompt)",
      "await generateBackgroundImage",
      "saveStudioAssetMutation",
      "addRenderedImage",
    ]);
    expect(value).not.toContain('import("@/platform/creator-client")');
    expect(value).not.toContain("await generateAsset");
    expect(value).not.toContain('transport: "server"');
  });

  it("loads image executors only after AI notice and rechecks the mutation ticket before use", () => {
    for (const name of ["onGenerateAiBackground", "requestColorize", "onGenerateAiCharacter"]) {
      expectInOrder(functionSource(name), ["captureStudioMutationTicket()", "runWithAiNotice", "runImageAiRequest"]);
    }
    expectInOrder(functionSource("runImageAiRequest"), [
      "canApplyStudioMutation(ticket)",
      "setBusy(true)",
      "await import(",
      "canApplyStudioMutation(ticket)",
      "await execute(",
    ]);
    expect(source).not.toMatch(/^import [^{]*\{\s*createStudioImageAiExecutors\b/mu);
    expect(source).not.toContain('from "./ai/studio-ai-reference-request"');
    expectInOrder(functionSource("requestColorize"), [
      "runImageAiRequest",
      "engine.buildReferenceColorizeRequest",
      "engine.executeAiColorize",
    ]);
  });

  it("captures request provenance before image awaits and never derives it after completion", () => {
    for (const functionName of [
      "executeGenerateAsset",
      "executeAiBackgroundGenerate",
      "executeAiColorize",
      "executeAiCharacterConsistency",
    ] as const) {
      expectProvenanceBeforeAwait(functionName);
    }
    // 시나리오는 장면·참조 권한을 먼저 확인하고 실제 이미지 요청 직전에 출처를 고정한다.
    const scenarioImageRequest = /\bawait (?:freeClient\.)?generate(?:FreeServer(?:Reference|Background)Image|ImageWithRoleReferences|ConsistentCharacterImage|BackgroundImage)\(/u;
    for (const functionName of ["executeGenerateScenarioImages", "executeRegenerateScenarioImage"]) {
      expectProvenanceBeforeAwait(functionName, scenarioImageRequest);
    }
    for (const file of sourceFiles) expect(file.text).not.toContain("currentImageAiProvenance");
  });

  it("fails closed before recording or paying for unresolved scenario references", () => {
    for (const functionName of [
      "executeGenerateScenarioImages",
      "executeRegenerateScenarioImage",
    ]) {
      const value = functionSource(functionName);
      expectInOrder(value, [
        "scenarioImageReferenceResolution.missing.length > 0",
        "return;",
        "beginTrackedStudioAiOperation",
        "await generateImageWithRoleReferences",
      ]);
      expect(value).toContain(
        "scenarioImageReferenceResolution.trackingAssetIds"
      );
      expect(value).toContain(
        "trackedReferenceAssetIds.map((assetId) => ({ assetId }))"
      );
    }
  });

  it("captures the character reference identity, source, and size before the notice gate", () => {
    expectInOrder(functionSource("onGenerateAiCharacter"), [
      "const reference = {",
      "elementId: selected.id",
      "src: selected.src",
      "width: selected.width",
      "height: selected.height",
      "runWithAiNotice",
    ]);
    expect(functionSource("executeAiCharacterConsistency")).toContain(
      "references: [{ assetId: reference.elementId }]"
    );
  });

  it("keeps prompts and menus open when a generated result cannot be committed", () => {
    expectInOrder(functionSource("executeGenerateAsset"), [
      "finalizeStudioAiGeneratedAssetProvenance(requestProvenance",
      "model: generated.model",
      "if (!addRenderedImage",
      "return;",
      "setAssetPrompt(\"\")",
      "setMenu(null)",
    ]);
    expectInOrder(functionSource("executeAiBackgroundGenerate"), [
      "if (!insertAiBackgroundImage",
      "setFailure",
      "return;",
      "setMenu(null)",
    ]);
    expectInOrder(functionSource("executeAiCharacterConsistency"), [
      "requestPageId !== currentPageIdRef.current",
      "return commitPages(",
      "addRenderedImage",
      "if (!addedOk)",
      "setFailure",
      "return;",
      "setMenu(null)",
    ]);
    expectInOrder(functionSource("executeAiColorize"), [
      "const resolved = resolveColorizeTarget(target, surfaceAccess)",
      "if (!resolved.patch(",
      "setFailure",
      "return;",
    ]);
    expectInOrder(functionSource("resolveColorizeTarget"), [
      "isRequestSurfaceActive(surface, access)",
      "access.readCurrentPages()",
      "access.readCurrentMasterElements()",
      "element.src !== src",
      "isEffectivelyLocked(element",
      "!locked",
      "access.patchMasterImageEl(elementId, patch)",
      "access.patchImageElOnPage(surface.pageId, elementId, patch)",
    ]);
    expectInOrder(functionSource("applyStudioImageAiCandidate"), [
      "canApplyMutation(target.ticket)",
      "resolveColorizeTarget(target, access)",
      "resolved?.patch(patch)",
    ]);
    expectInOrder(functionSource("patchImageElOnPage"), [
      "if (masterEditModeRef.current) return false;",
      "pageId === currentPageIdRef.current && pageId === aiImagePatchElRef.current.pageId",
      "return aiImagePatchElRef.current.patchEl(elId, patch);",
      "rejectElementSourceReplacement(target, patch)",
      "return commitPages(",
    ]);
    expectInOrder(functionSource("rejectElementSourceReplacement"), [
      "studioWorkAssetSourceReplacementReason",
      "studioLinked3dPassSourceReplacementReason",
      "setError(reason)",
    ]);
  });

  it("lets keyless scene image generation reach the free server image route, and nothing else", () => {
    // 개인 이미지 키가 없을 때 장면 이미지 버튼은 서버 무료 이미지가 준비돼 있으면 열린다(코믹 디렉터).
    // 호스트 처리기가 개인 키만 보고 먼저 빠져나가면 버튼이 아무 일도 하지 않는다.
    for (const name of ["onGenerateScenarioImages", "onRegenerateScenarioImage"]) {
      expect(functionSource(name)).toContain(
        "if (!personalImageAi && serverAiStatus?.images?.configured !== true) return;",
      );
    }
  });

  it("lets keyless colorize and character generation reach only the free reference-edit route", () => {
    // 개인 이미지 키가 없을 때 채색·캐릭터 생성은 서버 무료 참조 편집(klein)이 준비돼 있을 때만 열린다.
    // 실행부도 같은 상태를 받아야 무료 경로로 가고, 그 밖의 경우는 지금처럼 개인 키 경로만 쓴다.
    const freeReferences = "serverAiStatus?.images?.configured && serverAiStatus.images.references?.configured";
    expect(functionSource("requestColorize")).toContain(
      `if (!selected || selected.type !== "image" || aiColorizeBusy || (!personalImageAi && !(${freeReferences}))) return;`,
    );
    expect(functionSource("onGenerateAiCharacter")).toContain(
      `if (!selected || selected.type !== "image" || aiCharacterBusy || (!personalImageAi && !(${freeReferences}))) return;`,
    );
    expect(functionSource("runImageAiRequest")).toContain(`freeImageReferences: ${freeReferences} ? serverAiStatus.images.references : null, personalImageConfigured: personalImageAi,`);
    // 개인 키 판정은 텍스트 키·동의하지 않은 유료 키만 있으면 거짓인 개인 이미지 경로 기준이고(통합 AI 설정에서 한 번
    // 계산한다), 이미지 실행기·배경 생성은 그 경로(자동으로 써도 되는 첫 이미지 경로)로 요청하고 출처를 남긴다.
    expect(source).toContain("personalImageRoute = readUserAiPersonalImageRoutes(unifiedAi.configuration)[0], personalImageAi = personalImageRoute !== undefined, imageAiSettings: StudioAiSettings = personalImageRoute ?? aiSettings;");
    expect(functionSource("runImageAiRequest")).toContain("aiSettings: imageAiSettings, t,");
    expect(source).toContain("generateBackgroundImage(imageAiSettings, providerPrompt");
    expect(source).toContain("studioImageAiProviderContext(imageAiSettings)");
    expect(source).toContain("aiSettings: imageAiSettings, personalImageConfigured: personalImageAi,");
  });

  it("requires a successful document commit before dismissing a scenario preview", () => {
    const applyScenario = functionSource("onApplyScenarioPreview");
    expectInOrder(applyScenario, [
      "if (!commitPages(planned.pages))",
      "scenarioNewPageApplyFailed",
      "return false;",
      "setCurrentPageId(planned.firstPageId)",
      "if (!commit([...elements, ...newEls]",
      "scenarioCurrentPageApplyFailed",
      "return false;",
      "setScenarioResult(null)",
      "setScenarioOpen(false)",
      "return true;",
    ]);
  });
});
