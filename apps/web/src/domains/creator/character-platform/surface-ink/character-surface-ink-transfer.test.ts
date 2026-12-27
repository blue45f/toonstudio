import { Mesh } from "three";
import { describe, expect, it } from "vitest";

import { parseCharacterPartPresetInk } from "../presets/character-part-preset-ink";
import {
  buildCharacterSurfaceInkRibbon,
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkPartScope,
  type CharacterSurfaceInkStroke,
} from "./character-surface-ink";
import { applyStudioVrmAdaptiveFaceMorphs } from "../../vrm/studio-vrm-adaptive-face-deformer";
import {
  characterSurfaceLiveTopologyRevision,
  characterSurfaceTopologyRevision,
  characterSurfaceTriangle,
  reconcileCharacterSurfaceInkTopology,
  upgradeReconciledPresetInk,
} from "./character-surface-ink-three-mesh";
import {
  characterInkAnchorModelPoint,
  classifyCharacterSurfaceInkStroke,
  createCharacterInkPartContext,
} from "./character-surface-ink-part-classifier";
import { characterFaceToCanonical } from "./character-face-canonical-frame";
import { captureCharacterPresetInk, characterMeshConnectivitySignature, reprojectCharacterPresetInk } from "./character-surface-ink-transfer";
import { HEAD_A, HEAD_C, createSyntheticInkHead, leftCreasePoints, syntheticInkStroke, type SyntheticInkHead } from "./character-ink-head.test-fixture";

function scoped(stroke: CharacterSurfaceInkStroke, head: SyntheticInkHead): CharacterSurfaceInkStroke {
  const partScope = classifyCharacterSurfaceInkStroke(stroke, head.face, createCharacterInkPartContext(head.vrm));
  return partScope ? { ...stroke, partScope } : stroke;
}

function documentOf(strokes: readonly CharacterSurfaceInkStroke[]): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument({ version: 1, layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes }] });
}

/** 다시 놓은 획이 실제로 그려지는지(삼각형 · 리본) 확인한다. */
function expectRenderable(stroke: CharacterSurfaceInkStroke, head: SyntheticInkHead) {
  const mesh = head.root.getObjectByName(stroke.meshAssetId.split("/").at(-1) ?? "");
  if (!(mesh instanceof Mesh)) throw new Error("메시 없음");
  const triangles = new Map(stroke.anchors.map((anchor) => [anchor.triangleIndex, characterSurfaceTriangle(mesh, anchor.triangleIndex, true)!]));
  expect(buildCharacterSurfaceInkRibbon(stroke, triangles).indices.length).toBeGreaterThan(0);
}

