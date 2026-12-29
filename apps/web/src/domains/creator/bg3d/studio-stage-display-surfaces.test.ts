import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AnimationClip, Box3, DataTexture, Group, Matrix4, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, Scene, Vector3, type Object3D,
} from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import { combineStageDisplaySurfaces } from "./studio-stage-display-surfaces";
import { readStudioStageFramingBatchBounds, registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";
import { canCombineStageProp, STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { prepareStageTurntable } from "./studio-stage-turntable";

const catalogue = [...STAGE_SEARCH_PROPS, ...STUDIO_STAGE_QUICK_PROP_CATALOG.filter(item => item.besideCast)];
async function readModel(id: string) {
  const entry = catalogue.find(item => item.assetUrl === "/assets/3d/" + id + ".glb");
  if (!entry) throw new Error(id);
  const bytes = readFileSync(join(import.meta.dirname, "../../../../public", entry.assetUrl));
  const loader = await createStudioBg3dGltfLoader({ catalogAssetUrl: entry.assetUrl });
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  return { scene, entry };
}

function visible(root: Object3D) {
  const meshes: Mesh[] = [];
  root.traverseVisible(node => { if (node instanceof Mesh) meshes.push(node); });
  return meshes;
}

function triangles(meshes: Mesh[]) {
  return meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3, 0);
}

describe("장면 소품의 표시용 메시", () => {
  it("원본 39종을 URL과 첨부 해시로만 판별한다", () => {
    expect(catalogue).toHaveLength(39);
    for (const entry of catalogue) {
      expect(canCombineStageProp({ url: entry.assetUrl })).toBe(true);
      expect(canCombineStageProp({ hash: "sha256:" + entry.sha256 })).toBe(true);
      expect(canCombineStageProp({ hash: entry.sha256 })).toBe(false);
      expect(canCombineStageProp({ url: "https://example.org" + entry.assetUrl })).toBe(false);
    }
  });

  it.each([
    ["vending_machine", 59, 3], ["adaptive_power_wheelchair", 52, 1], ["arcade_game_cabinet", 27, 2],
    ["scifi_drone_bot", 25, 3], ["neom_bench_prop", 30, 1], ["tea_set", 10, 1],
  ] as const)("%s의 정점·삼각형·그리기 횟수와 회전 종료 후 원본을 확인한다", async (id, before, after) => {
    const { scene, entry } = await readModel(id);
    const stand = new Group().add(scene);
    scene.position.set(2, 4, -3);
    const sources = visible(scene);
    const sourceCount = triangles(sources);
    const bounds = new Box3().setFromObject(scene, true);
    const materials = sources.map(mesh => mesh.material);
    expect(sources.length).toBe(before);
    const release = prepareStageTurntable(entry.assetUrl, scene, stand);
    if (!release) throw new Error(id);
    const displayed = visible(stand);
    expect(displayed.length).toBe(after);
    expect(triangles(displayed)).toBe(sourceCount);
    const combined = new Box3();
    for (const mesh of displayed) combined.expandByObject(mesh, true);
    expect(combined.min.distanceTo(bounds.min)).toBeLessThan(1e-6);
    expect(combined.max.distanceTo(bounds.max)).toBeLessThan(1e-6);
    if (id === "scifi_drone_bot") {
      expect(displayed.find(mesh => mesh.name === "Drone_MainEyeLens")?.material)
        .toMatchObject({ transparent: true, transmission: expect.closeTo(0.24) });
      expect(displayed.filter(mesh => mesh.material instanceof MeshPhysicalMaterial)).toHaveLength(2);
    }
    if (id === "arcade_game_cabinet") {
      const screen = displayed.find(mesh => mesh.material instanceof MeshStandardMaterial && mesh.material.map
        && mesh.material.emissiveMap);
      if (!(screen?.material instanceof MeshStandardMaterial)) throw new Error("간판과 화면의 발광 그림이 없습니다.");
      expect(screen.material.emissiveMap).toBeInstanceOf(DataTexture);
      expect(screen.material.emissiveMap).toBe(screen.material.map);
    }
    const created = displayed.filter(mesh => !sources.includes(mesh));
    const dispose = created.map(mesh => vi.spyOn(mesh.geometry, "dispose"));
    const original = vi.spyOn(sources[0].geometry, "dispose");
    release();
    release();
    expect(visible(stand)).toEqual(sources);
    sources.forEach((mesh, index) => expect(mesh.material).toBe(materials[index]));
    dispose.forEach(spy => expect(spy).toHaveBeenCalledOnce());
    expect(original).not.toHaveBeenCalled();
  });

  it("투명 유리는 분리하고 세 가지 인쇄와 재질별 광택은 그대로 배치한다", async () => {
    const { scene } = await readModel("vending_machine");
    const display = combineStageDisplaySurfaces(visible(scene));
    const glass = scene.getObjectByName("ProductBay_Glass");
    if (!(glass instanceof Mesh)) throw new Error("유리 누락");
    expect(glass.visible).toBe(true);
    expect(display.originals.has(glass)).toBe(false);
    const pair = [...display.combined].find(([mesh]) => mesh.material instanceof MeshStandardMaterial && mesh.material.map);
    if (!pair) throw new Error("진열 캔 누락");
    const [{ material, geometry }, parts] = pair;
    if (!(material instanceof MeshStandardMaterial) || !(material.map instanceof DataTexture)
      || !(material.metalnessMap instanceof DataTexture)) throw new Error("표면 누락");
    const source = parts[0].material.map;
    if (!source) throw new Error("원래 인쇄 누락");
    const original = vi.spyOn(source, "dispose");
    expect(parts).toHaveLength(16);
    expect(material.map.image.width).toBe(384);
    const atlas = material.map.image.data;
    if (!(atlas instanceof Uint8Array)) throw new Error("인쇄 데이터 누락");
    expect(material.roughnessMap).toBe(material.metalnessMap);
    const printed = vi.spyOn(material.map, "dispose");
    const specular = vi.spyOn(material.metalnessMap, "dispose");
    const data = material.metalnessMap.image.data;
    if (!(data instanceof Uint8Array)) throw new Error("광택 누락");
    const labels = new Set<number>();
    let offset = 0;
    for (const part of parts) {
      const slot = Math.floor(geometry.attributes.uv1.getX(offset) * 3);
      if (!labels.has(slot)) {
        const print = part.material.map;
        if (!(print instanceof DataTexture) || !(print.image.data instanceof Uint8Array)) throw new Error("인쇄 원본 누락");
        for (const row of [0, 31, 55, 92, 111]) {
          const line = (row * 384 + slot * 128) * 4;
          const start = row * 64 * 4;
          expect(atlas.slice(line + 128, line + 384)).toEqual(print.image.data.slice(start, start + 256));
          for (const i of [0, 1, 15, 31]) {
            const texel = (x: number) => atlas.slice(line + x * 4, line + (x + 1) * 4);
            expect(texel(31 - i)).toEqual(texel(32 + i));
            expect(texel(96 + i)).toEqual(texel(95 - i));
          }
        }
      }
      labels.add(slot);
      expect(data[slot * 4 + 1] / 255).toBeCloseTo(part.material.roughness, 2);
      expect(data[slot * 4 + 2] / 255).toBeCloseTo(part.material.metalness, 2);
      expect((geometry.attributes.uv.getX(offset) * 384 - 128 * slot - 32) / 64)
        .toBeCloseTo(part.geometry.attributes.uv.getX(0), 4);
      offset += part.geometry.attributes.position.count;
    }
    expect(labels.size).toBe(3);
    display.dispose();
    display.dispose();
    expect(printed).toHaveBeenCalledOnce();
    expect(specular).toHaveBeenCalledOnce();
    expect(original).not.toHaveBeenCalled();
  });

  it("원본과 애니메이션 복제본을 건드리지 않고 개별 그림자와 숨긴 부분을 유지한다", async () => {
    const { scene, entry } = await readModel("tea_set");
    const stand = new Group().add(scene);
    const objects = visible(scene);
    scene.animations.push(new AnimationClip("찻잔 들기", 1, []));
    expect(prepareStageTurntable(entry.assetUrl, scene, stand)).toBeUndefined();
    scene.animations.length = 0;
    expect(prepareStageTurntable("/unverified/tea_set.glb", scene, stand)).toBeUndefined();
    objects[0].visible = false;
    objects[1].castShadow = true;
    objects[2].renderOrder = 2;
    objects[3].onBeforeRender = vi.fn();
    objects[4].scale.x = -1;
    const release = prepareStageTurntable(entry.assetUrl, scene, stand);
    expect(visible(stand)).toEqual(expect.arrayContaining(objects.slice(1, 5)));
    expect(visible(stand)).toHaveLength(5);
    release?.();
    expect(visible(stand)).toEqual(objects.slice(1));
  });

  it("게임기 세 대는 재질 슬롯과 UV를 보존하고 묶음마다 화면과 간판을 한 번만 만든다", async () => {
    const entry = catalogue.find(item => item.assetUrl.endsWith("/arcade_game_cabinet.glb"));
    if (!entry) throw new Error("게임기가 없습니다.");
    const hash = "sha256:" + entry.sha256;
    const bytes = readFileSync(join(import.meta.dirname, "../../../../public", entry.assetUrl));
    const loader = await createStudioBg3dGltfLoader({ verifiedSha256: hash });
    const { scene, parser } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
    const screen = scene.getObjectByName("Arcade_CRTGlass"), title = scene.getObjectByName("Arcade_LitMarquee");
    if (!(screen instanceof Mesh) || !(title instanceof Mesh)) throw new Error("화면·간판 누락");
    const material = screen.material;
    expect(parser.associations.get(material)?.materials).toBe(4);
    expect(parser.associations.get(title.material)?.materials).toBe(0);
    const geometry = screen.geometry, original = vi.spyOn(material, "dispose");
    const placements = [0, 1, 2].map(x => ({
      id: "cabinet-" + x, modelId: entry.id, rotation: [0, x / 2, 0],
      position: [x, 0, -x], scale: [1, 1, 1],
    } as const));
    const batch = createStudioBg3dThreeStaticInstanceBatch(scene, placements, hash);
    if (!batch.ok) throw new Error(batch.code);
    expect(batch.sourceDrawCalls).toBe(81);
    expect(batch.batchedDrawCalls).toBe(2);
    const panel = batch.meshes.find(mesh => mesh.material instanceof MeshStandardMaterial
      && mesh.material.map && mesh.material.map === mesh.material.emissiveMap);
    if (!(panel?.material instanceof MeshStandardMaterial) || !panel.material.map) throw new Error("발광면 누락");
    expect(panel.material.emissiveMap).toBe(panel.material.map);
    const asset = vi.spyOn(panel.material.map, "dispose");
    const lights = vi.spyOn(panel.material, "dispose");
    expect(screen.geometry).toBe(geometry);
    expect(screen.material).toBe(material);
    expect(material.map).toBeNull();
    batch.dispose();
    batch.dispose();
    expect(lights).toHaveBeenCalledOnce();
    expect(asset).toHaveBeenCalledOnce();
    expect(original).not.toHaveBeenCalled();
  });

  it("회전된 티 세트 세 개의 묶음도 클릭 ID와 부품별 카메라·가구 경계를 보존한다", async () => {
    const { scene, entry } = await readModel("tea_set");
    const placements = [0, 1, 2].map(x => ({
      id: "tea-" + x, modelId: entry.id, rotation: [0, Math.PI / 4, 0],
      position: [x, 0, -x], scale: [1, 1, 1],
    } as const));
    function collect(hash?: string) {
      const result = createStudioBg3dThreeStaticInstanceBatch(scene, placements, hash);
      if (!result.ok) throw new Error(result.code);
      const owner = new Scene().add(result.root);
      const unregister = registerStudioStageFramingBatch(owner, result, placements);
      try {
        expect(result.resolveInstanceId(1)).toBe(placements[1].id);
        expect(result.sourceDrawCalls).toBe(30);
        const project = new Matrix4().makeRotationY(Math.PI / 5);
        return {
          count: result.batchedDrawCalls,
          boxes: placements.flatMap(item => [
            readStudioStageFramingBatchBounds(owner, item), readStudioStageFramingBatchBounds(owner, item, project),
          ]),
        };
      } finally {
        unregister();
        result.dispose();
      }
    }
    const original = collect();
    const packed = collect("sha256:" + entry.sha256);
    expect(original.count).toBe(10);
    expect(packed.count).toBe(1);
    for (const [i, box] of original.boxes.entries()) {
      const merged = packed.boxes[i];
      if (!box || !merged) throw new Error("물체 경계 누락");
      for (const end of ["min", "max"] as const) {
        expect(new Vector3(...box[end]).distanceTo(new Vector3(...merged[end]))).toBeLessThan(1e-6);
      }
    }
    expect(collect("sha256:" + "0".repeat(64))).toEqual(original);
  });
});
