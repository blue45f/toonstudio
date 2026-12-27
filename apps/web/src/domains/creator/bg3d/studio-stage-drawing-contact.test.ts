import { BufferAttribute, BufferGeometry, Euler, Group, Matrix4, MeshBasicMaterial, SphereGeometry, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { computeBoundsTree, MeshBVH } from "three-mesh-bvh";
import { expect, it } from "vitest";

import { solveStudioMannequinDuoPlacement } from "../scene-3d/studio-mannequin-duo-composition";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "../scene-3d/studio-mannequin-model";
import { createStudioMannequinRestPose, findStudioMannequinPosePreset } from "../scene-3d/studio-mannequin-poses";
import { resolveStudioMannequinLibraryPresetPose } from "../scene-3d/studio-mannequin-preset-application";
import { createStudioMannequinSceneFigure } from "../scene-3d/studio-mannequin-scene-figure";
import {
  createStudioMannequinMaterialPalette, createStudioMannequinToonGradientTexture, disposeStudioMannequinMaterialPalette,
} from "../scene-3d/studio-mannequin-scene-materials";
import { captureDrawingPair, type DrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import { highFiveHands } from "../scene-3d/use-studio-mannequin-hand-pose";
import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { matchDrawingPalms, type DrawingContactActor } from "./studio-stage-drawing-contact";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { stagePalmRig } from "./studio-stage-paired-palm";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { dressStageDrawing } from "./studio-stage-recast-anchor";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";
import type { WebtoonStageActor } from "./studio-stage-webtoon-scenes";

function meeting() {
  const preset = findStudioMannequinPosePreset("couple-high-five");
  if (!preset) throw new Error("하이파이브가 없습니다.");
  const body = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
  const leadPose = resolveStudioMannequinLibraryPresetPose(preset, body, createStudioMannequinRestPose());
  const pair = solveStudioMannequinDuoPlacement({ presetId: "couple-high-five", leadPose });
  const gradient = createStudioMannequinToonGradientTexture();
  const palette = createStudioMannequinMaterialPalette("wood", gradient);
  const material = new MeshBasicMaterial(), handleGeometry = new SphereGeometry();
  const figures = (["lead", "partner"] as const).map(id => {
    const hands = highFiveHands(pair, id);
    return createStudioMannequinSceneFigure({
      id, initialEcorcheState: { ...hands },
      spec: buildStudioMannequinSpec(body, hands?.fingerPose), pose: id === "lead" ? pair.leadPose : pair.partnerPose,
      materials: { palette: () => palette, selected: material, handle: material, handleGeometry, outline: material, outlineVisible: () => false },
    });
  });
  try {
    figures[1].setPlacement(pair.partnerOffset, pair.partnerYawRad);
    const drawings = captureDrawingPair(figures);
    expect(drawings[0].palm?.side).toBe("right");
    expect(drawings[0].palm?.point).toEqual(drawings[1].palm?.point);
    expect(drawings[1].palm?.side).toBe("left");
    figures[1].setPlacement([0, 0, 1.5], pair.partnerYawRad);
    expect(captureDrawingPair(figures).every(figure => figure.palm === undefined)).toBe(true);
    return drawings;
  } finally {
    for (const figure of figures) figure.dispose();
    disposeStudioMannequinMaterialPalette(palette);
    for (const asset of [material, handleGeometry, gradient]) asset.dispose();
  }
}

async function load(name: WebtoonStageActor, profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(name, profile);
  const hash = "sha256:" + entry.sha256;
  prepareStageHandSurface(root, hash);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  return (drawing: DrawingFigure): DrawingContactActor => {
    const { palm } = drawing;
    if (!palm) throw new Error("손바닥이 떨어졌습니다.");
    const source = createBgCustomModelInstance(drawing.id, 0);
    const incoming = createBgCustomModelInstance(name, 0);
    const model = dressStageDrawing(source, incoming, new Group(), root, drawing, hash, name);
    if (!model?.pose) throw new Error("배역을 입히지 못했습니다.");
    return { model, root, side: palm.side, point: new Vector3(...palm.point), normal: new Vector3(...palm.normal) };
  };
}

function surface({ model, root, side }: DrawingContactActor) {
  // IK 계산 때 쓴 정점과 평면 투영을 재사용하지 않고, 최종 뼈대에 변형된 삼각형끼리 거리를 잰다.
  const copy = clone(root);
  const body = findStageWebtoonSkin(copy)?.body;
  if (!body?.geometry.index) throw new Error("배역 메시가 필요합니다.");
  createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  copy.updateMatrixWorld(true);
  const transform = (p: Vector3) => p.multiply(new Vector3(...model.scale))
    .applyEuler(new Euler(...model.rotation)).add(new Vector3(...model.position));
  const hand = side === "left" ? "LeftHand" : "RightHand";
  const { skinIndex, skinWeight } = body.geometry.attributes;
  const belongs = body.skeleton.bones.map(bone => bone.name.includes(hand));
  const finger = body.skeleton.bones.map(bone => bone.name.includes(hand) && /(?:Index|Middle|Ring|Pinky)\d$/u.test(bone.name));
  const fingers: Vector3[] = [];
  const vertices = new BufferAttribute(new Float32Array(skinIndex.count * 3), 3);
  const index = body.geometry.index.array;
  const used = new Set<number>();
  const p = new Vector3();
  for (let i = 0; i < skinIndex.count; i++) {
    let total = 0;
    for (let j = 0; j < 4; j++) if (belongs[skinIndex.getComponent(i, j)]) total += skinWeight.getComponent(i, j);
    if (total <= 0.55) continue;
    transform(body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld));
    vertices.setXYZ(i, p.x, p.y, p.z);
    for (let j = 0; j < 4; j++) {
      if (finger[skinIndex.getComponent(i, j)] && skinWeight.getComponent(i, j) > 0.5) fingers.push(p.clone());
    }
    used.add(i);
  }
  const triangles: number[] = [];
  for (let i = 0; i < index.length; i += 3) if (used.has(index[i]) && used.has(index[i + 1]) && used.has(index[i + 2])) {
    triangles.push(index[i], index[i + 1], index[i + 2]);
  }
  const geometry = new BufferGeometry().setAttribute("position", vertices).setIndex(triangles);
  const tree = computeBoundsTree.call(geometry);
  if (!(tree instanceof MeshBVH)) throw new Error("손 사이 간격을 재려면 삼각형 트리가 필요해요.");
  return { geometry, tree, fingers };
}

function unchangedExceptArm(actor: DrawingContactActor, result: DrawingContactActor["model"]) {
  const arm = stagePalmRig(actor.root)?.[actor.side];
  if (!arm) throw new Error("접촉한 팔의 관절을 찾을 수 없습니다.");
  const moved = new Set([arm.clavicle.key, arm.shoulder.key, arm.elbow.key, arm.wrist.key]);
  const kept = (model: DrawingContactActor["model"]) => ({
    ...model,
    pose: { ...model.pose, joints: model.pose?.joints.filter(joint => !moved.has(joint.jointKey)) },
  });
  expect(kept(result)).toEqual(kept(actor.model));
  expect(result.pose?.joints.length).toEqual(actor.model.pose?.joints.length);
}

it.each(["mobile", "desktop"] as const)("%s 배역의 키와 손 모양이 달라도 닿은 양손 사이에는 0.1~4mm만 남는다", async profile => {
  const drawings = meeting();
  const actors = new Map<WebtoonStageActor, Awaited<ReturnType<typeof load>>>();
  async function cast(name: WebtoonStageActor, slot: 0 | 1) {
    const dress = actors.get(name) ?? await load(name, profile);
    actors.set(name, dress);
    return dress(drawings[slot]);
  }
  // 간격이 특히 좁거나 넓은 쌍, 같은 모델을 두 번 쓰는 경우, 좌우가 뒤바뀐 조합을 포함한다.
  for (const [first, second] of [
    ["hwayun", "sian"], ["eunha", "dohun"], ["haeri", "hwayun"], ["chaeon-ink", "hyeon"],
    ["miryeo", "seoha"], ["seoha", "miryeo"], ["seoyun", "dojin"], ["yeonhwa", "sian"],
    ["eunha", "eunha"], ["chaeon-ink", "dahye"], ["hyeonju", "taeoh"], ["dohun", "seoyun"],
    ["harim", "yugyeom"], ["minjun", "hajun"], ["wonjae", "kyohan-ink"], ["taekyung", "haeri"],
  ] as const) {
    const label = [profile, first, second].join(" / ");
    const a = await cast(first, 0), b = await cast(second, 1);
    const before = structuredClone([a.model, b.model]);
    const pair = matchDrawingPalms(a, b);
    if (!pair) throw new Error(`양손을 맞추지 못했습니다. ${label}`);
    expect([a.model, b.model], label).toEqual(before);
    unchangedExceptArm(a, pair[0]);
    unchangedExceptArm(b, pair[1]);
    const left = surface({ ...a, model: pair[0] });
    const right = surface({ ...b, model: pair[1] });
    try {
      const gap = left.tree.closestPointToGeometry(right.geometry, new Matrix4(), undefined, undefined, 0, 0.01);
      if (!gap) throw new Error(`손이 1cm 이상 떨어졌습니다. ${label}`);
      expect(gap.distance * 1000, label).toBeGreaterThan(0.1);
      expect(gap.distance * 1000, label).toBeLessThan(4);
      // 엄지나 손목만 닿고 네 손가락이 벌어진 경우도 각각 잡는다.
      for (const [hand, other] of [[left, right], [right, left]]) {
        expect(hand.fingers.some(p => other.tree.closestPointToPoint(p, undefined, 0, 0.01)), label).toBe(true);
      }
    } finally {
      left.geometry.dispose();
      right.geometry.dispose();
    }
  }
}, 60_000);

it("벌어진 손이나 한쪽의 크기만 찌그러진 배역에는 손 보정을 적용하지 않는다", async () => {
  const drawings = meeting();
  const dress = await load("seoyun", "mobile");
  const a = dress(drawings[0]), b = dress(drawings[1]);
  expect(matchDrawingPalms(a, { ...b, point: b.point.clone().addScalar(0.1) })).toBeNull();
  expect(matchDrawingPalms(a, { ...b, side: a.side })).toBeNull();
  expect(matchDrawingPalms(a, { ...b, normal: a.normal })).toBeNull();
  expect(matchDrawingPalms(a, { ...b, model: { ...b.model, scale: [1, 2, 1] } })).toBeNull();
});
