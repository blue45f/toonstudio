import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Box3, Matrix4, Mesh, Raycaster, Vector3 } from "three";
import { expect, it, vi } from "vitest";

import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { attachStageCaseNote } from "./studio-stage-case-note";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";

function detectiveOffice() {
  const item = STUDIO_STAGE_TRIPO_SET_PACK.find(entry => entry.id === "tripo-stage-detective-office");
  if (!item) throw new Error("탐정 사무실 누락");
  const bytes = readFileSync(new URL("../../../../public" + item.assetUrl, import.meta.url));
  const digest = createHash("sha256").update(bytes).digest("hex");
  expect(digest).toBe(item.sha256);
  return { item, hash: "sha256:" + digest };
}

it("실제 게시판의 돌출 문자만 정면과 사선에서 가리고 경계와 표면 선택을 유지한다", async () => {
  const { item, hash } = detectiveOffice();
  const { root } = await loadStageMesh(item.assetUrl);
  const source = root.children[0];
  if (!(source instanceof Mesh)) throw new Error("게시판 메시 누락");
  const bounds = new Box3().setFromObject(root, true);
  expect(attachStageCaseNote(root, item.id)).toBeUndefined();
  expect(attachStageCaseNote(root, hash.slice(0, -1) + "0")).toBeUndefined();
  const release = attachStageCaseNote(root, hash);
  const note = root.getObjectByName("사건 메모");
  if (!(note instanceof Mesh) || !release) throw new Error("사건 메모 누락");
  try {
    expect(new Box3().setFromObject(root, true)).toEqual(bounds);
    expect(note.geometry.index?.count).toBeLessThanOrEqual(100 * 3);
    const ray = new Raycaster(new Vector3(0, 0.288, 0), new Vector3(-1, 0, 0));
    expect(ray.intersectObject(root)[0]?.object).toBe(source);
    // 편집기에서 제외한 면을 계측용 메시로만 다시 선택할 수 있게 한다.
    const paper = new Mesh(note.geometry, note.material);
    const position = source.geometry.getAttribute("position");
    const angles = [[1, 0, 0], [1, 0.5, 1.8], [1, -0.5, -1.8], [0.5, 1, 0.3], [0.5, -1, -0.3]];
    const point = new Vector3(), direction = new Vector3(), origin = new Vector3();
    let raised = 0, minimumGap = Infinity;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(source.matrixWorld);
      if (point.y < 0.26 || point.y > 0.31 || Math.abs(point.z) > 0.17 || point.x <= -0.147) continue;
      raised++;
      for (const angle of angles) {
        direction.fromArray(angle).normalize();
        origin.copy(point).addScaledVector(direction, 0.2);
        ray.set(origin, direction.negate());
        minimumGap = Math.min(minimumGap, 0.2 - (ray.intersectObject(paper)[0]?.distance ?? Infinity));
      }
    }
    expect(raised).toBe(271);
    expect(minimumGap).toBeGreaterThan(0.001);
  } finally {
    release();
  }
  expect(root.children).toEqual([source]);
});

it("여러 책상을 인스턴싱해도 메모를 한 번만 그리고 원본 좌표·선택 ID와 캐시 소유권을 보존한다", async () => {
  const { item, hash } = detectiveOffice();
  const { root } = await loadStageMesh(item.assetUrl);
  root.scale.setScalar(2);
  const placements = [
    { id: "a", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    { id: "b", position: [2, 1, 3], rotation: [0, -Math.PI / 2, 0], scale: [0.5, 0.5, 0.5] },
    { id: "c", position: [4, 0, 0], rotation: [0, 0.5, 0], scale: [2, 1, 1] },
  ] as const;
  const batch = createStudioBg3dThreeStaticInstanceBatch(root, placements, hash);
  if (!batch.ok) throw new Error(batch.code);
  const [desk, note] = batch.meshes;
  if (!desk || !note || Array.isArray(note.material)) throw new Error("인스턴스 메시 누락");
  const original = vi.spyOn(desk.geometry, "dispose");
  const geometry = vi.spyOn(note.geometry, "dispose"), material = vi.spyOn(note.material, "dispose");
  try {
    expect(batch.batchedDrawCalls).toBe(2);
    expect(batch.resolveInstanceId(1)).toBe("b");
    expect(note.count).toBe(3);
    expect(root.children).toHaveLength(1);
    const matrix = new Matrix4();
    note.getMatrixAt(1, matrix);
    const point = new Vector3(-0.141, 0.288, -0.012).applyMatrix4(matrix);
    expect(point.distanceTo(new Vector3(2.012, 1.288, 2.859))).toBeLessThan(1e-6);
    const ray = new Raycaster(new Vector3(2.012, 1.288, 4), new Vector3(0, 0, -1));
    const hit = ray.intersectObject(batch.root)[0];
    expect(hit?.object).toBe(desk);
    expect(hit?.instanceId).toBe(1);
  } finally {
    batch.dispose();
    batch.dispose();
  }
  expect(geometry).toHaveBeenCalledOnce();
  expect(material).toHaveBeenCalledOnce();
  expect(original).not.toHaveBeenCalled();
});