describe("프리셋 펜선 담기와 다시 놓기", () => {
  const headA = createSyntheticInkHead(HEAD_A);
  const crease = scoped(syntheticInkStroke(headA, "crease", leftCreasePoints(HEAD_A), "model-a"), headA);
  const hairScope: CharacterSurfaceInkPartScope = { kind: "hair" };
  const hairLine = { ...syntheticInkStroke(headA, "hair-line", [[0, 1.55], [0.02, 1.56]], "model-a"), partScope: hairScope };
  const captured = captureCharacterPresetInk({ document: documentOf([crease, hairLine]), parts: ["face:eye-creases", "hair"], scene: headA.scene, vrm: headA.vrm });
  const ink = captured.ink!;

  it("고른 파츠의 획만 담고, 얼굴 영역 획에는 표준 좌표를 함께 적는다", () => {
    expect(crease.partScope).toEqual({ kind: "face", region: "eye-creases", side: "left" });
    expect(captured.skipped).toBe(0);
    expect(ink.strokes).toHaveLength(2);
    const [face, hair] = ink.strokes;
    expect(face?.mesh).toEqual({ path: "HeadA/Face", topology: characterMeshConnectivitySignature(headA.face) });
    expect(face?.canonical).toHaveLength(crease.anchors.length);
    // 눈가 주름의 세로 좌표는 눈꺼풀 선(0)과 눈썹 아랫변(1) 사이 비율이다.
    expect(face?.canonical?.every(([, v]) => v > 0 && v < 1)).toBe(true);
    expect(hair?.canonical).toBeUndefined();
    // 저장 형식 검증을 그대로 통과한다(JSON 왕복).
    expect(parseCharacterPartPresetInk(JSON.parse(JSON.stringify(ink)))).toEqual(ink);
    const none = captureCharacterPresetInk({ document: documentOf([crease]), parts: ["face:mouth"], scene: headA.scene, vrm: headA.vrm });
    expect(none.ink).toBeNull();
  });

  it("같은 모델에는 삼각형 + 무게중심 좌표를 그대로 옮긴다", () => {
    const result = reprojectCharacterPresetInk({ ink, scene: headA.scene, vrm: headA.vrm, modelKey: "model-a", idPrefix: "apply-1" });
    expect(result).toMatchObject({ exact: 2, canonical: 0, failed: 0 });
    const placed = result.strokes[0]!;
    expect(placed.strokeId).toBe("apply-1:0");
    expect(placed.topologyRevision).toBe(crease.topologyRevision);
    placed.anchors.forEach((anchor, index) => {
      expect(anchor.triangleIndex).toBe(crease.anchors[index]!.triangleIndex);
      anchor.barycentric.forEach((value, axis) => expect(value).toBeCloseTo(crease.anchors[index]!.barycentric[axis]!, 5));
    });
    const reconciled = reconcileCharacterSurfaceInkTopology(documentOf(result.strokes), "model-a", headA.scene);
    expect(reconciled.layers[0]?.strokes.every((stroke) => stroke.status === "valid")).toBe(true);
    expectRenderable(placed, headA);
  });

  it("같은 토폴로지 계열(같은 격자, 다른 비율)의 다른 모델에도 그대로 옮긴다", () => {
    const sibling = createSyntheticInkHead({ ...HEAD_C, name: "HeadB", grid: HEAD_A.grid, bangs: false });
    const result = reprojectCharacterPresetInk({ ink, scene: sibling.scene, vrm: sibling.vrm, modelKey: "model-b", idPrefix: "apply-2" });
    expect(result.exact).toBe(2);
    expect(result.strokes[0]?.meshAssetId).toBe("HeadB/Face");
    expect(result.strokes[0]?.anchors.map((anchor) => anchor.triangleIndex)).toEqual(crease.anchors.map((anchor) => anchor.triangleIndex));
  });

  it("다른 두상(다른 토폴로지)에는 얼굴 기준점으로 다시 놓고, 앞머리는 건너뛴다", () => {
    const headC = createSyntheticInkHead(HEAD_C);
    const result = reprojectCharacterPresetInk({ ink, scene: headC.scene, vrm: headC.vrm, modelKey: "model-c", idPrefix: "apply-3" });
    // 얼굴 획은 다시 맞추고, 헤어 획은 토폴로지가 달라 보관한다.
    expect(result).toMatchObject({ exact: 0, canonical: 1, failed: 1 });
    const placed = result.strokes[0]!;
    expect(placed.meshAssetId).toBe("HeadC/Face");
    const context = createCharacterInkPartContext(headC.vrm);
    expect(classifyCharacterSurfaceInkStroke(placed, headC.face, context)).toEqual({ kind: "face", region: "eye-creases", side: "left" });
    const toModel = context.modelMatrix(headC.face);
    for (const [index, anchor] of placed.anchors.entries()) {
      const point = characterInkAnchorModelPoint(headC.face, anchor, toModel)!;
      const [u, v] = characterFaceToCanonical(context.frame!, "eye-creases", "left", point);
      const [su, sv] = ink.strokes[0]!.canonical![index]!;
      expect(Math.abs(u - su)).toBeLessThan(0.05);
      expect(Math.abs(v - sv)).toBeLessThan(0.05);
    }
    expectRenderable(placed, headC);
    expect(result.strokes[1]).toMatchObject({ status: "needs-reprojection", meshAssetId: "HeadA/Face", partScope: hairScope });
    // 보관한 획은 원본 좌표를 그대로 지니고 어떤 장면 메시와도 맞지 않는다.
    expect(result.strokes[1]?.anchors.map((anchor) => anchor.triangleIndex)).toEqual(hairLine.anchors.map((anchor) => anchor.triangleIndex));
    const reconciled = reconcileCharacterSurfaceInkTopology(documentOf(result.strokes), "model-c", headC.scene);
    expect(reconciled.layers[0]?.strokes.map((stroke) => stroke.status)).toEqual(["valid", "needs-reprojection"]);
  });

  it("한 획이 여러 눈 메시에 걸치면 획 전체를 덮는 메시(홍채가 아니라 눈 흰자)에 놓는다", () => {
    const eyeLine = Array.from({ length: 6 }, (_, index) => [HEAD_A.eyeX + HEAD_A.eyeHalfWidth * (-0.8 + index * 0.32), HEAD_A.eyeY] as const);
    const source = createSyntheticInkHead(HEAD_A);
    const stroke = syntheticInkStroke(source, "eye-line", eyeLine, "model-a", "EyeWhite");
    const eyeMesh = source.root.getObjectByName("EyeWhite");
    if (!(eyeMesh instanceof Mesh)) throw new Error("눈 흰자 메시 없음");
    const partScope = classifyCharacterSurfaceInkStroke(stroke, eyeMesh, createCharacterInkPartContext(source.vrm));
    expect(partScope).toEqual({ kind: "face", region: "eyes", side: "left" });
    const eyeInk = captureCharacterPresetInk({ document: documentOf([{ ...stroke, partScope: partScope! }]), parts: ["face:eyes"], scene: source.scene, vrm: source.vrm }).ink!;
    const target = createSyntheticInkHead({ ...HEAD_C, name: "HeadE", iris: true, bangs: false, eyeRows: 6 });
    const result = reprojectCharacterPresetInk({ ink: eyeInk, scene: target.scene, vrm: target.vrm, modelKey: "model-e", idPrefix: "apply-6" });
    expect(result).toMatchObject({ canonical: 1, failed: 0 });
    expect(result.strokes[0]?.meshAssetId).toBe("HeadE/EyeWhite");
    expect(result.strokes[0]?.anchors).toHaveLength(eyeLine.length);
  });

  it("VRM0(−z 정면) 두상에서도 왼쪽 눈가로 간다", () => {
    const vrm0 = createSyntheticInkHead({ ...HEAD_C, name: "HeadD", frontSign: -1, bangs: false });
    const result = reprojectCharacterPresetInk({ ink: { ...ink, strokes: [ink.strokes[0]!] }, scene: vrm0.scene, vrm: vrm0.vrm, modelKey: "model-d", idPrefix: "apply-4" });
    expect(result.canonical).toBe(1);
    const context = createCharacterInkPartContext(vrm0.vrm);
    const toModel = context.modelMatrix(vrm0.face);
    const xs = result.strokes[0]!.anchors.map((anchor) => characterInkAnchorModelPoint(vrm0.face, anchor, toModel)![0]);
    expect(xs.every((x) => x < 0)).toBe(true);
    expect(classifyCharacterSurfaceInkStroke(result.strokes[0]!, vrm0.face, context)).toEqual({ kind: "face", region: "eye-creases", side: "left" });
  });

  it("얼굴을 실측하지 못한 모델에는 놓지 않고 needs-reprojection 으로 보관한다", () => {
    const robot = createSyntheticInkHead({ ...HEAD_C, name: "Robot" });
    robot.root.getObjectByName("EyeWhite")?.removeFromParent();
    robot.face.name = "Body";
    const result = reprojectCharacterPresetInk({ ink: { ...ink, strokes: [ink.strokes[0]!] }, scene: robot.scene, vrm: robot.vrm, modelKey: "robot", idPrefix: "apply-5" });
    expect(result).toMatchObject({ exact: 0, canonical: 0, failed: 1 });
    expect(result.strokes[0]?.status).toBe("needs-reprojection");
    expect(validateCharacterSurfaceInkDocument(documentOf(result.strokes)).layers[0]?.strokes).toHaveLength(1);
  });
});

