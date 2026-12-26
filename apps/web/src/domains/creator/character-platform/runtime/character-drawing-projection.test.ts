import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { createDefaultStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { addCharacterGroomGroup } from "../groom/character-groom-edit";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { CHARACTER_SURFACE_INK_GROUP_NAME, characterSurfaceTopologyRevision } from "../surface-ink/character-surface-ink-three-mesh";
import { createAuthoringPoseVrm } from "./__fixtures__/character-authoring-vrm";
import { executeCharacterAuthoringTask } from "./character-authoring-worker-runtime";
import { projectCharacterDrawing } from "./character-drawing-projection";

import type { CharacterGroomTaskExecutor } from "../groom/character-groom-three-runtime";

const execute: CharacterGroomTaskExecutor = async task => executeCharacterAuthoringTask(task);

function actor(name: string, world: Scene, outline: string) {
  const vrm = createAuthoringPoseVrm();
  const stage = new Group();
  stage.name = name;
  world.add(stage);
  stage.add(vrm.scene);
  vrm.scene.name = "Root";
  const body = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  body.name = "Body";
  vrm.scene.add(body);
  const base = fixtureDocument("actor");
  const topologyRevision = characterSurfaceTopologyRevision(base.model.assetId, body, vrm.scene);
  const document = {
    ...base, groom: addCharacterGroomGroup(base.groom, "잔머리"),
    surfaceInk: {
      ...base.surfaceInk, layers: base.surfaceInk.layers.map(layer => ({
        ...layer, strokes: layer.strokes.map(stroke => ({
          ...stroke, topologyRevision, style: { ...stroke.style, colorSource: "outline" as const },
          anchors: stroke.anchors.map((point, triangleIndex) => ({ ...point, topologyRevision, triangleIndex })),
        })),
      })),
    },
  };
  const scene = { ...createDefaultStudioVrmSceneDocument(), model: { source: "bundled" as const, id: "actor", name } };
  const drawing = attachCharacterDrawing(scene, document, "character:" + name, { outline, originalHair: null }, ko => ko).characterDrawing;
  if (!drawing) throw new Error("저장된 선이 없습니다.");
  const owner = new AbortController();
  const onInvalidated = vi.fn();
  const project = (worker = execute) => projectCharacterDrawing(vrm, drawing, {
    signal: owner.signal, execute: worker, onInvalidated,
  });
  const mesh = (id: string) => {
    const object = vrm.scene.getObjectByName(id);
    if (!(object instanceof Mesh)) throw new Error("생성된 메시가 없습니다. " + id);
    return object;
  };
  return { vrm, stage, body, owner, project, mesh, onInvalidated, drawing };
}

describe("장면 배우별 3D 펜선과 헤어", () => {
  it("이름·표면 경로가 같은 두 배우가 회전하고 이동해도 각자의 몸과 머리를 따라간다", async () => {
    const scene = new Scene();
    scene.name = "거리";
    const first = actor("A", scene, "#224488");
    const second = actor("B", scene, "#cc7733");
    await Promise.all([first.project(), second.project()]);
    const ink = first.mesh("surface-ink:Body:stroke:a");
    const hair = first.mesh("character-hair-groom:groom:guide:1");
    const other = second.mesh(ink.name);
    expect(ink.geometry).not.toBe(other.geometry);
    expect(ink.material.color.getHexString()).toBe("224488");
    expect(other.material.color.getHexString()).toBe("cc7733");

    first.stage.position.set(5, 0, -4);
    first.stage.rotation.y = 1.4;
    first.body.position.set(0.4, 0.3, -0.5);
    const head = first.vrm.humanoid.getRawBoneNode("head")!;
    head.rotation.y = -0.5;
    scene.updateMatrixWorld(true);
    const position = (node: Mesh) => new Vector3().setFromMatrixPosition(node.matrixWorld);
    expect(position(ink).distanceTo(position(first.body))).toBeLessThan(1e-8);
    expect(position(ink).distanceTo(position(other))).toBeGreaterThan(1);
    expect(position(hair).distanceTo(new Vector3().setFromMatrixPosition(head.matrixWorld))).toBeLessThan(1e-8);
    const disposed = [ink.geometry, ink.material, hair.geometry, hair.material].map(resource => vi.spyOn(resource, "dispose"));
    const source = vi.spyOn(first.body.geometry, "dispose");
    first.owner.abort();
    expect(first.vrm.scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();
    expect(first.vrm.scene.getObjectByName("character-authoring-groom")).toBeUndefined();
    for (const spy of disposed) expect(spy).toHaveBeenCalledTimes(1);
    expect(source).not.toHaveBeenCalled();
    expect(second.mesh(ink.name)).toBe(other);
    expect(first.onInvalidated).not.toHaveBeenCalled();
    second.owner.abort();
  });

  it("배치 이동으로 다시 붙일 때 같은 배우의 원본 계산만 재사용하고 화면의 지오메트리는 따로 만든다", async () => {
    const scene = new Scene();
    const a = actor("A", scene, "#123456");
    const b = actor("B", scene, "#123456");
    const worker = vi.fn(execute);
    await a.project(worker);
    const previous = a.mesh("character-hair-groom:groom:guide:1").geometry;
    a.owner.abort();
    a.stage.position.x += 2;
    const owner = new AbortController();
    await projectCharacterDrawing(a.vrm, structuredClone(a.drawing), {
      signal: owner.signal, onInvalidated: a.onInvalidated, execute: worker,
    });
    expect(a.mesh("character-hair-groom:groom:guide:1").geometry).not.toBe(previous);
    expect(worker).toHaveBeenCalledOnce();
    await b.project(worker);
    expect(worker).toHaveBeenCalledTimes(2);
    owner.abort();
    b.owner.abort();
  });

  it("가닥 계산 도중 컷을 전환하면 작업을 취소하고 뒤늦게 도착한 리본을 붙이지 않는다", async () => {
    const current = actor("A", new Scene(), "#111111");
    const ready = Promise.withResolvers<AbortSignal | undefined>();
    const wait = Promise.withResolvers<void>();
    const started = current.project(async (task, options) => {
      ready.resolve(options?.signal);
      await wait.promise;
      return executeCharacterAuthoringTask(task);
    });
    const signal = await ready.promise;
    current.owner.abort();
    expect(signal?.aborted).toBe(true);
    wait.resolve();
    await started;
    expect(current.vrm.scene.getObjectByName("character-authoring-groom")).toBeUndefined();
    expect(current.vrm.scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();
  });

  it("몸체가 바뀌면 그릴 수 있는 가닥만 남기지 않고 캡처를 차단한다", async () => {
    const current = actor("A", new Scene(), "#111111");
    current.body.geometry = new BoxGeometry(1, 0.5, 1);
    await expect(current.project()).rejects.toThrow(/표면과 일치하지 않는 펜선/);
    expect(current.vrm.scene.getObjectByName("character-authoring-groom")).toBeUndefined();
    expect(current.vrm.scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();
    current.owner.abort();
  });
});
