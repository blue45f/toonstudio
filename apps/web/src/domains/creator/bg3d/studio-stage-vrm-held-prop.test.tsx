// @vitest-environment jsdom
import { VRMUtils } from "@pixiv/three-vrm";
import { act, cleanup, render } from "@testing-library/react";
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Texture } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { liftStudioImageTo3dGlb } from "../lift3d/studio-lift3d-pipeline";
import { loadBundledCharacter } from "../vrm/studio-vrm-bundled-character.test-fixture";
import { collectStudioVrmCostumeMeshes } from "../vrm/studio-vrm-costume-runtime";
import { createPropInstance, serializeVrmProps } from "../vrm/studio-vrm-props";
import {
  createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument, serializeStudioVrmSceneDocument,
} from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession, type StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { StudioBg3dSharedVrmAppearanceRuntime } from "./StudioBg3dSharedVrmAppearanceRuntime";
import { createStudioBg3dLinkedVrmRuntimeOwner } from "./studio-bg3d-shared-vrm-runtime";
import { readStageArtworkGripGeometry } from "./studio-stage-artwork-grip-geometry";
import * as contacts from "./studio-stage-vrm-artwork-contact";
import { measureStageVrmDetail } from "./studio-stage-vrm-details";
import { createStageVrmHeldProjection, stageVrmHeldPlacementKey, type StageVrmHeldProp } from "./studio-stage-vrm-held-prop";
import { measureVrmPropRigMetrics } from "../vrm/studio-vrm-prop-rig";

// 렌더 루프 시각만 제어한다. 실제 정규화·체형 적용, 손 피부 측정, 커밋 두 프레임은 그대로 실행한다.
const frames = vi.hoisted(() => ({
  invalidate: vi.fn(),
  current: null as null | (() => void),
}));
vi.mock("@react-three/fiber", async () => {
  const { useLayoutEffect } = await import("react");
  return {
    createPortal: () => null,
    getRootState: () => undefined,
    useThree: (select: (state: { invalidate: typeof frames.invalidate }) => unknown) => select({ invalidate: frames.invalidate }),
    useFrame(callback: (state: object, delta: number) => void, priority?: number) {
      useLayoutEffect(() => {
        if (priority !== -1) return;
        const next = () => callback({}, 1 / 60);
        frames.current = next;
        return () => { if (frames.current === next) frames.current = null; };
      }, [callback, priority]);
    },
  };
});

const dispose: Array<() => void> = [];
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const fn of dispose.splice(0).reverse()) fn();
  vi.unstubAllGlobals();
});

const artwork = { propNodeId: "artwork-prop", hash: `sha256:${"b".repeat(64)}`, side: "right" } as const;

function sourceFor(holding = true, withBook = false): StudioShared3dCharacterSource {
  const base = createStudioVrmSceneDocument({ source: "bundled", id: "ts-vrm-hero-v1-academy-female-blazer", name: "하늘" });
  const book = createPropInstance("book", "book-held");
  if (!book?.rig) throw new Error("책의 양손 접점을 만들지 못했어요.");
  book.rig.secondary = { enabled: true, anchorId: "secondary", bone: "rightHand", influence: 0.65 };
  const scene = normalizeStudioVrmSceneDocument({
    ...base, props: withBook ? serializeVrmProps([book]) : base.props,
    pose: { ...base.pose, fingerOverrides: { rightIndexProximal: [0.04, -0.01, 0.07], leftThumbDistal: [0, 0, 0.12] } },
  });
  const [source] = createStudioShared3dSceneSession([{
    elementId: "actor", scene, heldArtwork: holding ? artwork : null,
    stageTransform: { position: [0.8, 0.1, -1.1], rotationY: 0.53 },
  }]).characters;
  if (!source || source.heldArtwork?.propNodeId !== (holding ? artwork.propNodeId : undefined)) {
    throw new Error("원화 소품과 배우를 연결하지 못했어요.");
  }
  return source;
}

