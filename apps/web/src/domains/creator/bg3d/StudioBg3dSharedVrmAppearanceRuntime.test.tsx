// @vitest-environment jsdom

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { Suspense, type ReactElement } from "react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attachCharacterDrawing } from "../character-platform/document/character-drawing-snapshot";
import { fixtureDocument } from "../character-platform/project/character-project.test-fixture";
import { CHARACTER_ROLE_LOOKS } from "../character-platform/sculpt-workspace/character-role-looks";
import { AVATAR_FORGE_VERSION, serializeAvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { inspectStudioVrmGarmentFit } from "../vrm/studio-vrm-garment-fit";
import { wardrobeMetricsBySlot } from "../vrm/studio-vrm-knit-underlay";
import { createStudioVrmLinkedAppearanceReadinessPlan } from "../vrm/studio-vrm-linked-appearance-readiness-plan";
import { DEFAULT_VRM_PROP_RIG_METRICS, resolvePropAttachment } from "../vrm/studio-vrm-prop-rig";
import { createPropInstance, propDefById, serializeVrmProps, type PropInstance } from "../vrm/studio-vrm-props";
import {
  createStudioVrmSceneDocument, parseStudioVrmSceneDocument, serializeStudioVrmSceneDocument, type StudioVrmCanonicalData,
} from "../vrm/studio-vrm-scene-document";
import {
  FALLBACK_WARDROBE_METRICS, createWardrobeEquip, serializeWardrobe, type WardrobeEquip, type WardrobeState,
} from "../vrm/studio-vrm-wardrobe";
import { createStudioShared3dSceneSession, studioShared3dCharacterStageTransformHash, type StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";

import { studioBg3dVrmPlacementKey } from "./studio-bg3d-vrm-placement";
import { StudioBg3dSharedVrmAppearanceRuntime } from "./StudioBg3dSharedVrmAppearanceRuntime";
import { createStudioBg3dActorWardrobeReader } from "./studio-bg3d-actor-wardrobe";

type AttachmentStatus = (key: string, id: string, status: "ready" | "unavailable" | "detached") => void;
type RegisterProp = (uid: string, object: THREE.Object3D, follower: THREE.Group | null) => void | (() => void);

const runtimeMocks = vi.hoisted(() => ({
  projectDrawing: vi.fn<typeof import("../character-platform/runtime/character-drawing-projection").projectCharacterDrawing>(),
  prepare: vi.fn(),
  settleHair: vi.fn(() => true),
  applyCostume: vi.fn(),
  commitCallbacks: [] as Array<((frame: number) => void) | null>,
  invalidate: vi.fn(),
  propCallbacks: new Map<string, AttachmentStatus>(),
  wear: vi.fn<(instance: PropInstance) => void>(),
  propRigRevisions: [] as number[],
  pending: new Set<string>(),
  mounts: new Map<string, RegisterProp>(),
  wardrobeCallbacks: new Map<string, AttachmentStatus>(),
  dress: vi.fn<(slot: string, equip: WardrobeEquip, effectiveFit: number) => void>(),
  wardrobeRigRevisions: [] as number[],
  propStatus: "ready" as "ready" | "unavailable",
  wardrobeStatus: "ready" as "ready" | "unavailable",
}));

vi.mock("../character-platform/runtime/character-drawing-projection", () => ({
  projectCharacterDrawing: runtimeMocks.projectDrawing,
}));

vi.mock("@react-three/fiber", () => ({
  createPortal: () => null,
  useThree: (selector: (state: { invalidate: typeof runtimeMocks.invalidate }) => unknown) =>
    selector({ invalidate: runtimeMocks.invalidate }),
}));

vi.mock("../vrm/studio-vrm-costume-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../vrm/studio-vrm-costume-runtime")>();
  return {
    ...actual,
    applyStudioVrmCostumeState: (...args: Parameters<typeof actual.applyStudioVrmCostumeState>) => {
      runtimeMocks.applyCostume(...args);
      actual.applyStudioVrmCostumeState(...args);
    },
  };
});

