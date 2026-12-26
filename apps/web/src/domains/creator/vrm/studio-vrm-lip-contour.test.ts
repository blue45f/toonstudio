import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MToonMaterial, VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { BufferAttribute, Mesh, SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { prepareStudioVrmLipContour } from "./studio-vrm-lip-contour";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { identifyStudioVrmAttachment } from "./studio-vrm-portrait-source";

const source = { bundledUrl: "/vrm/sample.vrm" };
beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.unstubAllGlobals(); });

function original() {
  return Uint8Array.from(readFileSync(join(process.cwd(), "apps/web/public", source.bundledUrl)));
}

function parse(loader: GLTFLoader, data: Uint8Array<ArrayBuffer>) {
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  return loader.parseAsync(data.buffer, "");
}

async function load() {
  const result = await parse(new GLTFLoader().register(parser => new VRMLoaderPlugin(parser)), original());
  const vrm = result.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("루미를 불러오지 못했습니다.");
  VRMUtils.combineSkeletons(vrm.scene);
  return vrm;
}

function part(root: Object3D, name: string) {
  const result = root.getObjectByName(name);
  if (!(result instanceof SkinnedMesh)) throw new Error(name + " 메시가 없습니다.");
  return result;
}

// 입 안과 얼굴이 같은 좌표에 각각 정점을 둔 자리만 입술선이다. 색 계산에 쓴 UV와 독립적으로 검증한다.
function lipEdges(face: Mesh, mouth: Mesh) {
  const positions = face.geometry.attributes.position;
  const internal = mouth.geometry.attributes.position;
  const key = (point: Vector3) => point.toArray().map(value => Math.round(value * 1e6)).join(",");
  const inside = new Map<string, number>();
  for (let i = 0; i < internal.count; i++) inside.set(key(new Vector3().fromBufferAttribute(internal, i)), i);
  const seam = new Map<number, number>();
  for (let i = 0; i < positions.count; i++) {
    const inner = inside.get(key(new Vector3().fromBufferAttribute(positions, i)));
    if (inner !== undefined) seam.set(i, inner);
  }
  return seam;
}

function readMorphs(part: SkinnedMesh) {
  const surface = new Mesh(part.geometry, part.material);
  surface.morphTargetInfluences = part.morphTargetInfluences;
  return (i: number) => surface.getVertexPosition(i, new Vector3());
}

