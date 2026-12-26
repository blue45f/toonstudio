import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Box3, Ray, SkinnedMesh, Texture, Triangle, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { studioVrmFistRig } from "./studio-vrm-fist-rig";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { identifyStudioVrmAttachment } from "./studio-vrm-portrait-source";
import { prepareStudioVrmWristSurface } from "./studio-vrm-wrist-surface";

import type { BufferGeometry } from "three";

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.unstubAllGlobals(); });

async function loadBody(file: string) {
  const bundledUrl = "/vrm/toonstudio-hero-v1/" + file + ".vrm";
  const bytes = readFileSync(join(process.cwd(), "apps/web/public", bundledUrl));
  const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const loader = new GLTFLoader();
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const mesh = scene.getObjectByName("TS_Body");
  if (!(mesh instanceof SkinnedMesh)) throw new Error("캐릭터의 스킨 바디가 필요합니다.");
  return { scene, mesh, bundledUrl, contentHash };
}

function sameBytes(a: ArrayBufferView, b: ArrayBufferView) {
  const bytes = (value: ArrayBufferView) => new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return Buffer.compare(bytes(a), bytes(b)) === 0;
}

// UV의 서로 다른 정점이 실제로 한 위치에서 이어지는지 삼각형의 공간 좌표로 검사한다.
function openWristEdges(mesh: SkinnedMesh, geometry: BufferGeometry, side: "Left" | "Right") {
  const joint = (name: string) => {
    const id = mesh.skeleton.bones.findIndex(bone => bone.name.endsWith(side + name));
    if (id < 0) throw new Error("손목과 중지 관절이 필요합니다.");
    return mesh.skeleton.boneInverses[id].clone().invert().elements[12];
  };
  const wrist = joint("Hand");
  const reach = Math.abs(joint("HandMiddle1") - wrist) * 0.27;
  const position = geometry.getAttribute("position");
  const index = geometry.index;
  if (!index) throw new Error("바디의 삼각형 순서가 필요합니다.");
  const keys = new Map<number, string>();
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(position.getX(i) - wrist) < reach) {
      keys.set(i, [position.getX(i), position.getY(i), position.getZ(i)].join(","));
    }
  }
  const counts = new Map<string, number>();
  for (let corner = 0; corner < index.count; corner += 3) {
    for (let j = 0; j < 3; j++) {
      const a = keys.get(index.getX(corner + j));
      const b = keys.get(index.getX(corner + (j + 1) % 3));
      if (!a || !b) continue;
      const edge = a < b ? a + "|" + b : b + "|" + a;
      counts.set(edge, (counts.get(edge) ?? 0) + 1);
    }
  }
  return [...counts.values()].filter(count => count !== 2).length;
}

function triangles(geometry: BufferGeometry, selected?: ReadonlySet<number>) {
  const position = geometry.getAttribute("position");
  const index = geometry.index;
  if (!index) throw new Error("삼각형 순서가 필요합니다.");
  const result = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (selected && !selected.has(a) && !selected.has(b) && !selected.has(c)) continue;
    const face = new Triangle();
    face.a.fromBufferAttribute(position, a);
    face.b.fromBufferAttribute(position, b);
    face.c.fromBufferAttribute(position, c);
    const bounds = new Box3().setFromPoints([face.a, face.b, face.c]);
    result.push({ id: i / 3, face, bounds });
  }
  return result;
}

// 소맷단을 관통한 바디 면을 센다. 서로 맞닿은 경계와 연장선 위의 교점은 제외한다.
function cuffCrossings(body: BufferGeometry, selected: ReadonlySet<number>, cuff: ReturnType<typeof triangles>) {
  const ray = new Ray();
  const hit = new Vector3();
  function pierces(a: Vector3, b: Vector3, face: Triangle) {
    ray.origin.copy(a);
    ray.direction.subVectors(b, a).normalize();
    if (!ray.intersectTriangle(face.a, face.b, face.c, false, hit)) return false;
    const distance = a.distanceToSquared(hit);
    return distance > 0 && distance < a.distanceToSquared(b);
  }
  function crosses(a: Triangle, b: Triangle) {
    return pierces(a.a, a.b, b) || pierces(a.b, a.c, b) || pierces(a.c, a.a, b);
  }
  return triangles(body, selected).filter(({ face, bounds }) => cuff.some(other =>
    bounds.intersectsBox(other.bounds) && (crosses(face, other.face) || crosses(other.face, face)),
  )).map(item => item.id);
}