describe("프리셋 펜선의 색 출처와 대칭 짝", () => {
  const head = createSyntheticInkHead({ ...HEAD_A, name: "HeadP" });
  const base = scoped(syntheticInkStroke(head, "crease", leftCreasePoints(HEAD_A), "model-p"), head);
  const outline = { ...base.style, colorSource: "outline" as const };

  it("담을 때 색 출처를 지키고, 짝의 두 획을 함께 담았을 때만 짝을 블록 안 번호로 적는다", () => {
    const lonelyPartner = { ...base, strokeId: "hidden-partner", pairId: "ink:pair-2" };
    const document = validateCharacterSurfaceInkDocument({ version: 1, layers: [
      { layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [
        { ...base, style: outline, pairId: "ink:pair-1" },
        { ...base, strokeId: "crease-mirror", pairId: "ink:pair-1" },
        { ...base, strokeId: "crease-lonely", pairId: "ink:pair-2" },
      ] },
      { layerId: "layer:hidden", name: "숨긴 레이어", visible: false, locked: false, opacity: 1, blendMode: "normal", strokes: [lonelyPartner] },
    ] });
    const result = captureCharacterPresetInk({ document, parts: ["face:eye-creases"], scene: head.scene, vrm: head.vrm });
    expect(result.skipped).toBe(1);
    const strokes = result.ink?.strokes ?? [];
    expect(strokes.map((stroke) => stroke.pairId)).toEqual(["pair:0", "pair:0", undefined]);
    expect(strokes[2]).not.toHaveProperty("pairId");
    expect(strokes[0]?.style.colorSource).toBe("outline");
    expect(strokes[1]?.style).not.toHaveProperty("colorSource");
    expect(parseCharacterPartPresetInk(JSON.parse(JSON.stringify(result.ink)))).toEqual(result.ink);
  });

  it("적용할 때 짝을 새 식별자로 함께 바꾸고, 짝이 없는 획은 짝을 버린다", () => {
    const captured = captureCharacterPresetInk({ document: documentOf([base]), parts: ["face:eye-creases"], scene: head.scene, vrm: head.vrm }).ink;
    const template = captured?.strokes[0];
    if (!template) throw new Error("담은 획 없음");
    // 라이브러리 원본은 형식 검사만 통과한 날값이라 짝·색 출처를 다시 정리해야 한다(시험 전용 변환).
    const raw = { parts: ["face:eye-creases"], strokes: [
      { ...template, pairId: "pair:a", style: { ...template.style, colorSource: "outline" } },
      { ...template, pairId: "pair:b" },
      { ...template, pairId: "pair:a", style: { ...template.style, colorSource: "neon" } },
      { ...template, pairId: "pair:c" }, { ...template, pairId: "pair:c" }, { ...template, pairId: "pair:c" },
      { ...template, pairId: "pair:d", mesh: { path: "Gone/Mesh", topology: "conn:1:none" }, canonical: undefined },
      { ...template, pairId: "pair:d" },
    ] } as unknown as Parameters<typeof reprojectCharacterPresetInk>[0]["ink"];
    const first = reprojectCharacterPresetInk({ ink: raw, scene: head.scene, vrm: head.vrm, modelKey: "model-p", idPrefix: "preset-ink:ab12cd34" });
    expect(first.strokes.map((stroke) => stroke.pairId)).toEqual([
      "preset-ink:ab12cd34:pair:0", undefined, "preset-ink:ab12cd34:pair:0",
      undefined, undefined, undefined,
      "preset-ink:ab12cd34:pair:1", "preset-ink:ab12cd34:pair:1",
    ]);
    expect(first.strokes[6]?.status).toBe("needs-reprojection");
    expect(first.strokes[0]?.style.colorSource).toBe("outline");
    expect(first.strokes[2]?.style).not.toHaveProperty("colorSource");
    const second = reprojectCharacterPresetInk({ ink: raw, scene: head.scene, vrm: head.vrm, modelKey: "model-p", idPrefix: "preset-ink:ff00ff00" });
    expect(second.strokes[0]?.pairId).toBe("preset-ink:ff00ff00:pair:0");
    // 두 번 적용해도 짝 식별자가 겹치지 않아 짝마다 획이 둘씩만 묶인다.
    const merged = validateCharacterSurfaceInkDocument({ version: 1, layers: [
      { layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [...first.strokes, ...second.strokes] },
    ] });
    expect(merged.layers[0]?.strokes.filter((stroke) => stroke.pairId !== undefined)).toHaveLength(8);
  });
});

