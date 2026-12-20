import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { BoxGeometry, Mesh, MeshStandardMaterial, SkinnedMesh, Texture, type Object3D } from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { afterEach, describe, expect, it } from "vitest";

import { createStudioBg3dImplicitMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import { createStudioBg3dEditableThreeClone, disposeStudioBg3dThreeResources } from "../workspace/background-3d-model";
import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { collectStudioBg3dMaterialSlots } from "./studio-bg3d-material-slots";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { STUDIO_STAGE_ALL_ACTOR_ENTRIES } from "./studio-stage-actor-catalog";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { WEBTOON_STAGE_CAST, webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

const roots: Object3D[] = [];
afterEach(() => { disposeStudioBg3dThreeResources(roots.splice(0)); });

function skin(root: Object3D) {
  const mesh = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh) || !(mesh.material instanceof MeshStandardMaterial)) throw new Error("배역의 피부 재질이 필요합니다.");
  return { mesh, material: mesh.material };
}

function colors(mesh: SkinnedMesh) {
  const color = mesh.geometry.attributes.color;
  if (!color || !color.normalized || color.itemSize !== 4 || !(color.array instanceof Uint8Array)) throw new Error("RGBA 정점색이 없습니다.");
  return color.array;
}

function inspectHands(mesh: SkinnedMesh, before: Uint8Array) {
  const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
  const after = colors(mesh);
  const joints = mesh.skeleton.bones.map(bone => /(Left|Right)Hand(?:(Thumb|Index|Middle|Ring|Pinky)([1-4]))?$/u.exec(bone.name));
  const changed = new Set<string>(), tones = new Set<number>();
  let outside = 0, alpha = 0;
  for (let i = 0; i < position.count; i++) {
    const base = 4 * i;
    if (before[base + 3] !== after[base + 3]) alpha++;
    if (before[base] === after[base] && before[base + 1] === after[base + 1] && before[base + 2] === after[base + 2]) continue;
    let hand = 0;
    for (let k = 0; k < 4; k++) {
      const joint = joints[skinIndex.getComponent(i, k)];
      if (!joint) continue;
      const weight = skinWeight.getComponent(i, k);
      hand += weight;
      if (weight > 0.5 && joint[2]) changed.add(joint[0]);
    }
    if (hand < 0.5) outside++;
    tones.add(before[base + 1] - after[base + 1]);
  }
  expect({ outside, alpha }).toEqual({ outside: 0, alpha: 0 });
  expect(changed.size).toBe(30);
  expect(tones.size).toBeGreaterThan(20);
}

describe.each(["desktop", "mobile"] as const)("웹툰 배역의 손 명암 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 손가락 30마디에 음영을 넣고 손 밖의 색과 스킨을 보존한다", async name => {
    const { root, entry } = await loadStageActor(name, profile);
    roots.push(root);
    const { mesh, material } = skin(root);
    const { position, normal, uv, skinIndex, skinWeight, color } = mesh.geometry.attributes;
    const before = color ? colors(mesh).slice() : new Uint8Array(position.count * 4).fill(255);
    const hash = "sha256:" + entry.sha256;
    prepareStageHandSurface(root, hash);
    expect(material.vertexColors).toBe(true);
    inspectHands(mesh, before);
    for (const [key, attr] of Object.entries({ position, normal, uv, skinIndex, skinWeight })) {
      expect(mesh.geometry.getAttribute(key)).toBe(attr);
    }
    const once = colors(mesh).slice();
    prepareStageHandSurface(root, hash);
    expect(Buffer.from(colors(mesh)).equals(once)).toBe(true);
  });
});

it("외부 파일과 VRM·배경 해시는 거르고 손가락이 빠진 골격도 수정하지 않는다", async () => {
  const { root, entry } = await loadStageActor("sian", "mobile");
  roots.push(root);
  const { mesh, material } = skin(root);
  const vrm = STUDIO_STAGE_ALL_ACTOR_ENTRIES.filter(item => item.kind === "vrm-character");
  expect(vrm.length).toBeGreaterThan(0);
  for (const hash of [entry.sha256, "sha256:" + "0".repeat(64), "sha256:" + webtoonStageModel("station", "mobile").sha256,
    ...vrm.map(item => "sha256:" + item.sha256)]) {
    prepareStageHandSurface(root, hash);
  }
  const finger = mesh.skeleton.bones.find(bone => bone.name.endsWith("LeftHandIndex3"));
  if (!finger) throw new Error("검지 마디가 없습니다.");
  const name = finger.name;
  finger.name = "기타";
  prepareStageHandSurface(root, "sha256:" + entry.sha256);
  expect(mesh.geometry.hasAttribute("color")).toBe(false);
  expect(material.vertexColors).toBe(false);
  finger.name = name;
  prepareStageHandSurface(root, "sha256:" + entry.sha256);
  expect(material.vertexColors).toBe(true);
});