vi.mock("../vrm/StudioVrmWardrobePropsProjection", async () => {
  const { useLayoutEffect } = await import("react");
  return {
    StudioVrmPropAttachment: (props: {
      instance: PropInstance;
      rigRevision?: number;
      onProjectionMount?: RegisterProp;
      onAttachmentStatus?: AttachmentStatus;
    }) => {
      const { instance, onAttachmentStatus, rigRevision, onProjectionMount } = props;
      runtimeMocks.wear(instance);
      useLayoutEffect(() => {
        if (rigRevision !== undefined) runtimeMocks.propRigRevisions.push(rigRevision);
        if (onAttachmentStatus) runtimeMocks.propCallbacks.set(instance.uid, onAttachmentStatus);
        if (onProjectionMount) runtimeMocks.mounts.set(instance.uid, onProjectionMount);
        if (!runtimeMocks.pending.has(instance.uid)) {
          onAttachmentStatus?.(instance.uid, instance.propId, runtimeMocks.propStatus);
        }
        return () => {
          runtimeMocks.mounts.delete(instance.uid);
          if (runtimeMocks.propCallbacks.get(instance.uid) === onAttachmentStatus) {
            runtimeMocks.propCallbacks.delete(instance.uid);
          }
          onAttachmentStatus?.(instance.uid, instance.propId, "detached");
        };
      }, [instance.propId, instance.uid, onAttachmentStatus, onProjectionMount, rigRevision]);
      return null;
    },
    StudioVrmWardrobeAttachment: (props: {
      slot: string;
      equip: WardrobeEquip;
      effectiveFit: number;
      rigRevision?: number;
      onAttachmentStatus?: AttachmentStatus;
    }) => {
      const { equip, onAttachmentStatus, rigRevision, slot } = props;
      runtimeMocks.dress(slot, equip, props.effectiveFit);
      useLayoutEffect(() => {
        if (rigRevision !== undefined) runtimeMocks.wardrobeRigRevisions.push(rigRevision);
        if (onAttachmentStatus) runtimeMocks.wardrobeCallbacks.set(slot, onAttachmentStatus);
        onAttachmentStatus?.(slot, equip.itemId, runtimeMocks.wardrobeStatus);
        return () => {
          if (runtimeMocks.wardrobeCallbacks.get(slot) === onAttachmentStatus) {
            runtimeMocks.wardrobeCallbacks.delete(slot);
          }
          onAttachmentStatus?.(slot, equip.itemId, "detached");
        };
      }, [equip.itemId, onAttachmentStatus, rigRevision, slot]);
      return null;
    },
    StudioVrmRuntimeCommit: (props: { onCommitFrame?: (frame: number) => void }) => {
      const callbackIndex = runtimeMocks.commitCallbacks.length;
      useLayoutEffect(() => {
        runtimeMocks.commitCallbacks[callbackIndex] = props.onCommitFrame ?? null;
        return () => { runtimeMocks.commitCallbacks[callbackIndex] = null; };
      }, [callbackIndex, props.onCommitFrame]);
      return null;
    },
  };
});

function supportedSource(positionX = 0, wear: PropInstance[] = []): StudioShared3dCharacterSource {
  const scene = createStudioVrmSceneDocument();
  const wardrobe = serializeWardrobe({ top: createWardrobeEquip("shirt")! })!;
  const props = serializeVrmProps([createPropInstance("mug", "shared-mug")!, ...wear])!;
  const projectedScene = {
    ...scene,
    appearance: { ...scene.appearance, wardrobe: wardrobe as unknown as StudioVrmCanonicalData },
    props: props as unknown as StudioVrmCanonicalData,
  };
  return createStudioShared3dSceneSession([{
    elementId: "character-a",
    scene: projectedScene,
    stageTransform: { position: [positionX, 0, 0], rotationY: 0 },
  }]).characters[0]!;
}

function drawnSource() {
  const base = supportedSource();
  if (base.scene.model.source !== "bundled") throw new Error("번들 배우가 필요합니다.");
  const scene = attachCharacterDrawing(base.scene, fixtureDocument(base.scene.model.id), "character:actor",
    { originalHair: null, outline: null }, ko => ko);
  const [source] = createStudioShared3dSceneSession([{ elementId: base.elementId, scene }]).characters;
  if (!source) throw new Error("그림을 확정한 배우를 찾지 못했어요.");
  expect(source.scene.characterDrawing).toEqual(scene.characterDrawing);
  expect(source.runtimeKey).not.toBe(base.runtimeKey);
  return source;
}

function sourceWithAppearance(
  appearance: Partial<StudioShared3dCharacterSource["scene"]["appearance"]>,
  expressions: Readonly<Record<string, number>> = {},
) {
  const base = supportedSource();
  const [source] = createStudioShared3dSceneSession([{
    elementId: base.elementId,
    scene: { ...base.scene, appearance: { ...base.scene.appearance, ...appearance }, expressions },
  }]).characters;
  if (!source) throw new Error("연결 캐릭터 원본을 구성하지 못했어요.");
  return source;
}

