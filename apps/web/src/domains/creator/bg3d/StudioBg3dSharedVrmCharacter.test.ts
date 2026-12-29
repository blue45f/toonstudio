import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStudioShared3dSceneSession,
} from "../workspace/shared-3d-scene-bridge";
import {
  DEFAULT_VRM_PROP_RIG_METRICS,
  type VrmPropMetricBone,
  type VrmPropRigMetrics,
} from "../vrm/studio-vrm-prop-rig";
import { createPropInstance, serializeVrmProps } from "../vrm/studio-vrm-props";
import { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { resolveStudioBg3dSharedCharacterGrounding } from "./studio-bg3d-shared-character-grounding";

const loadStudioVrmAsset = vi.fn();
const getStoredVrmModelByHash = vi.fn();
const selectableSampleVrmUrl = vi.fn();
const applyPoseToVrm = vi.fn(() => true);
const applyFingerRotations = vi.fn();
const applyBodyScale = vi.fn();
const applyExpressionWeightsToVrm = vi.fn(() => true);
const applyVrmCustomColors = vi.fn();
const applyVrmMaterialFx = vi.fn();

vi.mock("../vrm/studio-vrm-asset-runtime", () => ({
  STUDIO_VRM_BASE_ROTATION_Y_KEY: "studioVrmBaseRotationY",
  disposeStudioVrmAsset: vi.fn(),
  loadStudioVrmAsset,
}));
// Stubbed because the real entry statically pulls Three's whole WebGPU build; what matters here
// is that the WebGPU path reaches for the node material and the WebGL path never does.
const MToonNodeMaterial = class {};
vi.mock("./studio-bg3d-three-webgpu-entry", () => ({ MToonNodeMaterial }));
vi.mock("../vrm/vrm-library", () => ({
  getStoredVrmModelByHash,
  selectableSampleVrmUrl,
}));
vi.mock("../vrm/studio-vrm-poser-utils", () => ({
  applyBodyScale,
  applyExpressionWeightsToVrm,
  applyFingerRotations,
  applyPoseToVrm,
  applyVrmCustomColors,
  applyVrmMaterialFx,
}));

const {
  applyStudioBg3dLinkedCharacterState,
  loadStudioBg3dLinkedVrm,
} = await import("./studio-bg3d-shared-vrm-runtime");
const { studioBg3dVrmAssemblyKey, studioBg3dVrmPlacementKey } = await import("./studio-bg3d-vrm-placement");
const {
  measureStudioBg3dSharedCharacterGroundAnchors,
  measureStudioBg3dSharedCharacterGroundContact,
  raycastStudioBg3dSharedCharacterGroundSurface,
  resolveCurrentAppearanceGrounding,
  selectStudioBg3dSharedCharacterSupportPoint,
} = await import("./studio-bg3d-vrm-ground-contact");

function happyExpression(weight: number) {
  return {
    getExpression: (name: string) => name === "happy" ? { outputWeight: weight, binds: [{}] } : null,
    getValue: (name: string) => name === "happy" ? weight : null,
  };
}

function groundPlane(
  entityId: string,
  y: number,
  material: THREE.Material | THREE.Material[],
  materialIndex = 0,
): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(2, 2);
  if (Array.isArray(material)) {
    geometry.clearGroups();
    geometry.addGroup(0, geometry.index?.count ?? 0, materialIndex);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = entityId;
  mesh.position.y = y;
  mesh.rotation.x = -Math.PI / 2;
  mesh.userData.studioBg3dEntityId = entityId;
  return mesh;
}

function completeRightHandMetrics(): VrmPropRigMetrics {
  const boneWorldPositions: Partial<Record<VrmPropMetricBone, readonly [number, number, number]>> = {
    rightLowerArm: [-0.2, 1.1, 0],
    rightHand: [0, 1.1, 0],
  };
  const fingers = ["Index", "Middle", "Ring", "Little"] as const;
  for (const [fingerIndex, finger] of fingers.entries()) {
    const y = 1.08 - fingerIndex * 0.012;
    boneWorldPositions[`right${finger}Proximal`] = [0.015, y, 0];
    boneWorldPositions[`right${finger}Intermediate`] = [0.045, y, 0];
    boneWorldPositions[`right${finger}Distal`] = [0.07, y, 0];
  }
  boneWorldPositions.rightThumbMetacarpal = [0.005, 1.075, 0.005];
  boneWorldPositions.rightThumbProximal = [0.03, 1.055, 0.01];
  boneWorldPositions.rightThumbDistal = [0.055, 1.04, 0.012];
  return {
    ...DEFAULT_VRM_PROP_RIG_METRICS,
    handSockets: {
      ...DEFAULT_VRM_PROP_RIG_METRICS.handSockets,
      rightHand: {
        ...DEFAULT_VRM_PROP_RIG_METRICS.handSockets.rightHand,
        source: "measured",
      },
    },
    boneWorldPositions,
    missingBones: [],
  };
}

function createShoeGroundingVrm({
  leftFootY,
  rightFootY,
}: {
  leftFootY: number;
  rightFootY: number;
}) {
  const root = new THREE.Group();
  const leftFoot = new THREE.Bone();
  const rightFoot = new THREE.Bone();
  leftFoot.name = "leftFoot";
  rightFoot.name = "rightFoot";
  leftFoot.position.set(-0.4, leftFootY, 0.1);
  rightFoot.position.set(0.45, rightFootY, -0.1);
  root.add(leftFoot, rightFoot);

  const addSole = (
    foot: THREE.Bone,
    side: "left" | "right",
    position: readonly [number, number, number],
  ) => {
    const group = new THREE.Group();
    group.name = `wardrobe:shoes:heels:${side}Foot`;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.1, 0.4),
      new THREE.MeshBasicMaterial(),
    );
    mesh.position.set(...position);
    group.add(mesh);
    foot.add(group);
  };
  addSole(leftFoot, "left", [0.05, -0.2, 0.15]);
  addSole(rightFoot, "right", [-0.03, -0.25, -0.12]);

  // Boot shafts use lower-leg roots. Even a pathological shaft bound must never become a sole.
  const leftShaft = new THREE.Group();
  leftShaft.name = "wardrobe:shoes:heels:leftLowerLeg";
  const shaftMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 4, 0.4),
    new THREE.MeshBasicMaterial(),
  );
  shaftMesh.position.y = -4;
  leftShaft.add(shaftMesh);
  root.add(leftShaft);

  return {
    scene: root,
    leftFoot,
    rightFoot,
    humanoid: {
      getRawBoneNode: (name: string) => {
        if (name === "leftFoot") return leftFoot;
        if (name === "rightFoot") return rightFoot;
        return null;
      },
    },
  };
}

