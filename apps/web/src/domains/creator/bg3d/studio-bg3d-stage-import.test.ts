import { Object3D, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_STUDIO_SHARED_3D_SCENE_SESSION } from "../runtime-leaves/studio-shared-3d-character-identity";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import {
  applyOrDeferStudioBg3dHistoryCamera,
  rememberStudioBg3dCameraBeforeViewportRemount,
} from "./studio-bg3d-camera-history-transition";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import {
  commitStudioBg3dHistoryTransition,
  resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS, STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { frameExternalStageModel } from "./studio-bg3d-import-placement";
import { captureStudioBg3dOpeningCamera } from "./studio-bg3d-opening-camera";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";
import { canFrameIncomingCast } from "./studio-stage-linked-cast";
import { planStageBundleLayout } from "./studio-stage-bundle-layout";
import { resolveGenreStarterBundleSpawnPlan } from "./studio-stage-mcp-asset-packs";
import { STAGE_SKIES, studioStageFloor } from "./studio-stage-sky";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import {
  canDressIncomingStageCast,
  firstStudioLocationLight,
  frameFirstStudioLocation,
  commitStudioBg3dModelImport,
  fitStudioStageInitialCamera,
  readUneditedStudioStageView,
  stageOpeningView,
  type StudioStageImportCameraContext,
  type StudioStageInitialCamera,
} from "./studio-bg3d-stage-import";

const camera: StudioStageInitialCamera = { position: [2, 2, 6], target: [1, 1, 0], fovDegrees: 39 };
const document = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
const empty = { primitives: [], customModels: [], document };
const actors = [createBgCustomModelInstance("station", 0), createBgCustomModelInstance("person", 1)];

const backdrop = { ...camera, atmosphere: "apricot", scenery: "street", backdropOnly: true } as const;

function makeIncomingCast(count: number) {
  const guests = Array.from({ length: count }, (_, i) => createBgCustomModelInstance(`guest-${i}`, i));
  const scene = { ...empty, customModels: guests, document: { ...document, camera: { ...document.camera, zoom: 1.2 } } };
  const host = {
    operation: "insert" as const,
    liveSharedSceneSession: { enteringElementId: "lead", enteringCast: { guests } },
    sharedCharacters: [{ elementId: "lead" }], sharedCharacterCaptureElementIds: ["lead"],
    genericModelClassifications: new Map(guests.map(guest => [guest.modelId, "character"])),
    historyRef: { current: [createStudioBg3dHistorySnapshot(empty), createStudioBg3dHistorySnapshot(scene)] },
  };
  return { host, scene };
}

describe("첫 장소의 주변 풍경", () => {
  const fresh = { operation: "insert" as const };
  function locationHash(name: string) {
    const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === name);
    if (!asset) throw new Error("검수한 장소가 목록에 없습니다. " + name);
    return asset.sha256;
  }
  it.each([
    ["hangang_riverside_pavilion.glb", "apricot", "river"],
    ["coastal_signal_station.glb", "mist", "coast"],
    ["harbor_boat_repair_shed.glb", "apricot", "coast"],
    ["kr_school_rooftop_hero.glb", "apricot", "skyline"],
    ["botanical_glasshouse.glb", "sage", "park"],
    ["kr_seoul_alley_street_hero.glb", "apricot", "street"],
    ["rofan_imperial_palace_hall_balcony.glb", "apricot", "mountains"],
  ])("%s에 어울리는 배경을 저장한 원고에서 그대로 읽는다", (name, sky, scenery) => {
    const light = firstStudioLocationLight(fresh, empty, locationHash(name));
    const fog = scenery === "mountains" ? { fogNear: 14, fogFar: 58 }
      : scenery === "coast" ? { fogNear: 14, fogFar: 55 } : { fogNear: 9.5, fogFar: 29 };
    expect(light?.background).toMatchObject({ skyPresetId: sky, stageScenery: scenery, ...fog });
    const next = { ...document, ...light };
    const encoded = serializeStudioBg3dSceneDocument(next);
    if (encoded === null) throw new Error("원경을 포함한 장면을 저장하지 못했습니다.");
    expect(parseStudioBg3dSceneDocument(encoded)).toEqual(next);
  });

  it.each([
    ["webtoon_convenience_store_fixture_cluster", "sky-preset"],
    ["fashion_boutique", "sky-preset"],
    ["police_interview_room", "sky-preset"],
    ["classroom_art_studio", "sky-preset"],
    ["fantasy_alchemist_workshop_library", "sky-preset"],
    ["hanok_market_courtyard", "sky-preset"],
    ["hospital_emergency_nurse_station", "sky-preset"],
    ["korean_convenience_store_night", "color"],
    ["scifi_command_corridor", "color"],
    ["seoul_subway_platform", "color"],
    ["stylized_cafe_interior", "sky-preset"],
    ["urban_neon_alley", "color"],
  ])("%s의 추천 구도에서는 기존 두 방향광과 주변광으로 명암을 잡고 원고에 보존한다", (name, mode) => {
    const hash = locationHash(name + ".glb");
    const model = createBgCustomModelInstance(name, 0);
    const { stageCamera } = makeHost().ctx;
    const view = frameFirstStudioLocation(fresh, empty, stageCamera, model, new Object3D(), hash);
    const light = firstStudioLocationLight(fresh, empty, hash, view);
    if (!view || !light) throw new Error("첫 장소의 조명 또는 구도가 없습니다.");
    expect(light.background.mode).toBe(mode);
    if (mode === "sky-preset") expect(light.background).toBe(document.background);
    else expect(light.background.color).not.toBe(document.background.color);
    expect(light.lighting.ambientColor).not.toBe(document.lighting.ambientColor);
    expect(light.lighting.environment).toEqual(document.lighting.environment);
    expect(light.lighting.localLights).toBeUndefined();
    for (const lamp of ["key", "fill"] as const) {
      const next = light.lighting[lamp];
      expect(next.castsShadow).toBe(document.lighting[lamp].castsShadow);
      expect(next.direction).not.toEqual(document.lighting[lamp].direction);
      expect(Math.hypot(...next.direction)).toBeCloseTo(1, 10);
    }
    const next = { ...document, ...light, camera: view.after };
    const encoded = serializeStudioBg3dSceneDocument(next);
    if (!encoded) throw new Error("장소와 조명을 저장하지 못했습니다.");
    expect(parseStudioBg3dSceneDocument(encoded)).toEqual(next);
  });

  it("세트의 열린 면이 돌아가면 두 광원의 방향도 함께 돌린다", () => {
    const hash = locationHash("scifi_command_corridor.glb");
    const model = createBgCustomModelInstance("command", 0);
    const { stageCamera } = makeHost().ctx;
    const read = () => firstStudioLocationLight(fresh, empty, hash,
      frameFirstStudioLocation(fresh, empty, stageCamera, model, new Object3D(), hash));
    const before = read();
    model.rotation = [0, Math.PI / 2, 0];
    const after = read();
    if (!before || !after) throw new Error("지휘실 조명이 없습니다.");
    for (const lamp of ["key", "fill"] as const) {
      const [x, y, z] = before.lighting[lamp].direction;
      const rotated = after.lighting[lamp].direction;
      expect(rotated[0]).toBeCloseTo(z);
      expect(rotated[1]).toBeCloseTo(y);
      expect(rotated[2]).toBeCloseTo(-x);
    }
  });

  it("거리 소품은 전체 구도에서 가로수와 벤치가 안개에 묻히지 않도록 원경을 물린다", () => {
    const hash = locationHash("webtoon_street_prop_pack.glb");
    const model = createBgCustomModelInstance("거리", 0);
    const view = frameFirstStudioLocation(fresh, empty, makeHost().ctx.stageCamera, model, new Object3D(), hash);
    const light = firstStudioLocationLight(fresh, empty, hash, view);
    expect(light?.background).toMatchObject({ skyPresetId: "mist", stageScenery: "street", fogNear: 14, fogFar: 42 });
    expect(light?.lighting).toMatchObject({ ambientIntensity: 0.72, fill: { intensity: 1.08 } });
  });

  it.each([
    ["webtoon_rooftop_utility_platform.glb", "#c2dbf7"],
    ["webtoon_neighborhood_bus_stop.glb", "#d6e7ff"],
    ["webtoon_rooftop_stairwell_entry.glb", "#e5ddf7"],
  ])("%s의 첫 구도에서 장소 조명을 쓰되 하늘과 원경을 유지한다", (name, ambientColor) => {
    const hash = locationHash(name);
    const model = createBgCustomModelInstance(name, 0);
    const view = frameFirstStudioLocation(fresh, empty, makeHost().ctx.stageCamera, model, new Object3D(), hash);
    const original = firstStudioLocationLight(fresh, empty, hash);
    const directed = firstStudioLocationLight(fresh, empty, hash, view);
    expect(directed?.lighting.ambientColor).toBe(ambientColor);
    expect(directed?.background).toEqual(original?.background);
    expect(directed?.background.stageScenery).toBeTruthy();
    const locked = firstStudioLocationLight({ ...fresh, cameraFrameLocked: true }, empty, hash, view);
    expect(locked).toEqual(original);
  });

  it("구도나 조명을 직접 바꾼 장면과 같은 이름의 다른 모델에는 연출을 덧씌우지 않는다", () => {
    const name = "urban_neon_alley.glb";
    const hash = locationHash(name);
    const { ctx, viewport } = makeHost();
    const model = createBgCustomModelInstance("alley", 0);
    const frame = () => frameFirstStudioLocation(fresh, empty, ctx.stageCamera, model, new Object3D(), hash);
    const view = frame();
    if (!view) throw new Error("추천 구도가 없습니다.");
    expect(firstStudioLocationLight(fresh, empty, hash)).toBeNull();
    expect(firstStudioLocationLight(fresh, { ...empty, customModels: actors }, hash, view)).toBeNull();
    viewport.readFramingState.mockReturnValue({ view: { ...document.camera, zoom: 1.2 }, viewportAspect: 1 });
    expect(firstStudioLocationLight(fresh, empty, hash, frame())).toBeNull();
    for (const changed of [
      { lighting: { ...document.lighting, ambientIntensity: 0.1 } },
      { lighting: { ...document.lighting, fill: { ...document.lighting.fill, color: "#f5eacf" } } },
      { render: { ...document.render, exposure: 1.2 } },
      { output: { ...document.output, transparentBackground: true } },
      { background: { ...document.background, color: "#214d80" } },
    ]) {
      const scene = { ...empty, document: { ...document, ...changed } };
      expect(firstStudioLocationLight(fresh, scene, hash, view)).toBeNull();
    }
    const original = STUDIO_BG3D_LEGACY_ENVIRONMENT_ASSETS.find(asset => asset.fileName === name);
    if (!original) throw new Error("비교할 원본이 없습니다.");
    expect(firstStudioLocationLight(fresh, empty, original.sha256, view)).toBeNull();
  });

  it("장소를 처음 놓을 때만 모델의 이동·회전을 반영한 추천 구도를 만든다", () => {
    const { ctx, viewport } = makeHost();
    const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(entry => entry.fileName === "coastal_signal_station.glb");
    if (!asset) throw new Error("등대 배경을 찾지 못했습니다.");
    const model: ReturnType<typeof createBgCustomModelInstance> = {
      ...createBgCustomModelInstance("lighthouse", 0),
      scale: [1, 1, 1], position: [5, 0, -2], rotation: [0, Math.PI / 2, 0],
    };
    const source = new Object3D();
    const view = () => frameFirstStudioLocation(fresh, empty, ctx.stageCamera, model, source, asset.sha256);
    const proposed = view();
    expect(proposed?.before).toBe(document.camera);
    expect(proposed?.after.position[0]).toBeCloseTo(5 + asset.camera.position[2]);
    expect(proposed?.after.position[2]).toBeCloseTo(-2 - asset.camera.position[0]);
    expect(proposed?.after.fovDegrees).toBe(asset.camera.fovDegrees);
    for (const interaction of [
      { operation: "update" as const }, { initialScene: document }, { canUndo: true }, { canRedo: true },
      { sharedCharacters: [{ elementId: "lead" }] }, { cameraFrameLocked: true },
    ]) {
      expect(frameFirstStudioLocation({ ...fresh, ...interaction }, empty, ctx.stageCamera, model, source, asset.sha256)).toBeNull();
    }
    expect(frameFirstStudioLocation(fresh, empty, ctx.stageCamera, model, source, locationHash("reading-lamp-desktop.glb"))).toBeNull();
    ctx.stageCamera.pendingInitialCameraRef.current = { ...document.camera, zoom: 1.25 };
    expect(view()).toBeNull();
    ctx.stageCamera.pendingInitialCameraRef.current = null;
    viewport.readFramingState.mockReturnValue({ view: { ...document.camera, zoom: 1.8 }, viewportAspect: 1 });
    expect(view()).toBeNull();
    expect(viewport.applyView).not.toHaveBeenCalled();
  });

  it("커스텀 배경, 이전 장면, 투명 출력, 실행 취소, 장소 아닌 소품에는 적용하지 않는다", () => {
    const hash = locationHash("hangang_riverside_pavilion.glb");
    for (const blocked of [
      { operation: "update" as const }, { initialScene: document }, { initialDataUrl: "original" },
      { canUndo: true }, { canRedo: true }, { transparentInsert: true },
    ]) expect(firstStudioLocationLight({ ...fresh, ...blocked }, empty, hash)).toBeNull();
    const edited = { ...document, background: { ...document.background, color: "#214d80" } };
    expect(firstStudioLocationLight(fresh, { ...empty, document: edited }, hash)).toBeNull();
    expect(firstStudioLocationLight(fresh, { ...empty, customModels: actors }, hash)).toBeNull();
    expect(firstStudioLocationLight(fresh, empty, "private")).toBeNull();
    expect(firstStudioLocationLight(fresh, empty, locationHash("reading-lamp-desktop.glb"))).toBeNull();
  });

  it("기존 인물과 구도를 그대로 두고 함께 들어온 두 배역 뒤에 강변을 붙인다", () => {
    const { host, scene } = makeIncomingCast(1);
    const light = firstStudioLocationLight({ ...host, canUndo: true }, scene, locationHash("hangang_riverside_pavilion.glb"));
    expect(light?.background.stageScenery).toBe("river");
    expect(light).not.toHaveProperty("camera");
    expect(scene.document.camera.zoom).toBe(1.2);
  });
});

