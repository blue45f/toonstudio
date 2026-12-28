import { MToonMaterial } from "@pixiv/three-vrm";
import { Group, Matrix4, Mesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { executeCharacterAuthoringTask } from "../runtime/character-authoring-worker-runtime";
import { addCharacterGroomGroup, addCharacterGroomGuide, editCharacterGroomGroup } from "./character-groom-edit";
import { createEmptyCharacterGroomDocument } from "./character-groom-document";
import { CharacterGroomThreeRuntime, type CharacterGroomTaskExecutor } from "./character-groom-three-runtime";

import type { CharacterAuthoringWorkerResultPayload } from "../runtime/character-authoring-worker-protocol";

function groom() { return addCharacterGroomGroup(createEmptyCharacterGroomDocument("topology:test"), "앞머리"); }
const execute: CharacterGroomTaskExecutor = async (task) => executeCharacterAuthoringTask(task);

function onlyMesh(parent: Group): Mesh {
  const group = parent.children[0];
  const mesh = group?.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("생성된 헤어 메시가 없습니다.");
  return mesh;
}

describe("CharacterGroomThreeRuntime", () => {
  it("본체·그림자·림·외곽선 색만 갱신하고 투명도와 외곽선 폭이 달라지면 변경 전에 멈춘다", async () => {
    const head = new Group();
    const run = vi.fn(execute);
    const invalidate = vi.fn();
    const runtime = new CharacterGroomThreeRuntime(head, invalidate, run);
    const materialId = "material:hair";
    const source = addCharacterGroomGroup(groom(), "옆머리");
    const mixed = editCharacterGroomGroup(source, source.groups[1].groupId, group => ({ ...group, materialId: "hair:side" }));
    await runtime.update(mixed, "topology:test");
    const mesh = onlyMesh(head);
    const outline = mesh.children[0];
    if (!(mesh.material instanceof MToonMaterial) || !(outline instanceof Mesh)
      || !(outline.material instanceof MToonMaterial)) throw new Error("헤어와 외곽선 재질이 필요합니다.");
    const body = mesh.material;
    const ink = outline.material;
    const geometry = mesh.geometry;
    const dispose = vi.spyOn(geometry, "dispose");
    const beforeRim = body.parametricRimColorFactor.clone();
    const colors = { materialId, baseColor: "#11eecc", outlineColor: "#003355", shadowColor: "#334477" };
    expect(runtime.recolor("#344556", { materialOverrides: [colors] })).toBe(true);
    expect(onlyMesh(head)).toBe(mesh);
    expect(mesh.material).toBe(body);
    expect(mesh.geometry).toBe(geometry);
    expect(ink).toBe(outline.material);
    expect(body.color.getHexString()).toBe("11eecc");
    expect(body.parametricRimColorFactor.equals(beforeRim)).toBe(false);
    for (const material of [body, ink]) {
      expect(material.shadeColorFactor.getHexString()).toBe("334477");
      expect(material.outlineColorFactor.getHexString()).toBe("003355");
    }
    for (const patch of [{ opacity: 0.6 }, { outlineWidth: 0 }, { baseColor: "#8844317f" }]) {
      expect(runtime.recolor("#000000", { materialOverrides: [{ materialId: "hair:side", ...patch }] })).toBe(false);
      expect(body.color.getHexString()).toBe("11eecc");
    }
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledTimes(2);
    expect(dispose).not.toHaveBeenCalled();
    runtime.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(runtime.recolor("#abcdef", {})).toBe(false);
  });

  it.each([false, true])("두상 기준 여부(%s)에 관계없이 가닥의 양쪽 법선이 뿌리부터 끝까지 바깥을 향한다", async (anatomical) => {
    const head = new Group();
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, execute);
    const source = groom();
    const groomDocument = anatomical ? editCharacterGroomGroup(source, "groom:group:1", (group) => ({
      ...group, guides: group.guides.map((guide) => ({ ...guide, coordinateSpace: "anatomical-head" as const })),
    })) : source;
    try {
      await runtime.update(groomDocument, "topology:test", undefined, { anatomicalToRawHead: new Matrix4() });
      const { geometry } = onlyMesh(head);
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      let measured = 0;
      for (let left = 0; left < position.count; left += 2) {
        const across = new Vector3().fromBufferAttribute(position, left + 1)
          .sub(new Vector3().fromBufferAttribute(position, left));
        if (across.lengthSq() < 1e-10) continue;
        across.normalize();
        const first = new Vector3().fromBufferAttribute(normal, left);
        const second = new Vector3().fromBufferAttribute(normal, left + 1);
        expect(first.dot(across)).toBeLessThan(-0.37);
        expect(second.dot(across)).toBeGreaterThan(0.37);
        expect(first.dot(across) + second.dot(across)).toBeCloseTo(0, 4);
        measured += 1;
      }
      expect(measured).toBeGreaterThan(2);
    } finally { runtime.dispose(); }
  });

  it("세 가닥 중 색 변경은 0개, 한 점 수정은 1개, 두 가닥 그룹의 프로필 수정은 2개만 Worker에서 계산한다", async () => {
    const run = vi.fn(execute);
    const head = new Group();
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, run);
    const groupId = "groom:group:1";
    const source = addCharacterGroomGroup(addCharacterGroomGuide(groom(), groupId), "옆머리");
    const requested = () => run.mock.calls.map(([task]) => task.kind === "build-groom-ribbon" ? task.guide.guideId : task.kind);
    const first = await runtime.update(source, "topology:test");
    expect(requested()).toEqual(["groom:guide:1", "groom:guide:2", "groom:guide:3"]);
    const previous = onlyMesh(head);
    const dispose = vi.spyOn(previous.geometry, "dispose");
    const positions = [...previous.geometry.getAttribute("position").array];
    const normals = [...previous.geometry.getAttribute("normal").array];
    previous.geometry.getAttribute("position").setXYZ(0, 1, 1, 1);
    run.mockClear();
    expect(await runtime.update(source, "topology:test", "#115522")).toEqual(first);
    expect(requested()).toEqual([]);
    expect([...onlyMesh(head).geometry.getAttribute("position").array]).toEqual(positions);
    expect([...onlyMesh(head).geometry.getAttribute("normal").array]).toEqual(normals);
    expect(dispose).toHaveBeenCalledOnce();

    const edited = editCharacterGroomGroup(source, groupId, (group) => ({
      ...group, guides: group.guides.map((guide, index) => index !== 1 ? guide : {
        ...guide, points: guide.points.map((point, row) => row === 2 ? { ...point, twist: 0.6 } : point),
      }),
    }));
    await runtime.update(edited, "topology:test");
    expect(requested()).toEqual(["groom:guide:2"]);
    run.mockClear();
    const styled = editCharacterGroomGroup(edited, groupId, (group) => ({ ...group, profile: { ...group.profile, wave: 0.35 } }));
    await runtime.update(styled, "topology:test");
    expect(requested()).toEqual(["groom:guide:1", "groom:guide:2"]);
    run.mockClear();
    const replaced = { ...styled, topologyRevision: "topology:other" };
    await runtime.update(replaced, replaced.topologyRevision);
    expect(run).toHaveBeenCalledTimes(3);
    runtime.clear();
    run.mockClear();
    await runtime.update(replaced, replaced.topologyRevision);
    expect(run).toHaveBeenCalledTimes(3);
    runtime.dispose();
  });

  it("정규화 가이드의 원본 리본에 새 머리 축 변환을 한 번씩만 적용한다", async () => {
    const source = editCharacterGroomGroup(groom(), "groom:group:1", (group) => ({
      ...group, guides: group.guides.map((guide) => ({ ...guide, coordinateSpace: "anatomical-head" as const })),
    }));
    const run = vi.fn(execute);
    const head = new Group();
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, run);
    const readX = async (x: number) => {
      await runtime.update(source, "topology:test", "#665544", { anatomicalToRawHead: new Matrix4().makeTranslation(x, 0, 0) });
      return onlyMesh(head).geometry.getAttribute("position").getX(0);
    };
    const originalX = await readX(0.2);
    expect(runtime.recolor("#332211", { anatomicalToRawHead: new Matrix4().makeTranslation(0.45, 0, 0) })).toBe(false);
    expect(await readX(0.45)).toBeCloseTo(originalX + 0.25);
    expect(await readX(0.2)).toBeCloseTo(originalX);
    expect(run).toHaveBeenCalledOnce();
    runtime.dispose();
  });

  it("일부 리본을 만든 뒤 오류가 나면 직전 장면만 유지하고 실패한 변경은 모두 다시 계산한다", async () => {
    const run = vi.fn(execute);
    const head = new Group();
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, run);
    const source = addCharacterGroomGroup(groom(), "옆머리");
    await runtime.update(source, "topology:test");
    const before = onlyMesh(head);
    const edited = { ...source, groups: source.groups.map(group => ({ ...group, profile: { ...group.profile, curl: 0.4 } })) };
    run.mockImplementationOnce(execute).mockRejectedValueOnce(new Error("두 번째 가이드 실패"));
    await expect(runtime.update(edited, "topology:test")).rejects.toThrow("두 번째 가이드 실패");
    expect(onlyMesh(head)).toBe(before);
    run.mockClear();
    await runtime.update(source, "topology:test");
    expect(run).not.toHaveBeenCalled();
    await runtime.update(edited, "topology:test");
    expect(run).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it("보관 용량을 넘는 리본도 표시하되 다음 변경 때 다시 계산한다", async () => {
    const run = vi.fn<CharacterGroomTaskExecutor>(async (task) => {
      const mesh = executeCharacterAuthoringTask(task);
      if (mesh.kind !== "mesh") throw new Error("메시가 필요합니다.");
      const indices = new Uint32Array(3 * 175_000).buffer;
      return { ...mesh, indices, triangleCount: 175_000, byteLength: mesh.byteLength - mesh.indices.byteLength + indices.byteLength };
    });
    const runtime = new CharacterGroomThreeRuntime(new Group(), () => undefined, run);
    for (const color of ["#123456", "#654321"]) {
      expect((await runtime.update(groom(), "topology:test", color)).guideCount).toBe(1);
    }
    expect(run).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it("Worker 결과로 실제 머리 자식 메시를 만들고 머리 이동을 따르며 파생 자원을 정리한다", async () => {
    const head = new Group();
    const invalidate = vi.fn();
    const runtime = new CharacterGroomThreeRuntime(head, invalidate, execute);
    const source = groom();
    const serialized = JSON.stringify(source);
    const result = await runtime.update(source, "topology:test", "#123456");
    expect(result.guideCount).toBe(1);
    expect(result.triangleCount).toBe(36);
    const mesh = onlyMesh(head);
    expect(mesh.geometry.getAttribute("position").count).toBe(38);
    expect(mesh.geometry.getIndex()?.count).toBe(108);
    head.position.set(0, 2, 0);
    head.updateMatrixWorld(true);
    expect(mesh.getWorldPosition(new Vector3()).y).toBe(2);
    const disposeGeometry = vi.spyOn(mesh.geometry, "dispose");
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!material) throw new Error("헤어 재질이 없습니다.");
    const disposeMaterial = vi.spyOn(material, "dispose");
    runtime.dispose();
    expect(head.children).toHaveLength(0);
    expect(disposeGeometry).toHaveBeenCalledTimes(1);
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(source)).toBe(serialized);
  });

  it("수정과 빈 원본 복원 때 이전 메시와 재질을 해제한다", async () => {
    const head = new Group();
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, execute);
    const source = groom();
    await runtime.update(source, "topology:test");
    const first = onlyMesh(head);
    const dispose = vi.spyOn(first.geometry, "dispose");
    const changed = { ...source, groups: source.groups.map((group) => ({ ...group, profile: { ...group.profile, lengthScale: 2 } })) };
    await runtime.update(changed, "topology:test");
    expect([...onlyMesh(head).geometry.getAttribute("position").array]).not.toEqual([...first.geometry.getAttribute("position").array]);
    expect(dispose).toHaveBeenCalledTimes(1);
    await runtime.update(createEmptyCharacterGroomDocument("topology:test"), "topology:test");
    expect(head.children[0]?.children).toHaveLength(0);
    runtime.dispose();
  });

  it("더 늦게 끝난 이전 요청은 게시하지 않고 이전 Worker 신호를 취소한다", async () => {
    const requests: { readonly resolve: (value: CharacterAuthoringWorkerResultPayload) => void; readonly value: CharacterAuthoringWorkerResultPayload; readonly signal: AbortSignal | undefined }[] = [];
    const delayed: CharacterGroomTaskExecutor = (task, options) => new Promise((resolve) => requests.push({ resolve, value: executeCharacterAuthoringTask(task), signal: options?.signal }));
    const head = new Group();
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, delayed);
    const old = runtime.update(groom(), "topology:test");
    const latest = runtime.update(groom(), "topology:test");
    const first = requests[0];
    const second = requests[1];
    if (!first || !second) throw new Error("두 Worker 요청이 필요합니다.");
    expect(first.signal?.aborted).toBe(true);
    second.resolve(second.value);
    expect((await latest).status).toBe("ready");
    const mesh = onlyMesh(head);
    first.resolve(first.value);
    expect((await old).status).toBe("stale");
    expect(onlyMesh(head)).toBe(mesh);
    runtime.dispose();
  });

  it("생성 도중 종료하면 취소하고 장면에 메시를 남기지 않는다", async () => {
    let finish: (() => void) | undefined;
    let signal: AbortSignal | undefined;
    const delayed: CharacterGroomTaskExecutor = (task, options) => new Promise((resolve) => {
      signal = options?.signal;
      finish = () => resolve(executeCharacterAuthoringTask(task));
    });
    const head = new Group();
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, delayed);
    const pending = runtime.update(groom(), "topology:test");
    runtime.dispose();
    expect(signal?.aborted).toBe(true);
    finish?.();
    expect((await pending).status).toBe("stale");
    expect(head.children).toHaveLength(0);
  });

  it("다른 토폴로지나 확인되지 않은 표면 앵커는 메시로 표시하지 않으며 원본을 유지한다", async () => {
    const head = new Group();
    const run = vi.fn(execute);
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, run);
    const source = groom();
    expect((await runtime.update(source, "topology:other")).skippedGuideCount).toBe(1);
    const anchored = { ...source, groups: source.groups.map((group) => ({ ...group, scalpRegionId: "scalp:front" })) };
    expect((await runtime.update(anchored, "topology:test")).skippedGuideCount).toBe(1);
    expect(run).not.toHaveBeenCalled();
    expect(source.groups[0]?.guides).toHaveLength(1);
    runtime.dispose();
  });

  it("Worker 오류 후 재시도해 실제 메시를 복원한다", async () => {
    const head = new Group();
    const run = vi.fn(execute).mockRejectedValueOnce(new Error("Worker 생성 실패"));
    const runtime = new CharacterGroomThreeRuntime(head, () => undefined, run);
    await expect(runtime.update(groom(), "topology:test")).rejects.toThrow("Worker 생성 실패");
    expect(head.children).toHaveLength(0);
    await expect(runtime.update(groom(), "topology:test")).resolves.toMatchObject({ status: "ready", guideCount: 1 });
    expect(onlyMesh(head).geometry.getAttribute("position").count).toBeGreaterThan(0);
    runtime.dispose();
  });
});
