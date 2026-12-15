/**
 * 얼굴 파츠 추천(G05) 카탈로그 색인 — 커밋한 JSON 이 지금 카탈로그 · 중립 두상 · 추출기로 다시 만든 값과 같은지,
 * 프리셋을 바꾸고 색인을 다시 만들지 않으면 실패하는지, 각 프리셋의 렌더가 자기 자신을 1위로 고르는지 본다.
 *
 * 다시 만들기: `UPDATE_FACE_MATCH_INDEX=1 node_modules/.bin/vitest run apps/web/src/domains/creator/character-platform/sculpt-workspace/character-face-match-index.test.ts`
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { applyStudioVrmAdaptiveFaceMorphs, displaceStudioVrmAdaptiveFacePoint, inspectStudioVrmAdaptiveFaceLandmarks } from "../../vrm/studio-vrm-adaptive-face-deformer";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { buildStudioVrmHumanoidMesh } from "../../vrm/studio-vrm-humanoid-mesh";

import { extractFaceMatchDescriptors, FACE_MATCH_CATEGORIES } from "./character-face-match-descriptors";
import committed from "./character-face-match-index.json";
import {
  buildCharacterFaceMatchIndex,
  buildCharacterFaceMatchNeutralHead,
  characterFaceMatchCatalogSignature,
  characterFaceMatchInformativeDescriptors,
  faceMatchHeadPoseForEntry,
  renderFaceMatchKeypoints,
} from "./character-face-match-index-build";
import { rankFaceMatchCategory, type CharacterFaceMatchIndex } from "./character-face-match-rank";
import { findCharacterSlotEntry, listCharacterSlotEntries } from "./character-sculpt-catalog";

const INDEX_PATH = fileURLToPath(new URL("./character-face-match-index.json", import.meta.url));

function catalogHash(): string {
  return createHash("sha256").update(characterFaceMatchCatalogSignature()).digest("hex");
}

describe("character face match index", () => {
  const built = buildCharacterFaceMatchIndex(catalogHash());

  it("커밋한 색인이 지금 카탈로그와 같은 해시 · 값이다(프리셋을 바꾸면 다시 만들어야 한다)", () => {
    if (process.env.UPDATE_FACE_MATCH_INDEX === "1") writeFileSync(INDEX_PATH, `${JSON.stringify(built, null, 2)}\n`);
    expect(committed.catalogHash, "카탈로그가 바뀌었어요. UPDATE_FACE_MATCH_INDEX=1 로 색인을 다시 만드세요.").toBe(catalogHash());
    expect(committed).toEqual(JSON.parse(JSON.stringify(built)));
  });

  it("카탈로그 서명은 항목 id 와 적용값을 담아 프리셋 값이 바뀌면 해시가 달라진다", () => {
    const signature = JSON.parse(characterFaceMatchCatalogSignature()) as { entries: { id: string; apply: unknown }[] };
    const cat = signature.entries.find((item) => item.id === "eyes:cat");
    expect(cat?.apply).toEqual(findCharacterSlotEntry("eyes:cat")!.apply);
    const changed = JSON.stringify({ ...signature, entries: signature.entries.map((item) => (item.id === "eyes:cat" ? { ...item, apply: { kind: "semantic-morph", morphs: { eyeTilt: 0.61 } } } : item)) });
    expect(createHash("sha256").update(changed).digest("hex")).not.toBe(committed.catalogHash);
  });

  it("색인은 얼굴형 · 눈 · 코 · 입 카탈로그 항목을 모두 담고 작다", () => {
    for (const category of FACE_MATCH_CATEGORIES) {
      expect(built.categories[category].entries.map((entry) => entry.id)).toEqual(listCharacterSlotEntries(category).map((entry) => entry.id));
      expect(characterFaceMatchInformativeDescriptors(built, category).length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(committed).length).toBeLessThan(16_000);
  });

  it("프리셋 렌더를 참고로 넣으면 자기 자신이 1위다(정면에서 구분되지 않는 쌍은 거리 0 동점)", () => {
    const head = buildCharacterFaceMatchNeutralHead();
    for (const category of FACE_MATCH_CATEGORIES) {
      for (const entry of listCharacterSlotEntries(category)) {
        const descriptors = extractFaceMatchDescriptors(renderFaceMatchKeypoints(head, faceMatchHeadPoseForEntry(entry)));
        expect(descriptors).not.toBeNull();
        const confidence = Object.fromEntries(Object.keys(descriptors!).map((id) => [id, 1]));
        const result = rankFaceMatchCategory(built as CharacterFaceMatchIndex, category, descriptors!, confidence, "calibration");
        const self = result.candidates.find((candidate) => candidate.entryId === entry.id);
        const winner = result.candidates[0]!;
        expect(winner.distance, `${entry.id} → ${winner.entryId}`).toBeLessThan(0.02);
        expect(self ?? winner, entry.id).toBeDefined();
        if (winner.entryId !== entry.id) expect(self?.distance ?? 1, `${entry.id} 와 ${winner.entryId}`).toBeLessThan(0.02);
      }
    }
  });

  it("표식점 이동은 런타임 정점 변형과 같은 식이다(생성 두상의 흰자 · 입 메시)", () => {
    const mesh = buildStudioVrmHumanoidMesh(createAvatarForgeState());
    const scene = new THREE.Group();
    const headNode = new THREE.Object3D();
    const pivot = mesh.rig.worldRest.head;
    headNode.position.set(pivot[0], pivot[1], pivot[2]);
    scene.add(headNode);
    const meshes: THREE.Mesh[] = [];
    for (const part of mesh.parts.filter((item) => item.nodeName === "Body" || item.nodeName === "Face")) {
      for (const primitive of part.primitives) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(primitive.positions as ArrayLike<number>), 3));
        if (primitive.indices) geometry.setIndex(Array.from(primitive.indices as ArrayLike<number>));
        const material = new THREE.MeshBasicMaterial();
        material.name = mesh.materials[primitive.material ?? 0]?.name ?? "";
        const object = new THREE.Mesh(geometry, material);
        object.name = part.meshName;
        scene.add(object);
        meshes.push(object);
      }
    }
    const target = { scene, humanoid: { getNormalizedBoneNode: () => headNode, getRawBoneNode: () => headNode } };
    const landmarks = inspectStudioVrmAdaptiveFaceLandmarks(target)!;
    const state = { eyeSize: 0.6, eyeTilt: -0.5, mouthWidth: 0.4, lipFullness: 0.3 };
    const originals = meshes.map((object) => Float32Array.from(object.geometry.getAttribute("position").array as ArrayLike<number>));
    const release = applyStudioVrmAdaptiveFaceMorphs(target, state);
    let checked = 0;
    meshes.forEach((object, meshIndex) => {
      const name = (object.material as THREE.Material).name;
      if (name !== "Face_EyeWhite" && name !== "Face_Mouth") return;
      const moved = object.geometry.getAttribute("position");
      const source = originals[meshIndex]!;
      for (let vertex = 0; vertex < moved.count; vertex += 1) {
        const expected = displaceStudioVrmAdaptiveFacePoint(landmarks, state, new THREE.Vector3(source[vertex * 3]!, source[vertex * 3 + 1]!, source[vertex * 3 + 2]!));
        expect(moved.getX(vertex)).toBeCloseTo(expected.x, 6);
        expect(moved.getY(vertex)).toBeCloseTo(expected.y, 6);
        checked += 1;
      }
    });
    release();
    expect(checked).toBeGreaterThan(200);
  });

  it("얼굴형 적용은 얼굴 컨트롤러 배율이라 세로로 긴 프리셋일수록 눈~턱 길이가 길다", () => {
    const long = built.categories["face-shape"].entries.find((entry) => entry.id === "face-shape:long")!;
    const round = built.categories["face-shape"].entries.find((entry) => entry.id === "face-shape:round")!;
    expect(long.d.lowerFace!).toBeGreaterThan(round.d.lowerFace!);
    expect(findCharacterSlotEntry("face-shape:long")).not.toBeNull();
  });
});
