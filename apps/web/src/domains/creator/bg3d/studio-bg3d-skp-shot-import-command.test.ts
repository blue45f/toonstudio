import { parseSkp } from "openskp";
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { createAtmosphereFixture } from "./studio-bg3d-atmosphere.test-fixture";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { resetStudioBg3dCommandHistory } from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import {
  applyStudioBg3dShot, createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dSceneDocument,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS,
} from "./studio-bg3d-scene-document";
import { extractStudioBg3dSkpSceneManifest } from "./studio-bg3d-skp-scene-manifest";
import { studioBg3dSkpGeometryTransform } from "./studio-bg3d-skp-scene-source";
import { createStudioBg3dSkpSceneSourceVffBytes } from "./studio-bg3d-skp-scene-source.test-fixture";
import { createStudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dSkpShotImportRequest } from "./studio-bg3d-skp-camera-restore-types";

function fixture(count = 1) {
  const model: BgCustomModelInstance = {
    id: "instance", modelId: "storage", position: [0, 0, 0], rotation: [0, 0, 0], scale: [5, 5, 5],
  };
  const initial = normalizeStudioBg3dSceneDocument({
    ...createDefaultStudioBg3dSceneDocument(),
    attachments: [{
      id: "attachment-a", name: "model.glb", mime: "model/gltf-binary", byteSize: 64, hash: "sha256:" + "a".repeat(64),
      rights: { status: "owned", commercialUse: true, attributionRequired: false }, source: "local-library",
    }],
    nodes: [{
      id: model.id, name: "선택 모델", kind: "model", attachmentId: "attachment-a",
      transform: { position: model.position, rotation: model.rotation, scale: model.scale },
      visible: true, locked: false, castsShadow: true, receivesShadow: true,
    }],
    shots: Array.from({ length: count }, (_, i) => ({ id: "current-" + i, name: i ? "기존 " + i : "평행 컷" })),
    activeShotId: "current-0",
  });
  const f = createAtmosphereFixture(initial);
  f.source.current.customModels.push(model);
  resetStudioBg3dCommandHistory(f.history, createStudioBg3dHistorySnapshot(f.source.current));
  const bytes = new Uint8Array(createStudioBg3dSkpSceneSourceVffBytes());
  const manifest = extractStudioBg3dSkpSceneManifest(parseSkp(bytes.buffer));
  if (!manifest.ok) throw new Error(manifest.detail);
  const root = new Group();
  root.scale.setScalar(0.2);
  const original = { version: 1, status: "available", manifest: manifest.value, reason: null, geometryTransform: studioBg3dSkpGeometryTransform() } as const;
  root.userData.toonstudioSkpSceneSource = original;
  const entry = { root, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"), record: { id: model.modelId } };
  const host = Object.assign(f.host, {
    modelRenderer: { isWebGLRenderer: true }, addGeneratedParts: vi.fn(() => false as const),
    selectedIdsRef: { current: new Set([model.id]) }, updateCameraLens: vi.fn(() => true),
    modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(model.modelId, "webgl"), entry]]) },
  });
  const workbench = () => createStudioBg3dWorkbenchHostPorts(host);
  const scopeKey = workbench().skpSourceSelection?.scopeKey;
  if (!scopeKey) throw new Error("선택한 모델이 없어요.");
  const pageKeys = manifest.value.pages.items.map(page => page.key);
  const request = { scopeKey, pageKeys, allowPerspectiveVerticalFovEstimate: true };
  const run = (overrides: Partial<StudioBg3dSkpShotImportRequest> = {}) => {
    const command = workbench().onImportSkpSourceShots;
    if (!command) throw new Error("컷 가져오기 도구를 찾을 수 없어요.");
    return command({ ...request, ...overrides });
  };
  return { ...f, host, run, initial, model, root, original, entry, pageKeys, workbench };
}