it.each([
  { file: "academy-female-blazer", changed: [160, 160], gaps: [14, 14] },
  { file: "academy-male", changed: [120, 120], gaps: [14, 14] },
  { file: "action-hunter", changed: [122, 122], gaps: [16, 16] },
  { file: "chibi-mascot", changed: [145, 134], gaps: [42, 32] },
  { file: "romance-female", changed: [164, 164], gaps: [12, 12] },
  { file: "romance-male", changed: [164, 164], gaps: [12, 12] },
  { file: "rofan-duke", changed: [164, 164], gaps: [12, 12] },
  { file: "rofan-empress", changed: [204, 204], gaps: [12, 12] },
])("$file 양손의 손목 틈만 닫고 손가락과 원고의 원래 좌표를 유지한다", async ({ file, changed, gaps }) => {
  const { scene, mesh, bundledUrl, contentHash } = await loadBody(file);
  const { geometry: original, skeleton, material } = mesh;
  const initial = original.getAttribute("position").array.slice();
  const sides = ["Left", "Right"] as const;
  expect(sides.map(side => openWristEdges(mesh, original, side))).toEqual(gaps);

  prepareStudioVrmWristSurface(scene, { bundledUrl });
  const corrected = mesh.geometry;
  expect(corrected).not.toBe(original);
  expect(sides.map(side => openWristEdges(mesh, corrected, side))).toEqual([0, 0]);
  expect(mesh.skeleton).toBe(skeleton);
  expect(mesh.material).toBe(material);
  expect(corrected.groups).toEqual(original.groups);
  expect(corrected.morphAttributes).toEqual(original.morphAttributes);
  if (!corrected.index || !original.index) throw new Error("보정 전후의 삼각형 순서가 필요합니다.");
  expect(sameBytes(corrected.index.array, original.index.array)).toBe(true);
  expect(sameBytes(original.getAttribute("position").array, initial)).toBe(true);
  for (const name of ["skinIndex", "skinWeight", "uv", "normal"]) {
    expect(sameBytes(corrected.getAttribute(name).array, original.getAttribute(name).array)).toBe(true);
  }

  const position = corrected.getAttribute("position");
  const joints = original.getAttribute("skinIndex");
  const weights = original.getAttribute("skinWeight");
  const perHand = [new Set<number>(), new Set<number>()];
  const bones = new Set<string>();
  const expected = [];
  for (let i = 0; i < position.count; i++) {
    const offset = i * 3;
    const x = initial[offset], y = initial[offset + 1], z = initial[offset + 2];
    if (position.getX(i) === x && position.getY(i) === y && position.getZ(i) === z) continue;
    perHand[x > 0 ? 0 : 1].add(i);
    expected.push(i, x, y, z);
    for (let slot = 0; slot < weights.itemSize; slot++) {
      if (weights.getComponent(i, slot) === 0) continue;
      bones.add(skeleton.bones[joints.getComponent(i, slot)].name);
    }
  }
  expect(perHand.map(indices => indices.size)).toEqual(changed);
  for (const name of bones) expect(name).toMatch(/(?:Left|Right)(?:Hand|ForeArm)$/u);
  if (file === "rofan-duke" || file === "romance-male") {
    const sleeve = scene.getObjectByName("TS_HeroGar_dress-shirt_trim");
    if (!(sleeve instanceof SkinnedMesh)) throw new Error("셔츠 소맷단이 필요합니다.");
    const cuff = triangles(sleeve.geometry);
    for (const indices of perHand) {
      const before = cuffCrossings(original, indices, cuff);
      const after = cuffCrossings(corrected, indices, cuff);
      expect(before).toHaveLength(4);
      expect(after.length).toBeLessThanOrEqual(2);
      expect(after.filter(face => !before.includes(face))).toEqual([]);
    }
  }
  expect(studioVrmAuthoringPositionRows(original)).toBeUndefined();
  expect(studioVrmAuthoringPositionRows(corrected)).toEqual(new Float32Array(expected));
  prepareStudioVrmWristSurface(scene, { contentHash });
  expect(mesh.geometry).toBe(corrected);
});

it("확인된 파일 해시만으로도 보정하고, 같은 이름의 다른 원본과 수정된 위치는 거부한다", async () => {
  const { scene, mesh, bundledUrl, contentHash } = await loadBody("academy-male");
  const original = mesh.geometry;
  prepareStudioVrmWristSurface(scene, { bundledUrl: "https://example.org" + bundledUrl });
  prepareStudioVrmWristSurface(scene, { contentHash: "sha256:" + "0".repeat(64) });
  prepareStudioVrmWristSurface(scene, { bundledUrl: "/vrm/toonstudio-hero-v1/academy-female-blazer.vrm" });
  expect(mesh.geometry).toBe(original);
  const position = original.getAttribute("position");
  const x = position.getX(0);
  position.setX(0, x + 0.001);
  prepareStudioVrmWristSurface(scene, { bundledUrl });
  prepareStudioVrmWristSurface(scene, { contentHash });
  expect(mesh.geometry).toBe(original);
  position.setX(0, x);
  prepareStudioVrmWristSurface(scene, { contentHash });
  expect(mesh.geometry).not.toBe(original);
  expect(studioVrmAuthoringPositionRows(mesh.geometry)).toBeDefined();
});

it.each(["chibi-mascot", "academy-male", "academy-female-blazer"])("첨부한 %s의 원본만 모델에 맞는 손 보정을 쓴다", async (file) => {
  const { scene, mesh, bundledUrl, contentHash } = await loadBody(file);
  const bytes = Uint8Array.from(readFileSync(join(process.cwd(), "apps/web/public", bundledUrl)));
  const verified = await identifyStudioVrmAttachment(bytes.buffer);
  expect(verified).toBe(contentHash);
  if (!verified) throw new Error("첨부한 기본 인물을 식별할 수 없습니다.");
  expect(studioVrmFistRig(mesh.geometry)).toBeUndefined();
  prepareStudioVrmPortraitSurface(scene, { contentHash: verified });
  expect(studioVrmFistRig(mesh.geometry)).toBe(file === "chibi-mascot" ? "chibi" : "regular");
  bytes[0] = 0;
  expect(await identifyStudioVrmAttachment(bytes.buffer)).toBeUndefined();
  expect(await identifyStudioVrmAttachment(bytes.buffer.slice(0, 24))).toBeUndefined();
  mesh.geometry.getAttribute("position").needsUpdate = true;
  expect(studioVrmFistRig(mesh.geometry)).toBeUndefined();
});
