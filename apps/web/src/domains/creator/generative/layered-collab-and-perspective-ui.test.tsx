// @vitest-environment jsdom
import { layeredTestDatabase } from "./__tests__/layered-stage-storage-fixture";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStagedStudioComfyLineartGuide,
  readStagedStudioComfyLineartGuide,
} from "../ai/studio-comfy-lineart-guide-bridge";
import { StudioRulersPanel } from "../drawing/StudioRulersPanel";
import { clearPendingScenarioGraphSeed } from "../editorial-remix/storyboard/scenario-node-bridge";
import { resetFreshIdeasBridgeEnvelope } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import { clearScenarioRuntimeYieldEvents } from "../motion-webtoon/scenario-runtime-yield-telemetry";
import { StudioScenarioNodeWorkbench } from "../motion-webtoon/StudioScenarioNodeWorkbench";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import { getProductStudioPaletteSqliteRepository } from "../color/palette-sqlite-repository";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { loadDocumentLayerRecipes, mergeDocumentLayerRecipes, saveLayerComfyRecipe, type LayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";
import { LayeredStageCollabAndGuideControls, type LayeredStageCollabAndGuideControlsProps } from "./LayeredStageCollabAndGuideControls";
import { serializeStudioCollabPaletteRecipeBundleJson } from "./studio-collab-palette-recipe-bundle";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => "ui-wave-tester",
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>()),
  useBilingual: () => (ko: string) => ko,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
  clearPendingScenarioGraphSeed();
  clearStagedStudioComfyLineartGuide("ui-wave-tester");
  clearStagedStudioComfyLineartGuide(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스튜디오 5대 고도화 실배선 UI 통합 테스트", () => {
  it("02 · StudioRulersPanel에서 원근 가이드를 켜면 원클릭 ComfyUI 구도 가이드 합성 스테이징이 동작한다", () => {
    const onStageSpy = vi.fn();
    render(
      <StudioRulersPanel
        initialPerspectiveGuideEnabled
        initialPerspectiveAuxiliaryKind="curvilinear"
        onStagePerspectiveGuideToAi={onStageSpy}
      />,
    );

    const stageBtn = screen.getByTestId("studio-rulers-stage-comfy-guide-btn");
    fireEvent.click(stageBtn);

    expect(onStageSpy).toHaveBeenCalledTimes(1);
    expect(
      screen.getByTestId("studio-rulers-staged-comfy-status").textContent,
    ).toContain("ComfyUI 선화 슬롯에 올렸어요");
    const staged = readStagedStudioComfyLineartGuide(null);
    expect(staged?.labelKo).toContain("2D 2점 투시 · 원호 보조선");
    expect(staged?.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("공유 파일을 먼저 검토하고 새 팔레트와 현재 원고의 일치 레시피를 각각 복원한다", async () => {
    const downloads: Array<{ readonly name: string; readonly blob: Blob }> = [];
    const notices: string[] = [];
    const errors: string[] = [];
    const onRestoreRecipes = vi.fn();
    const onSelectColorHex = vi.fn();
    const doc = createInitialWorkbenchState(512, 512);
    const [matchingLayer, existingLayer] = doc.layers;
    if (!matchingLayer || !existingLayer) throw new Error("테스트용 레이어가 부족해요.");
    const recipe = {
      templateId: "controlnet-ipadapter-hybrid" as const, seed: 42, checkpointName: "webtoon.safetensors",
      controlNetName: "lineart", guideImageName: "", faceReferenceImageName: "", wanUnetName: "",
      promptFingerprint: "fixture", imageContentHash: "0123456789abcdef", capturedAtIso: "2026-12-09T02:30:00.000Z",
    };
    const existing = { [existingLayer.id]: { ...recipe, seed: 17 } };
    await mergeDocumentLayerRecipes("ui-wave-tester", doc.documentId, existing);

    render(
      <LayeredStageCollabAndGuideControls
        actorId="ui-wave-tester"
        documentIdentity="review-document"
        doc={doc}
        moodId="sunlit-station"
        selectedColorHex="#232128"
        balloonSafeZoneLayout="top-right-lead"
        layerRecipes={{}}
        locked={false}
        hydrating={false}
        buttonClass="btn"
        onDownloadBlob={(blob, name) => downloads.push({ name, blob })}
        onRestoreRecipes={onRestoreRecipes}
        onSelectColorHex={onSelectColorHex}
        onNotice={(msg) => notices.push(msg)}
        onError={(msg) => errors.push(msg)}
      />,
    );

    fireEvent.change(screen.getByTestId("layered-perspective-preset-select"), {
      target: { value: "two-point-fisheye" },
    });
    fireEvent.click(
      screen.getByTestId("layered-stage-perspective-comfy-guide-btn"),
    );
    expect(readStagedStudioComfyLineartGuide("ui-wave-tester")?.labelKo).toContain(
      "어안 곡선",
    );

    fireEvent.click(
      screen.getByTestId("layered-export-css-class-palette-btn"),
    );
    const readBlobAsText = (blob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error ?? new Error("read failed"));
        reader.readAsText(blob);
      });

    expect(downloads[0]?.name).toMatch(/-palette\.css$/u);
    const cssText = await readBlobAsText(downloads[0]!.blob);
    expect(cssText).toContain(".활성_펜_잉크");
    expect(cssText).toContain("color: #232128;");

    fireEvent.click(screen.getByTestId("layered-export-collab-bundle-btn"));
    expect(downloads[1]?.name).toMatch(/\.collab-palette-recipe\.json$/u);
    const bundleJson = await readBlobAsText(downloads[1]!.blob);

    const tamperedFile = new File(
      [bundleJson.replace("#232128", "#ff00aa")],
      "tampered.json",
      { type: "application/json" },
    );
    Object.defineProperty(tamperedFile, "text", {
      value: async () => bundleJson.replace("#232128", "#ff00aa"),
    });
    fireEvent.change(
      screen.getByTestId("layered-import-collab-bundle-input"),
      { target: { files: [tamperedFile] } },
    );
    await waitFor(() =>
      expect(errors.some((msg) => msg.includes("FNV-1a 무결성 다이제스트"))).toBe(
        true,
      ),
    );

    const sourceBundle = serializeStudioCollabPaletteRecipeBundleJson({
      documentId: "shared-doc", documentTitle: "협업 원고",
      palette: { name: "새벽", colors: [{ hex: "#123456" }] },
      layerRecipes: { [matchingLayer.id]: recipe, "unmatched-layer": { ...recipe, seed: 74 } },
      commercialRightsLedger: [],
    });
    const validFile = new File([sourceBundle.jsonText], "valid.json", {
      type: "application/json",
    });
    Object.defineProperty(validFile, "text", { value: async () => sourceBundle.jsonText });
    fireEvent.change(
      screen.getByTestId("layered-import-collab-bundle-input"),
      { target: { files: [validFile] } },
    );
    const preview = await screen.findByRole("region", { name: "가져올 협업 내용" });
    expect(preview.textContent).toContain("일치하는 레시피 1/2건");
    expect(onRestoreRecipes).not.toHaveBeenCalled();
    expect(onSelectColorHex).not.toHaveBeenCalled();
    expect(await loadDocumentLayerRecipes("ui-wave-tester", doc.documentId)).toEqual(existing);
    vi.mocked(acquireStudioLocalDatabase).mockResolvedValue(layeredTestDatabase());
    const repository = getProductStudioPaletteSqliteRepository();
    expect(await repository.list()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "첫 색을 펜에 적용" }));
    expect(onSelectColorHex).toHaveBeenCalledWith("#123456");
    fireEvent.click(screen.getByRole("button", { name: "새 팔레트로 저장" }));
    const palette = await waitFor(() => {
      expect(errors.slice(1)).toEqual([]);
      const option = screen.getByRole("option", { name: "새벽" });
      if (!(option instanceof HTMLOptionElement)) throw new Error("저장한 팔레트를 고를 수 없어요.");
      return option;
    });
    expect(await repository.list()).toEqual([expect.objectContaining({ id: palette.value, colors: ["#123456"] })]);
    expect(onRestoreRecipes).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "일치하는 레시피 복원" }));
    const expected = { ...existing, [matchingLayer.id]: recipe };
    await waitFor(() => expect(onRestoreRecipes).toHaveBeenCalledWith(expected));
    expect(await loadDocumentLayerRecipes("ui-wave-tester", doc.documentId)).toEqual(expected);
    fireEvent.change(screen.getByRole("combobox", { name: "내보낼 팔레트" }), { target: { value: palette.value } });
    fireEvent.click(screen.getByTestId("layered-export-collab-bundle-btn"));
    expect(JSON.parse(await readBlobAsText(downloads[2]!.blob)).paletteName).toBe("새벽");
  });

  it("펜 색이 올바르지 않으면 CSS 팔레트와 협업 번들의 내보내기를 막는다", () => {
    const download = vi.fn();
    const onError = vi.fn();
    render(<LayeredStageCollabAndGuideControls
      actorId={null}
      documentIdentity="invalid-color-document"
      doc={createInitialWorkbenchState(512, 512)}
      moodId="sunlit-station"
      selectedColorHex="broken"
      balloonSafeZoneLayout="none"
      layerRecipes={{}}
      locked={false}
      hydrating={false}
      buttonClass="btn"
      onDownloadBlob={download}
      onRestoreRecipes={vi.fn()}
      onSelectColorHex={vi.fn()}
      onNotice={vi.fn()}
      onError={onError}
    />);

    fireEvent.click(screen.getByTestId("layered-export-css-class-palette-btn"));
    fireEvent.click(screen.getByTestId("layered-export-collab-bundle-btn"));
    expect(download).not.toHaveBeenCalled();
    expect(onError.mock.calls).toEqual([
      ["펜 색과 조명 팔레트를 확인한 뒤 다시 저장해 주세요."],
      ["펜 색과 조명 팔레트를 확인한 뒤 다시 저장해 주세요."],
    ]);
  });

  it("03·04 · StudioScenarioNodeWorkbench에서 교정 3컷 콘티 시드 즉시 역처방·노드 그래프 임포트·모션 더빙 .srt 내보내기가 폐루프로 동작한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ projects: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-srt");
    const revokeSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);

    await clearScenarioRuntimeYieldEvents("ui-wave-tester", "deeptoon-demo-ep1");
    render(<StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} defaultExpanded />);

    await waitFor(() => expect(screen.getByTestId("runtime-yield-stage-corrective-seed-btn").matches(":disabled")).toBe(false));
    fireEvent.click(
      screen.getByTestId("runtime-yield-stage-corrective-seed-btn"),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("scenario-incoming-fresh-ideas-banner").textContent,
      ).toContain("교정 콘티"),
    );

    fireEvent.click(
      screen.getByTestId("scenario-import-fresh-ideas-seed-btn"),
    );
    await waitFor(() =>
      expect(
        screen.getByTestId("scenario-workbench-status").textContent,
      ).toContain("5단계 시나리오 노드 그래프로 불러왔어요"),
    );

    fireEvent.click(screen.getByTestId("scenario-export-motion-srt-btn"));
    expect(createObjectUrlSpy).toHaveBeenCalled();
    expect(
      screen.getByTestId("scenario-workbench-status").textContent,
    ).toContain("모션 더빙 SubRip(.srt) 자막");
    revokeSpy.mockRestore();
  });
});