function renderRuntime(
  source: StudioShared3dCharacterSource,
  onStatus = vi.fn(),
  { head, strict = false, wrap }: {
    head?: THREE.Bone;
    strict?: boolean;
    wrap?: (element: ReactElement) => ReactElement;
  } = {},
) {
  const scene = new THREE.Group();
  if (head) scene.add(head);
  const headBone = (bone: string) => bone === "head" ? head : null;
  const vrm = {
    scene,
    humanoid: head && { getNormalizedBoneNode: headBone, getRawBoneNode: headBone },
    update: vi.fn(),
  } as never;
  const costumeMeshes = [{
    key: "baked-shirt",
    label: "Baked shirt",
    slot: "tops",
    mesh: new THREE.Mesh(),
  }] as never;
  const runtimeOwner = {
    vrm, modelRuntimeKey: source.modelRuntimeKey, modelGeneration: "test-model-generation",
    runtime: {}, disposed: false, prepare: runtimeMocks.prepare, dispose: vi.fn(),
  } as never;
  const view = (actor: StudioShared3dCharacterSource, report = onStatus) =>
    <StudioBg3dSharedVrmAppearanceRuntime vrm={vrm} source={actor}
      runtimeOwner={runtimeOwner} costumeMeshes={costumeMeshes} onStatus={report} />;
  const element = view(source);
  const result = render(wrap ? wrap(element) : element, { reactStrictMode: strict });
  const show = (actor: StudioShared3dCharacterSource, report = onStatus) => result.rerender(view(actor, report));
  return { ...result, element, costumeMeshes, onStatus, runtimeOwner, vrm, scene, show };
}

function latestCommitCallback(): (frame: number) => void {
  const callback = [...runtimeMocks.commitCallbacks].reverse().find(Boolean);
  if (!callback) throw new Error("expected mounted runtime commit callback");
  return callback;
}

