import { Bone, BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Skeleton, SkinnedMesh } from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { validateCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";
import { rebaseCharacterSurfaceInkIdentity } from "../project/character-project-identity";

import { HEAD_A, createSyntheticInkHead, leftCreasePoints, syntheticInkAnchorAt, syntheticInkStroke, type SyntheticInkHead } from "./character-ink-head.test-fixture";
import { createCharacterSurfaceInkBvhLoader, type CharacterSurfaceInkBvhRuntime } from "./character-surface-ink-bvh";
import {
  CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX,
  mirrorCharacterSurfaceInkStroke,
  type CharacterSurfaceInkMirrorOptions,
} from "./character-surface-ink-mirror";
import { characterInkAnchorModelPoint, characterInkModelMatrix } from "./character-surface-ink-part-classifier";
import { characterSurfaceTopologyRevision } from "./character-surface-ink-three-mesh";

import type { CharacterSurfaceInkStroke } from "../../contracts/character-document/character-surface-ink-schema";

const MODEL = "model-a";
let runtime: CharacterSurfaceInkBvhRuntime;

beforeAll(async () => {
  runtime = await createCharacterSurfaceInkBvhLoader().load();
});

function options(head: SyntheticInkHead, patch: Partial<CharacterSurfaceInkMirrorOptions> = {}): CharacterSurfaceInkMirrorOptions {
  return { scene: head.scene, modelRoot: head.root, modelKey: MODEL, runtime, strokeId: "mirror", pairId: "pair-1", ...patch };
}

function mesh(head: SyntheticInkHead, name: string): Mesh {
  const found = head.root.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`${name} 메시가 없어요.`);
  return found;
}

function modelPoints(head: SyntheticInkHead, stroke: CharacterSurfaceInkStroke, meshName: string) {
  const target = mesh(head, meshName);
  const toModel = characterInkModelMatrix(head.root, target);
  return stroke.anchors.map((anchor) => {
    const point = characterInkAnchorModelPoint(target, anchor, toModel);
    if (!point) throw new Error("표면점이 삼각형 밖이에요.");
    return point;
  });
}

function expectReflected(source: readonly (readonly number[])[], mirrored: readonly (readonly number[])[], planeX = 0) {
  expect(mirrored).toHaveLength(source.length);
  source.forEach((point, index) => {
    const target = mirrored[index];
    if (!target || point.length < 3) throw new Error("표면점 수가 달라요.");
    expect(Math.hypot(target[0] - (2 * planeX - point[0]), target[1] - point[1], target[2] - point[2])).toBeLessThan(0.001);
  });
}

