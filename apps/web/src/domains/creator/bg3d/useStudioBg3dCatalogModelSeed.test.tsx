// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { BoxGeometry, Mesh } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { findStudioObjectInsertItem, planStudioObjectInsertPlacement } from "../workspace/object-insert-catalog";
import {
  parseStudioObjectInsertDragPayload, resolveStudioBg3dObjectSeed, resolveStudioObjectInsertOpenSeed,
  serializeStudioObjectInsertDragPayload,
} from "../studio-object-insert-drag";
import { applyOrDeferStudioBg3dHistoryCamera } from "./studio-bg3d-camera-history-transition";
import type { StudioBg3dModelImportActions } from "./studio-bg3d-editor-model-import-actions";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import type { StudioBg3dOpeningCameraHost } from "./studio-bg3d-opening-camera";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults } from "./studio-bg3d-scene-document";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";
import { captureStageCatalogPropCamera } from "./studio-stage-catalog-prop-placement";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { useStudioBg3dCatalogModelSeed } from "./useStudioBg3dCatalogModelSeed";

import { useI18n } from "@/shared/lib/i18n";

const initialLang = useI18n.getState().lang;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useI18n.setState({ lang: initialLang }); });

function controls() {
  return {
    importModelFiles: vi.fn<StudioBg3dModelImportActions["importModelFiles"]>(async () => true),
    placeBundledEnvironment: vi.fn(async () => true),
    consume: vi.fn(), setError: vi.fn(), sessionKey: "page-a", ready: true,
  };
}

function openDeskBeforeControls(restored = false) {
  const options = controls();
  const host: StudioBg3dOpeningCameraHost = {
    operation: restored ? "update" : "insert", modalAssetSessionRef: { current: { epoch: 1 } },
    viewportApiRef: { current: null }, pendingInitialCameraRef: { current: defaults.camera },
    physicsRuntimeSourceRef: { current: { revision: 0, document: defaults, customModels: [], primitives: [] } },
  };
  const resumeCatalogPlacementRef: { current: (() => void) | null } = { current: null };
  const bytes = readFileSync(join(import.meta.dirname, "../../../../public/assets/3d/school_desk.glb"));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(bytes))));
  const hook = renderHook(({ sourceId }) => useStudioBg3dCatalogModelSeed({
    ...options, sourceId, stage: { viewportApiRef: host.viewportApiRef }, resumeCatalogPlacementRef,
    capturePropCamera: () => captureStageCatalogPropCamera(host),
  }), { initialProps: { sourceId: "blender_school_desk" } });
  return { ...options, host, resumeCatalogPlacementRef, hook };
}

function sceneModelSelection(itemId: string) {
  const item = findStudioObjectInsertItem(itemId);
  const plan = planStudioObjectInsertPlacement({ itemId, canvasWidth: 800, canvasHeight: 1200 });
  if (!item || !plan) throw new Error("장면 소품이 카탈로그에 없습니다.");
  const drag = parseStudioObjectInsertDragPayload(serializeStudioObjectInsertDragPayload({ item, plan }));
  if (!drag) throw new Error("잘못된 드롭 데이터입니다.");
  const click = resolveStudioObjectInsertOpenSeed(plan);
  expect(resolveStudioObjectInsertOpenSeed(drag)).toEqual(click);
  expect(click.poserSeedPropId).toBeNull();
  const seed = resolveStudioBg3dObjectSeed(click.bg3dSeedPrimitiveKind);
  expect(seed).toEqual({ seedPrimitiveKind: null, seedModelSourceId: item.sourceId });
  return { item, seed };
}