function artworkMesh() {
  const width = 64, height = 112;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 6; y < 106; y++) for (let x = 5; x < 59; x++) {
    pixels.set([219, 137, 78, 255], (y * width + x) * 4);
  }
  const result = liftStudioImageTo3dGlb({ width, height, pixels }, {
    subject: "prop", maskMode: "alpha", keepLargestPart: false, resolution: 112,
    targetHeight: 0.14, depthScale: 0.09, frontRatio: 0.5,
  }, { name: "작가의 소품" });
  if (!result.ok) throw new Error(result.detail);
  const { positions, normals, uvs, indices } = result.value.buffers;
  const data = new BufferGeometry();
  data.setAttribute("position", new BufferAttribute(positions, 3));
  data.setAttribute("normal", new BufferAttribute(normals, 3));
  data.setAttribute("uv", new BufferAttribute(uvs, 2));
  data.setIndex(new BufferAttribute(indices, 1));
  const texture = new Texture(), material = new MeshBasicMaterial({ map: texture });
  const mesh = new Mesh(data, material);
  const root = new Group();
  root.scale.setScalar(2 / 0.14);
  root.add(mesh);
  root.updateMatrixWorld(true);
  const geometry = readStageArtworkGripGeometry(mesh);
  if (!geometry) throw new Error("실제 GLB 정점에서 손 접점을 찾지 못했어요.");
  dispose.push(() => { data.dispose(); material.dispose(); texture.dispose(); });
  const prop = { ...artwork, mesh, geometry, worldScale: 1, isCurrent: vi.fn(() => true) };
  return { prop, mesh, root, texture };
}

async function prepareActor() {
  const source = sourceFor();
  const vrm = await loadBundledCharacter("toonstudio-hero-v1/academy-female-blazer.vrm");
  dispose.push(() => VRMUtils.deepDispose(vrm.scene));
  const stage = new Group();
  stage.add(vrm.scene);
  const created = createStudioBg3dLinkedVrmRuntimeOwner(vrm, source.modelRuntimeKey);
  if (!created.ok) throw new Error(created.detail);
  const owner = created.owner;
  dispose.push(() => { owner.dispose(); });
  const costume = collectStudioVrmCostumeMeshes(vrm);
  const onStatus = vi.fn();
  const view = (actor: StudioShared3dCharacterSource, heldProp?: StageVrmHeldProp, capturing = false) =>
    <StudioBg3dSharedVrmAppearanceRuntime source={actor} vrm={vrm} runtimeOwner={owner}
      costumeMeshes={costume} heldProp={heldProp} capturing={capturing} onStatus={onStatus} />;
  return { source, vrm, stage, view, onStatus };
}

function commit() {
  const frame = frames.current;
  if (!frame) throw new Error("배우의 준비 상태를 확인할 커밋 프레임이 없어요.");
  act(frame);
  return frame;
}