it("루미의 입술선 32점만 채색하며 말하거나 웃어도 입 안 경계와 일치한다", async () => {
  const vrm = await load();
  try {
    const face = part(vrm.scene, "Face_3");
    const mouth = part(vrm.scene, "Face_1");
    const seam = lipEdges(face, mouth);
    expect(seam.size).toBe(32);
    const { geometry } = face;
    const { position, normal, uv } = geometry.attributes;
    const targets = geometry.morphAttributes.position;
    const index = geometry.index;
    if (!index || !Array.isArray(face.material)) throw new Error("루미의 얼굴 재질과 삼각형이 필요합니다.");
    const [skin, outline] = face.material;
    if (!(skin instanceof MToonMaterial)) throw new Error("루미의 피부 재질이 필요합니다.");
    const map = skin.map;
    const outlineColors = outline.vertexColors;
    prepareStudioVrmPortraitSurface(vrm.scene, source);
    const color = geometry.getAttribute("color");
    expect(color).toBeInstanceOf(BufferAttribute);
    expect(skin.vertexColors).toBe(true);
    expect(skin.ignoreVertexColor).toBe(false);
    expect(skin.map).toBe(map);
    expect(outline.vertexColors).toBe(outlineColors);
    expect(mouth.geometry.getAttribute("color")).toBeUndefined();
    expect(part(vrm.scene, "Face_2").geometry.getAttribute("color")).toBeUndefined();
    expect(face.geometry).toBe(geometry);
    expect(geometry.attributes.position).toBe(position);
    expect(geometry.attributes.normal).toBe(normal);
    expect(geometry.attributes.uv).toBe(uv);
    expect(geometry.morphAttributes.position).toBe(targets);
    expect(geometry.index).toBe(index);
    const tinted = new Set<number>();
    for (let i = 0; i < color.count; i++) {
      if (color.getX(i) === 1 && color.getY(i) === 1 && color.getZ(i) === 1) continue;
      expect(color.getX(i)).toBeGreaterThan(color.getZ(i));
      expect(color.getZ(i)).toBeGreaterThan(color.getY(i));
      expect(color.getY(i)).toBeGreaterThan(0.19);
      expect(color.getY(i)).toBeLessThan(0.42);
      tinted.add(i);
    }
    expect(tinted).toEqual(new Set(seam.keys()));
    const ring: number[][] = [];
    for (let i = 0; i < index.count; i += 3) {
      const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const edge = triangle.filter(vertex => seam.has(vertex));
      if (edge.length >= 2) ring.push([...edge, ...triangle.filter(vertex => !seam.has(vertex))]);
    }
    expect(ring).toHaveLength(32);
    const manager = vrm.expressionManager;
    if (!manager) throw new Error("루미의 표정이 없습니다.");
    const outer = readMorphs(face), inner = readMorphs(mouth);
    for (const name of ["happy", "aa", "oh", "ih", "ee", "ou", "angry", "relaxed", "surprised", "sad", "blink", "neutral"]) {
      manager.resetValues();
      manager.setValue(name, 1);
      manager.update();
      expect(manager.getValue(name)).toBe(1);
      for (const [i, j] of seam) expect(outer(i).distanceTo(inner(j)), name).toBeLessThan(1e-6);
      for (const [a, b, c] of ring) {
        expect(seam.has(c)).toBe(false);
        const edge = outer(a).sub(outer(b));
        const width = edge.clone().cross(outer(c).sub(outer(b))).length() / edge.length();
        expect(width, name).toBeLessThan(0.0021);
      }
      if (name === "happy" || name === "aa") expect(outer(786).distanceTo(outer(846))).toBeGreaterThan(0.018);
    }
    prepareStudioVrmPortraitSurface(vrm.scene, source);
    expect(geometry.getAttribute("color")).toBe(color);
  } finally {
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("다른 모델과 편집·공유 중인 표면은 보정하지 않는다", async () => {
  const vrm = await load();
  try {
    const root = vrm.scene;
    const face = part(root, "Face_3");
    expect(prepareStudioVrmLipContour(root, { bundledUrl: "/vrm/Vita.vrm" })).toBe(false);
    expect(prepareStudioVrmLipContour(root, { contentHash: "sha256:invalid" })).toBe(false);
    const uv = face.geometry.attributes.uv;
    const u = uv.getX(0);
    uv.setX(0, u + 0.01);
    expect(prepareStudioVrmLipContour(root, source)).toBe(false);
    uv.setX(0, u);
    const duplicate = new Mesh(face.geometry, face.material);
    root.add(duplicate);
    expect(prepareStudioVrmLipContour(root, source)).toBe(false);
    root.remove(duplicate);
    expect(face.geometry.getAttribute("color")).toBeUndefined();
    const painted = face.geometry.attributes.position.clone();
    face.geometry.setAttribute("color", painted);
    expect(prepareStudioVrmLipContour(root, source)).toBe(false);
    expect(face.geometry.getAttribute("color")).toBe(painted);
  } finally {
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("배경 장면으로 넘어온 원본 첨부는 같은 입술선을 쓰며 파일명만 같은 수정본은 제외한다", async () => {
  const bytes = original();
  const verifiedSha256 = await identifyStudioVrmAttachment(bytes.buffer);
  if (!verifiedSha256) throw new Error("루미의 원본 바이트를 확인하지 못했습니다.");
  const loader = await createStudioBg3dGltfLoader({ materialBackend: "webgl", verifiedSha256 });
  const { scene } = await parse(loader, bytes);
  try {
    const face = part(scene, "Face_3");
    expect(face.geometry.getAttribute("color").getX(846)).toBeCloseTo(0.44);
    expect(prepareStudioVrmLipContour(scene, { contentHash: verifiedSha256 })).toBe(false);
    bytes[bytes.length - 1] ^= 1;
    expect(await identifyStudioVrmAttachment(bytes.buffer)).toBeUndefined();
  } finally {
    VRMUtils.deepDispose(scene);
  }
});