function createSkinnedShoes() {
  const rig = createShoeGroundingVrm({ leftFootY: 0.35, rightFootY: 0.4 });
  const toes = new THREE.Bone();
  const other = new THREE.Bone();
  rig.leftFoot.add(toes);
  rig.scene.add(other);
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  const triangle = (x: number, y: number, bones: number[], blend: number[], slot: number) => {
    const first = positions.length / 3;
    positions.push(x, y, 0.1, x + 0.05, y + 0.01, 0.1, x, y + 0.01, 0.2);
    for (let i = 0; i < 3; i++) {
      joints.push(...bones);
      weights.push(...blend);
    }
    geometry.addGroup(indices.length, 6, slot);
    indices.push(first, first + 1, first + 2, first + 2, first + 1, first);
  };
  // 수치상 가장 큰 단일 가중치가 다른 본이어도 같은 발과 발끝의 합으로 판단한다.
  triangle(-0.4, 0.02, [0, 1, 3, 0], [0.3, 0.3, 0.4, 0], 0);
  triangle(0.4, -0.0025, [2, 0, 0, 0], [1, 0, 0, 0], 0);
  triangle(0, -0.3, [2, 3, 0, 0], [0.03, 0.97, 0, 0], 0);
  triangle(0, -0.4, [2, 0, 0, 0], [1, 0, 0, 0], 1);
  triangle(0, -0.5, [2, 0, 0, 0], [1, 0, 0, 0], 2);
  triangle(0, -0.6, [2, 0, 0, 0], [1, 0, 0, 0], 0);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.setDrawRange(0, indices.length - 6);
  const mesh = new THREE.SkinnedMesh(geometry, [
    new THREE.MeshBasicMaterial(),
    new THREE.MeshBasicMaterial({ visible: false }),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }),
  ]);
  const parent = new THREE.Group().add(mesh);
  rig.scene.add(parent);
  rig.scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([rig.leftFoot, toes, rig.rightFoot, other]));
  return {
    ...rig, parent, mesh, toes,
    humanoid: { getRawBoneNode: (name: string) => name === "leftToes" ? toes : rig.humanoid.getRawBoneNode(name) },
  };
}