let restoreDocumentSequence = 0;

function restoreBundleJson(recipe: LayerComfyRecipeMap[string]): string {
  return serializeStudioCollabPaletteRecipeBundleJson({
    documentId: "source-collab-document",
    documentTitle: "공유 팔레트",
    palette: { name: "공유 팔레트", colors: [{ name: "펜 잉크", hex: "#123456" }] },
    layerRecipes: { "imported-layer": recipe },
    commercialRightsLedger: [],
  }).jsonText;
}

function restoreFixture() {
  const seed = createInitialWorkbenchState(4, 4);
  const doc = {
    ...seed, activeLayerId: "imported-layer",
    layers: seed.layers.map((layer) => layer.id === seed.activeLayerId ? { ...layer, id: "imported-layer" } : layer),
    documentId: `deferred-restore-${++restoreDocumentSequence}`,
  };
  const recipe: LayerComfyRecipeMap[string] = {
    templateId: "controlnet-ipadapter-hybrid",
    seed: 101,
    checkpointName: "test-checkpoint.safetensors",
    controlNetName: "control_v11p_sd15_lineart",
    guideImageName: "perspective-guide.png",
    faceReferenceImageName: "face-reference.png",
    wanUnetName: "",
    promptFingerprint: "deferred-restore-prompt",
    imageContentHash: "0123456789abcdef",
    capturedAtIso: "2026-12-09T02:30:00.000Z",
  };
  const props: LayeredStageCollabAndGuideControlsProps = {
    actorId: "restore-artist-a",
    doc,
    documentIdentity: `${doc.documentId}:initial`,
    moodId: "sunlit-station",
    selectedColorHex: "#232128",
    balloonSafeZoneLayout: "none",
    layerRecipes: {},
    locked: false,
    hydrating: false,
    buttonClass: "btn",
    onDownloadBlob: vi.fn(),
    onRestoreRecipes: vi.fn(),
    onSelectColorHex: vi.fn(),
    onNotice: vi.fn(),
    onError: vi.fn(),
  };
  const storageKey = `ts_layered_comfy_recipes:${encodeURIComponent(props.actorId ?? "guest")}:${encodeURIComponent(doc.documentId)}`;
  return { props, recipe, storageKey, json: restoreBundleJson(recipe) };
}

