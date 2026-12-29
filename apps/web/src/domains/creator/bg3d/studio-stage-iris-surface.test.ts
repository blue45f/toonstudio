import { createHash } from "node:crypto";
import { Raycaster, SkinnedMesh, Vector3, type BufferGeometry } from "three";
import { expect, it } from "vitest";

import { disposeStudioBg3dThreeResources } from "../workspace/background-3d-model";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { prepareStageIrisSurface } from "./studio-stage-iris-surface";
import { stageWebtoonEyeOffset } from "./studio-stage-webtoon-eyes";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

// 원본의 머리 관절을 기준으로 직접 잰 양쪽 동공의 중심(mm).
const pupils = [[-49, 38.8], [35.9, 37.1]] as const;

function samplePupils(mesh: SkinnedMesh, head: Vector3) {
  const color = mesh.geometry.getAttribute("color");
  const brightness = (i: number) => (color.getX(i) + color.getY(i) + color.getZ(i)) / 3;
  return pupils.flatMap(([x, y]) => [0, -25, 25].map(angle => {
    const target = new Vector3(x, y, 79).multiplyScalar(0.001).add(head);
    const direction = new Vector3(Math.tan(angle * Math.PI / 180), 0, -1).normalize();
    const ray = new Raycaster(target.addScaledVector(direction, -0.5), direction);
    const [hit] = ray.intersectObject(mesh, false);
    const label = `눈 x=${x}mm · ${angle}°`;
    if (!hit?.face || !hit.barycoord) throw new Error(label + "에서 눈 표면을 찾지 못했어요.");
    // 텍스처를 제외한 실제 스킨에서 맨 앞에 보이는 삼각형의 정점색을 보간한다.
    const { a, b, c } = hit.face, weights = hit.barycoord;
    const light = brightness(a) * weights.x + brightness(b) * weights.y + brightness(c) * weights.z;
    return { label, angle, light, depth: (hit.point.z - head.z) * 1000 };
  }));
}

function surfaceHash(mesh: SkinnedMesh, includeAppearance: boolean) {
  const { attributes, index, morphAttributes } = mesh.geometry;
  if (!index || !morphAttributes.position) throw new Error("교한의 삼각형과 입 표정이 필요해요.");
  const stored = [index, attributes.uv, attributes.skinIndex, attributes.skinWeight, ...morphAttributes.position];
  if (includeAppearance) stored.push(attributes.position, attributes.normal, attributes.color);
  const hash = createHash("sha256").update(JSON.stringify([
    mesh.geometry.morphTargetsRelative, mesh.morphTargetDictionary, mesh.morphTargetInfluences,
  ]));
  for (const attr of stored) {
    hash.update(JSON.stringify([attr.name, attr.itemSize, attr.count, attr.normalized]));
    hash.update(attr.array);
  }
  return hash.digest("hex");
}

it.each(["desktop", "mobile"] as const)("교한 · %s에서 양쪽 동공이 정면과 사선 모두 눈 앞면에 남는다", async profile => {
  const { root, entry } = await loadStageActor("kyohan-ink", profile);
  try {
    const hash = "sha256:" + entry.sha256;
    prepareStageHandSurface(root, hash);
    prepareStageFaceOffsets(root, hash);
    root.updateMatrixWorld(true);
    const mesh = root.getObjectByProperty("isSkinnedMesh", true);
    const bone = root.getObjectByName("mixamorigHead");
    if (!(mesh instanceof SkinnedMesh) || !bone) throw new Error("교한의 스킨과 머리 관절이 필요해요.");
    const head = bone.getWorldPosition(new Vector3());
    const geometry: BufferGeometry = mesh.geometry;
    const count = profile === "desktop" ? 55187 : 32652;
    expect(geometry.getAttribute("position").count).toBe(count);
    expect(geometry.morphAttributes.position?.map(attr => attr.name)).toEqual(["facs:mouthSmile", "facs:mouthFrown"]);
    const original = surfaceHash(mesh, true);
    const other = webtoonStageModel("kyohan-ink", profile === "desktop" ? "mobile" : "desktop");
    for (const wrong of [entry.sha256, "sha256:" + other.sha256, "sha256:" + "0".repeat(64)]) {
      prepareStageIrisSurface(root, wrong);
      expect(surfaceHash(mesh, true)).toBe(original);
    }
    const fixed = surfaceHash(mesh, false);
    const positions = geometry.getAttribute("position").array.slice();
    const colors = geometry.getAttribute("color").array.slice();
    const before = samplePupils(mesh, head);
    prepareStageIrisSurface(root, hash);
    expect(mesh.geometry).toBe(geometry);
    expect(surfaceHash(mesh, false)).toBe(fixed);
    const { position, color } = geometry.attributes;
    expect([position.count, color.count, color.itemSize]).toEqual([count, count, 4]);
    const after = samplePupils(mesh, head);
    const eyeOffset = stageWebtoonEyeOffset(hash)?.multiplyScalar(1000);
    if (!eyeOffset) throw new Error("시선 조절을 위한 두 눈의 중심이 필요해요.");
    const centerDepth = after.filter(hit => hit.angle === 0).reduce((sum, hit) => sum + hit.depth / 2, 0);
    const midpoint = new Vector3((pupils[0][0] + pupils[1][0]) / 2, (pupils[0][1] + pupils[1][1]) / 2, centerDepth);
    expect(eyeOffset.distanceTo(midpoint)).toBeLessThan(1);
    after.forEach(({ angle, depth, light, label }, i) => {
      if (!angle) expect(Math.abs(before[i].depth - 55), label).toBeLessThan(5);
      expect(Math.abs(depth - 79), label).toBeLessThan(angle ? 4 : 3);
      expect(before[i].light, label).toBeGreaterThan(0.9);
      expect(light, label).toBeLessThanOrEqual(before[i].light * (angle ? 0.65 : 0.4));
    });

    // 달라진 정점만 원래 스킨 좌표로 돌려 입술·손·옷의 수정과 눈 밖으로 번지는 음영을 검사한다.
    let outside = 0, alpha = 0;
    const point = new Vector3();
    for (let i = 0; i < count; i++) {
      const p = 3 * i, c = 4 * i;
      if (colors[c + 3] !== color.array[c + 3]) alpha++;
      if (positions[p] === position.array[p] && positions[p + 1] === position.array[p + 1] && positions[p + 2] === position.array[p + 2]
        && colors[c] === color.array[c] && colors[c + 1] === color.array[c + 1] && colors[c + 2] === color.array[c + 2]) continue;
      mesh.applyBoneTransform(i, point.fromArray(positions, p)).applyMatrix4(mesh.matrixWorld).sub(head).multiplyScalar(1000);
      if (point.z < 39 || point.z > 73 || !pupils.some(([x, y]) => Math.hypot(point.x - x, point.y - y) <= 20)) outside++;
    }
    expect({ outside, alpha }).toEqual({ outside: 0, alpha: 0 });
    const once = surfaceHash(mesh, true);
    prepareStageIrisSurface(root, hash);
    expect(surfaceHash(mesh, true)).toBe(once);
  } finally {
    disposeStudioBg3dThreeResources(root);
  }
});