function placedActor(x: number, rotationY = 0, scene = createStudioVrmSceneDocument()) {
  const [actor] = createStudioShared3dSceneSession([{
    elementId: "actor", scene, stageTransform: { position: [x, 0, 0], rotationY },
  }]).characters;
  if (!actor) throw new Error("배치할 배우가 필요합니다.");
  return actor;
}

describe("Studio BG3D linked VRM runtime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectableSampleVrmUrl.mockReturnValue("/vrm/sample.vrm");
  });

  it("resolves a rights-admitted bundled model through the shared VRM runtime", async () => {
    const vrm = { scene: new THREE.Group() };
    loadStudioVrmAsset.mockResolvedValue(vrm);

    await expect(loadStudioBg3dLinkedVrm(createStudioVrmSceneDocument())).resolves.toBe(vrm);
    expect(selectableSampleVrmUrl).toHaveBeenCalledWith("sample-vrm");
    // No MToon class is injected on the WebGL path, so nothing here reaches the WebGPU entry.
    expect(loadStudioVrmAsset).toHaveBeenCalledWith("/vrm/sample.vrm", {
      mtoonMaterialType: undefined,
    });
    expect(getStoredVrmModelByHash).not.toHaveBeenCalled();
  });

  it("loads the MToon node material only when a WebGPU renderer will draw the character", async () => {
    // MToon compiles to one backend or the other, so the wrong build leaves the character out of
    // an otherwise healthy frame without raising anything. The wiring is the whole guarantee.
    const vrm = { scene: new THREE.Group() };
    loadStudioVrmAsset.mockResolvedValue(vrm);

    await expect(
      loadStudioBg3dLinkedVrm(createStudioVrmSceneDocument(), { materialVariant: "webgpu-node" }),
    ).resolves.toBe(vrm);
    expect(loadStudioVrmAsset).toHaveBeenCalledWith("/vrm/sample.vrm", {
      mtoonMaterialType: MToonNodeMaterial,
    });
  });

  it("resolves an uploaded character by content hash and revokes its temporary URL", async () => {
    const hash = `sha256:${"b".repeat(64)}`;
    const scene = createStudioVrmSceneDocument({
      source: "attachment",
      hash,
      byteSize: 4,
      mime: "model/vrm",
      name: "업로드 캐릭터",
    });
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "model/vrm" });
    const vrm = { scene: new THREE.Group() };
    getStoredVrmModelByHash.mockResolvedValue({ blob });
    loadStudioVrmAsset.mockResolvedValue(vrm);
    const revoke = vi.spyOn(URL, "revokeObjectURL");

    await expect(loadStudioBg3dLinkedVrm(scene)).resolves.toBe(vrm);
    expect(getStoredVrmModelByHash).toHaveBeenCalledWith(hash);
    const runtimeUrl = loadStudioVrmAsset.mock.calls[0]?.[0] as string;
    expect(runtimeUrl).toMatch(/^blob:/u);
    expect(revoke).toHaveBeenCalledWith(runtimeUrl);
    revoke.mockRestore();
  });

  it("applies the canonical subset while internal meshes stay pass-through for the root proxy", () => {
    const scene = normalizeStudioVrmSceneDocument({
      ...createStudioVrmSceneDocument(),
      pose: {
        ...createStudioVrmSceneDocument().pose,
        bodyRotationY: 0.4,
        yOffset: 0.2,
      },
      expressions: { happy: 0.8 },
      appearance: {
        ...createStudioVrmSceneDocument().appearance,
        customColors: { hair: "#112233" },
      },
    });
    const source = createStudioShared3dSceneSession([
      { elementId: "character-a", scene },
    ]).characters[0]!;
    const root = new THREE.Group();
    root.userData.studioVrmBaseRotationY = 0.1;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    root.add(mesh);
    const vrm = {
      scene: root,
      expressionManager: happyExpression(0.8),
      update: vi.fn(),
    } as never;

    expect(applyStudioBg3dLinkedCharacterState(vrm, source)).toBe(true);
    expect(applyPoseToVrm).toHaveBeenCalledWith(
      vrm,
      scene.pose.bones,
      0.2,
      scene.pose.translations,
    );
    expect(applyFingerRotations).toHaveBeenCalledWith(vrm, scene.pose.fingerOverrides);
    expect(applyExpressionWeightsToVrm).toHaveBeenCalledWith(vrm, { happy: 0.8 });
    expect(applyVrmCustomColors).toHaveBeenCalledWith(vrm, { hair: "#112233" });
    expect(root.rotation.y).toBeCloseTo(0.5, 10);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
    const intersects: THREE.Intersection[] = [];
    mesh.raycast(new THREE.Raycaster(), intersects);
    expect(intersects).toHaveLength(0);
    expect(mesh.raycast).not.toBe(THREE.Mesh.prototype.raycast);
  });

  it("같은 원고를 평행 이동할 때만 외형을 재사용하고 새 위치의 발밑을 다시 찾는다", () => {
    const base = placedActor(0), moved = placedActor(0.1);
    expect(studioBg3dVrmAssemblyKey(moved)).toBe(studioBg3dVrmAssemblyKey(base));
    expect(studioBg3dVrmPlacementKey(moved)).not.toBe(studioBg3dVrmPlacementKey(base));
    expect(studioBg3dVrmAssemblyKey(placedActor(0, 0.25))).not.toBe(studioBg3dVrmAssemblyKey(base));
    const smile = placedActor(0, 0, { ...base.scene, expressions: { happy: 0.8 } });
    expect(studioBg3dVrmAssemblyKey(smile)).not.toBe(studioBg3dVrmAssemblyKey(base));

    const vrm = createSkinnedShoes(), background = new THREE.Scene();
    for (const actor of [base, moved, base]) {
      vrm.scene.position.set(...actor.stageTransform.position);
      vrm.scene.updateMatrixWorld(true);
      const feet = measureStudioBg3dSharedCharacterGroundContact(vrm, false);
      const result = resolveCurrentAppearanceGrounding(feet, actor, background);
      if (!result.ok) throw new Error("발의 접지점을 확인하지 못했습니다.");
      expect(result.receipt.identity.placementHash).toBe(actor.placementHash);
      expect(result.receipt.surface.point[0]).toBeCloseTo(0.4 + actor.stageTransform.position[0], 6);
    }
  });

  it("양손으로 든 책은 이전 보조 손의 월드 좌표를 재사용하지 않는다", () => {
    const book = createPropInstance("book", "shared-book");
    if (!book?.rig) throw new Error("양손으로 들 수 있는 책이 필요합니다.");
    book.rig = { ...book.rig, secondary: { enabled: true, anchorId: "secondary", bone: "rightHand", influence: 0.65 } };
    const scene = normalizeStudioVrmSceneDocument({ ...createStudioVrmSceneDocument(), props: serializeVrmProps([book]) });
    const actor = placedActor(0, 0, scene);
    expect(actor.compatibility.appearanceProjection.handProps).toMatchObject({
      status: "supported", props: [{ secondaryHand: { influence: 0.65 } }],
    });
    expect(studioBg3dVrmAssemblyKey(placedActor(0.1, 0, scene))).not.toBe(studioBg3dVrmAssemblyKey(actor));
  });

  it("applies Stage placement last while retaining source pose, expression and model state", () => {
    const scene = normalizeStudioVrmSceneDocument({
      ...createStudioVrmSceneDocument(),
      pose: {
        ...createStudioVrmSceneDocument().pose,
        bodyRotationY: 0.25,
        yOffset: 0.1,
        translations: {
          ...createStudioVrmSceneDocument().pose.translations,
          root: [1, 0, -2],
        },
        bones: { head: { rotation: [0.1, 0.2, 0.3] } },
      },
      expressions: { happy: 0.7 },
    });
    const source = createStudioShared3dSceneSession([{
      elementId: "character-a",
      scene,
      stageId: "stage-a",
      stageTransform: { position: [-4, 1.25, 3], rotationY: -0.75 },
    }]).characters[0]!;
    const root = new THREE.Group();
    root.userData.studioVrmBaseRotationY = 0.1;
    const vrm = { scene: root, expressionManager: happyExpression(0.7), update: vi.fn() } as never;

    expect(applyStudioBg3dLinkedCharacterState(vrm, source)).toBe(true);
    expect(applyPoseToVrm).toHaveBeenLastCalledWith(
      vrm,
      scene.pose.bones,
      1.25,
      {
        ...scene.pose.translations,
        root: [-4, 0, 3],
      },
    );
    expect(applyExpressionWeightsToVrm).toHaveBeenLastCalledWith(vrm, { happy: 0.7 });
    expect(root.rotation.y).toBeCloseTo(-0.65, 10);
    expect(scene.pose.translations.root).toEqual([1, 0, -2]);
    expect(scene.pose.yOffset).toBe(0.1);
    expect(scene.pose.bodyRotationY).toBe(0.25);
  });

  it("기본 모델에는 표정 채널이 없어도 되지만 적용하지 못한 표정은 캡처할 수 없다", () => {
    const makeSource = (weight: number) => {
      const scene = normalizeStudioVrmSceneDocument({
        ...createStudioVrmSceneDocument(), expressions: { happy: weight },
      });
      const [actor] = createStudioShared3dSceneSession([{ elementId: "actor", scene }]).characters;
      if (!actor) throw new Error("표정 테스트용 원고를 만들지 못했어요.");
      return actor;
    };
    type LinkedVrm = Parameters<typeof applyStudioBg3dLinkedCharacterState>[0];
    const vrm: Pick<LinkedVrm, "scene" | "update"> = { scene: new THREE.Group(), update: vi.fn<LinkedVrm["update"]>() };
    const neutral = makeSource(0);
    const smiling = makeSource(0.8);
    applyExpressionWeightsToVrm.mockReturnValueOnce(false);
    expect(applyStudioBg3dLinkedCharacterState(vrm as LinkedVrm, neutral)).toBe(true);
    expect(applyStudioBg3dLinkedCharacterState(vrm as LinkedVrm, smiling)).toBe(false);
    Object.assign(vrm, { expressionManager: happyExpression(0.2) });
    expect(applyStudioBg3dLinkedCharacterState(vrm as LinkedVrm, smiling)).toBe(false);
    Object.assign(vrm, { expressionManager: happyExpression(0.8) });
    applyExpressionWeightsToVrm.mockReturnValueOnce(false);
    expect(applyStudioBg3dLinkedCharacterState(vrm as LinkedVrm, smiling)).toBe(false);
    expect(applyStudioBg3dLinkedCharacterState(vrm as LinkedVrm, smiling)).toBe(true);
  });

  it("gives a measured automatic grip final authority while preserving the opposite authored hand", () => {
    const base = createStudioVrmSceneDocument();
    const mug = createPropInstance("mug", "shared-auto-grip")!;
    const scene = normalizeStudioVrmSceneDocument({
      ...base,
      pose: {
        ...base.pose,
        fingerOverrides: {
          leftIndexProximal: [0.11, 0.22, 0.33],
          rightIndexProximal: [0, 0, 0],
        },
      },
      props: serializeVrmProps([mug]),
    });
    const source = createStudioShared3dSceneSession([{
      elementId: "character-grip",
      scene,
    }]).characters[0]!;
    const vrm = { scene: new THREE.Group(), update: vi.fn() } as never;

    expect(applyStudioBg3dLinkedCharacterState(vrm, source, {
      propRigMetrics: completeRightHandMetrics(),
    })).toBe(true);
    const appliedFingers = applyFingerRotations.mock.calls.at(-1)?.[1] as Record<
      string,
      readonly [number, number, number]
    >;
    expect(appliedFingers.leftIndexProximal).toEqual([0.11, 0.22, 0.33]);
    expect(appliedFingers.rightIndexProximal).not.toEqual([0, 0, 0]);
    expect(Object.keys(appliedFingers).filter((bone) => bone.startsWith("right"))).toHaveLength(15);
  });

  it("fails closed instead of showing an enabled automatic grip on an incomplete hand rig", () => {
    const base = createStudioVrmSceneDocument();
    const scene = normalizeStudioVrmSceneDocument({
      ...base,
      props: serializeVrmProps([createPropInstance("mug", "missing-grip-rig")!]),
    });
    const source = createStudioShared3dSceneSession([{
      elementId: "character-incomplete-grip",
      scene,
    }]).characters[0]!;
    const vrm = { scene: new THREE.Group(), update: vi.fn() } as never;
    applyFingerRotations.mockClear();

    expect(applyStudioBg3dLinkedCharacterState(vrm, source, {
      propRigMetrics: DEFAULT_VRM_PROP_RIG_METRICS,
    })).toBe(false);
    expect(applyFingerRotations).not.toHaveBeenCalled();
  });
});