describe("선택한 SKP 모델의 원본 카메라를 실제 컷에 추가", () => {
  it("VFF 순서와 구도를 보존하며 한 번의 실행 취소로 기존 컷·카메라·모델을 복원한다", async () => {
    const f = fixture();
    const read = await f.workbench().onReadSkpSceneSource?.();
    if (!read?.ok) throw new Error("원본을 읽지 못했어요.");
    const result = await f.run({ pageKeys: [...f.pageKeys].reverse(), expectedSource: read.value });
    const after = f.read(), added = after.shots?.slice(1) ?? [];
    expect(result).toMatchObject({ ok: true, added: 2, skipped: 1, estimated: 1, shotIds: added.map(shot => shot.id) });
    expect(added.map(shot => shot.name)).toEqual(["원근 컷", "평행 컷 (2)"]);
    expect(added[0]?.camera).toMatchObject({ projection: "perspective", fovDegrees: 47.5 });
    expect(added[1]?.camera?.projection).toBe("orthographic");
    expect(added[1]?.camera?.orthographicHeight).toBeCloseTo(3.6576, 8);
    expect(added[1]?.camera?.position?.[1]).toBeCloseTo(12.7, 8);
    for (const shot of added) {
      expect(shot).not.toHaveProperty("hiddenTags");
      expect(shot).not.toHaveProperty("nodeVisibility");
      expect(applyStudioBg3dShot(after, shot.id)?.camera.projection).toBe(shot.camera?.projection);
    }
    expect({ ...after, shots: after.shots?.slice(0, 1) }).toEqual(f.initial);
    expect(f.host.selectedIdsRef.current).toEqual(new Set([f.model.id]));
    expect(f.host.updateCameraLens).not.toHaveBeenCalled();
    expect(f.state.camera).toBeNull();
    expect(f.commit).toHaveBeenCalledExactlyOnceWith(f.initial, after, { preserveEditingState: true });
    expect(f.history.historyIndexRef.current).toBe(1);
    expect(f.restore("undo")?.status).toBe("applied");
    expect(f.read()).toEqual(f.initial);
    expect(f.restore("redo")?.status).toBe("applied");
    expect(f.read()).toEqual(after);
  });

  it("뷰포트의 미세한 오차가 현재 컷이나 실행 취소 전후 카메라를 바꾸지 않는다", async () => {
    const f = fixture(), camera = f.initial.camera;
    f.state.camera = { ...camera, fovDegrees: camera.fovDegrees + 1e-9 };
    f.host.readCurrentCanonicalSceneForShot = () => ({ ...f.read(), camera: f.state.camera ?? camera });
    expect(await f.run()).toMatchObject({ ok: true, added: 2 });
    expect(f.read().camera).toEqual(camera);
    expect(f.history.historyIndexRef.current).toBe(1);
    expect(f.restore("undo")?.status).toBe("applied");
    expect(f.read().camera).toEqual(camera);
  });

  it("명시적으로 허용한 경우만 원근 화각을 추정하고 재실행 시 이미 추가된 컷은 건너뛴다", async () => {
    const f = fixture();
    expect(await f.run({ allowPerspectiveVerticalFovEstimate: false })).toMatchObject({ ok: true, added: 1, skipped: 2, estimated: 0 });
    expect(await f.run()).toMatchObject({ ok: true, added: 1, skipped: 2, estimated: 1 });
    expect(await f.run()).toMatchObject({ ok: false, code: "no-new-shots" });
    expect(f.commit).toHaveBeenCalledTimes(2);
    expect(f.read().shots).toHaveLength(3);
  });

  it("기존 컷과 합쳐 한도를 넘으면 부분 저장하지 않고 정확히 한도만큼은 허용한다", async () => {
    const f = fixture(STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS - 1);
    expect(await f.run()).toMatchObject({ ok: false, code: "budget-exceeded" });
    expect(f.commit).not.toHaveBeenCalled();
    expect(await f.run({ allowPerspectiveVerticalFovEstimate: false })).toMatchObject({ ok: true, added: 1 });
    expect(f.read().shots).toHaveLength(STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS);
  });

  it("장면 이름이 외부 주소이거나 길어도 원본을 바꾸지 않고 문서용 이름을 만든다", async () => {
    const f = fixture(), pages = f.original.manifest.pages;
    const items = pages.items.map(page => ({ ...page, name: page.parallel ? "가".repeat(110) : "https://example.com/model" }));
    const manifest = { ...f.original.manifest, pages: { ...pages, items } };
    f.root.userData.toonstudioSkpSceneSource = { ...f.original, manifest };
    expect(await f.run()).toMatchObject({ ok: true, added: 2 });
    expect(f.read().shots?.slice(1).map(shot => shot.name)).toEqual(["SKP 장면 1", "가".repeat(77) + "..."]);
    expect(items[1]?.name).toHaveLength(110);
  });

  it("누락·중복·알 수 없는 키와 오래된 원본의 요청은 거절한다", async () => {
    const f = fixture();
    expect(await f.run({ pageKeys: [] })).toMatchObject({ ok: false, code: "invalid-request" });
    expect(await f.run({ pageKeys: [...f.pageKeys, ...f.pageKeys] })).toMatchObject({ ok: false, code: "invalid-request" });
    expect(await f.run({ pageKeys: [...f.pageKeys, "other"] })).toMatchObject({ ok: false, code: "scene-changed" });
    const pages = f.original.manifest.pages;
    const changed = { ...pages, items: pages.items.map(page => ({ ...page, name: "다른 이름" })) };
    const expectedSource = { ...f.original, manifest: { ...f.original.manifest, pages: changed } };
    expect(await f.run({ expectedSource })).toMatchObject({ ok: false, code: "scene-changed" });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it.each(["selection", "source", "session", "viewport", "viewport-ref", "root", "capture", "backend", "gesture"])(
    "도구를 준비하는 사이 %s 상태가 바뀌면 이전 요청을 적용하지 않는다", async (kind) => {
      const f = fixture(), pending = f.run();
      if (kind === "selection") f.host.selectedIdsRef.current.clear();
      if (kind === "source") f.replace(f.initial);
      if (kind === "session") f.session.current = {};
      if (kind === "viewport") f.viewport.api.applyView(f.initial.camera);
      if (kind === "viewport-ref") f.host.viewportApiRef = { current: f.viewport.api };
      if (kind === "root") f.entry.root = f.root.clone();
      if (kind === "capture") f.capture.current = true;
      if (kind === "backend") f.host.modelRenderer = { isWebGLRenderer: true };
      if (kind === "gesture") f.cameraGesture.current = f.initial.camera;
      expect(await pending).toMatchObject({ ok: false });
      expect(f.commit).not.toHaveBeenCalled();
    },
  );

  it("같은 렌더러를 다시 쓰더라도 요청 시점의 재질 사용 권한이 사라지면 거절한다", async () => {
    const f = fixture();
    let valid = true;
    const host = Object.assign(f.host, { isMaterialBackendCurrent: () => valid });
    const pending = f.run();
    valid = false;
    host.isMaterialBackendCurrent = () => true;
    expect(await pending).toMatchObject({ ok: false, code: "scene-changed" });
    expect(f.commit).not.toHaveBeenCalled();
    expect(await f.run()).toMatchObject({ ok: true, added: 2 });
  });

  it("비균일 배율을 거절하고 정본을 읽는 도중 시작한 캡처를 보호한다", async () => {
    const f = fixture();
    f.source.current.customModels[0] = { ...f.model, scale: [1, 2, 1] };
    expect(await f.run()).toMatchObject({ ok: false, code: "unsupported-transform" });
    f.source.current.customModels[0] = f.model;
    f.host.readCurrentCanonicalSceneForShot = () => { f.capture.current = true; return f.read(); };
    expect(await f.run()).toMatchObject({ ok: false });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("실제 편집기에서 저장을 거절하면 성공이나 부분 적용을 보고하지 않는다", async () => {
    const f = fixture();
    f.state.accept = false;
    expect(await f.run()).toMatchObject({ ok: false, code: "commit-rejected" });
    expect(f.read()).toBe(f.initial);
    expect(f.history.historyIndexRef.current).toBe(0);
  });
});