function makeHost() {
  const viewport = {
    readFramingState: vi.fn(() => ({ view: document.camera, viewportAspect: 960 / 612 })),
    applyView: vi.fn(() => true),
  };
  const stageCamera: StudioStageImportCameraContext = {
    viewportApiRef: { current: viewport },
    pendingInitialCameraRef: { current: null },
    isFresh: () => true,
  };
  const ctx = {
    stageCamera,
    commitImmediateHistoryTransition: vi.fn<StudioBg3dModelImportActionsContext["commitImmediateHistoryTransition"]>(),
    replaceCanonicalDocumentState: vi.fn<StudioBg3dModelImportActionsContext["replaceCanonicalDocumentState"]>(),
    setSelectedIds: vi.fn(),
    setRefTick: vi.fn(),
  };
  return { ctx, viewport };
}

function makeHistoryHost() {
  const host = makeHost();
  const { ctx } = host;
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(empty));
  ctx.commitImmediateHistoryTransition.mockImplementation((primitives, customModels, next, before, options) => {
    if (!before || !options?.preserveBeforeCamera) throw new Error("삽입 전 구도가 필요합니다.");
    commitStudioBg3dHistoryTransition(refs, {
      before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document: next }),
      commandId: options.commandId,
    });
  });
  return { ...host, refs };
}

