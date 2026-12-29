import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { afterEach, describe, expect, it } from "vitest";

import { createStudioBg3dEditableThreeClone, disposeStudioBg3dThreeResources } from "../workspace/background-3d-model";
import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { isStageFaceLayer } from "./studio-stage-face-binding";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { prepareStageIrisSurface } from "./studio-stage-iris-surface";
import { collectStudioBg3dThreeMorphTargets } from "./studio-background-3d-rig";
import { resolveStageFaceSupport } from "./studio-stage-character-controls";
import { WEBTOON_STAGE_CAST, webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

const roots: Object3D[] = [];
afterEach(() => { disposeStudioBg3dThreeResources(roots.splice(0)); });

async function parse(name: WebtoonStageActor, profile: "desktop" | "mobile", verified = true) {
  const entry = webtoonStageModel(name, profile);
  const bytes = Uint8Array.from(readFileSync(new URL("../../../../public" + entry.assetUrl, import.meta.url)));
  const hash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  expect(hash).toBe("sha256:" + entry.sha256);
  const loader = await createStudioBg3dGltfLoader({
    materialBackend: profile === "desktop" ? "webgpu" : "webgl", verifiedSha256: verified ? hash : undefined,
  });
  loader.setMeshoptDecoder(MeshoptDecoder);
  // Node에서는 이미지만 대체한다. 두 프로필의 원본 파일과 실제 파서·바인드 행렬을 그대로 쓴다.
  loader.register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new Texture() }));
  const { scene } = await loader.parseAsync(bytes.buffer, "");
  roots.push(scene);
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("배역의 피부 메시가 없어요.");
  return { scene, mesh, hash };
}

function inspectTriangles(mesh: SkinnedMesh) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const head = mesh.skeleton.bones.findIndex(bone => bone.name === "mixamorigHead");
  const targets = mesh.geometry.morphAttributes.position;
  const index = mesh.geometry.getIndex();
  if (!targets || (targets.length !== 4 && targets.length !== 2) || !index) throw new Error("표정 검사용 정점과 면이 필요해요.");
  const changed = new Uint8Array(position.count);
  let outside = 0, mismatch = 0, lips = 0, brows = 0;
  const positive = new Vector3(), negative = new Vector3();
  for (let i = 0; i < position.count; i += 1) {
    for (let j = 0; j < targets.length; j += 2) {
      positive.fromBufferAttribute(targets[j], i);
      negative.fromBufferAttribute(targets[j + 1], i);
      if (positive.distanceToSquared(negative.negate()) !== 0) mismatch += 1;
      if (!positive.lengthSq()) continue;
      changed[i] |= j === 0 ? 1 : 2;
      if (j === 0) lips += 1;
      else brows += 1;
      let weight = 0;
      for (let k = 0; k < 4; k += 1) {
        if (skinIndex.getComponent(i, k) === head) weight += skinWeight.getComponent(i, k);
      }
      if (!(weight > 0.05)) outside += 1;
    }
  }
  expect({ outside, mismatch }).toEqual({ outside: 0, mismatch: 0 });
  expect(lips).toBeGreaterThanOrEqual(83);
  if (targets.length === 4) expect(brows).toBeGreaterThanOrEqual(8);
  else expect(brows).toBe(0);

  // 두 감정 축이 겹치지 않으면 한 삼각형의 원래 법선 방향 투영 면적은 강도 t의 이차식이다.
  // -1, 0, 1과 내부의 극점을 모두 검사해 중간 강도에서도 얼굴 면이 뒤집히지 않는지 확인한다.
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const da = new Vector3(), db = new Vector3(), dc = new Vector3();
  const normal = new Vector3(), scratch = new Vector3();
  let lowest = 1, touched = 0, shared = 0;
  for (let offset = 0; offset < index.count; offset += 3) {
    const i = index.getX(offset), j = index.getX(offset + 1), k = index.getX(offset + 2);
    const axis = changed[i] | changed[j] | changed[k];
    if (axis === 0) continue;
    if (axis === 3) { shared += 1; continue; }
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, j).sub(a);
    c.fromBufferAttribute(position, k).sub(a);
    normal.crossVectors(b, c);
    const square = normal.lengthSq();
    if (!square) continue;
    const displacement = targets[axis === 1 ? 0 : 2];
    da.fromBufferAttribute(displacement, i);
    db.fromBufferAttribute(displacement, j).sub(da);
    dc.fromBufferAttribute(displacement, k).sub(da);
    const slope = (normal.dot(scratch.crossVectors(db, c)) + normal.dot(scratch.crossVectors(b, dc))) / square;
    const curve = normal.dot(scratch.crossVectors(db, dc)) / square;
    lowest = Math.min(lowest, 1 + curve - Math.abs(slope));
    if (curve > 0 && Math.abs(slope) < 2 * curve) lowest = Math.min(lowest, 1 - slope * slope / (4 * curve));
    touched += 1;
  }
  expect(shared).toBe(0);
  expect(touched).toBeGreaterThan(10);
  expect(lowest).toBeGreaterThan(0.44);
}