function deferredBundleFile(name = "deferred.json") {
  let resolveText: (text: string) => void = () => { throw new Error("파일 읽기가 준비되지 않았어요."); };
  let rejectText: (cause: unknown) => void = () => { throw new Error("파일 읽기가 준비되지 않았어요."); };
  const promise = new Promise<string>((resolve, reject) => { resolveText = resolve; rejectText = reject; });
  const file = new File([], name, { type: "application/json" });
  const read = vi.fn(() => promise);
  Object.defineProperty(file, "text", { value: read });
  return { file, promise, read, resolve: (text: string) => resolveText(text), reject: (cause: unknown) => rejectText(cause) };
}

function selectBundle(file: File): void {
  fireEvent.change(screen.getByTestId("layered-import-collab-bundle-input"), { target: { files: [file] } });
}

describe("지연된 협업 번들 복원의 문서·계정·실행 경계", () => {
  it.each([
    "actor", "document", "identity", "lock", "hydrating", "unmount",
    "actor-roundtrip", "document-roundtrip", "identity-roundtrip", "lock-roundtrip",
  ] as const)("%s 전환 뒤 늦게 읽힌 번들은 저장·색상·상태를 바꾸지 않는다", async (change) => {
    const f = restoreFixture();
    const view = render(<LayeredStageCollabAndGuideControls {...f.props} />);
    const reading = deferredBundleFile();
    selectBundle(reading.file);
    expect(reading.read).toHaveBeenCalledOnce();

    if (change === "unmount") view.unmount();
    else {
      const next = change.startsWith("actor") ? { ...f.props, actorId: "restore-artist-b" }
        : change.startsWith("document") ? { ...f.props, doc: { ...f.props.doc, documentId: `${f.props.doc.documentId}-next` }, documentIdentity: "next-document" }
          : change.startsWith("identity") ? { ...f.props, documentIdentity: `${f.props.documentIdentity}:replaced` }
            : change === "hydrating" ? { ...f.props, hydrating: true }
              : { ...f.props, locked: true };
      view.rerender(<LayeredStageCollabAndGuideControls {...next} />);
      if (change.endsWith("-roundtrip")) view.rerender(<LayeredStageCollabAndGuideControls {...f.props} />);
    }

    await act(async () => { reading.resolve(f.json); await reading.promise; });

    expect(localStorage.getItem(f.storageKey)).toBeNull();
    expect(screen.queryByRole("region", { name: "가져올 협업 내용" })).toBeNull();
    expect(await loadDocumentLayerRecipes(f.props.actorId, f.props.doc.documentId)).toEqual({});
    expect(await loadDocumentLayerRecipes("restore-artist-b", f.props.doc.documentId)).toEqual({});
    expect(await loadDocumentLayerRecipes(f.props.actorId, `${f.props.doc.documentId}-next`)).toEqual({});
    expect(f.props.onRestoreRecipes).not.toHaveBeenCalled();
    expect(f.props.onSelectColorHex).not.toHaveBeenCalled();
    expect(f.props.onNotice).not.toHaveBeenCalled();
    expect(f.props.onError).not.toHaveBeenCalled();
  });

  it("같은 원고를 편집하는 동안 추가된 최신 레시피를 보존하고 검토 뒤 일치 항목만 명시적으로 복원한다", async () => {
    const f = restoreFixture();
    const original = await saveLayerComfyRecipe(f.props.actorId, f.props.doc.documentId, "kept-layer", { ...f.recipe, seed: 201 });
    const view = render(<LayeredStageCollabAndGuideControls {...f.props} layerRecipes={original} />);
    const reading = deferredBundleFile();
    selectBundle(reading.file);
    const latest = await saveLayerComfyRecipe(f.props.actorId, f.props.doc.documentId, "late-layer", { ...f.recipe, seed: 202 });
    view.rerender(<LayeredStageCollabAndGuideControls {...f.props}
      doc={{ ...f.props.doc, title: "파일을 읽는 동안 편집한 원고" }} layerRecipes={latest} />);
    await act(async () => { reading.resolve(f.json); await reading.promise; });
    await screen.findByRole("region", { name: "가져올 협업 내용" });
    expect(await loadDocumentLayerRecipes(f.props.actorId, f.props.doc.documentId)).toEqual(latest);
    expect(f.props.onRestoreRecipes).not.toHaveBeenCalled();
    expect(f.props.onSelectColorHex).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "첫 색을 펜에 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "일치하는 레시피 복원" }));
    const expected = { ...latest, "imported-layer": f.recipe };
    await waitFor(() => expect(f.props.onRestoreRecipes).toHaveBeenCalledOnce());
    expect(f.props.onRestoreRecipes).toHaveBeenLastCalledWith(expected);
    expect(await loadDocumentLayerRecipes(f.props.actorId, f.props.doc.documentId)).toEqual(expected);
    expect(f.props.onSelectColorHex).toHaveBeenCalledWith("#123456");
    expect(f.props.onError).not.toHaveBeenCalled();
  });

  it("검토 중 같은 레이어에 다른 레시피가 저장되면 새 기록을 덮어쓰지 않는다", async () => {
    const f = restoreFixture();
    render(<LayeredStageCollabAndGuideControls {...f.props} />);
    const reading = deferredBundleFile();
    selectBundle(reading.file);
    const latest = await saveLayerComfyRecipe(f.props.actorId, f.props.doc.documentId, "imported-layer", { ...f.recipe, seed: 203 });
    await act(async () => { reading.resolve(f.json); await reading.promise; });
    fireEvent.click(await screen.findByRole("button", { name: "일치하는 레시피 복원" }));
    await waitFor(() => expect(f.props.onError).toHaveBeenCalledWith(expect.stringMatching(/서로 다른/u)));
    expect(f.props.onRestoreRecipes).not.toHaveBeenCalled();
    expect(await loadDocumentLayerRecipes(f.props.actorId, f.props.doc.documentId)).toEqual(latest);
  });

  it("두 번째 선택 파일이 먼저 끝나면 첫 번째 파일의 늦은 완료는 덮어쓰지 않는다", async () => {
    const f = restoreFixture();
    render(<LayeredStageCollabAndGuideControls {...f.props} />);
    const first = deferredBundleFile("first.json"), second = deferredBundleFile("second.json");
    selectBundle(first.file);
    selectBundle(second.file);
    const latestRecipe = { ...f.recipe, seed: 303 };
    await act(async () => { second.resolve(restoreBundleJson(latestRecipe)); await second.promise; });
    await act(async () => { first.resolve(f.json); await first.promise; });

    const expected = { "imported-layer": latestRecipe };
    const restore = await screen.findByRole("button", { name: "일치하는 레시피 복원" });
    expect(f.props.onNotice).toHaveBeenCalledOnce();
    expect(f.props.onRestoreRecipes).not.toHaveBeenCalled();
    fireEvent.click(restore);
    await waitFor(() => expect(f.props.onRestoreRecipes).toHaveBeenCalledOnce());
    expect(await loadDocumentLayerRecipes(f.props.actorId, f.props.doc.documentId)).toEqual(expected);
    expect(f.props.onRestoreRecipes).toHaveBeenLastCalledWith(expected);
    expect(f.props.onNotice).toHaveBeenCalledTimes(2);
    expect(f.props.onError).not.toHaveBeenCalled();
  });

  it.each(["document", "unmount"] as const)("%s 전환 뒤 늦은 파일 읽기 실패는 이전 오류를 발표하지 않는다", async (change) => {
    const f = restoreFixture();
    const view = render(<LayeredStageCollabAndGuideControls {...f.props} />);
    const reading = deferredBundleFile();
    selectBundle(reading.file);
    if (change === "unmount") view.unmount();
    else view.rerender(<LayeredStageCollabAndGuideControls {...f.props} documentIdentity="replacement-document" />);
    await act(async () => {
      reading.reject(new Error("이전 파일을 읽지 못했어요."));
      await reading.promise.catch(() => undefined);
    });
    expect(await loadDocumentLayerRecipes(f.props.actorId, f.props.doc.documentId)).toEqual({});
    expect(f.props.onRestoreRecipes).not.toHaveBeenCalled();
    expect(f.props.onSelectColorHex).not.toHaveBeenCalled();
    expect(f.props.onNotice).not.toHaveBeenCalled();
    expect(f.props.onError).not.toHaveBeenCalled();
  });

  it("현재 원고에서 시작한 파일 읽기 실패는 오류를 정상 안내한다", async () => {
    const f = restoreFixture();
    render(<LayeredStageCollabAndGuideControls {...f.props} />);
    const reading = deferredBundleFile();
    selectBundle(reading.file);
    await act(async () => {
      reading.reject(new Error("현재 파일을 읽지 못했어요."));
      await reading.promise.catch(() => undefined);
    });
    expect(f.props.onError).toHaveBeenCalledOnce();
    expect(f.props.onError).toHaveBeenCalledWith("현재 파일을 읽지 못했어요.");
    expect(f.props.onRestoreRecipes).not.toHaveBeenCalled();
    expect(await loadDocumentLayerRecipes(f.props.actorId, f.props.doc.documentId)).toEqual({});
  });
});
