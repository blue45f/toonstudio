// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, useImperativeHandle, useState } from "react";
import { type Object3D, PerspectiveCamera, SkinnedMesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmDetailCamera } from "../../vrm/studio-vrm-detail-camera";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { createPropInstance } from "../../vrm/studio-vrm-props";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "../document/character-document-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { useCharacterPoseRuntime } from "../pose-document/use-character-pose-runtime";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { createCharacterPoseIntensitySession } from "../runtime/character-pose-intensity";
import { resolveCharacterPosePresetDocument } from "../runtime/character-pose-preset-document";
import { CharacterShaperViewportHud } from "../sculpt-workspace/CharacterSculptViewportHud";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { useCharacterDetailView } from "../sculpt-workspace/useCharacterDetailView";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { useCharacterAuthoringAuthority } from "./use-character-authoring-authority";
import { useCharacterDocumentBinding } from "./use-character-document-binding";

import type { PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import type { PropInstance } from "../../vrm/studio-vrm-props";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

afterEach(cleanup);

async function character(file: string) {
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  // 손목과 손가락은 실제 배포 리그로 측정하고 이 테스트에 불필요한 외부 이미지 디코딩만 생략한다.
  loader.register(() => ({ name: "hand-pose-metrics", loadTexture: async () => new Texture() }));
  const bytes = Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}.vrm`));
  const gltf = await loader.parseAsync(bytes.buffer, "");
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error("테스트 캐릭터를 읽지 못했어요.");
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  return vrm;
}

/** 실제 스킨의 손끝이 확대 화면에 남고 정면에서 머리카락과 겹치지 않는지 확인한다. */
function checkSilhouette(vrm: VRM, camera: PerspectiveCamera, side: "left" | "right") {
  const bones = new Map<Object3D, number>();
  vrm.humanoid.getRawBoneNode(`${side}Hand`)?.traverse(node => bones.set(node, 1));
  vrm.humanoid.getRawBoneNode("head")?.traverse(node => bones.set(node, -1));
  const vertex = new Vector3();
  const horizontal = new Vector3(side === "left" ? 1 : -1, 0, 0).applyQuaternion(camera.quaternion);
  let innerHand = Infinity, outerHead = -Infinity, limit = 0;
  vrm.scene.traverseVisible(mesh => {
    if (!(mesh instanceof SkinnedMesh)) return;
    const signs = mesh.skeleton.bones.map(bone => bones.get(bone) ?? 0);
    const joints = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
    for (let i = 0; i < joints.count; i++) {
      let influence = 0;
      for (let j = 0; j < 4; j++) influence += weights.getComponent(i, j) * signs[joints.getComponent(i, j)];
      if (Math.abs(influence) < 0.6) continue;
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      if (influence < 0) outerHead = Math.max(outerHead, vertex.dot(horizontal));
      else {
        innerHand = Math.min(innerHand, vertex.dot(horizontal));
        vertex.project(camera);
        limit = Math.max(limit, Math.abs(vertex.x), Math.abs(vertex.y));
      }
    }
  });
  expect(Number.isFinite(innerHand - outerHead)).toBe(true);
  expect(innerHand - outerHead).toBeGreaterThan(0.01);
  expect(limit).toBeLessThan(0.9);
}

async function workspace(vrm: VRM, compact: boolean) {
  const recipe = createEmptyCharacterRecipe();
  const captured = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "start", generationId: 0 });
  const initial = {
    ...migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
      documentId: "character:gesture", model: { assetId: "hero", assetVersion: "1", contentSha256: null, mode: "compatible" },
      compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
      recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors,
    })),
    pose: resolveCharacterPosePresetDocument(vrm, "point", captured),
  };
  const repository = new CharacterDocumentV3Repository({ storeFactory: async () => ({
    get: async () => null, set: async () => {}, delete: async () => {},
  }) });
  const [width, height] = compact ? [357, 195] : [862, 452];
  const camera = new PerspectiveCamera(38, width / height, 0.01, 80);
  camera.position.set(0.22, 1.2, 2.7);
  const orbit = { target: new Vector3(0, 0.85, 0), enabled: true };
  camera.lookAt(orbit.target);
  const detailView = createStudioVrmDetailCamera(camera, orbit, vrm, vi.fn());
  const cameraBefore = detailView.readCamera();
  const notice = vi.fn();
  const lockedPoseBones: string[] = ["head"];
  const vrmPropItems: PropInstance[] = [];
  function useWorkspace() {
    const [customBones, setCustomBones] = useState<PoseBoneMap>({});
    const [customYOffset, setCustomYOffset] = useState(0);
    const [bodyRotation, setBodyRotation] = useState(0);
    const [poseTranslations, setPoseTranslations] = useState(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
    const h = vrmPoserHostFixture({
      vrm, status: "ready", activeCameraId: "custom", activeModelId: "hero", customBones, setCustomBones, lockedPoseBones: [...lockedPoseBones],
      customYOffset, setCustomYOffset, bodyRotation, setBodyRotation, poseTranslations, setPoseTranslations, vrmPropItems,
      viewportApiRef: { current: { detailView } },
    });
    const authoring = useCharacterAuthoringAuthority(initial, "raise-hand", { repository, autosave: false, synchronizeProjection: false });
    const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
    const binding = useCharacterDocumentBinding(runtime, authoring, h);
    const projection = useCharacterPoseRuntime({ h, authoring, selectedRegions: [] });
    // 실제 작업실은 모델과 문서가 다시 일치할 때까지 부위 전환을 막는다.
    const detail = useCharacterDetailView(h, {
      ...binding, busyReason: binding.busyReason ?? (projection.pending ? "자세 적용 중" : null),
    }, "hand-pose", false, notice);
    return { h, binding, authoring, projection, detail };
  }
  const ref = createRef<ReturnType<typeof useWorkspace>>();
  function Controls() {
    const value = useWorkspace();
    useImperativeHandle(ref, () => value);
    return <CharacterShaperViewportHud h={value.h} binding={value.binding} detailId={value.detail.presetId}
      compact={compact} onHandNotice={notice} />;
  }
  const panel = render(<Controls />);
  const get = () => {
    if (!ref.current) throw new Error("작업실을 열지 못했어요.");
    return ref.current;
  };
  const ready = () => waitFor(() => expect(get().projection.ready).toBe(true));
  await ready();
  const point = (name: VRMHumanBoneName) => {
    const bone = vrm.humanoid.getRawBoneNode(name);
    if (!bone) throw new Error(`${name} 관절이 없어요.`);
    return bone.getWorldPosition(new Vector3());
  };
  return { get, ready, point, detailView, cameraBefore, camera, orbit, width, height, notice, lockedPoseBones, vrmPropItems,
    refresh: () => panel.rerender(<Controls />) };
}

describe("캐릭터 작업실에서 선택한 손 들기", () => {
  it.each([
    ["sample", "left", true], ["toonstudio-hero-v1/romance-female", "right", false],
    ["toonstudio-hero-v1/chibi-mascot", "right", true],
  ] as const)("%s의 %s 브이는 보존하고 한쪽 팔만 한 번에 올리고 되돌린다", async (file, side, compact) => {
    const vrm = await character(file);
    const { get, ready, point, detailView, cameraBefore, camera, orbit, width, height, notice } = await workspace(vrm, compact);
    const left = side === "left";
    act(() => get().binding.setHandSide(left ? "left" : "both"));
    act(() => { get().detail.handlePreset(left ? "inspectLeftHand" : "inspectRightHand"); });
    const entry = findCharacterSlotEntry("hand-pose:peace");
    if (!entry) throw new Error("브이 카드를 찾지 못했어요.");
    act(() => { expect(get().binding.commit(entry).ok).toBe(true); });
    await ready();
    const before = get().authoring.snapshot;
    const shoulder = point(`${side}UpperArm`), elbow = point(`${side}LowerArm`), wrist = point(`${side}Hand`);
    const restingTarget = orbit.target.clone();
    const label = left ? "왼손 들기" : "오른손 들기";
    const button = screen.getByRole("button", { name: label });
    expect(button.classList.contains("min-h-11")).toBe(true);
    act(() => get().binding.setCompareActive(true, "hand"));
    expect(button).toHaveProperty("disabled", true);
    fireEvent.click(button);
    expect(get().authoring.snapshot.historyLength).toBe(before.historyLength);
    act(() => get().binding.setCompareActive(false));
    expect(button).toHaveProperty("disabled", false);
    fireEvent.click(button);
    await ready();
    const after = get().authoring.snapshot;
    expect(notice).toHaveBeenLastCalledWith(expect.objectContaining({ ok: true }));
    expect(after.historyLength).toBe(before.historyLength + 1);
    expect(after.recentLabels[0]).toBe(label);
    expect(get().binding.handSide).toBe(left ? "left" : "both");
    expect(after.document.recipe).toEqual(before.document.recipe);
    expect(after.document.pose.root).toEqual(before.document.pose.root);
    expect(parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(after.document))).pose).toEqual(after.document.pose);
    const beforeBones = before.document.pose.bones;
    expect(Object.keys(after.document.pose.bones).filter(name =>
      JSON.stringify(beforeBones[name]) !== JSON.stringify(after.document.pose.bones[name])).sort())
      .toEqual([`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`].sort());
    const bent = point(`${side}LowerArm`), raised = point(`${side}Hand`), head = point("head");
    expect(shoulder.distanceTo(bent)).toBeCloseTo(shoulder.distanceTo(elbow), 5);
    expect(bent.distanceTo(raised)).toBeCloseTo(elbow.distanceTo(wrist), 5);
    const index = point(`${side}IndexProximal`), middle = point(`${side}MiddleProximal`), little = point(`${side}LittleProximal`);
    const forward = middle.clone().sub(raised);
    expect(forward.angleTo(raised.clone().sub(bent))).toBeLessThan(Math.PI / 6);
    expect(Math.abs(raised.x - head.x)).toBeGreaterThan(0.18);
    expect(Math.abs(raised.y - head.y)).toBeLessThan(0.13);
    const palm = forward.cross(index.sub(little)).normalize().multiplyScalar(left ? 1 : -1);
    expect(palm.dot(camera.position.clone().sub(orbit.target).normalize())).toBeGreaterThan(0.95);
    const a = point(`${side}IndexDistal`).project(camera), b = point(`${side}MiddleDistal`).project(camera);
    expect(Math.abs(a.x - b.x) * width / 2).toBeGreaterThan(15);
    expect((Math.min(a.y, b.y) - raised.clone().project(camera).y) * height / 2).toBeGreaterThan(height / 3);
    expect([a, b, raised.clone().project(camera)].every(p => Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9)).toBe(true);
    checkSilhouette(vrm, camera, side);
    const raisedTarget = orbit.target.clone();
    // 체형에 따른 팔 길이와 시작 자세가 달라도 옮긴 손의 중심은 손허리 관절 근처다.
    const palmLength = raised.distanceTo(middle);
    expect(raisedTarget.distanceTo(restingTarget)).toBeGreaterThan(2 * palmLength);
    expect(raisedTarget.distanceTo(middle)).toBeLessThan(palmLength * 0.5);
    expect(raisedTarget.distanceTo(raised)).toBeLessThan(palmLength * 1.3);
    expect(detailView.readCamera()).toEqual(cameraBefore);
    fireEvent.click(button);
    expect(get().authoring.snapshot.historyLength).toBe(after.historyLength);
    act(() => get().binding.undo());
    await ready();
    expect(get().authoring.snapshot.document.pose).toEqual(before.document.pose);
    expect(orbit.target.distanceTo(restingTarget)).toBeLessThan(0.04);
    act(() => get().binding.redo());
    await ready();
    expect(get().authoring.snapshot.document.pose).toEqual(after.document.pose);
    expect(orbit.target.distanceTo(raisedTarget)).toBeLessThan(1e-5);
    act(() => { get().detail.restore(); });
    expect(detailView.readCamera()).toEqual(cameraBefore);
    expect(screen.queryByRole("button", { name: label })).toBeNull();
  });

  it("손가락의 지지 접점과 팔을 고정한 컨트롤러가 있으면 해당 손을 올리지 않는다", () => {
    const model = createAuthoringPoseVrm();
    const before = captureCharacterPoseRuntimeV3({ source: model, poseId: "start", generationId: 0 });
    const edit = createCharacterPoseIntensitySession(model);
    const target = [0.1, 1.5, 0] as const;
    expect(edit({ ...before, fixedControllers: [
      { id: "wrist", bone: "leftHand", lockPosition: true, lockRotation: false },
    ] }, []).raiseHand("left")).toBe("locked");
    expect(edit({ ...before, effectors: [
      { id: "pin", bone: "leftHand", target, weight: 1, pinned: true },
    ] }, []).raiseHand("left")).toBe("locked");
    expect(edit({ ...before, contacts: [
      { id: "contact", kind: "prop", bone: "leftIndexDistal", mode: "support", target, weight: 1, tolerance: 0.01 },
    ] }, []).raiseHand("left")).toBe("held");
    expect(captureCharacterPoseRuntimeV3({ source: model, poseId: "start", generationId: 0 })).toEqual(before);
  });

  it("잠금·주손과 보조손 소품·표현할 수 없는 뼈대에서는 원고와 이력을 바꾸지 않는다", async () => {
    const { get, ready, lockedPoseBones, vrmPropItems, refresh } = await workspace(createAuthoringPoseVrm(), true);
    const start = get().authoring.snapshot;
    act(() => get().binding.setHandSide("both"));
    const raise = (side: "left" | "right") => get().binding.poseEditor?.raiseHand?.(side, "손 들기");
    const book = createPropInstance("book");
    if (!book?.rig?.secondary?.enabled) throw new Error("양손 소품이 필요해요.");
    vrmPropItems.push(book);
    expect(raise("left")).toBe("held");
    expect(raise("right")).toBe("held");
    vrmPropItems.pop();
    lockedPoseBones.push("leftLowerArm");
    refresh();
    expect(raise("left")).toBe("locked");
    expect(raise("right")).toBe("unavailable");
    await ready();
    expect(get().authoring.snapshot.document).toBe(start.document);
    expect(get().authoring.snapshot.historyLength).toBe(start.historyLength);
  });
});