describe("Studio BG3D shared character shoe grounding", () => {
  it("보이는 삼각형의 정점만 한 번씩 변형하고 신발보다 낮은 옷자락을 지지점에서 제외한다", () => {
    const vrm = createSkinnedShoes();
    const vertex = vi.spyOn(vrm.mesh, "getVertexPosition");
    const contact = measureStudioBg3dSharedCharacterGroundContact(vrm, false);
    expect(vertex).toHaveBeenCalledTimes(9);
    expect(contact.supportPoint[0]).toBeCloseTo(0.4);
    expect(contact.supportPoint[1]).toBeCloseTo(-0.0025, 6);
    expect(contact.soleClearanceMeters).toBe(0);
    const result = resolveStudioBg3dSharedCharacterGrounding({
      identity: { elementId: "actor", modelRuntimeKey: "sample", placementHash: `sha256:${"a".repeat(64)}` },
      placementY: 0,
      anchors: contact.anchors,
      surfaceHit: { source: "stage-plane", point: [0.4, 0, 0.1], normal: [0, 1, 0] },
      options: { soleClearanceMeters: contact.soleClearanceMeters },
    });
    expect(result).toMatchObject({ ok: true, receipt: { diagnosis: "grounded", correctionY: 0 } });
  });

  it("발끝과 발목을 움직인 뒤 높이·배율을 반영하고 점프와 사용자의 배치값을 바꾸지 않는다", () => {
    const vrm = createSkinnedShoes();
    vrm.rightFoot.position.y += 0.2;
    vrm.toes.position.y -= 0.03;
    vrm.scene.scale.setScalar(1.5);
    vrm.scene.position.set(1, 0.3, 2);
    const { anchors, supportPoint } = measureStudioBg3dSharedCharacterGroundContact(vrm, false);
    expect(supportPoint[0]).toBeCloseTo(1 - 0.4 * 1.5, 6);
    expect(supportPoint[1]).toBeCloseTo(0.3 + (0.02 - 0.03 * 0.3) * 1.5, 6);
    expect(supportPoint[2]).toBeCloseTo(2 + 0.1 * 1.5, 6);
    expect(anchors.find(anchor => anchor.kind === "right-foot")?.point[1]).toBeCloseTo(0.3 + (0.2 - 0.0025) * 1.5, 6);
    expect(vrm.scene.position.toArray()).toEqual([1, 0.3, 2]);
    expect(vrm.rightFoot.position.y).toBeCloseTo(0.6);
  });

  it("표시된 덧신을 원본보다 우선하고 숨긴 덧신에서는 원본 밑창으로 돌아간다", () => {
    const vrm = createSkinnedShoes();
    const projected = measureStudioBg3dSharedCharacterGroundContact(vrm, true);
    expect(projected.supportPoint[1]).toBeCloseTo(0.1, 6);
    expect(projected.soleClearanceMeters).toBe(0.006);
    const shoe = vrm.scene.getObjectByName("wardrobe:shoes:heels:rightFoot");
    if (!shoe) throw new Error("오른발 덧신이 없습니다.");
    shoe.visible = false;
    expect(measureStudioBg3dSharedCharacterGroundContact(vrm, true).supportPoint[1]).toBeCloseTo(-0.0025, 6);
  });

  it("숨긴 상위 그룹이나 손상된 스킨에서는 기존 관절 추정치로 돌아간다", () => {
    const vrm = createSkinnedShoes();
    vrm.parent.visible = false;
    const fallback = measureStudioBg3dSharedCharacterGroundContact(vrm, false);
    expect(fallback.soleClearanceMeters).toBe(0.006);
    expect(fallback.supportPoint[1]).toBeGreaterThan(0.3);
    vrm.parent.visible = true;
    const joints = vrm.mesh.geometry.getAttribute("skinIndex");
    for (let i = 0; i < joints.count; i++) joints.setX(i, 99);
    expect(measureStudioBg3dSharedCharacterGroundContact(vrm, false)).toEqual(fallback);
    vrm.mesh.geometry.deleteAttribute("skinWeight");
    expect(measureStudioBg3dSharedCharacterGroundContact(vrm, false)).toEqual(fallback);
  });

  it("keeps each projected shoe sole's Y and XZ bound to its own foot", () => {
    const vrm = createShoeGroundingVrm({ leftFootY: 0.5, rightFootY: 0.9 });
    const anchors = measureStudioBg3dSharedCharacterGroundAnchors(vrm, true);
    const left = anchors.find(({ kind }) => kind === "left-foot");
    const right = anchors.find(({ kind }) => kind === "right-foot");

    expect(left?.point[0]).toBeCloseTo(-0.35, 7);
    expect(left?.point[1]).toBeCloseTo(0.25, 7);
    expect(left?.point[2]).toBeCloseTo(0.25, 7);
    expect(right?.point[0]).toBeCloseTo(0.42, 7);
    expect(right?.point[1]).toBeCloseTo(0.6, 7);
    expect(right?.point[2]).toBeCloseTo(-0.22, 7);
  });

  it("selects the actually lower shoe instead of manufacturing a left-foot tie", () => {
    const vrm = createShoeGroundingVrm({ leftFootY: 0.8, rightFootY: 0.35 });
    const anchors = measureStudioBg3dSharedCharacterGroundAnchors(vrm, true);
    const right = anchors.find(({ kind }) => kind === "right-foot");

    expect(right).toBeDefined();
    expect(selectStudioBg3dSharedCharacterSupportPoint(anchors)).toEqual(right?.point);
  });
});