describe("원화 소품의 첫 구도", () => {
  it.each(["빈 장면", "연결된 인물", "사용자 직접 지정"] as const)(
    "%s에서는 14cm 휴대폰 반입과 구도 이력을 구분한다", mode => {
      const linked = mode !== "빈 장면";
      const session = linked ? createStudioShared3dSceneSession([{
        elementId: "lead", label: "주연", scene: createStudioVrmSceneDocument(),
        stageTransform: { position: [0, 0, 0], rotationY: 0 },
      }]) : EMPTY_STUDIO_SHARED_3D_SCENE_SESSION;
      const portrait = { ...document.camera, position: [0, 0.85, 2.8] as const, target: [0, 0.85, 0] as const, fovDegrees: 36 };
      const view = linked ? portrait : document.camera;
      const scene = { ...empty, revision: 0, document: { ...document, camera: view } };
      const frame = { view, viewportAspect: 16 / 9 };
      const applyView = vi.fn(() => true);
      const viewport = createStudioBg3dTrackedViewportApi({
        readView: () => frame.view, readFramingState: () => frame,
        applyView, zoomBy: () => true, applyPreset: () => true, focusOn: vi.fn(),
      });
      const openingHost = {
        operation: "insert" as const, physicsRuntimeSourceRef: { current: scene },
        viewportApiRef: { current: viewport.api }, pendingInitialCameraRef: { current: null },
        modalAssetSessionRef: { current: { epoch: 1 } },
        sharedCharacters: session.characters.map(source => ({ ...source, placementAuthority: "stage-override" as const })),
        sharedCharacterCaptureElementIds: linked ? ["lead"] : [], liveSharedSceneSession: session,
      };
      const opening = captureStudioBg3dOpeningCamera(openingHost);
      expect(Boolean(opening)).toBe(!linked);
      const { ctx } = makeHost();
      ctx.stageCamera = {
        viewportApiRef: openingHost.viewportApiRef, pendingInitialCameraRef: openingHost.pendingInitialCameraRef,
        isFresh: () => canFrameIncomingCast(openingHost), readOpeningCamera: () => linked ? view : undefined,
        canFrameEmptyStage: () => Boolean(opening?.(openingHost)),
      };
      expect(readUneditedStudioStageView(ctx.stageCamera, scene)).not.toBeNull();
      const refs: StudioBg3dHistoryCommandRefs = {
        historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
      };
      resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(scene));
      ctx.commitImmediateHistoryTransition.mockImplementation((primitives, customModels, next, before, options) => {
        if (!before) throw new Error("반입 전 이력이 누락됐습니다.");
        commitStudioBg3dHistoryTransition(refs, {
          before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document: next }), commandId: options?.commandId,
        });
      });
      const phone = createBgCustomModelInstance("phone", 0, [1, 1, 1]);
      phone.position = [0.8, 0, 0];
      const proposed = frameExternalStageModel(phone, { size: [0.07, 0.14, 0.009], localInsertionPoint: [0, 0, 0] });
      expect(proposed.target[1]).toBeCloseTo(0.07);
      const explicit = mode === "사용자 직접 지정" ? { ...portrait, fovDegrees: 41 } : undefined;
      // 실제 반입과 같이 명시적 구도를 우선하고, 자동 소품 구도만 빈 장면 허가를 확인한다.
      const next = explicit ?? stageOpeningView(ctx, [{ source: "studio-generated", classification: "prop", heightMeters: 0.14 }], proposed);
      commitStudioBg3dModelImport(ctx, scene, [phone], next);
      expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
      const [, models, after, before, options] = ctx.commitImmediateHistoryTransition.mock.calls[0];
      if (!before || !options) throw new Error("반입 구도 이력과 옵션이 누락됐습니다.");
      expect(models).toEqual([phone]);
      expect(before.document.camera).toEqual(view);
      if (mode === "연결된 인물") {
        expect(applyView).not.toHaveBeenCalled();
        expect(after.camera).toEqual(portrait);
        expect(options.preserveBeforeCamera).toBeUndefined();
      } else {
        expect(applyView).toHaveBeenCalledExactlyOnceWith(after.camera);
        expect(after.camera.target).toEqual(explicit ? portrait.target : proposed.target);
        expect(options.preserveBeforeCamera).toBe(true);
      }
      expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject({ customModels: [], document: scene.document });
      expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toMatchObject({ customModels: [phone], document: after });
    });
});