it("원래 정점마다 달랐던 알파를 손가락까지 그대로 유지한다", async () => {
  const { root, entry } = await loadStageActor("seoyun", "mobile");
  roots.push(root);
  const { mesh } = skin(root);
  const rgba = colors(mesh);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = (i >> 2) % 256;
  const before = rgba.slice();
  prepareStageHandSurface(root, "sha256:" + entry.sha256);
  inspectHands(mesh, before);
});

interface Surface { root: Object3D; hash: string }

async function parse(name: WebtoonStageActor, materialBackend: "webgl" | "webgpu", verified: boolean) {
  const entry = webtoonStageModel(name, "mobile");
  const bytes = Uint8Array.from(readFileSync(new URL("../../../../public" + entry.assetUrl, import.meta.url)));
  const hash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  expect(hash).toBe("sha256:" + entry.sha256);
  const loader = await createStudioBg3dGltfLoader({ materialBackend, verifiedSha256: verified ? hash : undefined });
  // Node에서는 WebP 디코딩만 대체하고 원본 바이트, 스킨, 재질과 실제 파싱 순서는 유지한다.
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new Texture() }));
  const { scene: root } = await loader.parseAsync(bytes.buffer, "");
  roots.push(root);
  return { root, hash, ...skin(root) };
}

it.each(["webgl", "webgpu"] as const)("%s 공통 로더는 검증된 원본만 보정하고 복제해도 짙어지지 않는다", async backend => {
  const raw = await parse("sian", backend, false);
  expect(raw.mesh.geometry.hasAttribute("color")).toBe(false);
  expect(raw.material.vertexColors).toBe(false);
  const actor = await parse("sian", backend, true);
  const once = colors(actor.mesh).slice();
  expect(once.some(v => v < 230)).toBe(true);
  const clone = await createStudioBg3dEditableThreeClone(actor.root);
  try {
    clone.applyMaterialOverride(undefined);
    const { mesh, material } = skin(clone.root);
    expect(mesh.geometry).toBe(actor.mesh.geometry);
    expect(material).not.toBe(actor.material);
    expect(material.vertexColors).toBe(true);
    prepareStageHandSurface(clone.root, actor.hash);
    expect(Buffer.from(colors(mesh)).equals(once)).toBe(true);
  } finally { clone.dispose(); }
});

async function paint(target: Surface, source: Surface) {
  const [slot] = collectStudioBg3dMaterialSlots(target.root);
  const [origin] = collectStudioBg3dMaterialSlots(source.root);
  if (!slot || !origin) throw new Error("표면 재질을 찾을 수 없습니다.");
  const definition = createStudioBg3dImplicitMaterialDefinition({ attachmentHash: source.hash, materialKey: origin.materialKey });
  const clone = await createStudioBg3dEditableThreeClone(target.root);
  try {
    const applied = applyStudioBg3dSurfaceMaterials({
      root: clone.root, sourceRoot: target.root, attachmentHash: target.hash,
      bindings: [{ surfaceId: slot.surfaceId, materialId: definition.id }],
      editing: { version: 1, definitions: [definition] }, sources: new Map([[source.hash, source.root]]), images: new Map(),
    });
    try {
      const mesh = clone.root.getObjectByProperty("isMesh", true);
      if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) throw new Error("편집한 재질이 없습니다.");
      return mesh.material.vertexColors;
    } finally { applied.dispose(); }
  } finally { clone.dispose(); }
}

it("다른 재질을 칠해도 손 명암은 유지하고 소품에는 원본의 정점색 요구 사항만 전달한다", async () => {
  const added = await parse("sian", "webgl", true);
  const authored = await parse("seoyun", "webgl", true);
  const prop = { root: new Mesh(new BoxGeometry(), new MeshStandardMaterial()), hash: "sha256:" + "0".repeat(64) };
  roots.push(prop.root);
  await expect(paint(added, prop)).resolves.toBe(true);
  await expect(paint(authored, prop)).resolves.toBe(true);
  await expect(paint(prop, added)).resolves.toBe(false);
  await expect(paint(prop, authored)).rejects.toThrow(/정점 색상/u);
  await expect(paint(added, authored)).rejects.toThrow(/정점 색상/u);
});