describe("요소 패널 가구 배치", () => {
  it.each(["기본", "구도 변경", "복원 거절"])("책상 파일을 먼저 받아도 컨트롤 연결 후 한 번만 배치한다 · %s", async mode => {
    const { host, resumeCatalogPlacementRef, importModelFiles, consume } = openDeskBeforeControls();
    await waitFor(() => expect(resumeCatalogPlacementRef.current).toEqual(expect.any(Function)));
    expect(importModelFiles).not.toHaveBeenCalled();
    expect(consume).not.toHaveBeenCalled();
    const frame = { view: defaults.camera, viewportAspect: 948 / 722 };
    const viewport = createStudioBg3dTrackedViewportApi({
      readView: () => frame.view, readFramingState: () => frame,
      applyView: () => mode !== "복원 거절", zoomBy: () => true, applyPreset: () => true, focusOn: vi.fn(),
    });
    host.viewportApiRef.current = viewport.api;
    applyOrDeferStudioBg3dHistoryCamera(viewport.api, host.pendingInitialCameraRef, defaults.camera);
    resumeCatalogPlacementRef.current?.();
    if (mode === "구도 변경") viewport.markInteraction();
    await waitFor(() => expect(consume).toHaveBeenCalledOnce());
    expect(resumeCatalogPlacementRef.current).toBeNull();
    expect(importModelFiles).toHaveBeenCalledOnce();
    const fit = importModelFiles.mock.calls[0]?.[5]?.fitArrivingFloorProp;
    const entry = findStageCatalogProp("original-3d-school-desk");
    if (!fit || !entry) throw new Error("학교 책상의 첫 구도가 없습니다.");
    const cached = createStudioBg3dCacheTestEntry({
      ...createStudioBg3dCacheTestRecord("desk", `sha256:${entry.sha256}`), byteSize: entry.byteLength,
    });
    cached.root.add(new Mesh(new BoxGeometry(1.1, 0.76, 0.6)));
    const fitted = fit(createBgCustomModelInstance("desk", 0), cached, frame);
    if (mode === "기본") expect(fitted?.fovDegrees).toBe(36);
    else expect(fitted).toBeNull();
  });

  it.each(["닫기", "선택 취소"])("컨트롤 연결 전 %s 후에는 내려받은 책상을 배치하지 않는다", async mode => {
    const { hook, resumeCatalogPlacementRef, importModelFiles, consume, setError } = openDeskBeforeControls();
    await waitFor(() => expect(resumeCatalogPlacementRef.current).toEqual(expect.any(Function)));
    const stale = resumeCatalogPlacementRef.current;
    if (mode === "닫기") hook.unmount();
    else hook.rerender({ sourceId: "" });
    expect(resumeCatalogPlacementRef.current).toBeNull();
    await act(async () => stale?.());
    expect(importModelFiles).not.toHaveBeenCalled();
    expect(consume).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });

  it("기존 원고에는 컨트롤을 기다리거나 구도를 바꾸지 않고 추가한다", async () => {
    const { resumeCatalogPlacementRef, importModelFiles, consume } = openDeskBeforeControls(true);
    await waitFor(() => expect(consume).toHaveBeenCalledOnce());
    expect(resumeCatalogPlacementRef.current).toBeNull();
    expect(importModelFiles).toHaveBeenCalledOnce();
    expect(importModelFiles.mock.calls[0]?.[5]).toBeUndefined();
  });

  it("학교 책상 파일을 받기 전에 첫 구도를 기록하고 검증된 소품의 배치 검사와 함께 넘긴다", async () => {
    const options = controls();
    const initial = { position: [1, 1, 1], target: [0, 0, 0], fovDegrees: 36, fitArrivingFloorProp: () => null } as const;
    const frame = vi.fn(() => initial);
    const capturePropCamera = vi.fn(() => frame);
    const bytes = readFileSync(join(import.meta.dirname, "../../../../public/assets/3d/school_desk.glb"));
    const download = vi.fn(async () => new Response(new Uint8Array(bytes)));
    vi.stubGlobal("fetch", download);
    renderHook(() => useStudioBg3dCatalogModelSeed({ ...options, capturePropCamera, sourceId: "blender_school_desk" }));
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(capturePropCamera).toHaveBeenCalledBefore(download);
    expect(frame).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "stage-prop-school-desk" }));
    const [, , , mount, placements, camera, replacement, current] = options.importModelFiles.mock.calls[0];
    expect(mount).toBe("floor");
    expect(placements).toEqual([{ classification: "prop", label: expect.any(String) }]);
    expect(camera).toBe(initial);
    expect(replacement).toBeUndefined();
    expect(current?.()).toBe(true);
  });

  it("클릭과 드롭의 동일한 seed를 렌더러 준비 후 장면 가져오기 경로에 한 번 전달한다", async () => {
    const { item, seed } = sceneModelSelection("obj-furniture-chair_v8");
    expect(resolveStudioBg3dObjectSeed("box")).toEqual({ seedPrimitiveKind: "box", seedModelSourceId: null });
    const options = controls();
    const bytes = readFileSync(join(import.meta.dirname, "../../../../public/assets/3d/refined-v8/chair.glb"));
    const fetcher = vi.fn(async () => new Response(new Uint8Array(bytes)));
    vi.stubGlobal("fetch", fetcher);
    const h = renderHook(({ ready }) => useStudioBg3dCatalogModelSeed({ ...options, ready, sourceId: seed.seedModelSourceId }),
      { wrapper: StrictMode, initialProps: { ready: false } });
    expect(fetcher).not.toHaveBeenCalled();
    h.rerender({ ready: true });
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(fetcher).toHaveBeenCalledWith(item.assetUrl, { signal: expect.any(AbortSignal) });
    expect(options.importModelFiles).toHaveBeenCalledTimes(1);
    const [files, rights, , mount, descriptors, , , guard] = options.importModelFiles.mock.calls[0];
    expect(mount).toBe("floor");
    expect(files[0].name).toBe("ToonStudio-refined-v8-chair.glb");
    expect(files[0].size).toBe(bytes.byteLength);
    expect(descriptors).toEqual([{ classification: "prop", label: item.sceneProp?.labelKo }]);
    expect(guard).toEqual(expect.any(Function));
    expect(rights?.licenseName).toBe("CC0-1.0");
    expect(options.setError).not.toHaveBeenCalled();
  });

  it.each([
    ["blender_neon_bench", "neom_bench_prop", "original-3d-neom-bench-prop", "floor", 0],
    ["blender_arcade_cabinet", "arcade_game_cabinet", "original-3d-arcade-game-cabinet", "floor", 0],
    ["blender_scifi_drone", "scifi_drone_bot", "original-3d-scifi-drone-bot", "free", 1.18],
    ["blender_robot_pet_v8", "refined-v8/robot_pet", "refined-v8-robot-pet", "floor", 0],
    ["blender_hanging_sign_v8", "refined-v8/hanging_sign", "refined-v8-hanging-sign", "free", 1.73],
  ] as const)("%s 클릭·드롭은 등록된 CC0 모델 하나를 독립 소품으로 배치한다", async (sourceId, path, fileId, mount, lift) => {
    const { item, seed } = sceneModelSelection(`obj-prop-${sourceId}`);
    if (!item.sceneProp) throw new Error("장면 소품의 프리셋이 없습니다.");
    const lang = sourceId === "blender_hanging_sign_v8" ? "en" : "ko";
    useI18n.setState({ lang });
    const label = lang === "en" ? item.sceneProp.labelEn : item.sceneProp.labelKo;
    const options = controls();
    const url = `/assets/3d/${path}.glb`;
    const bytes = readFileSync(join(import.meta.dirname, "../../../../public", url));
    const fetcher = vi.fn(async () => new Response(new Uint8Array(bytes)));
    vi.stubGlobal("fetch", fetcher);
    renderHook(() => useStudioBg3dCatalogModelSeed({ ...options, sourceId: seed.seedModelSourceId }), { wrapper: StrictMode });
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, { signal: expect.any(AbortSignal) });
    expect(options.importModelFiles).toHaveBeenCalledExactlyOnceWith(
      [expect.objectContaining({ name: `ToonStudio-${fileId}.glb`, type: "model/gltf-binary", size: bytes.byteLength })],
      { status: "public-domain", licenseName: "CC0-1.0", commercialUse: true, attributionRequired: false },
      expect.any(AbortSignal), mount, [{
        classification: "prop", label, ...(lift && { position: [0, lift, 0] }),
        ...(sourceId === "blender_arcade_cabinet" && { rotationYRadians: -Math.PI }),
      }],
      undefined, undefined, expect.any(Function),
    );
    expect(options.placeBundledEnvironment).not.toHaveBeenCalled();
    expect(options.setError).not.toHaveBeenCalled();
  });

  it("파일 크기가 같아도 등록한 모델과 내용이 다르면 실측값을 적용하지 않는다", async () => {
    const options = controls();
    const bytes = new Uint8Array(readFileSync(join(import.meta.dirname, "../../../../public/assets/3d/school_desk.glb")));
    bytes[bytes.length - 1] ^= 1;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(bytes)));
    renderHook(() => useStudioBg3dCatalogModelSeed({ ...options, sourceId: "blender_school_desk" }));
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(options.setError).toHaveBeenCalledWith(expect.stringContaining("일치하지 않아요"));
    expect(options.importModelFiles).not.toHaveBeenCalled();
  });

  it("인물이 로드되지 않은 상태에서 가구를 임의의 원점에 놓지 않는다", async () => {
    const options = controls();
    const bytes = readFileSync(join(import.meta.dirname, "../../../../public/assets/3d/school_desk.glb"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(bytes))));
    renderHook(() => useStudioBg3dCatalogModelSeed({
      ...options, sourceId: "blender_school_desk",
      stage: { customModels: [{ id: "lead", modelId: "figure" }], readyCloneIds: new Set() },
    }));
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(options.setError).toHaveBeenCalledWith(expect.stringContaining("빈자리"));
    expect(options.importModelFiles).not.toHaveBeenCalled();
  });

  it("카탈로그 소품의 GLB 헤더가 잘못되면 원고에 추가하지 않는다", async () => {
    const options = controls();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(24))));
    renderHook(() => useStudioBg3dCatalogModelSeed({ ...options, sourceId: "blender_school_desk" }));
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(options.setError).toHaveBeenCalledWith(expect.stringContaining("GLB"));
    expect(options.importModelFiles).not.toHaveBeenCalled();
  });

  it.each([
    ["ph_chandelier_03", { ceilingHeightMetres: 2.4 }],
    ["kn_furniture_bed_bunk", undefined],
  ] as const)("%s는 카탈로그에 등록된 설치 방식을 사용한다", async (sourceId, mount) => {
    const options = controls();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]))));
    renderHook(() => useStudioBg3dCatalogModelSeed({ ...options, sourceId }));
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(options.importModelFiles.mock.calls[0]?.[3]).toEqual(mount);
  });

  it("공식 배경은 원본 저장소 ID로 한 번 배치해 다른 기기에서도 같은 해시로 다시 연다", async () => {
    const item = findStudioObjectInsertItem("obj-environment-kr_modern_office_suite");
    if (!item?.bundledEnvironmentId) throw new Error("공식 배경에 원본 저장소 ID가 없습니다.");
    const options = controls();
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    renderHook(() => useStudioBg3dCatalogModelSeed({ ...options, sourceId: item.sourceId }), { wrapper: StrictMode });
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(options.placeBundledEnvironment).toHaveBeenCalledExactlyOnceWith(item.bundledEnvironmentId, "floor", { frameEmptyScene: true, indoorLighting: item.family === "scene-interior" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(options.importModelFiles).not.toHaveBeenCalled();
  });

  it("모르는 ID와 네트워크 오류는 원고 변경 없이 표시한다", async () => {
    const options = controls();
    const fetcher = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetcher);
    const h = renderHook(({ sourceId }) => useStudioBg3dCatalogModelSeed({ ...options, sourceId }),
      { initialProps: { sourceId: "https://example.invalid/model.glb" } });
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(1));
    expect(fetcher).not.toHaveBeenCalled();
    h.rerender({ sourceId: "ce_bench" });
    await waitFor(() => expect(options.consume).toHaveBeenCalledTimes(2));
    expect(options.setError).toHaveBeenLastCalledWith(expect.stringContaining("404"));
    expect(options.importModelFiles).not.toHaveBeenCalled();
  });

  it("늦게 도착한 이전 장면의 파일은 새 장면에 배치하지 않는다", async () => {
    const options = controls();
    let resolve: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((done) => { resolve = done; })));
    const h = renderHook(() => useStudioBg3dCatalogModelSeed({ ...options, sourceId: "chair_v8" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    h.unmount();
    await act(async () => resolve(new Response(new Uint8Array([1]))));
    expect(options.importModelFiles).not.toHaveBeenCalled();
    expect(options.consume).not.toHaveBeenCalled();
  });
});