describe.each(["desktop", "mobile"] as const)("배역별 표정 · %s", profile => {
  it.each(["yugyeom", "hyeonju", "dohun", "harim", "kyohan-ink", "haeri", "sian"] as const)(
    "%s의 입술만 선명하게 하고 손·의상·투명도는 한 번도 바꾸지 않는다", async name => {
      const { scene, mesh, hash } = await parse(name, profile, false);
      prepareStageHandSurface(scene, hash);
      const { color } = mesh.geometry.attributes;
      const before = color.array.slice();
      prepareStageFaceOffsets(scene, hash);
      const smile = mesh.geometry.morphAttributes.position[0];
      let shaded = 0, outside = 0, alpha = 0;
      for (let i = 0; i < color.count; i++) {
        const p = 4 * i;
        if (color.array[p + 3] !== before[p + 3]) alpha++;
        if (color.array[p] === before[p] && color.array[p + 1] === before[p + 1] && color.array[p + 2] === before[p + 2]) continue;
        shaded++;
        if (!smile.getX(i) && !smile.getY(i) && !smile.getZ(i)) outside++;
      }
      expect({ outside, alpha }).toEqual({ outside: 0, alpha: 0 });
      if (name === "sian") expect(shaded).toBe(0);
      else expect(shaded).toBeGreaterThan(4);
      const applied = color.array.slice();
      prepareStageFaceOffsets(scene, hash);
      expect(Buffer.compare(Buffer.from(applied), Buffer.from(color.array))).toBe(0);
    },
  );
  it("검증된 교한만 로더에서 손·표정과 함께 홍채를 한 번 준비한다", async () => {
    const { scene, mesh, hash } = await parse("kyohan-ink", profile, false);
    const loaded = await parse("kyohan-ink", profile);
    const surface = (skin: SkinnedMesh) => {
      const { position, normal, color } = skin.geometry.attributes;
      return createHash("sha256").update(position.array).update(normal.array).update(color.array).digest("hex");
    };
    prepareStageHandSurface(scene, hash);
    prepareStageFaceOffsets(scene, hash);
    const ready = surface(loaded.mesh);
    expect(surface(mesh)).not.toBe(ready);
    prepareStageIrisSurface(scene, hash);
    expect(surface(mesh)).toBe(ready);
    prepareStageIrisSurface(loaded.scene, hash);
    expect(surface(loaded.mesh)).toBe(ready);
  });
  it.each(WEBTOON_STAGE_CAST)("%s의 두 표정 축에서 입과 눈썹 바깥의 정점을 보존한다", async name => {
    const { scene, mesh, hash } = await parse(name, profile);
    const targets = collectStudioBg3dThreeMorphTargets(scene);
    const withBrows = !["kyohan-ink", "hyeon", "taekyung", "minjun"].includes(name);
    expect(targets.map(target => target.name)).toEqual(["facs:mouthSmile", "facs:mouthFrown",
      ...(withBrows ? ["facs:browInnerUp", "facs:browDown"] : [])]);
    expect(mesh.morphTargetInfluences).toEqual(withBrows ? [0, 0, 0, 0] : [0, 0]);
    expect(mesh.geometry.morphTargetsRelative).toBe(true);
    const attributes = mesh.geometry.morphAttributes.position;
    prepareStageFaceOffsets(scene, hash);
    expect(mesh.geometry.morphAttributes.position).toBe(attributes);
    inspectTriangles(mesh);
    const support = resolveStageFaceSupport(targets, hash);
    const frown = (mood: string) => support.presets.find(({ preset }) => preset.id === mood)
      ?.weights.find(({ key }) => key === "mesh-0:target-1")?.weight;
    expect(frown("sorrow")).toBe(1);
    expect(frown("angry")).toBe(!withBrows ? undefined : name === "sian" || name === "hajun" ? 0.32 : 0.55);
    expect(resolveStageFaceSupport(targets).presets.find(({ preset }) => preset.id === "sorrow")
      ?.weights.find(({ key }) => key === "mesh-0:target-1")?.weight).toBe(0.65);
    expect(support.fields.map(item => item.field)).toEqual(withBrows ? ["innerBrow", "mouth"] : ["mouth"]);
    expect(support.presets.map(item => item.preset.id)).toEqual(withBrows ? ["neutral", "joy", "angry", "sorrow"] : ["neutral", "joy", "sorrow"]);
  });
});

