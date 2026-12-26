import { readFileSync } from "node:fs";
import { Box3, Mesh, Raycaster, Vector3 } from "three";
import { expect, it } from "vitest";

import { buildStudioBg3dSceneGlbGraph } from "./studio-bg3d-scene-glb-graph";
import { createSceneGlbFixture, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { STAGE_GELATO } from "./studio-stage-character-props";
import { createStageConeStand, shouldShowStageConeStand } from "./studio-stage-cone-stand";

const hash = "sha256:" + STAGE_GELATO.sha256;

it("소품 이름 대신 원본 해시, 손 연결, 실제 높이와 직립 여부를 확인한다", () => {
  const floor = { position: [1, 0.04, 0], rotation: [0, 1.2, 0] } as const;
  expect(shouldShowStageConeStand(hash, floor)).toBe(true);
  expect(shouldShowStageConeStand(hash, { ...floor, rotation: [Math.PI, 0, Math.PI] })).toBe(true);
  expect(shouldShowStageConeStand(STAGE_GELATO.id, floor)).toBe(false);
  expect(shouldShowStageConeStand(undefined, floor)).toBe(false);
  expect(shouldShowStageConeStand(hash, { ...floor, handGrip: { side: "right", before: [] } })).toBe(false);
  expect(shouldShowStageConeStand(hash, { ...floor, position: [0, 1.2, 0] })).toBe(false);
  expect(shouldShowStageConeStand(hash, { ...floor, rotation: [0.3, 0, 0] })).toBe(false);
});

it("꽃접시와 콘 끝은 바닥에 놓이고 지지 링은 실제 와플 콘의 단면에 맞는다", async () => {
  const { root } = await loadStageMesh(STAGE_GELATO.assetUrl);
  const stand = createStageConeStand();
  const box = new Box3().setFromObject(root, true), base = new Box3().setFromObject(stand, true);
  expect(base.min.y).toBeCloseTo(0, 6);
  expect(box.containsBox(base)).toBe(true);
  expect(base.max.y).toBeLessThan(0.082);
  expect(stand.geometry.groups).toHaveLength(0);
  expect(stand.geometry.index?.count).toBeLessThanOrEqual(3500 * 3);
  const ray = new Raycaster();
  const center = new Vector3(0, 0.068, 0), gaps: number[] = [];
  for (let i = 0; i < 96; i++) {
    const angle = i * Math.PI / 48;
    const direction = new Vector3(Math.cos(angle), 0, Math.sin(angle));
    ray.set(center, direction);
    const ring = ray.intersectObject(stand)[0];
    ray.set(center.clone().addScaledVector(direction, 0.1), direction.negate());
    const cone = ray.intersectObject(root)[0];
    if (!ring || !cone) throw new Error("콘과 받침의 접촉면 누락");
    gaps.push(ring.distance + cone.distance - 0.1);
  }
  expect(Math.min(...gaps)).toBeGreaterThan(-0.0008);
  expect(Math.min(...gaps)).toBeLessThanOrEqual(0);
  expect(Math.max(...gaps)).toBeLessThan(0.0015);
  stand.geometry.dispose();
  stand.material.dispose();
});

it("장면 GLB에도 바닥에 세운 복제본의 받침만 포함하고 원본 바이트와 경계를 유지한다", async () => {
  const fixture = await createSceneGlbFixture();
  try {
    const source = fixture.runtime.current.document;
    const model = source.nodes.find(item => item.kind === "model");
    if (!model || model.kind !== "model") throw new Error("장면 모델 누락");
    const { root } = await loadStageMesh(STAGE_GELATO.assetUrl);
    const sourceBytes = readFileSync(new URL("../../../../public" + STAGE_GELATO.assetUrl, import.meta.url));
    const standing = { ...model, transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } } as const;
    const lifted = { ...standing, id: "lifted", transform: { ...standing.transform, position: [0, 1.2, 0] } } as const;
    const document = { ...source, nodes: [standing, lifted],
      attachments: source.attachments.map(item => ({ ...item, hash, byteSize: sourceBytes.byteLength })) };
    const graph = await buildStudioBg3dSceneGlbGraph({ document,
      modelRoots: new Map([[model.attachmentId, { root, sourceBytes, animations: [] }]]) });
    if (!graph.ok) throw new Error(graph.reason);
    try {
      const supports: Mesh[] = [];
      graph.scene.traverse(node => { if (node instanceof Mesh && node.name === "토끼 젤라토 받침") supports.push(node); });
      expect(supports).toHaveLength(1);
      expect(new Box3().setFromObject(supports[0], true).min.y).toBeCloseTo(0, 6);
      expect(root.getObjectByName("토끼 젤라토 받침")).toBeUndefined();
    } finally {
      graph.dispose();
    }
  } finally {
    disposeSceneGlbFixtures();
  }
});
