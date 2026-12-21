import {
  BoxGeometry, Group, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, Scene, Vector3, WebGPUCoordinateSystem,
} from "three";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } from "../contracts/studio-bg3d-six-pass-settings";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { registerStudioBg3dCaptureExcludedObject, registerStudioBg3dPreviewCharacterGroup } from "./studio-bg3d-capture-exclusion";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { confirmStudioBg3dInsertCastFrame } from "./studio-bg3d-insert-cast-frame";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";

const viewport = { width: 1600, height: 900 };
const size = { width: 900, height: 900 };
const document = createDefaultStudioBg3dSceneDocument();
type Host = Parameters<typeof confirmStudioBg3dInsertCastFrame>[0];

function setup(camera: PerspectiveCamera | OrthographicCamera = new PerspectiveCamera(50, 16 / 9, 0.1, 100)) {
  const { characters: [actor] } = createStudioShared3dSceneSession([{
    elementId: "hero", scene: createStudioVrmSceneDocument(), label: "윤하",
    stageTransform: { position: [2.5, 0, -4], rotationY: 0 },
  }]);
  if (!actor) throw new Error("연결한 원고 인물이 필요합니다.");
  const scene = new Scene(), group = new Group(), model = new Group(), head = new Group();
  const body = new Mesh(new BoxGeometry(0.4, 1.6, 0.2), new MeshBasicMaterial());
  scene.add(camera, group);
  group.add(model);
  model.add(body, head);
  head.position.y = 0.6;
  model.position.fromArray(actor.stageTransform.position);
  rememberStagePortraitRig(model, { getRawBoneNode: slot => slot === "head" ? head : null });
  const unmount = registerStudioSixPassActor(group, actor);
  const host: Host = {
    includeSharedCharactersInCapture: true, sharedStageMutationKind: "connect", sharedStageMaterializationKind: "editable-lt-bundle",
    frozenCut: false, magicLayerEnabled: false, sharedCharacterStatuses: { [actor.runtimeKey]: "ready" },
  };
  const ask = vi.fn(() => false);
  const check = (h = host, doc = document, ids = [actor.elementId]) =>
    confirmStudioBg3dInsertCastFrame(h, doc, camera, size, [{ ...actor }], ids, ask);
  const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 1600, viewportHeight: 900, aspectRatio: 1 });
  if (!frame) throw new Error("정사각 원고 영역이 필요합니다.");
  const crop = () => applyStudioBg3dCaptureFrameViewOffset(camera, frame, viewport);
  return { scene, camera, actor, model, group, body, head, unmount, host, ask, check, crop };
}

describe("원고 인물이 저장 영역에서 완전히 벗어난 경우", () => {
  it.each([new PerspectiveCamera(50, 16 / 9, 0.1, 100), new OrthographicCamera(-3.2, 3.2, 1.8, -1.8, 0.1, 100)])(
    "실제 $type 카메라의 크롭을 따르고 보통 구도에서 배경과 피부를 순회하지 않는다", camera => {
      const f = setup(camera);
      const scene = vi.spyOn(f.scene, "traverseVisible"), vertices = vi.spyOn(f.body, "getVertexPosition");
      expect(f.check()).toBe(true);
      expect(vertices).not.toHaveBeenCalled();
      const release = f.crop();
      expect(f.check()).toBe(false);
      expect(vertices).toHaveBeenCalled();
      expect(scene).not.toHaveBeenCalled();
      expect(f.ask).toHaveBeenCalledWith(expect.stringMatching(/원고 밖 인물.*윤하[\s\S]*취소[\s\S]*전신/u));
      release?.();
      expect(f.check()).toBe(true);
      expect(f.ask).toHaveBeenCalledOnce();
    },
  );

  it("화면을 가득 채운 얼굴과 가장자리의 손·소품 하나만 남은 구도는 저장한다", () => {
    const f = setup();
    f.crop();
    const detail = new Mesh(new BoxGeometry(3, 3, 0.15), new MeshBasicMaterial());
    f.model.add(detail);
    detail.position.set(-2.5, 0, 3);
    expect(f.check()).toBe(true);
    detail.scale.setScalar(0.1);
    detail.position.set(-0.6, 0, 0);
    expect(f.check()).toBe(true);
    expect(f.ask).not.toHaveBeenCalled();
    detail.visible = false;
    expect(f.check()).toBe(false);
    detail.visible = true;
    detail.material.visible = false;
    expect(f.check()).toBe(false);
    detail.material.visible = true;
    registerStudioBg3dCaptureExcludedObject(detail);
    expect(f.check()).toBe(false);
  });

  it("WebGPU 렌즈 이동과 카메라 뒤쪽을 처리하고 변형된 정점은 실제 월드 위치로 읽는다", () => {
    const f = setup();
    f.camera.coordinateSystem = WebGPUCoordinateSystem;
    f.camera.setViewOffset(1600, 900, 0, 0, 800, 900);
    expect(f.check()).toBe(false);
    f.camera.setViewOffset(1600, 900, 800, 0, 800, 900);
    expect(f.check()).toBe(true);
    f.camera.clearViewOffset();
    f.model.position.z = 1;
    expect(f.check()).toBe(false);
    vi.spyOn(f.body, "getVertexPosition").mockImplementation((_index, point) => point.copy(new Vector3(-2.5, 0, -5)));
    expect(f.check()).toBe(true);
  });

  it("같은 이름·원고·배치여도 다른 캔버스, 재등록, 언마운트와 장면 분리를 구별한다", () => {
    const a = setup(), b = setup();
    a.crop();
    expect(a.check()).toBe(false);
    expect(b.check()).toBe(true);
    const dispose = registerStudioSixPassActor(a.group, { ...a.actor });
    a.unmount?.();
    expect(a.check()).toBe(false);
    dispose?.();
    expect(a.check()).toBe(true);
    registerStudioSixPassActor(a.group, { ...a.actor, placementHash: "sha256:stale" });
    expect(a.check()).toBe(true);
    registerStudioSixPassActor(a.group, a.actor);
    a.group.removeFromParent();
    expect(a.check()).toBe(true);
  });

  it("숨김·미리보기·미준비·특수 출력에서 기존 저장 정책을 유지한다", () => {
    const f = setup();
    f.crop();
    f.group.visible = false;
    expect(f.check()).toBe(true);
    f.group.visible = true;
    const unmark = registerStudioBg3dPreviewCharacterGroup(f.group);
    expect(f.check()).toBe(true);
    unmark?.();
    f.body.layers.set(2);
    expect(f.check()).toBe(true);
    f.body.layers.set(0);
    expect(f.check(f.host, document, [])).toBe(true);
    expect(f.check({ ...f.host, sharedCharacterStatuses: { [f.actor.runtimeKey]: "loading" } })).toBe(true);
    expect(f.check({ ...f.host, sharedStageMutationKind: "background-only" })).toBe(true);
    expect(f.check({ ...f.host, sharedStageMaterializationKind: "detached-editable-composite" })).toBe(true);
    expect(f.check({ ...f.host, frozenCut: true })).toBe(true);
    expect(f.check({ ...f.host, magicLayerEnabled: true })).toBe(true);
    expect(f.check(f.host, { ...document, output: { ...document.output, sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } })).toBe(true);
    expect(f.check(f.host, { ...document, output: { ...document.output, objectScope: { mode: "excluded", nodeIds: ["box"] } } })).toBe(true);
    expect(f.ask).not.toHaveBeenCalled();
    expect(f.check({ ...f.host, sharedStageMutationKind: "refresh" })).toBe(false);
  });
});