describe("Studio BG3D shared character surface raycast", () => {
  it("skips a hidden single material and selects the next visible surface", () => {
    const scene = new THREE.Scene();
    scene.add(
      groundPlane("hidden-top", 0.1, new THREE.MeshBasicMaterial({ visible: false })),
      groundPlane("visible-floor", -0.05, new THREE.MeshBasicMaterial()),
    );

    expect(
      raycastStudioBg3dSharedCharacterGroundSurface(scene, [0, 0, 0]),
    ).toMatchObject({
      source: "background-surface",
      targetEntityId: "visible-floor",
      point: [0, -0.05, 0],
    });
  });

  it("skips a fully transparent single material and selects the next visible surface", () => {
    const scene = new THREE.Scene();
    scene.add(
      groundPlane(
        "transparent-top",
        0.1,
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }),
      ),
      groundPlane("visible-floor", -0.08, new THREE.MeshBasicMaterial()),
    );

    expect(
      raycastStudioBg3dSharedCharacterGroundSurface(scene, [0, 0, 0]),
    ).toMatchObject({
      source: "background-surface",
      targetEntityId: "visible-floor",
      point: [0, -0.08, 0],
    });
  });

  it("uses face.materialIndex for material arrays before accepting a hit", () => {
    const scene = new THREE.Scene();
    scene.add(
      groundPlane(
        "hidden-array-slot",
        0.1,
        [
          new THREE.MeshBasicMaterial(),
          new THREE.MeshBasicMaterial({ visible: false }),
        ],
        1,
      ),
      groundPlane("visible-floor", -0.1, new THREE.MeshBasicMaterial()),
    );

    expect(
      raycastStudioBg3dSharedCharacterGroundSurface(scene, [0, 0, 0]),
    ).toMatchObject({
      source: "background-surface",
      targetEntityId: "visible-floor",
      point: [0, -0.1, 0],
    });
  });

  it("accepts the visible indexed slot even when another array material is hidden", () => {
    const scene = new THREE.Scene();
    scene.add(
      groundPlane(
        "visible-array-slot",
        0.1,
        [
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }),
          new THREE.MeshBasicMaterial(),
        ],
        1,
      ),
      groundPlane("lower-floor", -0.1, new THREE.MeshBasicMaterial()),
    );

    expect(
      raycastStudioBg3dSharedCharacterGroundSurface(scene, [0, 0, 0]),
    ).toMatchObject({
      source: "background-surface",
      targetEntityId: "visible-array-slot",
      point: [0, 0.1, 0],
    });
  });

  it("continues to reject a surface hidden by an ancestor", () => {
    const scene = new THREE.Scene();
    const hiddenLayer = new THREE.Group();
    hiddenLayer.visible = false;
    hiddenLayer.add(groundPlane("hidden-by-parent", 0.1, new THREE.MeshBasicMaterial()));
    scene.add(
      hiddenLayer,
      groundPlane("visible-floor", -0.06, new THREE.MeshBasicMaterial()),
    );

    expect(
      raycastStudioBg3dSharedCharacterGroundSurface(scene, [0, 0, 0]),
    ).toMatchObject({
      source: "background-surface",
      targetEntityId: "visible-floor",
    });
  });

  it("never lets renderer-only contact overlays become a grounding surface", () => {
    const scene = new THREE.Scene();
    const overlay = groundPlane("contact-overlay", 0.1, new THREE.MeshBasicMaterial());
    overlay.userData.studioBg3dRendererOverlay = true;
    scene.add(
      overlay,
      groundPlane("authored-floor", -0.04, new THREE.MeshBasicMaterial()),
    );

    expect(
      raycastStudioBg3dSharedCharacterGroundSurface(scene, [0, 0, 0]),
    ).toMatchObject({
      source: "background-surface",
      targetEntityId: "authored-floor",
      point: [0, -0.04, 0],
    });
  });

  it("preserves instanced surface identity resolution", () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.PlaneGeometry(2, 2);
    geometry.rotateX(-Math.PI / 2);
    const surface = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshBasicMaterial(),
      1,
    );
    surface.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0.1, 0));
    surface.userData.studioBg3dResolveInstanceId = (instanceId: number) =>
      `instance-${instanceId}`;
    scene.add(surface);

    const hit = raycastStudioBg3dSharedCharacterGroundSurface(scene, [0, 0, 0]);
    expect(hit).toMatchObject({
      source: "background-surface",
      targetEntityId: "instance-0",
    });
    expect(hit.point[1]).toBeCloseTo(0.1, 7);
  });

  it("threads renderer to loadStudioBg3dLinkedVrm and applyStudioBg3dLinkedCharacterState for texture anisotropy", async () => {
    const renderer = {
      capabilities: { getMaxAnisotropy: () => 8 },
    } as unknown as THREE.WebGLRenderer;
    const texture = new THREE.Texture();
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: texture })));
    const vrm = { scene: root, expressionManager: happyExpression(0), update: vi.fn() } as never;
    const sceneDoc = createStudioVrmSceneDocument();
    const source = createStudioShared3dSceneSession([
      { elementId: "character-a", scene: sceneDoc },
    ]).characters[0]!;

    loadStudioVrmAsset.mockResolvedValue(vrm);
    await loadStudioBg3dLinkedVrm(sceneDoc, { renderer: renderer as never });
    expect(loadStudioVrmAsset).toHaveBeenLastCalledWith("/vrm/sample.vrm", {
      mtoonMaterialType: undefined,
      renderer,
    });

    expect(applyStudioBg3dLinkedCharacterState(vrm, source, { renderer })).toBe(true);
    expect(texture.anisotropy).toBe(8);
  });
});