describe("포즈에서 장면으로 넘긴 인물의 구도", () => {
  const portrait = 375 / 812;
  const source = {
    aspect: portrait, projection: "perspective", zoom: 1.6, nearClip: 0.01, up: [0, 1, 0],
  } as const;
  const overhead = {
    position: [0, 3, 0], target: [0, 0, 0], fovDegrees: 39,
    sourceFrame: { ...source, projection: "orthographic", orthographicHeight: 2.4, up: [0, 0, -1] },
  } as const;

  it("세로 포즈를 같은 비율로 가져오면 인물과의 거리와 렌즈를 그대로 쓰고 전달 정보는 원고에 남기지 않는다", () => {
    const { ctx, viewport } = makeHost();
    viewport.readFramingState.mockReturnValue({ view: document.camera, viewportAspect: portrait });
    commitStudioBg3dModelImport(ctx, empty, actors, { ...camera, sourceFrame: source });
    const expected = { ...document.camera, ...camera, zoom: source.zoom, nearClip: source.nearClip };
    expect(viewport.applyView).toHaveBeenCalledExactlyOnceWith(expected);
    expect(ctx.commitImmediateHistoryTransition.mock.calls[0]?.[2].camera).toEqual(expected);
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBeNull();
  });

  it.each([
    { pose: { ...camera, sourceFrame: source }, aspect: portrait, output: 16 / 9 },
    { pose: { ...camera, sourceFrame: { ...source, aspect: 16 / 9 } }, aspect: 16 / 9, output: 9 / 16 },
    { pose: overhead, aspect: portrait, output: 1 },
    { pose: { ...overhead, position: [0, -3, 0], sourceFrame: {
      ...overhead.sourceFrame, aspect: 16 / 9, up: [0, 0, 1],
    } }, aspect: 16 / 9, output: 9 / 16 },
  ] as const)("화면 $aspect → 컷 $output에서 앞뒤 인물의 투영 위치를 유지한다", ({ pose, aspect, output }) => {
    const { sourceFrame, ...orientation } = pose;
    const original = { ...orientation, ...sourceFrame };
    const next = fitStudioStageInitialCamera(pose, aspect, output);
    const size = { width: aspect * 1000, height: 1000 };
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: size.width, viewportHeight: size.height, aspectRatio: output });
    if (!next || !frame) throw new Error("촬영 구도가 필요합니다.");
    const makeCamera = (ratio: number) => sourceFrame.projection === "orthographic"
      ? new OrthographicCamera() : new PerspectiveCamera(50, ratio);
    const from = makeCamera(sourceFrame.aspect);
    const to = makeCamera(aspect);
    expect(applyStudioBg3dViewToThreeCamera(from, null, original, { width: sourceFrame.aspect * 1000, height: 1000 })).toBe(true);
    expect(applyStudioBg3dViewToThreeCamera(to, null, next, size)).toBe(true);
    for (const point of [new Vector3(-0.2, 0.4, -0.3), new Vector3(0.25, -0.5, 0.1)]) {
      const a = point.clone().project(from);
      const b = point.clone().project(to);
      expect(b.x * frame.scaleX).toBeCloseTo(a.x * Math.min(1, sourceFrame.aspect / output), 10);
      expect(b.y * frame.scaleY).toBeCloseTo(a.y * Math.min(1, output / sourceFrame.aspect), 10);
    }
  });

  it("확대 한도를 넘어도 직교 촬영 높이와 원근 촬영 폭을 유지한다", () => {
    for (const zoom of [0.05, 200]) {
      const ortho = fitStudioStageInitialCamera({ ...overhead, sourceFrame: { ...overhead.sourceFrame, zoom } }, portrait);
      const lens = fitStudioStageInitialCamera({ ...camera, sourceFrame: { ...source, zoom } }, portrait);
      if (!ortho?.orthographicHeight || !ortho.zoom || !lens?.zoom) throw new Error("확대율이 필요합니다.");
      expect(ortho.zoom).toBe(zoom < 1 ? 0.1 : 100);
      expect(ortho.orthographicHeight / ortho.zoom).toBeCloseTo(2.4 / zoom, 10);
      expect(Math.tan(lens.fovDegrees * Math.PI / 360) / lens.zoom)
        .toBeCloseTo(Math.tan(camera.fovDegrees * Math.PI / 360) / zoom, 10);
    }
  });

  it("잘못된 투영값은 배경 카드의 구도로 대신하지 않는다", () => {
    for (const sourceFrame of [
      { ...source, zoom: 0 }, { ...source, aspect: NaN }, { ...source, nearClip: 0 },
      { ...source, projection: "orthographic" }, { ...source, up: [0, 0, 0] },
      { ...overhead.sourceFrame, orthographicHeight: Infinity }, { ...source, zoom: 1e-9 },
    ] as const) {
      expect(fitStudioStageInitialCamera({ ...camera, sourceFrame }, portrait)).toBeNull();
    }
  });

  it("직교 전환은 새 카메라에서 복원하고 원고와 인물 이력을 한 번에 되돌리고 다시 실행한다", () => {
    const { ctx, viewport, refs } = makeHistoryHost();
    const pending = ctx.stageCamera.pendingInitialCameraRef;
    viewport.applyView.mockReturnValue(false);
    commitStudioBg3dModelImport(ctx, empty, actors, overhead);
    expect(viewport.applyView).not.toHaveBeenCalled();
    const after = ctx.commitImmediateHistoryTransition.mock.calls[0]?.[2];
    if (!after) throw new Error("인물과 구도가 필요합니다.");
    expect(after.camera).toMatchObject({
      projection: "orthographic", zoom: 1.6, nearClip: 0.01, up: [0, 0, -1], orthographicHeight: 2.4,
      position: overhead.position, target: overhead.target, fovDegrees: overhead.fovDegrees,
    });
    expect(after.camera).not.toHaveProperty("sourceFrame");
    const encoded = serializeStudioBg3dSceneDocument(after);
    if (!encoded) throw new Error("직교 구도가 저장되지 않았습니다.");
    expect(parseStudioBg3dSceneDocument(encoded)?.camera).toEqual(after.camera);
    rememberStudioBg3dCameraBeforeViewportRemount({ readView: () => document.camera }, pending);
    expect(pending.current).toEqual(after.camera);
    const target = new OrthographicCamera();
    const ready = {
      applyView: (view: typeof document.camera) => applyStudioBg3dViewToThreeCamera(target, null, view, { width: 960, height: 612 }),
    };
    expect(applyOrDeferStudioBg3dHistoryCamera(ready, pending, after.camera)).toBe("applied");
    expect(pending.current).toBeNull();
    expect((target.top - target.bottom) / target.zoom).toBeCloseTo(1.5, 10);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject(empty);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toMatchObject({ customModels: actors, document: after });
  });

  it("직교에서 원근으로 바꾸며 이전 직교 높이를 넘기지 않고, 아직 뷰포트가 없으면 원래 구도로 예약한다", () => {
    const { ctx, viewport } = makeHost();
    const view = fitStudioStageInitialCamera(overhead, portrait);
    if (!view) throw new Error("직교 구도가 필요합니다.");
    const pose = { ...camera, sourceFrame: { ...source, aspect: 16 / 9 } };
    const scene = { ...empty, document: { ...document, camera: view } };
    const stageCamera = { ...ctx.stageCamera, readOpeningCamera: () => view };
    viewport.readFramingState.mockReturnValue({ view, viewportAspect: 16 / 9 });
    commitStudioBg3dModelImport({ ...ctx, stageCamera }, scene, actors, pose);
    const pending = stageCamera.pendingInitialCameraRef;
    expect(pending.current).toMatchObject({ ...camera, projection: "perspective", zoom: source.zoom });
    expect(pending.current).not.toHaveProperty("orthographicHeight");
    expect(viewport.applyView).not.toHaveBeenCalled();
    const detached = { ...ctx.stageCamera, viewportApiRef: { current: null }, pendingInitialCameraRef: { current: null } };
    commitStudioBg3dModelImport({ ...ctx, stageCamera: detached }, empty, actors, pose);
    expect(detached.pendingInitialCameraRef.current).toEqual(pending.current);
  });

  it("다운로드 중 렌즈를 만졌거나 다른 구도 복원이 시작되면 새 조작을 우선한다", () => {
    const { ctx, viewport } = makeHost();
    const manual = { ...document.camera, zoom: 1 + 1e-12 };
    viewport.readFramingState.mockReturnValueOnce({ view: manual, viewportAspect: portrait });
    commitStudioBg3dModelImport(ctx, empty, actors, overhead);
    expect(ctx.replaceCanonicalDocumentState).toHaveBeenCalledExactlyOnceWith({ customModels: actors });
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBeNull();
    ctx.commitImmediateHistoryTransition.mockImplementationOnce(() => { ctx.stageCamera.pendingInitialCameraRef.current = manual; });
    commitStudioBg3dModelImport(ctx, empty, actors, overhead);
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBe(manual);
    expect(viewport.applyView).not.toHaveBeenCalled();
  });

  it("이력 기록에 실패하면 다음 마운트에 인물 없는 카메라를 적용하지 않는다", () => {
    const { ctx } = makeHost();
    ctx.commitImmediateHistoryTransition.mockImplementationOnce(() => { throw new Error("이력 기록 실패"); });
    expect(() => commitStudioBg3dModelImport(ctx, empty, actors, overhead)).toThrow("이력 기록 실패");
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBeNull();
    expect(ctx.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});

describe("웹툰 장면의 첫 구도", () => {
  it("삽입한 모델 묶음과 실제 화면에 적용한 구도를 한 번에 되돌리고 다시 적용한다", () => {
    const { ctx, viewport, refs } = makeHistoryHost();
    commitStudioBg3dModelImport(ctx, empty, actors, camera);
    expect(viewport.applyView).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(camera));
    expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(ctx.replaceCanonicalDocumentState).toHaveBeenCalledExactlyOnceWith({
      customModels: actors, document: { ...document, camera: { ...document.camera, ...camera } },
    });
    expect(ctx.setSelectedIds).toHaveBeenCalledWith(new Set([actors[1].id]));
    expect(refs.historyRef.current).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject(empty);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toMatchObject({ customModels: actors, document: { camera } });
  });

  it.each([1, 2])("상대역 %i명과 잡은 구도는 지키고 첫 장소와 조명만 함께 되돌린다", count => {
    const { host, scene } = makeIncomingCast(count);
    const { ctx, viewport } = makeHost();
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(scene));
    ctx.stageCamera = { ...ctx.stageCamera, isFresh: () => false,
      canDressIncomingCast: current => canDressIncomingStageCast(host, current) };
    ctx.stageCamera.pendingInitialCameraRef.current = scene.document.camera;
    ctx.commitImmediateHistoryTransition.mockImplementation((primitives, customModels, next, before, options) => {
      if (!before || options?.preserveBeforeCamera) throw new Error("기존 시점을 유지해야 합니다.");
      commitStudioBg3dHistoryTransition(refs, {
        before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document: next }),
        commandId: options?.commandId,
      });
    });
    const props = [createBgCustomModelInstance("station", 0), createBgCustomModelInstance("vending-machine", 1)];
    commitStudioBg3dModelImport(ctx, scene, props, backdrop);
    expect(viewport.applyView).not.toHaveBeenCalled();
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBe(scene.document.camera);
    expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    const [, models, next] = ctx.commitImmediateHistoryTransition.mock.calls[0];
    expect(models).toEqual([...scene.customModels, ...props]);
    expect(next.camera).toEqual(scene.document.camera);
    expect(next.background).toMatchObject({ skyPresetId: "apricot", stageScenery: "street", fogEnabled: true });
    expect(studioStageFloor(next.background, "apricot", false)).toBe("#e0bea9");
    expect(next.lighting.key.intensity).toBe(1.8);
    expect(next.lighting.environment).toMatchObject({ source: "procedural", intensity: 0.2 });
    expect(next.lighting.ambientIntensity).toBe(1.25);
    expect(ctx.replaceCanonicalDocumentState).toHaveBeenCalledExactlyOnceWith({ customModels: models, document: next });
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject(scene);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toMatchObject({ customModels: models, document: next });
  });

  it.each([1, 2])("포즈 인형 %i명만 새로 가져오면 카메라를 유지하고 첫 장소의 하늘을 적용할 수 있다", count => {
    const { host, scene } = makeIncomingCast(count);
    const figures = {
      operation: host.operation, genericModelClassifications: host.genericModelClassifications, historyRef: host.historyRef,
    };
    expect(canDressIncomingStageCast(figures, scene)).toBe(true);
    const emptySession = { ...figures, liveSharedSceneSession: EMPTY_STUDIO_SHARED_3D_SCENE_SESSION,
      sharedCharacters: [], sharedCharacterCaptureElementIds: [] };
    expect(canDressIncomingStageCast(emptySession, scene)).toBe(true);
    for (const change of [
      { enteringElementId: "lead" }, { castBlocked: true }, { characters: [{}] }, { omittedCharacterCount: 1 },
      { enteringCast: { guests: [] } },
    ]) expect(canDressIncomingStageCast({
      ...emptySession, liveSharedSceneSession: { ...emptySession.liveSharedSceneSession, ...change },
    }, scene)).toBe(false);
    expect(canDressIncomingStageCast({ ...figures, operation: "update" }, scene)).toBe(false);
    expect(canDressIncomingStageCast({ ...figures, canRedo: true }, scene)).toBe(false);
    expect(canDressIncomingStageCast({ ...figures, genericModelClassifications: new Map() }, scene)).toBe(false);
    expect(canDressIncomingStageCast(figures, { ...scene,
      customModels: scene.customModels.map(model => ({ ...model, visible: false })),
    })).toBe(false);
    expect(canDressIncomingStageCast(figures, { ...scene,
      document: { ...document, output: { ...document.output, transparentBackground: true } },
    })).toBe(false);
    expect(canDressIncomingStageCast(figures, empty)).toBe(false);
  });

  it("같은 자리에 인형 대신 배역을 입혀도 독립 장면의 첫 장소를 꾸민다", () => {
    const { host, scene } = makeIncomingCast(2);
    const first = scene.customModels[0];
    const current = { ...scene, customModels: [{ ...first, modelId: "cast" }, scene.customModels[1]] };
    host.genericModelClassifications.set("cast", "character");
    const standalone = {
      operation: host.operation, genericModelClassifications: host.genericModelClassifications, historyRef: host.historyRef,
    };
    expect(canDressIncomingStageCast(standalone, current)).toBe(true);
    expect(canDressIncomingStageCast(host, current)).toBe(false);
    expect(canDressIncomingStageCast(standalone, { ...current, customModels: [
      { ...current.customModels[0], id: "different" }, scene.customModels[1],
    ] })).toBe(false);
    host.genericModelClassifications.set(first.modelId, "prop");
    expect(canDressIncomingStageCast(standalone, current)).toBe(false);
    host.genericModelClassifications.delete(first.modelId);
    expect(canDressIncomingStageCast(standalone, current)).toBe(false);
  });

  it("기존 원고, 다른 출연진, 편집 이력이 남은 장소는 자동으로 꾸미지 않는다", () => {
    const { host, scene } = makeIncomingCast(2);
    expect(canDressIncomingStageCast(host, scene)).toBe(true);
    for (const change of [
      { operation: "update" as const }, { initialScene: document }, { initialDataUrl: "data:image/png;base64,AA==" },
      { canRedo: true }, { sharedCharacterCaptureElementIds: ["other"] }, { sharedCharacters: [] },
      { genericModelClassifications: new Map<string, string>() },
      { historyRef: { current: [createStudioBg3dHistorySnapshot({ ...empty, customModels: actors })] } },
    ]) expect(canDressIncomingStageCast({ ...host, ...change }, scene)).toBe(false);
    expect(canDressIncomingStageCast(host, { ...scene, customModels: [...scene.customModels, ...actors] })).toBe(false);
  });

  it("배경을 내려받는 동안 조명, 배경, 투명 출력, 저장 구도가 바뀌면 소품만 추가한다", () => {
    const { host, scene } = makeIncomingCast(1);
    expect(canDressIncomingStageCast(host, scene)).toBe(true);
    for (const change of [
      { lighting: { ...document.lighting, ambientIntensity: 0.8 } },
      { background: { ...document.background, fogEnabled: true } },
      { output: { ...document.output, transparentBackground: true } },
      { shots: [{ id: "saved", name: "내 구도", camera: scene.document.camera }] },
    ]) {
      const { ctx, viewport } = makeHost();
      ctx.stageCamera = { ...ctx.stageCamera, canDressIncomingCast: current => canDressIncomingStageCast(host, current) };
      const edited = { ...scene.document, ...change };
      commitStudioBg3dModelImport(ctx, { ...scene, document: edited }, actors, backdrop);
      expect(ctx.commitImmediateHistoryTransition.mock.calls[0][2]).toBe(edited);
      expect(ctx.replaceCanonicalDocumentState).toHaveBeenCalledExactlyOnceWith({ customModels: [...scene.customModels, ...actors] });
      expect(viewport.applyView).not.toHaveBeenCalled();
    }
  });

  it.each([
    [375 / 812, null], [375 / 812, 16 / 9], [16 / 9, 9 / 16], [0.25, 4],
  ] as const)("창 비율 %s, 출력 비율 %s에서 옥상 끝 너머로 안개를 물리고 구도와 함께 저장한다", (viewportAspect, ratio) => {
    const { ctx, viewport } = makeHost();
    viewport.readFramingState.mockReturnValue({ view: document.camera, viewportAspect });
    const output = ratio === null ? document.output : { ...document.output, exportAspectRatio: ratio };
    const scene = { ...empty, document: { ...document, output } };
    const plan = planStageBundleLayout(resolveGenreStarterBundleSpawnPlan("rooftop-afterschool-breeze", [], "mobile"));
    const shot = plan[0].initialCamera;
    if (!shot?.bundleFrame) throw new Error("옥상 구도가 없습니다.");
    const models = plan.map(({ entry }, index) => createBgCustomModelInstance(entry.id, index));
    commitStudioBg3dModelImport(ctx, scene, models, shot);
    const [, , next, before] = ctx.commitImmediateHistoryTransition.mock.calls[0];
    expect(before?.document).toEqual(scene.document);
    expect(viewport.applyView).toHaveBeenCalledExactlyOnceWith(next.camera);
    expect(next.camera).not.toHaveProperty("bundleFrame");
    expect(next.camera.zoom).toBeGreaterThanOrEqual(0.1);
    expect(next.background.fogNear).toBeCloseTo(shot.bundleFrame.farDepth, 6);
    expect((next.background.fogFar ?? 0) - (next.background.fogNear ?? 0)).toBeCloseTo(19.5);
    const encoded = serializeStudioBg3dSceneDocument(next);
    if (!encoded) throw new Error("옥상과 조명을 저장하지 못했습니다.");
    expect(parseStudioBg3dSceneDocument(encoded)).toEqual(next);
  });

  it("구도와 안개를 이미 편집했거나 새 묶음의 깊이를 계산할 수 없으면 그대로 둔다", () => {
    const { ctx, viewport } = makeHost();
    const [plan] = planStageBundleLayout(resolveGenreStarterBundleSpawnPlan("rooftop-band-rehearsal", []));
    const shot = plan.initialCamera;
    if (!shot?.bundleFrame) throw new Error("옥상 구도가 없습니다.");
    const edited = { ...document, background: { ...document.background, fogNear: 6, fogFar: 46 } };
    commitStudioBg3dModelImport(ctx, { ...empty, document: edited }, actors, shot);
    expect(ctx.commitImmediateHistoryTransition.mock.calls[0][2].background).toEqual(edited.background);
    commitStudioBg3dModelImport(ctx, empty, actors, { ...shot, bundleFrame: { ...shot.bundleFrame, farDepth: NaN } });
    viewport.readFramingState.mockReturnValue({ view: { ...document.camera, zoom: 1.2 }, viewportAspect: 1 });
    commitStudioBg3dModelImport(ctx, empty, actors, shot);
    expect(viewport.applyView).toHaveBeenCalledTimes(1);
    expect(ctx.commitImmediateHistoryTransition.mock.calls[1][2]).toBe(document);
    expect(ctx.commitImmediateHistoryTransition.mock.calls[2][2]).toBe(document);
  });

  it.each(STAGE_SKIES)("$label 하늘과 조명을 구도와 같은 이력에 넣고 원고에서 복원한다", sky => {
    const { ctx } = makeHost();
    commitStudioBg3dModelImport(ctx, empty, actors, { ...camera, atmosphere: sky.id, scenery: "street" });
    const [, models, next, before] = ctx.commitImmediateHistoryTransition.mock.calls[0];
    expect(models).toEqual(actors);
    expect(before?.document).toEqual(document);
    expect(next.camera).toEqual({ ...document.camera, ...camera });
    expect(next.background).toMatchObject({ skyPresetId: sky.id, stageScenery: "street", fogColor: sky.clearColor, fogEnabled: true });
    expect(next.lighting.key).toMatchObject({ color: "#ffe5c6", intensity: 1.8 });
    const encoded = serializeStudioBg3dSceneDocument(next);
    if (encoded === null) throw new Error("배경을 포함한 장면 저장에 실패했습니다.");
    expect(parseStudioBg3dSceneDocument(encoded)).toEqual(next);
    expect(studioStageFloor(next.background, sky.id, false)).toBe(sky.floor);
    expect(studioStageFloor(next.background, sky.id, true)).toBeNull();
    expect(studioStageFloor({ ...next.background, mode: "color" }, sky.id, false)).toBeNull();
    expect(studioStageFloor(next.background, "blank", false)).toBeNull();
  });

  it("화면에 다른 연출을 지정했거나 투명 출력을 켠 경우 배경과 조명을 바꾸지 않는다", () => {
    for (const edited of [
      { ...document, lighting: { ...document.lighting, ambientIntensity: 0.8 } },
      { ...document, background: { ...document.background, fogEnabled: true } },
      { ...document, output: { ...document.output, transparentBackground: true } },
    ]) {
      const { ctx } = makeHost();
      commitStudioBg3dModelImport(ctx, { ...empty, document: edited }, actors, { ...camera, atmosphere: "apricot", scenery: "skyline" });
      const next = ctx.commitImmediateHistoryTransition.mock.calls[0][2];
      expect(next.camera).toMatchObject(camera);
      expect(next.background).toEqual(edited.background);
      expect(next.lighting).toEqual(edited.lighting);
    }
  });

  it("궤도 조작을 끝낸 뒤 미세하게 다른 기존 카메라로 이력이 한 번 더 생기지 않는다", () => {
    const { ctx } = makeHost();
    const [x, y, z] = document.camera.position;
    const anchor = { ...document.camera, position: [x, y + 1e-8, z] as const };
    const stageCamera = { ...ctx.stageCamera, readHistoryCamera: () => anchor };
    commitStudioBg3dModelImport({ ...ctx, stageCamera }, empty, actors, camera);
    expect(ctx.commitImmediateHistoryTransition.mock.calls[0]?.[3]?.document.camera).toEqual(anchor);
    const oldCamera = { ...stageCamera, readHistoryCamera: () => ({ ...anchor, fovDegrees: 12 }) };
    commitStudioBg3dModelImport({ ...ctx, stageCamera: oldCamera }, empty, actors, camera);
    expect(ctx.commitImmediateHistoryTransition.mock.calls[1]?.[3]?.document.camera).toEqual(document.camera);
  });

  it("세로 뷰와 좁은 출력 프레임은 같은 촬영 방향과 화각으로 필요한 거리만큼 물러난다", () => {
    const mobile = fitStudioStageInitialCamera(camera, 375 / 812);
    const narrowExport = fitStudioStageInitialCamera(camera, 16 / 9, 9 / 16);
    expect(mobile?.target).toEqual(camera.target);
    expect(mobile?.fovDegrees).toBe(camera.fovDegrees);
    expect(mobile?.position[0]).toBeCloseTo(1 + (960 / 612) / (375 / 812));
    expect(mobile?.position[2]).toBeCloseTo(6 * (960 / 612) / (375 / 812));
    expect(narrowExport?.position[2]).toBeCloseTo(6 * (960 / 612) / (9 / 16));
    expect(fitStudioStageInitialCamera(camera, 1, 2)?.position[2]).toBeCloseTo(12);
    expect(fitStudioStageInitialCamera(camera, 16 / 9)).toMatchObject(camera);
  });

  it("처음 잡힌 전신 구도에서 추천 카메라를 허용하되 직접 움직인 시점은 보존한다", () => {
    const { ctx, viewport } = makeHost();
    const view = { ...document.camera, fovDegrees: 40 };
    const scene = { ...empty, document: { ...document, camera: view } };
    const stageCamera = { ...ctx.stageCamera, readOpeningCamera: () => view };
    viewport.readFramingState.mockReturnValue({ view, viewportAspect: 1 });
    expect(readUneditedStudioStageView(stageCamera, scene)?.view).toEqual(view);
    expect(readUneditedStudioStageView(ctx.stageCamera, scene)).toBeNull();
    viewport.readFramingState.mockReturnValue({ view: { ...view, zoom: 1 + 1e-12 }, viewportAspect: 1 });
    expect(readUneditedStudioStageView(stageCamera, scene)).toBeNull();
  });

  it("준비 중에 사용자가 직접 이동한 카메라를 보존하고 모델만 추가한다", () => {
    const { ctx, viewport } = makeHost();
    expect(readUneditedStudioStageView(ctx.stageCamera, empty)).not.toBeNull();
    viewport.readFramingState.mockReturnValue({ view: { ...document.camera, zoom: 1.1 }, viewportAspect: 1 });
    commitStudioBg3dModelImport(ctx, empty, actors, camera);
    expect(viewport.applyView).not.toHaveBeenCalled();
    expect(ctx.replaceCanonicalDocumentState).toHaveBeenCalledExactlyOnceWith({ customModels: actors });
    expect(ctx.commitImmediateHistoryTransition.mock.calls[0]?.[4]?.preserveBeforeCamera).toBeUndefined();
  });

  it("기존 장면·원고 인물·이전 카메라 복원 중에는 기본 구도를 적용하지 않는다", () => {
    const { ctx, viewport } = makeHost();
    commitStudioBg3dModelImport(ctx, { ...empty, customModels: [createBgCustomModelInstance("existing", 0)] }, actors, camera);
    commitStudioBg3dModelImport({ ...ctx, stageCamera: { ...ctx.stageCamera, isFresh: () => false } }, empty, actors, camera);
    commitStudioBg3dModelImport(ctx, { ...empty, document: { ...document, camera } }, actors, camera);
    ctx.stageCamera.pendingInitialCameraRef.current = camera;
    commitStudioBg3dModelImport(ctx, empty, actors, camera);
    expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledTimes(4);
    expect(viewport.applyView).not.toHaveBeenCalled();
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBe(camera);
  });

  it("아직 연결되지 않은 뷰포트에는 문서와 같은 구도를 예약한다", () => {
    const { ctx } = makeHost();
    const stageCamera = { ...ctx.stageCamera, viewportApiRef: { current: null } };
    commitStudioBg3dModelImport({ ...ctx, stageCamera }, empty, actors, camera);
    expect(stageCamera.pendingInitialCameraRef.current).toMatchObject(camera);
    expect(ctx.commitImmediateHistoryTransition.mock.calls[0]?.[2].camera).toEqual(stageCamera.pendingInitialCameraRef.current);
  });

  it("실패한 화면 적용, 잘못된 시선, 단일 모델, 빈 결과로 구도 이력을 추가하지 않는다", () => {
    const { ctx, viewport } = makeHost();
    viewport.applyView.mockReturnValue(false);
    commitStudioBg3dModelImport(ctx, empty, actors, camera);
    commitStudioBg3dModelImport(ctx, empty, actors, { ...camera, position: camera.target });
    commitStudioBg3dModelImport(ctx, empty, actors.slice(0, 1));
    commitStudioBg3dModelImport(ctx, empty, [], camera);
    expect(viewport.applyView).toHaveBeenCalledOnce();
    expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledTimes(3);
    expect(ctx.commitImmediateHistoryTransition.mock.calls.every((args) => args[2] === document)).toBe(true);
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBeNull();
  });
});