describe("Shared Stage linked VRM appearance runtime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtimeMocks.commitCallbacks.length = 0;
    runtimeMocks.propCallbacks.clear();
    runtimeMocks.propRigRevisions.length = 0;
    runtimeMocks.mounts.clear();
    runtimeMocks.pending.clear();
    runtimeMocks.wardrobeCallbacks.clear();
    runtimeMocks.wardrobeRigRevisions.length = 0;
    runtimeMocks.propStatus = "ready";
    runtimeMocks.wardrobeStatus = "ready";
    const readWardrobe = createStudioBg3dActorWardrobeReader();
    runtimeMocks.prepare.mockImplementation((source: StudioShared3dCharacterSource, identityKey: string) => ({
      ok: true,
      prepared: {
        identityKey,
        preparedIdentityKey: `${identityKey}:test-model-generation:7`,
        rigRevision: 7,
        settleHair: runtimeMocks.settleHair,
        receipt: { ok: true, applyGeneration: 7, modelGeneration: "test-model-generation" },
        wardrobe: readWardrobe(source, FALLBACK_WARDROBE_METRICS),
        propRigMetrics: DEFAULT_VRM_PROP_RIG_METRICS,
      },
    }));
  });

  afterEach(() => cleanup());

  it.each(CHARACTER_ROLE_LOOKS)("$name.ko 원고 재개방 후 팔을 든 자세의 품, 배색과 장식을 함께 전달한다", look => {
    const wardrobe: WardrobeState = {};
    for (const key of ["top", "bottom", "shoes"] as const) {
      const garment = look[key];
      const base = createWardrobeEquip(garment.itemId);
      if (!base) throw new Error("배역 의상을 찾지 못했어요.");
      wardrobe[key === "top" ? look.top.slot : key] = { ...base, color: garment.color, regions: garment.regions };
    }
    const item = createPropInstance(look.accessory.propId, `role-look:${look.id}`);
    if (!item) throw new Error("배역 장식을 찾지 못했어요.");
    item.color = look.accessory.color;
    const base = createStudioVrmSceneDocument();
    const bones = { leftUpperArm: { rotation: [0, 0, -1.5] as const } };
    const avatarForge = serializeAvatarForgeState({ version: AVATAR_FORGE_VERSION, hair: look.hair, face: look.face });
    const saved = serializeStudioVrmSceneDocument({
      ...base, pose: { ...base.pose, bones }, props: serializeVrmProps([item]),
      appearance: { ...base.appearance, avatarForge, wardrobe: serializeWardrobe(wardrobe) },
    });
    const scene = saved && parseStudioVrmSceneDocument(saved);
    if (!scene) throw new Error("배역 원고를 다시 열지 못했어요.");
    const [source] = createStudioShared3dSceneSession([{ elementId: look.id, scene }]).characters;
    if (!source) throw new Error("배역을 장면에 연결하지 못했어요.");
    expect(source.compatibility.previewOmissions).toEqual([]);
    expect(source.scene.appearance.avatarForge).toMatchObject({ hair: look.hair, face: look.face });
    const plan = createStudioVrmLinkedAppearanceReadinessPlan(source.compatibility.appearanceProjection, {
      runtimeKey: source.runtimeKey, placementHash: source.placementHash, generation: 7,
    });
    expect(plan).toMatchObject({ ok: true, state: { expectedProps: [{ uid: item.uid, propId: item.propId }] } });
    expect(plan.state?.expectedWardrobe).toHaveLength(3);
    renderRuntime(source);
    expect(runtimeMocks.wardrobeCallbacks.size).toBe(3);
    expect(runtimeMocks.propCallbacks.size).toBe(1);
    const expected = inspectStudioVrmGarmentFit(wardrobe, FALLBACK_WARDROBE_METRICS, { bones });
    for (const slot of [look.top.slot, "bottom", "shoes"] as const) {
      const equip = wardrobe[slot], fit = expected.slots[slot];
      if (!equip || !fit) throw new Error(`배역 의상 치수가 없습니다. ${slot}`);
      expect(runtimeMocks.dress).toHaveBeenCalledWith(slot, equip, fit.effectiveFit);
    }
    expect(runtimeMocks.wear).toHaveBeenCalledWith(item);
  });

  it("옷에 없는 부위를 지정하면 다른 장식만 따로 연결하지 않는다", () => {
    const wardrobe = { version: 2, slots: { top: { itemId: "shirt", regions: { sole: { color: "#336699" } } } } };
    const source = sourceWithAppearance({ wardrobe });
    expect(source.compatibility.previewOmissions).toMatchObject([{ code: "wardrobe" }]);
    renderRuntime(source);
    expect(runtimeMocks.dress).not.toHaveBeenCalled();
    expect(runtimeMocks.wear).not.toHaveBeenCalled();
  });

  it.each(["틴트", "옷 가림"])("안경이 준비된 뒤 컵·의상과 함께 나타나고 %s 손실도 감지한다", (loss) => {
    const item = createPropInstance("glasses", "eyes")!;
    item.color = "#3967bb";
    const source = supportedSource(0, [item]);
    const before = JSON.stringify(source.scene);
    expect(source.compatibility.previewOmissions).toEqual([]);
    runtimeMocks.pending.add(item.uid);
    const { onStatus, vrm, costumeMeshes } = renderRuntime(source, vi.fn(), { head: new THREE.Bone() });
    const scene = (vrm as { scene: THREE.Group }).scene;
    const commit = latestCommitCallback();
    act(() => commit(0));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("loading");
    expect(scene.visible).toBe(false);
    const binding = resolvePropAttachment(propDefById(item.propId)!, item, DEFAULT_VRM_PROP_RIG_METRICS);
    const follower = new THREE.Group();
    new THREE.Scene().add(scene, follower);
    const material = new THREE.MeshBasicMaterial({ color: item.color });
    material.userData.toonspectrum_tintable = true;
    const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.005), material);
    follower.add(glasses);
    follower.position.set(...binding.position);
    const [x, y, z] = binding.rotationDeg;
    follower.rotation.set(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z));
    follower.scale.setScalar(binding.scale);
    const release = runtimeMocks.mounts.get(item.uid)?.(item.uid, glasses, follower);
    expect(follower.visible).toBe(false);
    act(() => {
      runtimeMocks.propCallbacks.get(item.uid)?.(item.uid, item.propId, "ready");
      commit(1);
    });
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("loading");
    expect(scene.visible || follower.visible).toBe(false);
    act(() => commit(2));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    expect(scene.visible && follower.visible).toBe(true);
    if (loss === "틴트") material.color.set("#882233");
    else (costumeMeshes as [{ mesh: THREE.Mesh }])[0].mesh.visible = true;
    act(() => commit(3));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(scene.visible || follower.visible).toBe(false);
    expect(runtimeMocks.propCallbacks.size).toBe(0);
    expect(JSON.stringify(source.scene)).toBe(before);
    release?.();
    glasses.geometry.dispose();
    material.dispose();
  });

  it("장착 상태만 준비됐다고 알려도 실제 머리 장식이 없으면 원고를 캡처하지 않는다", () => {
    const source = supportedSource(0, [createPropInstance("tiara", "jewel")!]);
    const { onStatus } = renderRuntime(source, vi.fn(), { head: new THREE.Bone() });
    expect(runtimeMocks.propCallbacks.size).toBe(2);
    act(() => latestCommitCallback()(0));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(runtimeMocks.propCallbacks.size).toBe(0);
  });

  it("컵과 의상이 준비된 뒤 머리 장식 파일을 불러오지 못해도 부분 적용하지 않는다", () => {
    runtimeMocks.pending.add("hair");
    const source = supportedSource(0, [createPropInstance("ribbon", "hair")!]);
    const { onStatus, vrm } = renderRuntime(source);
    const commit = latestCommitCallback();
    act(() => commit(0));
    act(() => {
      runtimeMocks.propCallbacks.get("hair")?.("hair", "ribbon", "unavailable");
      commit(1);
    });
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect((vrm as { scene: THREE.Group }).scene.visible).toBe(false);
    expect(runtimeMocks.propCallbacks.size + runtimeMocks.wardrobeCallbacks.size).toBe(0);
  });

  it("머리 관절을 정착하지 못하면 컷을 준비 완료로 알리지 않는다", () => {
    runtimeMocks.settleHair.mockReturnValueOnce(false);
    const { onStatus } = renderRuntime(supportedSource());
    const commit = latestCommitCallback();
    act(() => commit(0));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
  });

  it("requires attachments, a runtime commit, and a strictly later demand frame before ready", () => {
    const { onStatus, vrm } = renderRuntime(supportedSource());
    const commit = latestCommitCallback();
    expect(onStatus.mock.calls.map((call) => call[1])).toContain("loading");
    expect(onStatus.mock.calls.map((call) => call[1])).not.toContain("ready");
    expect(runtimeMocks.propRigRevisions).toContain(7);
    expect(runtimeMocks.wardrobeRigRevisions).toContain(7);
    expect(runtimeMocks.settleHair).not.toHaveBeenCalled();
    expect((vrm as { scene: THREE.Group }).scene.visible).toBe(false);
    act(() => commit(0));
    expect(onStatus.mock.calls.map((call) => call[1])).not.toContain("ready");
    expect(runtimeMocks.invalidate).toHaveBeenCalled();
    expect(runtimeMocks.applyCostume).toHaveBeenLastCalledWith(
      expect.any(Array),
      expect.objectContaining({ hidden: ["baked-shirt"] }),
    );

    act(() => commit(1));
    expect(runtimeMocks.settleHair).toHaveBeenCalledOnce();
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    expect((vrm as { scene: THREE.Group }).scene.visible).toBe(true);
  });

  it.each(CHARACTER_ROLE_LOOKS)("$name.ko 홍채색만 바꾼 컷도 새 장면으로 읽고 첫 표시 전에 눈을 칠한다", look => {
    const { scene, elementId } = supportedSource();
    if (scene.model.source !== "bundled") throw new Error("번들 배우가 필요합니다.");
    const doc = fixtureDocument(scene.model.id);
    const sourceFor = (iris: string | null) => {
      const captured = attachCharacterDrawing(scene, {
        ...doc, look: { ...doc.look, colors: { ...doc.look.colors, iris } },
        surfaceInk: { ...doc.surfaceInk, layers: [] },
      }, "character:iris", { originalHair: null, outline: null }, ko => ko);
      const [source] = createStudioShared3dSceneSession([{ elementId, scene: captured }]).characters;
      if (!source) throw new Error("캐릭터를 장면에 연결하지 못했어요.");
      return source;
    };
    const painted = sourceFor(look.iris), clear = sourceFor(null);
    expect(painted.modelRuntimeKey).toBe(clear.modelRuntimeKey);
    expect(painted.runtimeKey).not.toBe(clear.runtimeKey);
    expect(painted.scene.characterDrawing?.irisColor).toBe(look.iris);
    expect(clear.scene.characterDrawing?.irisColor).toBeNull();
    const head = new THREE.Bone();
    const eye = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ name: "EyeIris_00_EYE" }));
    head.add(eye);
    const { onStatus, unmount } = renderRuntime(painted, vi.fn(), { head });
    const commit = latestCommitCallback();
    act(() => { commit(0); commit(1); });
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    expect(eye.material.color.getHexString()).not.toBe("ffffff");
    expect(runtimeMocks.projectDrawing).not.toHaveBeenCalled();
    unmount();
    expect(eye.material.color.getHexString()).toBe("ffffff");
    eye.geometry.dispose();
    eye.material.dispose();
  });

  it("그림을 비운 원고는 추가 계산을 기다리지 않고 캐릭터가 준비된 뒤 표시한다", () => {
    const base = supportedSource();
    if (base.scene.model.source !== "bundled") throw new Error("번들 배우가 필요합니다.");
    const empty = fixtureDocument(base.scene.model.id);
    const scene = attachCharacterDrawing(base.scene, { ...empty, surfaceInk: { ...empty.surfaceInk, layers: [] } },
      "character:empty", { originalHair: null, outline: null }, ko => ko);
    const [source] = createStudioShared3dSceneSession([{ elementId: base.elementId, scene }]).characters;
    if (!source) throw new Error("빈 그림을 확정한 배우가 없습니다.");
    expect(source.scene.characterDrawing?.ink).toEqual([]);
    const { onStatus } = renderRuntime(source);
    const commit = latestCommitCallback();
    act(() => { commit(0); commit(1); });
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    expect(runtimeMocks.projectDrawing).not.toHaveBeenCalled();
  });

  it.each(["ready", "unavailable"] as const)("펜선 로딩이 끝날 때까지 같은 작업을 기다리고 결과가 %s일 때만 상태를 확정한다", async status => {
    const source = drawnSource();
    const task = Promise.withResolvers<void>();
    runtimeMocks.projectDrawing.mockReturnValueOnce(task.promise);
    const { onStatus, unmount, vrm } = renderRuntime(source);
    const commit = latestCommitCallback();
    act(() => { commit(0); commit(1); });
    await waitFor(() => expect(runtimeMocks.projectDrawing).toHaveBeenCalledOnce());
    const [owner, drawing, options] = runtimeMocks.projectDrawing.mock.calls[0];
    expect(owner).toBe(vrm);
    expect(drawing).toEqual(source.scene.characterDrawing);
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("loading");
    await act(async () => {
      if (status === "ready") task.resolve();
      else task.reject(new Error("표면 불일치"));
    });
    act(() => commit(2));
    expect(onStatus.mock.calls.map(call => call[1])).not.toContain("ready");
    act(() => commit(3));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe(status);
    expect(runtimeMocks.projectDrawing).toHaveBeenCalledOnce();
    unmount();
    expect(options.signal.aborted).toBe(true);
  });

  it("펜선 대기 중 이동하고 원복해도 외형은 유지하고 현재 배치의 두 프레임만 촬영에 쓴다", async () => {
    const source = drawnSource();
    const stageTransform = { position: [0.1, 0.05, -0.2] as const, rotationY: source.stageTransform.rotationY };
    const moved = { ...source, stageTransform, placementHash: studioShared3dCharacterStageTransformHash(stageTransform) };
    const task = Promise.withResolvers<void>();
    runtimeMocks.projectDrawing.mockReturnValueOnce(task.promise);
    const { show, scene, onStatus } = renderRuntime(source);
    const first = latestCommitCallback();
    act(() => first(0));
    await waitFor(() => expect(runtimeMocks.projectDrawing).toHaveBeenCalledOnce());
    const report = vi.fn();
    show(moved, report);
    expect(report).toHaveBeenLastCalledWith(studioBg3dVrmPlacementKey(moved), "loading");
    expect(scene.position.toArray()).toEqual(stageTransform.position);
    const middle = latestCommitCallback();
    act(() => middle(0));
    show(source);
    expect(scene.position.toArray()).toEqual(source.stageTransform.position);
    await act(async () => { task.resolve(); });
    const back = latestCommitCallback();
    act(() => { first(2); first(3); middle(2); middle(3); back(0); });
    expect(scene.visible).toBe(false);
    expect(onStatus.mock.calls.map(call => call[1])).not.toContain("ready");
    expect(report).toHaveBeenCalledOnce();
    act(() => back(1));
    expect(onStatus).toHaveBeenLastCalledWith(studioBg3dVrmPlacementKey(source), "ready");
    show(moved, report);
    expect(scene.visible).toBe(false);
    act(() => { latestCommitCallback()(0); latestCommitCallback()(1); });
    expect(report).toHaveBeenLastCalledWith(studioBg3dVrmPlacementKey(moved), "ready");
    expect(scene.visible).toBe(true);
    expect(runtimeMocks.prepare).toHaveBeenCalledOnce();
    expect(runtimeMocks.projectDrawing).toHaveBeenCalledOnce();
    expect(runtimeMocks.settleHair).toHaveBeenCalledOnce();
    expect(runtimeMocks.propRigRevisions).toEqual([7]);
    expect(runtimeMocks.wardrobeRigRevisions).toEqual([7]);
  });

  it("같은 원고를 다시 표시할 때 소품과 의상이 새로 준비된 두 프레임만 촬영에 쓴다", async () => {
    let resume!: () => void;
    let blocked = false;
    const wait = new Promise<void>(resolve => { resume = resolve; });
    function Floor() {
      if (blocked) throw wait;
      return null;
    }
    const wrap = (actor: ReactElement) => <Suspense fallback="배경 준비">{actor}<Floor /></Suspense>;
    const actor = renderRuntime(supportedSource(), vi.fn(), { wrap });
    const model = (actor.vrm as { scene: THREE.Group }).scene;
    const first = latestCommitCallback();
    act(() => { first(0); first(1); });
    expect(actor.onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    const lateProp = runtimeMocks.propCallbacks.get("shared-mug");
    const lateTop = runtimeMocks.wardrobeCallbacks.get("top");

    blocked = true;
    actor.rerender(wrap(actor.element));
    expect(actor.getByText("배경 준비")).toBeTruthy();
    await act(async () => { blocked = false; resume(); await wait; });
    expect(runtimeMocks.prepare).toHaveBeenCalledTimes(2);
    expect(model.visible).toBe(false);
    expect(actor.onStatus.mock.calls.at(-1)?.[1]).toBe("loading");
    const current = latestCommitCallback();
    expect(runtimeMocks.propCallbacks.get("shared-mug")).toBeTypeOf("function");
    expect(runtimeMocks.wardrobeCallbacks.get("top")).toBeTypeOf("function");
    act(() => {
      lateProp!("shared-mug", "mug", "unavailable");
      lateTop!("top", "shirt", "unavailable");
      first(2);
      current(3);
    });
    expect(model.visible).toBe(false);
    expect(actor.onStatus.mock.calls.at(-1)?.[1]).toBe("loading");
    act(() => current(4));
    expect(actor.onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    expect(model.visible).toBe(true);
  });

  it("효과 재연결 뒤에도 얼굴형을 적용하고 실제로 닫으면 머리 비율을 복원한다", () => {
    const head = new THREE.Bone();
    const original = head.scale.clone();
    const source = sourceWithAppearance({
      avatarForge: { version: 4, face: { headWidth: 0.94, headHeight: 1.05 } },
    });
    const actor = renderRuntime(source, vi.fn(), { head, strict: true });
    const commit = latestCommitCallback();
    act(() => commit(0));
    act(() => commit(1));
    expect(actor.onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    expect(head.scale.x).toBeCloseTo(0.94, 4);
    expect(head.scale.y).toBeCloseTo(1.05, 4);
    actor.unmount();
    expect(head.scale.equals(original)).toBe(true);
  });

  it("원고에서 지정한 의상 색은 적용하지만 모델에 없는 의상 키는 거부한다", () => {
    const costume = { version: 1, recolor: { "baked-shirt": "#845933" }, hidden: [] };
    const available = renderRuntime(sourceWithAppearance({ costume }));
    const commit = latestCommitCallback();
    act(() => commit(0));
    act(() => commit(1));
    expect(available.onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    available.unmount();
    const missing = renderRuntime(sourceWithAppearance({ costume: { ...costume, hidden: ["jacket"] } }));
    act(() => latestCommitCallback()(2));
    expect(missing.onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
  });

  it("생성 헤어를 올릴 머리 본이 없으면 가짜 준비 완료 신호를 보내지 않는다", () => {
    const { onStatus } = renderRuntime(sourceWithAppearance({
      avatarForge: { version: 4, hair: { style: "bob", shadowColor: "#883322" } },
    }));
    const commit = latestCommitCallback();
    act(() => commit(1));
    act(() => commit(2));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(onStatus.mock.calls.map((call) => call[1])).not.toContain("ready");
  });

  it("처음 준비된 표정이 나중에 사라지면 기존 캡처 상태를 철회한다", () => {
    const { vrm, onStatus } = renderRuntime(sourceWithAppearance({}, { happy: 0.6 }));
    let weight = 0.6;
    Object.assign(vrm, {
      expressionManager: {
        getValue: () => weight,
        getExpression: () => ({ binds: [{}], outputWeight: weight }),
      },
    });
    const commit = latestCommitCallback();
    act(() => commit(0));
    act(() => commit(1));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    weight = 0;
    act(() => commit(2));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
  });

  it("does not mount attachments or a commit gate before proportion preparation succeeds", () => {
    runtimeMocks.prepare.mockReturnValueOnce({
      ok: false,
      code: "proportion-runtime-failed",
      detail: "rebuild failed",
    });

    const { onStatus, vrm } = renderRuntime(supportedSource());

    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(onStatus.mock.calls.filter((call) => call[1] === "ready")).toHaveLength(0);
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
    expect(runtimeMocks.commitCallbacks.filter(Boolean)).toHaveLength(0);
    expect((vrm as { scene: THREE.Group }).scene.visible).toBe(false);
  });

  it("rejects a stale prepared identity before attachments can claim readiness", () => {
    runtimeMocks.prepare.mockImplementationOnce((
      _source: StudioShared3dCharacterSource,
      identityKey: string,
    ) => ({
      ok: true,
      prepared: {
        identityKey: `${identityKey}:stale`,
        preparedIdentityKey: "stale-preparation",
        rigRevision: 7,
        receipt: { ok: true, applyGeneration: 7, modelGeneration: "test-model-generation" },
        wardrobe: { state: {}, fit: null, slotMetrics: wardrobeMetricsBySlot(FALLBACK_WARDROBE_METRICS, FALLBACK_WARDROBE_METRICS) },
        propRigMetrics: DEFAULT_VRM_PROP_RIG_METRICS,
      },
    }));

    const { onStatus } = renderRuntime(supportedSource());

    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
    expect(runtimeMocks.commitCallbacks.filter(Boolean)).toHaveLength(0);
  });

  it("does not restart preparation when an equivalent source object is reconstructed", () => {
    const source = supportedSource();
    const rendered = renderRuntime(source);
    const loadingCalls = rendered.onStatus.mock.calls
      .filter((call) => call[1] === "loading").length;

    rendered.show(supportedSource());

    expect(runtimeMocks.prepare).toHaveBeenCalledTimes(1);
    expect(rendered.onStatus.mock.calls.filter((call) => call[1] === "loading"))
      .toHaveLength(loadingCalls);
  });

  it("keeps the authored costume visible and fails closed when an attachment is unavailable", () => {
    runtimeMocks.propStatus = "unavailable";
    const { onStatus } = renderRuntime(supportedSource());

    act(() => latestCommitCallback()(0));

    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(runtimeMocks.applyCostume).toHaveBeenLastCalledWith(
      expect.any(Array),
      expect.objectContaining({ hidden: [] }),
    );
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
  });

  it("revokes the generation when secondary grip becomes unavailable before post-commit", () => {
    const { onStatus } = renderRuntime(supportedSource());
    const commit = latestCommitCallback();

    act(() => commit(0));
    expect(onStatus.mock.calls.map((call) => call[1])).not.toContain("ready");

    act(() => runtimeMocks.propCallbacks.get("shared-mug")?.("shared-mug", "mug", "unavailable"));
    act(() => commit(1));

    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(onStatus.mock.calls.filter((call) => call[1] === "ready")).toHaveLength(0);
    expect(runtimeMocks.applyCostume).toHaveBeenLastCalledWith(
      expect.any(Array),
      expect.objectContaining({ hidden: [] }),
    );
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
  });

  it("revokes an already-ready generation when an attachment later fails", () => {
    const { onStatus } = renderRuntime(supportedSource());
    const commit = latestCommitCallback();

    act(() => commit(0));
    act(() => commit(1));
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("ready");

    act(() => runtimeMocks.propCallbacks.get("shared-mug")?.("shared-mug", "mug", "unavailable"));
    act(() => commit(2));

    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(runtimeMocks.applyCostume).toHaveBeenLastCalledWith(
      expect.any(Array),
      expect.objectContaining({ hidden: [] }),
    );
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
  });

  it("detects a received attachment that detaches before the later frame", () => {
    const { onStatus } = renderRuntime(supportedSource());
    const commit = latestCommitCallback();

    act(() => commit(0));
    act(() => runtimeMocks.propCallbacks.get("shared-mug")?.("shared-mug", "mug", "detached"));
    act(() => commit(1));

    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(onStatus.mock.calls.filter((call) => call[1] === "ready")).toHaveLength(0);
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
  });

  it("fails closed when a received prop uid is rebound to a different catalog item", () => {
    const { onStatus } = renderRuntime(supportedSource());
    const commit = latestCommitCallback();

    act(() => commit(0));
    act(() => {
      runtimeMocks.propCallbacks.get("shared-mug")?.(
        "shared-mug",
        "smartphone",
        "ready",
      );
      commit(1);
    });

    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(onStatus.mock.calls.filter((call) => call[1] === "ready")).toHaveLength(0);
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
  });

  it("keeps a failed generation quarantined when a late callback reports ready", () => {
    runtimeMocks.propStatus = "unavailable";
    const { onStatus } = renderRuntime(supportedSource());
    const commit = latestCommitCallback();
    const stalePropCallback = runtimeMocks.propCallbacks.get("shared-mug");

    act(() => commit(0));
    const callsAfterFailure = onStatus.mock.calls.length;
    act(() => {
      stalePropCallback?.("shared-mug", "mug", "ready");
      commit(1);
    });

    expect(onStatus).toHaveBeenCalledTimes(callsAfterFailure);
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(runtimeMocks.propCallbacks).toHaveLength(0);
    expect(runtimeMocks.wardrobeCallbacks).toHaveLength(0);
  });

  it("deactivates an old generation callback after placement changes", () => {
    const firstSource = supportedSource(0);
    const nextSource = supportedSource(1);
    const nextVrm = { scene: new THREE.Group(), update: vi.fn() } as never;
    const onStatus = vi.fn();
    const rendered = renderRuntime(firstSource, onStatus);
    const oldCommit = latestCommitCallback();

    rendered.rerender(
      <StudioBg3dSharedVrmAppearanceRuntime
        vrm={nextVrm}
        source={nextSource}
        runtimeOwner={{
          vrm: nextVrm, modelRuntimeKey: nextSource.modelRuntimeKey, modelGeneration: "next-model-generation",
          runtime: {}, disposed: false, prepare: runtimeMocks.prepare, dispose: vi.fn(),
        } as never}
        costumeMeshes={[]}
        onStatus={onStatus}
      />,
    );
    const callsBeforeStaleFrame = onStatus.mock.calls.length;

    act(() => {
      oldCommit(0);
      oldCommit(1);
    });

    expect(onStatus).toHaveBeenCalledTimes(callsBeforeStaleFrame);
  });
});