/** 한쪽 눈 위 속눈썹 띠(+z 를 본다). 오른쪽(side −1)은 열이 −x 로 가서 정점 순서가 거울이라 감기를 뒤집는다. */
function lashGeometry(head: SyntheticInkHead, side: 1 | -1): BufferGeometry {
  const { eyeX, eyeY, eyeHalfWidth, eyeHalfHeight } = head.options;
  const positions: number[] = [];
  const indices: number[] = [];
  const columns = 6;
  for (let row = 0; row <= 2; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      const x = side * (eyeX - eyeHalfWidth + (column / columns) * eyeHalfWidth * 2);
      const y = eyeY + eyeHalfHeight * 1.3 + (row / 2) * eyeHalfHeight;
      positions.push(x, y, 0.06);
    }
  }
  for (let row = 0; row < 2; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const a = row * (columns + 1) + column;
      const b = a + 1;
      const c = a + columns + 1;
      const d = c + 1;
      if (side > 0) indices.push(a, b, d, a, d, c);
      else indices.push(a, d, b, a, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

function addLash(head: SyntheticInkHead, name: string, geometry: BufferGeometry): Mesh {
  const lash = new Mesh(geometry, new MeshBasicMaterial({ name: `${name}_LASH` }));
  lash.name = name;
  head.root.add(lash);
  return lash;
}

/** 좌우 속눈썹 메시가 따로인 두상(이름으로 짝을 짓는다). */
function addSplitLashes(head: SyntheticInkHead): void {
  addLash(head, "Lash_L", lashGeometry(head, 1));
  addLash(head, "Lash_R", lashGeometry(head, -1));
  head.scene.updateMatrixWorld(true);
}

/** 오른쪽 속눈썹이 왼쪽 지오메트리를 x 배율 −1 로 비춘 노드인 두상(glTF 의 거울 인스턴스). */
function addScaledLashes(head: SyntheticInkHead): void {
  const geometry = lashGeometry(head, 1);
  addLash(head, "Lash_L", geometry);
  addLash(head, "Lash_R", geometry).scale.set(-1, 1, 1);
  head.scene.updateMatrixWorld(true);
}

describe("좌우 대칭 그리기(BVH 최근접점)", () => {
  it("왼눈 위 주름 획을 오른쪽 같은 자리에 허용 거리 안으로 비춘다", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const source = syntheticInkStroke(head, "source", leftCreasePoints(HEAD_A), MODEL);
    const classify = vi.fn(() => ({ kind: "face" as const, region: "eye-creases" as const, side: "right" as const }));
    const result = mirrorCharacterSurfaceInkStroke({ ...source, partScope: { kind: "face", region: "eye-creases", side: "left" } }, options(head, { classify }));
    if (result.kind !== "mirrored") throw new Error(`대칭이 놓이지 않았어요: ${result.kind}`);
    const mirror = result.stroke;
    expect(mirror).toMatchObject({ strokeId: "mirror", pairId: "pair-1", status: "valid", meshAssetId: source.meshAssetId, topologyRevision: source.topologyRevision });
    expect(mirror.partScope).toEqual({ kind: "face", region: "eye-creases", side: "right" });
    expect(classify).toHaveBeenCalledWith({ meshAssetId: source.meshAssetId, anchors: mirror.anchors });
    expectReflected(modelPoints(head, source, "Face"), modelPoints(head, mirror, "Face"));
    mirror.anchors.forEach((anchor, index) => {
      expect(anchor.pressure).toBe(source.anchors[index]?.pressure);
      expect(anchor.width).toBe(source.anchors[index]?.width);
      expect(anchor.meshAssetId).toBe(source.meshAssetId);
      expect(anchor.topologyRevision).toBe(source.topologyRevision);
      expect(anchor.barycentric.reduce((total, value) => total + value, 0)).toBeCloseTo(1, 10);
      // 정면(+z)을 보는 면에 놓인다.
      expect(anchor.localNormal[2]).toBeGreaterThan(0.5);
    });
    // 원본과 거울 획을 한 레이어에 같은 짝으로 담아도 문서 검사를 지난다.
    const document = validateCharacterSurfaceInkDocument({
      version: 1,
      layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [{ ...source, pairId: "pair-1" }, mirror] }],
    });
    expect(document.layers[0]?.strokes.map((stroke) => stroke.pairId)).toEqual(["pair-1", "pair-1"]);
  });

  it("비춘 자리가 표면 밖이면 원본 표면점을 그대로 둔 보류 획을 돌려준다", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const source = { ...syntheticInkStroke(head, "source", leftCreasePoints(HEAD_A), MODEL), partScope: { kind: "face" as const, region: "face" as const } };
    // 정중면을 0.2 m 옮기면 비춘 점이 얼굴(폭 0.22 m) 밖이다.
    const result = mirrorCharacterSurfaceInkStroke(source, options(head, { planeX: 0.2 }));
    if (result.kind !== "pending") throw new Error(`보류가 아니에요: ${result.kind}`);
    const pending = result.stroke;
    const revision = `${CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX}${source.topologyRevision}`;
    expect(pending).toMatchObject({ strokeId: "mirror", pairId: "pair-1", status: "needs-reprojection", meshAssetId: source.meshAssetId, topologyRevision: revision });
    expect(pending.partScope).toBeUndefined();
    expect(pending.anchors.map((anchor) => anchor.topologyRevision)).toEqual(source.anchors.map(() => revision));
    expect(pending.anchors.map(({ triangleIndex, barycentric, pressure }) => ({ triangleIndex, barycentric, pressure })))
      .toEqual(source.anchors.map(({ triangleIndex, barycentric, pressure }) => ({ triangleIndex, barycentric, pressure })));
    const document = validateCharacterSurfaceInkDocument({
      version: 1,
      layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [source, pending] }],
    });
    // 프로젝트 식별자 옮기기가 접두사 안쪽 개정도 원본 획과 같은 규칙으로 옮긴다(획 · 표면점 모두).
    const moved = rebaseCharacterSurfaceInkIdentity(
      document,
      { modelId: MODEL, documentId: `document:${MODEL}` },
      { modelId: "model-b", documentId: "document:model-b" },
    );
    const [movedSource, movedPending] = moved.layers[0]?.strokes ?? [];
    if (!movedSource || !movedPending) throw new Error("옮긴 획이 없어요.");
    expect(movedSource.topologyRevision.startsWith("model-b:")).toBe(true);
    expect(movedPending.topologyRevision).toBe(`${CHARACTER_SURFACE_INK_MIRROR_PENDING_PREFIX}${movedSource.topologyRevision}`);
    expect(movedPending.anchors.every((anchor) => anchor.topologyRevision === movedPending.topologyRevision)).toBe(true);
    // 보류 획을 다시 비춰도 접두사가 겹치지 않는다.
    const again = mirrorCharacterSurfaceInkStroke(pending, options(head, { planeX: 0.2, strokeId: "again" }));
    expect(again.kind === "pending" ? again.stroke.topologyRevision : null).toBe(revision);
  });

  it("일부 표면점만 놓이면 보류한다(한 획을 자르거나 다른 메시로 나누지 않는다)", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const points = Array.from({ length: 5 }, (_, index) => [-0.1 + index * 0.02, 1.47] as const);
    const source = syntheticInkStroke(head, "source", points, MODEL);
    // planeX 0.02: 비춘 x = 0.04 − x → 0.14 … 0.06. 얼굴 가장자리(0.11) 밖의 점이 섞인다.
    expect(mirrorCharacterSurfaceInkStroke(source, options(head, { planeX: 0.02 })).kind).toBe("pending");
  });

  it("정중선 위 4 mm 안에만 그린 획은 건너뛰고, 메시를 못 찾으면 표면 없음으로 건너뛴다", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const onPlane = syntheticInkStroke(head, "center", [[0.001, 1.45], [-0.002, 1.46], [0.003, 1.47]], MODEL);
    expect(mirrorCharacterSurfaceInkStroke(onPlane, options(head))).toEqual({ kind: "skipped", reason: "on-plane" });
    const nearPlane = syntheticInkStroke(head, "near", [[0.001, 1.45], [0.006, 1.46]], MODEL);
    expect(mirrorCharacterSurfaceInkStroke(nearPlane, options(head)).kind).toBe("mirrored");
    expect(mirrorCharacterSurfaceInkStroke({ ...onPlane, meshAssetId: "HeadA/Missing" }, options(head)))
      .toEqual({ kind: "skipped", reason: "no-surface" });
  });

  it("모델 좌표에서 비춘다: 모델 루트를 옮기고 돌려도 같은 자리에 놓인다", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const source = syntheticInkStroke(head, "source", leftCreasePoints(HEAD_A), MODEL);
    const before = mirrorCharacterSurfaceInkStroke(source, options(head));
    head.root.position.set(0.3, -0.2, 0.1);
    head.root.rotation.set(0.1, 0.6, -0.05);
    head.scene.updateMatrixWorld(true);
    const after = mirrorCharacterSurfaceInkStroke(source, options(head));
    if (before.kind !== "mirrored" || after.kind !== "mirrored") throw new Error("대칭이 놓이지 않았어요.");
    // 역행렬 반올림만큼(1e-12 아래)만 다르다.
    after.stroke.anchors.forEach((anchor, index) => {
      const expected = before.stroke.anchors[index];
      expect(anchor.triangleIndex).toBe(expected?.triangleIndex);
      anchor.barycentric.forEach((value, axis) => expect(value).toBeCloseTo(expected?.barycentric[axis] ?? Number.NaN, 9));
    });
  });

  it("스킨 메시는 바인드 행렬로 모델 좌표를 잡는다", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const source = syntheticInkStroke(head, "source", leftCreasePoints(HEAD_A), MODEL);
    // 메시 로컬은 x 로 −0.3 m 밀려 있고, 바인드 행렬이 그만큼 되돌린다. 로컬 좌표로 비추면 얼굴 밖이다.
    const skinned = new SkinnedMesh(head.face.geometry.clone().translate(-0.3, 0, 0), new MeshBasicMaterial());
    skinned.name = "Face";
    const bone = new Bone();
    head.root.add(bone);
    head.face.removeFromParent();
    head.root.add(skinned);
    skinned.bind(new Skeleton([bone]), new Matrix4().makeTranslation(0.3, 0, 0));
    head.scene.updateMatrixWorld(true);
    const result = mirrorCharacterSurfaceInkStroke(source, options(head));
    if (result.kind !== "mirrored") throw new Error(`대칭이 놓이지 않았어요: ${result.kind}`);
    expectReflected(modelPoints(head, source, "Face"), modelPoints(head, result.stroke, "Face"));
  });

  it("좌우 메시가 따로면 이름으로 짝지은 메시에 획 전체를 놓고 그 메시의 경로 · 개정을 단다", () => {
    const head = createSyntheticInkHead(HEAD_A);
    addSplitLashes(head);
    const { eyeX, eyeY, eyeHalfWidth, eyeHalfHeight } = HEAD_A;
    const points = [0, 1, 2, 3].map((index) => [eyeX - eyeHalfWidth * 0.7 + index * eyeHalfWidth * 0.45, eyeY + eyeHalfHeight * 1.8] as const);
    const source = syntheticInkStroke(head, "lash", points, MODEL, "Lash_L");
    expect(source.meshAssetId).toBe("HeadA/Lash_L");
    const result = mirrorCharacterSurfaceInkStroke(source, options(head));
    if (result.kind !== "mirrored") throw new Error(`대칭이 놓이지 않았어요: ${result.kind}`);
    const right = mesh(head, "Lash_R");
    const revision = characterSurfaceTopologyRevision(MODEL, right);
    expect(result.stroke).toMatchObject({ meshAssetId: "HeadA/Lash_R", topologyRevision: revision, status: "valid" });
    expect(result.stroke.anchors.every((anchor) => anchor.meshAssetId === "HeadA/Lash_R" && anchor.topologyRevision === revision)).toBe(true);
    expectReflected(modelPoints(head, source, "Lash_L"), modelPoints(head, result.stroke, "Lash_R"));
    expect(() => validateCharacterSurfaceInkDocument({
      version: 1,
      layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [source, result.stroke] }],
    })).not.toThrow();
  });

  it.each([
    ["Lash_L", "Lash_R", 1],
    ["Lash_R", "Lash_L", -1],
  ] as const)("음수 배율로 비춘 짝 메시(%s → %s)에도 놓는다 — 면 방향은 모델 행렬의 부호까지 따진다", (from, to, side) => {
    const head = createSyntheticInkHead(HEAD_A);
    addScaledLashes(head);
    const { eyeX, eyeY, eyeHalfWidth, eyeHalfHeight } = HEAD_A;
    const points = [0, 1, 2, 3].map((index) => [side * (eyeX - eyeHalfWidth * 0.7 + index * eyeHalfWidth * 0.45), eyeY + eyeHalfHeight * 1.8] as const);
    const source = syntheticInkStroke(head, "lash", points, MODEL, from);
    expect(source.meshAssetId).toBe(`HeadA/${from}`);
    // 거울 노드는 모델 좌표에서 감기가 뒤집혀 보이지만, 그려지는 앞면(배율이 음수면 그리기도 감기를 뒤집는다)은 같은 쪽이다.
    expect(characterInkModelMatrix(head.root, mesh(head, "Lash_R")).determinant()).toBeLessThan(0);
    const result = mirrorCharacterSurfaceInkStroke(source, options(head));
    if (result.kind !== "mirrored") throw new Error(`대칭이 놓이지 않았어요: ${result.kind}`);
    expect(result.stroke).toMatchObject({ meshAssetId: `HeadA/${to}`, topologyRevision: characterSurfaceTopologyRevision(MODEL, mesh(head, to)), status: "valid" });
    expectReflected(modelPoints(head, source, from), modelPoints(head, result.stroke, to));
  });

  it.each([
    [false, "mirrored"],
    [true, "pending"],
  ] as const)("찾은 면이 반대쪽을 보면(뒤집힌 면=%s) 놓지 않고 보류한다", (flipRight, expected) => {
    const head = createSyntheticInkHead(HEAD_A);
    // 왼쪽 반은 +z 를 본다. 오른쪽 반은 위치만 비추고 감기를 그대로 두면 −z, 감기도 비추면 +z 를 본다.
    const positions: number[] = [];
    const indices: number[] = [];
    for (const side of [1, -1] as const) {
      const offset = positions.length / 3;
      positions.push(0, 1.2, 0.2, side * 0.1, 1.2, 0.2, side * 0.1, 1.3, 0.2, 0, 1.3, 0.2);
      if (side > 0 || flipRight) indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
      else indices.push(offset, offset + 2, offset + 1, offset, offset + 3, offset + 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    const plate = new Mesh(geometry, new MeshBasicMaterial());
    plate.name = "Plate";
    head.root.add(plate);
    head.scene.updateMatrixWorld(true);
    const source = syntheticInkStroke(head, "plate", [[0.03, 1.24], [0.06, 1.26]], MODEL, "Plate");
    expect(mirrorCharacterSurfaceInkStroke(source, options(head)).kind).toBe(expected);
  });

  it("같은 메시의 BVH 를 다시 쓰고, 지오메트리가 바뀌면 옛 트리를 치우고 다시 짓는다", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const counting = { ...runtime, build: vi.fn(runtime.build), disposeBoundsTree: vi.fn(runtime.disposeBoundsTree) };
    const source = syntheticInkStroke(head, "source", leftCreasePoints(HEAD_A), MODEL);
    expect(mirrorCharacterSurfaceInkStroke(source, options(head, { runtime: counting })).kind).toBe("mirrored");
    expect(mirrorCharacterSurfaceInkStroke(source, options(head, { runtime: counting, strokeId: "second" })).kind).toBe("mirrored");
    expect(counting.build).toHaveBeenCalledTimes(1);
    const position = head.face.geometry.getAttribute("position");
    position.setZ(0, position.getZ(0) + 0.0001);
    position.needsUpdate = true;
    expect(mirrorCharacterSurfaceInkStroke(source, options(head, { runtime: counting, strokeId: "third" })).kind).toBe("mirrored");
    expect(counting.build).toHaveBeenCalledTimes(2);
    expect(counting.disposeBoundsTree).toHaveBeenCalledTimes(1);
  });

  it("짝 표면점 수는 원본과 같다(지우개 짝 구간 번호가 그대로 맞는다)", () => {
    const head = createSyntheticInkHead(HEAD_A);
    const source = syntheticInkStroke(head, "source", leftCreasePoints(HEAD_A, 9), MODEL);
    const result = mirrorCharacterSurfaceInkStroke(source, options(head));
    expect(result.kind === "mirrored" ? result.stroke.anchors.length : 0).toBe(9);
    expect(syntheticInkAnchorAt(head, 0.02, 1.47, MODEL).meshAssetId).toBe("HeadA/Face");
  });
});