describe("적응형 얼굴 조형과 펜선 표면 개정", () => {
  it("눈 카드 조형으로 얼굴 지오메트리가 바뀌어도 펜선은 유효하고, 예전 방식(조형 중 지오메트리) 개정도 그 조형 동안 맞는다", () => {
    const head = createSyntheticInkHead({ ...HEAD_A, name: "HeadS" });
    const stroke = syntheticInkStroke(head, "crease", leftCreasePoints(HEAD_A), "model-s");
    const before = characterSurfaceTopologyRevision("model-s", head.face);
    expect(stroke.topologyRevision).toBe(before);
    const original = head.face.geometry;
    const release = applyStudioVrmAdaptiveFaceMorphs(head.vrm, { eyeSize: 1 });
    expect(head.face.geometry).not.toBe(original);
    // 조형된 지오메트리의 위치 지문은 다르지만 표면 개정은 조형 전 원본으로 같다.
    expect(characterSurfaceLiveTopologyRevision("model-s", head.face)).not.toBe(before);
    expect(characterSurfaceTopologyRevision("model-s", head.face)).toBe(before);
    const sculptedOnly = { ...stroke, topologyRevision: characterSurfaceLiveTopologyRevision("model-s", head.face) };
    const reconciled = reconcileCharacterSurfaceInkTopology(documentOf([
      stroke,
      { ...sculptedOnly, strokeId: "sculpted", anchors: sculptedOnly.anchors.map((anchor) => ({ ...anchor, topologyRevision: sculptedOnly.topologyRevision })) },
    ]), "model-s", head.scene);
    expect(reconciled.layers[0]?.strokes.map((item) => item.status)).toEqual(["valid", "valid"]);
    release();
    expect(head.face.geometry).toBe(original);
    expect(characterSurfaceTopologyRevision("model-s", head.face)).toBe(before);
  });

  it("다시 붙은 비얼굴 파츠의 preset-ink 대기 획을 메시 마운트 뒤 valid 로 승격한다", () => {
    const sourceHead = createSyntheticInkHead({ ...HEAD_A, name: "GarmentSource" });
    const hairStroke = {
      ...syntheticInkStroke(sourceHead, "hair", leftCreasePoints(HEAD_A), "model-src"),
      partScope: { kind: "hair" } as const,
    };
    const captured = captureCharacterPresetInk({
      document: documentOf([hairStroke]),
      parts: ["hair"],
      scene: sourceHead.scene,
      vrm: sourceHead.vrm,
    });
    expect(captured.ink).not.toBeNull();

    // 처음에는 비얼굴 파츠(Hair/Face)가 장면에서 빠져 있어 재투영 대기 상태로 보관된다.
    const emptyScene = createSyntheticInkHead({ ...HEAD_C, name: "EmptyHead" });
    const initial = reprojectCharacterPresetInk({
      ink: captured.ink!,
      scene: emptyScene.scene,
      vrm: emptyScene.vrm,
      modelKey: "model-target",
      idPrefix: "preset-ink:garment01",
    });
    expect(initial.strokes[0]?.status).toBe("needs-reprojection");
    expect(initial.strokes[0]?.topologyRevision.startsWith("preset-ink:")).toBe(true);

    // 프리셋 커밋 뒤 비얼굴 파츠 메시가 장면에 붙으면 valid 로 복원된다.
    emptyScene.scene.add(sourceHead.face.clone());
    const pendingDoc = documentOf(initial.strokes);
    const reconciled = reconcileCharacterSurfaceInkTopology(pendingDoc, "model-target", emptyScene.scene);
    const upgraded = upgradeReconciledPresetInk(pendingDoc, reconciled);
    expect(upgraded.layers[0]?.strokes[0]?.status).toBe("valid");
    expect(upgraded.layers[0]?.strokes[0]?.topologyRevision.startsWith("preset-ink:")).toBe(false);
  });
});
