// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dAssistantFrameStep } from "./StudioBg3dAssistantFrameStep";
import { StudioBg3dLiveInkStagePane } from "./StudioBg3dLiveInkStagePane";
import {
  StudioBg3dSceneAssistantWorkspace,
  type StudioBg3dSceneAssistantHost,
} from "./StudioBg3dSceneAssistantWorkspace";
import { StudioBg3dWebtoonAssetDropCard } from "./StudioBg3dWebtoonAssetDropCard";
import { CAMERA_PRESETS } from "./studio-bg3d-editor-derivations";
import {
  buildBakedCutLayerStack,
  buildBakedManuscriptCutLayer,
} from "./studio-bg3d-live-ink-bake-bridge";
import { STUDIO_BG3D_ASSISTANT_CAMERA_PRESETS } from "./studio-bg3d-scene-assistant";
import {
  WEBTOON_NPR_QUICK_LOOK_PRESETS,
  computeWebtoonAssetNormalizationPlan,
  fetchHeroGlbAsVerifiedFile,
  parseGlbBinaryInspection,
} from "./studio-bg3d-webtoon-asset-normalizer";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-viewport" />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildSyntheticGlbBytes(gltfJson: Record<string, unknown>): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(JSON.stringify(gltfJson));
  const paddedLen = Math.ceil(encoded.byteLength / 4) * 4;
  const totalLen = 12 + 8 + paddedLen;
  const bytes = new Uint8Array(new ArrayBuffer(totalLen));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  view.setUint32(12, paddedLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(encoded, 20);
  for (let i = 20 + encoded.byteLength; i < totalLen; i += 1) {
    bytes[i] = 0x20;
  }
  return bytes;
}

function createAssistantHost(
  overrides: Partial<StudioBg3dSceneAssistantHost> = {},
): StudioBg3dSceneAssistantHost {
  return {
    open: true,
    operation: "insert",
    primitives: [{ id: "stage-floor" }],
    customModels: [],
    sharedCharacterCaptureElementIds: [],
    selectedIds: new Set<string>(),
    setSelectedIds: vi.fn(),
    modelLibrary: [],
    genericModelClassifications: new Map(),
    transformMode: "translate",
    lineArtPreview: false,
    placementActive: false,
    placementSession: { phase: "idle" },
    addSceneTemplate: vi.fn(() => true),
    addCustomModelToScene: vi.fn().mockResolvedValue(true),
    addPrimitive: vi.fn(),
    applyCameraPreset: vi.fn(),
    zoomCameraBy: vi.fn(),
    setTransformMode: vi.fn(),
    setLineArtPreview: vi.fn(),
    updateLtLineSettings: vi.fn(),
    updateLtToneSettings: vi.fn(),
    applyWebtoonAtmospherePreset: vi.fn(),
    groundSelectedEntity: vi.fn(),
    focusSelectedEntity: vi.fn(),
    duplicateSelected: vi.fn(),
    deleteSelected: vi.fn(),
    handleSaveToLibrary: vi.fn(),
    handleInsert: vi.fn(),
    setActivePanelTab: vi.fn(),
    setModelsPanelActivated: vi.fn(),
    setViewEditorSection: vi.fn(),
    setLtEditorSection: vi.fn(),
    ...overrides,
  };
}