describe("장면의 원화 소품을 연결 배우 손에 표시", () => {
  it("두 번째 커밋부터 보이고 원본과 재질을 공유하며 다시 그리거나 촬영해도 자세를 재계산하지 않는다", async () => {
    const { source, vrm, stage, view, onStatus } = await prepareActor();
    const { prop, mesh, root, texture } = artworkMesh();
    const original = serializeStudioVrmSceneDocument(source.scene);
    const disposal = [vi.spyOn(mesh.geometry, "dispose"), vi.spyOn(mesh.material, "dispose"), vi.spyOn(texture, "dispose")];
    const fit = vi.spyOn(contacts, "fitStageVrmArtworkContact");
    const mounted = render(view(source, prop));
    const first = vrm.humanoid.getNormalizedBoneNode("rightIndexProximal");
    const other = vrm.humanoid.getNormalizedBoneNode("leftThumbDistal");
    if (!first || !other) throw new Error("양손의 정규화 관절이 필요해요.");
    const saved = first.quaternion.clone(), untouched = other.quaternion.clone();
    expect(vrm.scene.visible).toBe(false);
    commit();
    const shown = stage.children.find(item => item instanceof Mesh);
    if (!(shown instanceof Mesh)) throw new Error(`원화 소품 준비 실패 ${JSON.stringify(onStatus.mock.calls)}`);
    expect(shown.visible).toBe(false);
    expect(onStatus).toHaveBeenLastCalledWith(stageVrmHeldPlacementKey(source, prop), "loading");
    const receipt = fit.mock.results[0];
    if (receipt?.type !== "return" || !receipt.value) throw new Error("손 접촉 실패");
    const contact = receipt.value;
    const verify = vi.spyOn(contact, "verify");
    commit();
    expect(vrm.scene.visible && shown.visible).toBe(true);
    expect(onStatus).toHaveBeenLastCalledWith(stageVrmHeldPlacementKey(source, prop), "ready");
    expect(shown.matrixWorld.elements).toEqual(contact.matrix.clone().multiply(mesh.matrix).elements);
    expect(shown.geometry).toBe(mesh.geometry);
    expect(shown.material).toBe(mesh.material);
    expect(mesh.parent).toBe(root);
    expect(first.quaternion.equals(saved)).toBe(false);
    expect(other.quaternion.equals(untouched)).toBe(true);
    const framed = new Set<Mesh>();
    const detail = () => measureStageVrmDetail(vrm.scene, "rightHand", () => {}, item => {
      framed.add(item);
      return true;
    }, artwork);
    expect(detail()).toBeNull();
    expect(framed.has(shown)).toBe(true);
    expect(framed.has(mesh)).toBe(false);
    const refreshed = { ...prop, isCurrent: vi.fn(() => true) };
    mounted.rerender(view(source, refreshed));
    commit();
    commit();
    prop.isCurrent.mockReturnValue(false);
    expect(detail()).toBeNull();
    refreshed.isCurrent.mockReturnValue(false);
    expect(detail()).toBe("unavailable");
    refreshed.isCurrent.mockReturnValue(true);
    prop.isCurrent.mockReturnValue(true);
    mesh.position.x += 0.1;
    expect(detail()).toBe("unavailable");
    mesh.position.x -= 0.1;
    expect(verify).toHaveBeenCalledTimes(1);
    mounted.rerender(view(source, prop, true));
    const previous = commit();
    commit();
    expect(verify).toHaveBeenCalledTimes(2);
    expect(fit).toHaveBeenCalledTimes(1);
    mounted.rerender(view(sourceFor(false)));
    act(previous);
    expect(shown.parent).toBeNull();
    expect(stage.children).toEqual([vrm.scene]);
    commit();
    commit();
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("ready");
    expect(detail()).toBe("loading");
    expect(vrm.humanoid.getNormalizedBoneNode("rightIndexProximal")?.quaternion.equals(saved)).toBe(true);
    expect(serializeStudioVrmSceneDocument(source.scene)).toBe(original);
    expect(mesh.parent).toBe(root);
    expect(mesh.visible).toBe(true);
    for (const release of disposal) expect(release).not.toHaveBeenCalled();
  });

  it("확인된 소품이 늦게 준비되면 새로 확인하고 권한이 사라지면 뒤늦은 커밋도 배우와 소품을 노출하지 않는다", async () => {
    const { source, vrm, stage, view, onStatus } = await prepareActor();
    const { prop } = artworkMesh();
    const mounted = render(view(source));
    const late = commit();
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    // 실제 배우 컴포넌트도 실패한 표시 세대의 키가 바뀌면 외형을 새로 준비한다.
    mounted.unmount();
    render(view(source, prop));
    commit();
    act(late);
    expect(vrm.scene.visible).toBe(false);
    commit();
    expect(vrm.scene.visible).toBe(true);
    prop.isCurrent.mockReturnValue(false);
    const previous = commit();
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
    expect(vrm.scene.visible).toBe(false);
    expect(stage.children).toEqual([vrm.scene]);
    prop.isCurrent.mockReturnValue(true);
    act(previous);
    expect(onStatus.mock.calls.at(-1)?.[1]).toBe("unavailable");
  });

  it("다른 원화·다른 손과 책을 받치는 보조 손을 거절하고 원본 텍스처가 해제되면 표시를 중단한다", async () => {
    const { vrm, source, stage } = await prepareActor();
    const { prop, texture } = artworkMesh();
    const metrics = measureVrmPropRigMetrics(vrm);
    const projection = createStageVrmHeldProjection(frames.invalidate);
    const check = (actor: StudioShared3dCharacterSource, item: StageVrmHeldProp, ready = false) =>
      projection.check(vrm, actor, { heldProp: item, metrics, renderer: null }, ready);
    expect(check(source, { ...prop, propNodeId: "other-artwork" })).toBe(false);
    expect(check(source, { ...prop, hash: "sha256:" + "a".repeat(64) })).toBe(false);
    expect(check(source, { ...prop, side: "left" })).toBe(false);
    const busy = sourceFor(true, true);
    expect(busy.compatibility.appearanceProjection.handProps).toMatchObject({
      status: "supported", props: [{ bone: "leftHand", secondaryHand: { bone: "rightHand" } }],
    });
    expect(check(busy, prop)).toBe(false);
    expect(stage.children).toEqual([vrm.scene]);
    expect(check(source, prop)).toBe(true);
    projection.show();
    const view = stage.children.find(child => child instanceof Mesh);
    expect(view?.visible).toBe(true);
    texture.dispose();
    expect(view?.visible).toBe(false);
    projection.show();
    expect(view?.visible).toBe(false);
    expect(check(source, prop, true)).toBe(false);
    projection.release();
    expect(stage.children).toEqual([vrm.scene]);
  });
});