const expression = { enabled: true, weight: 1, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.95 }] } as const;

it("공유 원본과 다른 인물을 유지하며 한 명에게만 표정을 적용하고 기본으로 되돌린다", async () => {
  const { scene, mesh } = await parse("sian", "mobile");
  const clone = await createStudioBg3dEditableThreeClone(scene);
  const twin = await createStudioBg3dEditableThreeClone(scene);
  try {
    expect(isStageFaceLayer(scene, expression)).toBe(true);
    expect(isStageFaceLayer(scene, { ...expression, targets: [{ targetKey: "mesh-0:target-4", weightOffset: 1 }] })).toBe(false);
    const first = clone.root.getObjectByProperty("isSkinnedMesh", true);
    const other = twin.root.getObjectByProperty("isSkinnedMesh", true);
    if (!(first instanceof SkinnedMesh) || !(other instanceof SkinnedMesh)) throw new Error("복제한 배역이 없어요.");
    expect(first.geometry.morphAttributes.position).toBe(mesh.geometry.morphAttributes.position);
    clone.morphController.applyFromRestWeights(expression);
    expect(first.morphTargetInfluences).toEqual([0.95, 0, 0, 0]);
    expect(mesh.morphTargetInfluences).toEqual([0, 0, 0, 0]);
    expect(other.morphTargetInfluences).toEqual([0, 0, 0, 0]);
    clone.morphController.applyFromRestWeights(undefined);
    expect(first.morphTargetInfluences).toEqual([0, 0, 0, 0]);
  } finally { clone.dispose(); twin.dispose(); }
});

it("사용자 파일·다른 해상도·기존 표정이 있는 모델은 원본대로 둔다", async () => {
  const { scene, mesh, hash } = await parse("seoyun", "mobile", false);
  const own = mesh.geometry.getAttribute("position");
  for (const value of [hash.slice(7), "sha256:" + webtoonStageModel("seoyun", "desktop").sha256,
    "sha256:" + webtoonStageModel("station", "mobile").sha256]) prepareStageFaceOffsets(scene, value);
  expect(mesh.geometry.morphAttributes.position).toBeUndefined();
  expect(isStageFaceLayer(scene, expression)).toBe(false);
  mesh.geometry.morphAttributes.position = [own.clone()];
  mesh.updateMorphTargets();
  prepareStageFaceOffsets(scene, hash);
  expect(mesh.morphTargetInfluences).toEqual([0]);
  expect(mesh.geometry.attributes.position).toBe(own);
  expect(isStageFaceLayer(scene, expression)).toBe(false);
});