describe("AI 3D · 외부 GLB 웹툰 자동 정규화기 및 드롭 인스펙터", () => {
  it("실제 Blender 5.3 히어로 GLB 바이너리에서 면 수·재질 수·치수를 정확히 파싱한다", () => {
    const heroPath = resolve(
      process.cwd(),
      "apps/web/public/models/kwebtoon-hero/rofan-imperial-arch-chandelier.glb",
    );
    const bytes = new Uint8Array(readFileSync(heroPath));
    const inspected = parseGlbBinaryInspection(bytes);
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;

    expect(inspected.triangleCount).toBeGreaterThan(10_000);
    expect(inspected.materialCount).toBe(4);
    expect(inspected.hasBounds).toBe(true);

    const plan = computeWebtoonAssetNormalizationPlan(inspected, "room", "mobile");
    expect(plan.budgetStatus).toBe("ready");
    expect(plan.budgetBadgeKo).toBe("웹툰 즉시 배치 가능");
  });

  it("밀리미터·바닥 매몰·초과 예산 GLB를 감지해 바닥 Y=0 접지와 웹툰 실측 배율을 산출한다", () => {
    const mmBytes = buildSyntheticGlbBytes({
      asset: { version: "2.0" },
      nodes: [{ name: "AI_Generated_Sword" }],
      materials: [{ name: "M1" }, { name: "M2" }, { name: "M3" }, { name: "M4" }, { name: "M5" }],
      accessors: [
        { count: 120_000, min: [-120, -450, -60], max: [120, 450, 60] },
        { count: 540_000 },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    });

    const inspected = parseGlbBinaryInspection(mmBytes);
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;

    expect(inspected.triangleCount).toBe(180_000);
    expect(inspected.materialCount).toBe(5);
    expect(inspected.unitAxisReport.unitAnomaly).toBe("millimeters-1000x");

    const charPlan = computeWebtoonAssetNormalizationPlan(inspected, "character", "mobile");
    expect(charPlan.budgetStatus).toBe("over-budget");
    expect(charPlan.needsFloorGrounding).toBe(true);
    expect(charPlan.floorGroundOffsetY).toBeGreaterThan(0);
    expect(charPlan.normalizedSizeMeters[1]).toBeCloseTo(1.68, 1);
    expect(charPlan.warningsKo.length).toBeGreaterThanOrEqual(2);

    const broken = parseGlbBinaryInspection(new Uint8Array([1, 2, 3, 4]));
    expect(broken.ok).toBe(false);
  });

  it("StudioBg3dWebtoonAssetDropCard가 GLB를 검사하고 선택한 웹툰 스타일과 함께 전달한다", async () => {
    const onImportPreparedFile = vi.fn().mockResolvedValue(true);
    const onApplyQuickLook = vi.fn();
    const glbBytes = buildSyntheticGlbBytes({
      asset: { version: "2.0" },
      nodes: [{ name: "CafeCup" }],
      materials: [{ name: "Ceramic" }],
      accessors: [{ count: 300, min: [-0.1, -0.05, -0.1], max: [0.1, 0.2, 0.1] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
    });
    const glbFile = new File([glbBytes], "cafe-cup.glb", { type: "model/gltf-binary" });
    Object.defineProperty(glbFile, "arrayBuffer", {
      value: async () => glbBytes.buffer.slice(glbBytes.byteOffset, glbBytes.byteOffset + glbBytes.byteLength),
    });

    render(
      <StudioBg3dWebtoonAssetDropCard
        defaultExpanded
        deviceProfile="desktop"
        onImportPreparedFile={onImportPreparedFile}
        onApplyQuickLook={onApplyQuickLook}
      />,
    );

    const input = screen.getByLabelText("웹툰 자동 맞춤용 GLB 파일 선택");
    fireEvent.change(input, { target: { files: [glbFile] } });

    await waitFor(() => {
      expect(screen.getByTestId("bg3d-webtoon-inspection-summary")).toBeTruthy();
    });
    expect(screen.getByTestId("bg3d-webtoon-inspection-summary").textContent).toContain("100면");

    fireEvent.click(screen.getByRole("button", { name: /드라마틱 역광 컷/ }));
    expect(onApplyQuickLook).toHaveBeenCalledWith(
      expect.objectContaining({ id: "dramatic-backlight", atmospherePresetId: "backlight" }),
    );

    fireEvent.click(screen.getByTestId("bg3d-webtoon-import-prepared-btn"));
    await waitFor(() => {
      expect(onImportPreparedFile).toHaveBeenCalledWith(
        glbFile,
        expect.objectContaining({ id: "dramatic-backlight" }),
      );
    });
    expect(WEBTOON_NPR_QUICK_LOOK_PRESETS).toHaveLength(3);
  });
});

describe("웹툰 연출 카메라(더치앵글·오버더숄더) · 장면 도우미 분위기 스트립 · 프로 랩 실제 연동", () => {
  it("더치앵글(-14° 기울기)과 오버더숄더 카메라 프리셋과 4종 분위기 빠른 선택이 동작한다", () => {
    expect(CAMERA_PRESETS.dutch?.dutchRollDegrees).toBe(-14);
    expect(CAMERA_PRESETS.dutch?.fovDegrees).toBe(38);
    expect(CAMERA_PRESETS.overShoulder?.fovDegrees).toBe(42);
    expect(STUDIO_BG3D_ASSISTANT_CAMERA_PRESETS.map((p) => p.id)).toEqual(
      expect.arrayContaining(["dutch", "overShoulder"]),
    );

    const onCameraPreset = vi.fn();
    const onApplyAtmosphere = vi.fn();
    render(
      <StudioBg3dAssistantFrameStep
        activeCameraPreset="threeQuarter"
        activeAtmosphereId="day"
        lineArtPreview={false}
        busy={false}
        onCameraPreset={onCameraPreset}
        onZoomCameraBy={vi.fn()}
        onToggleLineArtPreview={vi.fn()}
        onApplyAtmosphere={onApplyAtmosphere}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /더치앵글/ }));
    expect(onCameraPreset).toHaveBeenCalledWith("dutch");

    fireEvent.click(screen.getByRole("button", { name: /오버더숄더/ }));
    expect(onCameraPreset).toHaveBeenCalledWith("overShoulder");

    fireEvent.click(screen.getByTestId("scene-assistant-mood-sunset"));
    expect(onApplyAtmosphere).toHaveBeenCalledWith(expect.objectContaining({ id: "sunset" }));
  });

  it("프로 랩 선화·명암 통일 적용이 levels와 widthPx를 실제 LT 설정에 올바르게 전달하고 히어로 GLB를 대체 경로로 가져온다", async () => {
    const heroBytes = buildSyntheticGlbBytes({
      asset: { version: "2.0" },
      nodes: [{ name: "HeroArch" }],
      materials: [{ name: "Marble" }],
      accessors: [{ count: 36, min: [-1, 0, -1], max: [1, 3, 1] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => heroBytes.buffer.slice(0),
    })) as unknown as typeof fetch;
    vi.stubGlobal("fetch", fetchMock);

    const verifiedFile = await fetchHeroGlbAsVerifiedFile(
      { id: "rofan-imperial-arch-chandelier", glbUrl: "/models/kwebtoon-hero/rofan-imperial-arch-chandelier.glb" },
      fetchMock,
    );
    expect(verifiedFile.name).toBe("rofan-imperial-arch-chandelier.glb");

    const importMarketplaceModelFiles = vi.fn().mockResolvedValue(true);
    const host = createAssistantHost({
      addCustomModelToScene: vi.fn().mockResolvedValue(false),
      importMarketplaceModelFiles,
    });

    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    const summary = screen.getByText("한국 웹툰 3D 프로 랩");
    const details = summary.closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));

    await waitFor(() => {
      expect(screen.getByTestId("studio-3d-webtoon-pro-panel")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: /장면에 선화·명암 통일 적용/ }));
    expect(host.setLineArtPreview).toHaveBeenCalledWith(true);
    expect(host.updateLtToneSettings).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "cel", levels: 3 }),
    );
    expect(host.updateLtLineSettings).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, widthPx: 1.6 }),
    );

    const placeButtons = screen.getAllByRole("button", { name: "장면에 배치" });
    fireEvent.click(placeButtons[0]!);
    await waitFor(() => {
      expect(importMarketplaceModelFiles).toHaveBeenCalledWith(
        [expect.objectContaining({ name: "rofan-imperial-arch-chandelier.glb" })],
        expect.objectContaining({ status: "owned", commercialUse: true }),
      );
    });
  });
});

describe("3D→2D 멀티패스 원고 컷 레이어 분리 계약 및 법선 패스 뷰어", () => {
  it("buildBakedCutLayerStack이 선화·접지 그림자·채색·깊이·빛 방향 5패스 레이어 스택을 생성한다", () => {
    const baked = buildBakedManuscriptCutLayer({
      capture: {
        sceneId: "rofan-hall",
        cameraId: "cam-02",
        stage: "live-ink",
        widthPx: 960,
        heightPx: 540,
        inkPassRef: "data:image/png;base64,INK",
        shadedPassRef: "data:image/png;base64,SHADED",
        depthPassRef: "data:image/png;base64,DEPTH",
        aoPassRef: "data:image/png;base64,AO",
        normalPassRef: "data:image/png;base64,NORMAL",
        inkLineWeightPx: 1.6,
        assetIds: ["asset-a", "asset-b", "asset-a"],
        capturedAt: "2026-12-02T03:00:00.000Z",
      },
      targetDocumentId: "ep-14",
      targetCutIndex: 2,
      previewMode: "split-wipe",
      splitWipeRatio: 0.5,
    });
    expect(baked.ok).toBe(true);
    if (!baked.ok) return;

    const stack = buildBakedCutLayerStack(baked.layer);
    expect(stack.nonDestructive).toBe(true);
    expect(stack.rightsBomAssetIds).toEqual(["asset-a", "asset-b"]);
    expect(stack.hasDepthPass).toBe(true);
    expect(stack.hasShadowPass).toBe(true);
    expect(stack.hasNormalPass).toBe(true);
    expect(stack.layers.map((entry) => entry.passKind)).toEqual([
      "shaded",
      "ao",
      "ink",
      "depth",
      "normal",
    ]);
    expect(stack.layers.find((entry) => entry.passKind === "ink")).toMatchObject({
      blendMode: "multiply",
      visibleByDefault: true,
    });
    expect(stack.layers.find((entry) => entry.passKind === "depth")).toMatchObject({
      visibleByDefault: false,
    });
    expect(stack.layers.find((entry) => entry.passKind === "normal")).toMatchObject({
      visibleByDefault: false,
    });
  });

  it("StudioBg3dLiveInkStagePane에서 선화·깊이·접지 그림자·빛 방향 패스를 모두 전환해 확인할 수 있다", () => {
    render(
      <StudioBg3dLiveInkStagePane
        mode="live-ink-only"
        captureSnapshot={{
          sceneId: "rofan-hall",
          cameraId: "cam-02",
          stage: "live-ink",
          widthPx: 960,
          heightPx: 540,
          inkPassRef: "data:image/png;base64,INK",
          shadedPassRef: "data:image/png;base64,SHADED",
          depthPassRef: "data:image/png;base64,DEPTH",
          aoPassRef: "data:image/png;base64,AO",
          normalPassRef: "data:image/png;base64,NORMAL",
          inkLineWeightPx: 1.6,
          assetIds: ["asset-a"],
          capturedAt: "2026-12-02T03:00:00.000Z",
        }}
      />,
    );

    const normalBtn = screen.getByTestId("studio-bg3d-live-ink-pass-btn-normal");
    expect(normalBtn.textContent).toContain("빛 방향");
    fireEvent.click(normalBtn);
    expect(screen.getByTestId("studio-bg3d-live-ink-only-pane").getAttribute("data-live-ink-pass")).toBe("normal");
    expect(screen.getByTestId("studio-bg3d-live-ink-pass-image").getAttribute("src")).toBe("data:image/png;base64,NORMAL");

    const shadowBtn = screen.getByTestId("studio-bg3d-live-ink-pass-btn-ao");
    expect(shadowBtn.textContent).toContain("접지 그림자");
    fireEvent.click(shadowBtn);
    expect(screen.getByTestId("studio-bg3d-live-ink-only-pane").getAttribute("data-live-ink-pass")).toBe("ao");
  });
});
