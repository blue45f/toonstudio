import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "../../bg3d/studio-bg3d-reviewed-prop-catalog";
import { findVirtualThreeThemeModelRef, VIRTUAL_THREE_THEME_MODEL_IDS } from "./themes/virtual-three-theme-models";
import { virtualThreeThemeModelDisplaySize } from "./themes/virtual-three-theme-placement";
import { studioVirtualCampusManifest } from "../studio-virtual-space-campus-world";
import { studioVirtualToonHqManifest } from "../office2d/hq/toon-hq-manifest";
import { STUDIO_OFFICE_ENVIRONMENT_KEYS, studioOfficeEnvironmentManifest } from "../studio-virtual-space-office-environments";
import { studioWorldInteractions } from "../studio-virtual-space-world-manifest";
import { studioWorldCanOccupy } from "../studio-virtual-space-world-pathfinding";
import { createStudioThreeGlbLoader, loadStudioThreeModelProps } from "./studio-virtual-space-three-asset-loader";
import { STUDIO_THREE_GENERATED_ASSETS, studioThreeGeneratedProps, studioThreeManifestProps } from "./studio-virtual-space-three-generated-assets";
import { STUDIO_THREE_PROPS, STUDIO_THREE_SCALE } from "./studio-virtual-space-three-scene";
import { buildStudioThreeWorldArchitecture, studioThreeRoomSigns } from "./studio-virtual-space-three-world-layout";

const PUBLIC_ROOT = resolve(import.meta.dirname, "../../../../../public");

interface CompressedView {
  readonly extensions?: { readonly EXT_meshopt_compression?: {
    readonly byteOffset?: number; readonly byteLength: number; readonly byteStride: number;
    readonly count: number; readonly mode: string; readonly filter?: string;
  } };
}

describe("검수된 3D 작업실 장비 연결", () => {
  it("원목 책상과 독서 스탠드는 유료 출처와 검수한 실제 크기까지 무대 원본과 일치한다", () => {
    const { referenceDesk, readingLamp } = VIRTUAL_THREE_THEME_MODEL_IDS;
    for (const [id, kind, heightMeters] of [[referenceDesk, "workstation", 0.75], [readingLamp, "accent", 1.65]] as const) {
      const approved = STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find((entry) => entry.id === id);
      if (!approved) throw new Error("검수한 소품이 없습니다.");
      expect(approved.provenance).toMatchObject({
        origin: "ai-generated-paid-plan", provider: "Meshy", sourcePlan: "Premium", billingMode: "paid-agent-credits",
        commercialUse: true, externalResources: 0, blenderVersion: "5.3.0",
      });
      expect(approved.bounds[1]).toBeCloseTo(heightMeters, 5);
      const expected = { id, url: approved.url, byteLength: approved.byteSize, sha256: approved.sha256.slice(7) };
      expect(STUDIO_THREE_GENERATED_ASSETS.find((asset) => asset.id === id))
        .toMatchObject({ ...expected, provider: "meshy", heightMeters, grounded: true });
      expect(findVirtualThreeThemeModelRef(id)).toEqual({ ...expected, source: "generated", provenanceId: id });
      expect(virtualThreeThemeModelDisplaySize(kind, id)).toEqual({ axis: "height", meters: heightMeters });
    }
    for (const id of ["varco-reference-desk", "varco-animated-reference", "meshy-prop-korean-school-desk", "meshy-prop-school-steel-locker"]) {
      expect(findVirtualThreeThemeModelRef(id)).toBeUndefined();
      expect(STUDIO_THREE_GENERATED_ASSETS.some((asset) => asset.id === id)).toBe(false);
    }
  });

  it("실제 바이너리의 SHA·크기·필수 codec을 확인하고 Meshopt 데이터를 복호화한다", async () => {
    const decoder = createStudioThreeGlbLoader().meshoptDecoder;
    if (!decoder) throw new Error("Meshopt decoder가 연결되지 않았습니다.");
    await decoder.ready;
    for (const asset of STUDIO_THREE_GENERATED_ASSETS) {
      const bytes = readFileSync(resolve(PUBLIC_ROOT, asset.url.slice(1)));
      expect(bytes.byteLength).toBe(asset.byteLength);
      expect(asset.url).not.toContain("/models/varco3d/");
      if (asset.provider === "tripo") expect(bytes.byteLength).toBeGreaterThan(900_000);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
      expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
      const jsonLength = bytes.readUInt32LE(12);
      const document: {
        asset: { generator?: string; extras?: { toonstudioProvenance?: unknown } };
        extensionsRequired?: string[]; bufferViews: CompressedView[]; skins?: unknown[]; animations?: unknown[];
        images?: { uri?: string; bufferView?: number }[];
      } = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
      expect(document.asset.generator ?? "").not.toContain("Worldbuild Pipeline");
      if (asset.provider === "meshy") {
        const approved = STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find((entry) => entry.id === asset.id);
        if (!approved?.provenance.sourceGlbSha256) throw new Error("검수한 원본 해시가 없습니다.");
        expect(document.asset.extras?.toonstudioProvenance).toMatchObject({
          aiGenerated: true, provider: approved.provenance.provider, sourcePlan: approved.provenance.sourcePlan,
          assetId: asset.id.replace(/-mobile$/u, ""), deliveryTier: "mobile", creditPool: "agent",
          licenseUrl: approved.provenance.licenseUrl, blenderVersion: approved.provenance.blenderVersion,
          sourceGlbSha256: approved.provenance.sourceGlbSha256.slice(7),
        });
        expect(document.images?.length).toBeGreaterThan(0);
        for (const image of document.images ?? []) {
          expect(image.uri).toBeUndefined();
          expect(document.bufferViews[image.bufferView ?? -1]).toBeDefined();
        }
        expect(asset.animated).toBeUndefined();
        continue;
      }
      expect(document.extensionsRequired).toContain("EXT_meshopt_compression");
      const compressed = document.bufferViews.flatMap((view) => view.extensions?.EXT_meshopt_compression ? [view.extensions.EXT_meshopt_compression] : []);
      expect(compressed.length).toBeGreaterThan(0);
      const binary = bytes.subarray(28 + jsonLength);
      for (const view of compressed) {
        const output = new Uint8Array(view.count * view.byteStride);
        const offset = view.byteOffset ?? 0;
        expect(() => decoder.decodeGltfBuffer(output, view.count, view.byteStride, binary.subarray(offset, offset + view.byteLength), view.mode, view.filter ?? "NONE")).not.toThrow();
      }
      if (asset.animated) {
        expect(document.skins?.length).toBeGreaterThan(0);
        expect(document.animations?.length).toBeGreaterThan(0);
      }
    }
  });

  it.each([false, true])("본사와 캠퍼스 모두 실생성 모델을 해당 방 내부에 배치한다(personal=%s)", (personal) => {
    for (const manifest of [studioVirtualToonHqManifest(personal), studioVirtualCampusManifest(personal)]) {
      const placements = studioThreeGeneratedProps(manifest);
      expect(placements).toHaveLength(STUDIO_THREE_GENERATED_ASSETS.length);
      expect(placements).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: VIRTUAL_THREE_THEME_MODEL_IDS.referenceDesk, heightMeters: 0.75 }),
        expect.objectContaining({ id: VIRTUAL_THREE_THEME_MODEL_IDS.readingLamp, heightMeters: 1.65 }),
      ]));
      for (const prop of placements) {
        expect(manifest.rooms.some((room) => prop.x >= room.x && prop.x <= room.x + room.width && prop.y >= room.y && prop.y <= room.y + room.height)).toBe(true);
      }
    }
  });

  it("실제 책상과 스탠드를 각 방 바닥에 붙이고 기존 장비와 진열 유리에서 띄운다", async () => {
    const tidal = studioOfficeEnvironmentManifest("tidal-atelier");
    if (!tidal) throw new Error("해저 작업실이 없습니다.");
    const hq = studioVirtualToonHqManifest(false);
    const campus = studioVirtualCampusManifest(false);
    const { referenceDesk, readingLamp } = VIRTUAL_THREE_THEME_MODEL_IDS;

    for (const manifest of [hq, campus, tidal]) {
      const generated = studioThreeGeneratedProps(manifest);
      const props = generated.filter(({ id }) => id === referenceDesk || id === readingLamp);
      expect(props.map(({ id }) => id)).toEqual(manifest === tidal ? [readingLamp] : [referenceDesk, readingLamp]);
      const other = manifest === campus ? STUDIO_THREE_PROPS : studioThreeManifestProps(manifest);
      const scene = new THREE.Scene();
      const loader = createStudioThreeGlbLoader();
      vi.spyOn(loader, "loadAsync").mockImplementation((url) => {
        // 메모리 사본에서만 브라우저 전용 이미지 디코딩을 제외하고 원본 정점·계층·배율을 그대로 읽는다.
        const bytes = readFileSync(resolve(PUBLIC_ROOT, url.slice(1)));
        const length = bytes.readUInt32LE(12);
        const chunk = bytes.subarray(20, 20 + length);
        const source: { materials: unknown[] } = JSON.parse(chunk.toString("utf8"));
        const json = JSON.stringify({ ...source, images: [], textures: [], materials: source.materials.map(() => ({})) });
        if (Buffer.byteLength(json) > length) throw new Error("GLB 메타데이터가 JSON 청크를 넘었습니다.");
        chunk.fill(0x20);
        chunk.write(json);
        return loader.parseAsync(Uint8Array.from(bytes).buffer, "");
      });
      const controller = loadStudioThreeModelProps(scene, loader, props, () => false);
      try {
        await controller.whenIdle();
        for (const prop of props) {
          const approved = STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find(({ id }) => id === prop.id);
          const model = scene.getObjectByName(`prop-${prop.id}`);
          if (!model || !approved) throw new Error("검수한 가구를 불러오지 못했습니다.");
          const box = new THREE.Box3().setFromObject(model, true);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const floor = manifest !== campus ? 0.0325 : prop.id === referenceDesk ? 0.0492 : 0.012;
          expect(box.min.y).toBeCloseTo(floor, 5);
          expect(center.x).toBeCloseTo(prop.x * STUDIO_THREE_SCALE, 5);
          expect(center.z).toBeCloseTo(prop.y * STUDIO_THREE_SCALE, 5);
          approved.bounds.forEach((meters, axis) => expect(size.getComponent(axis)).toBeCloseTo(meters, 5));
          for (const item of [...other, ...generated]) {
            if (item.id !== prop.id) expect(Math.hypot(item.x - prop.x, item.y - prop.y)).toBeGreaterThan(64);
          }
          if (manifest === tidal) {
            const display = manifest.colliders.find((rect) => rect.x <= prop.x && rect.y <= prop.y
              && rect.x + rect.width >= prop.x && rect.y + rect.height >= prop.y);
            if (!display) throw new Error("스탠드의 진열 공간이 없습니다.");
            expect(box.min.x).toBeGreaterThan(display.x * STUDIO_THREE_SCALE + 0.1);
            expect(box.max.x).toBeLessThan((display.x + display.width) * STUDIO_THREE_SCALE - 0.1);
            expect(box.min.z).toBeGreaterThan(display.y * STUDIO_THREE_SCALE + 0.1);
            expect(box.max.z).toBeLessThan((display.y + display.height) * STUDIO_THREE_SCALE - 0.1);
          }
        }
      } finally {
        controller.dispose();
        await controller.whenIdle();
      }
      expect(scene.children).toHaveLength(0);
    }
  });

  it("본사 건축·명판·워크스테이션은 manifest의 방 좌표를 따르고 캠퍼스 건축은 유지한다", () => {
    const hq = studioVirtualToonHqManifest(false);
    const scene = new THREE.Scene();
    const world = buildStudioThreeWorldArchitecture(scene, hq);
    expect(world.floorMesh.name).toBe("manifest-walkable-floor");
    expect(hq.interactions).toHaveLength(0);
    expect(world.workstationRings.length).toBeGreaterThan(0);
    expect(world.workstationRings.map((ring) => ring.id)).toEqual(studioWorldInteractions(hq).map((interaction) => interaction.id));
    expect(studioThreeManifestProps(hq)).toHaveLength(studioWorldInteractions(hq).length);
    expect(studioThreeRoomSigns(hq).map((sign) => sign.roomId)).toEqual(hq.rooms.map((room) => room.id));
    for (const room of hq.rooms) expect(scene.getObjectByName(`room-floor-${room.id}`)).toBeDefined();
    const campus = buildStudioThreeWorldArchitecture(new THREE.Scene(), studioVirtualCampusManifest(false));
    expect(campus.floorMesh.name).toBe("campus-walkable-floor");
    expect(campus.waterMeshes).toHaveLength(2);
  });

  it.each(STUDIO_OFFICE_ENVIRONMENT_KEYS)("%s의 실제 생성 모델은 기존 가구 영역에 두고 스폰·좌석·도구를 막지 않는다", (key) => {
    const manifest = studioOfficeEnvironmentManifest(key);
    if (!manifest) throw new Error(`새 환경이 없습니다: ${key}`);
    const placements = studioThreeGeneratedProps(manifest);
    expect(placements.length).toBeGreaterThanOrEqual(1);
    for (const prop of placements) {
      expect(STUDIO_THREE_GENERATED_ASSETS.some((asset) => asset.url === prop.url)).toBe(true);
      expect(studioWorldCanOccupy(manifest, prop)).toBe(false);
      const targets = [...manifest.spawns.map((spawn) => spawn.point), ...manifest.interactions.map((item) => item.point), ...(manifest.interactionSlots ?? []).flatMap((slot) => [slot.anchorPoint, slot.approachPoint, slot.exitPoint])];
      for (const target of targets) expect(Math.hypot(prop.x - target.x, prop.y - target.y)).toBeGreaterThan(64);
    }
  });

  it("같은 URL은 한 번 읽고 내장 모션을 재생하며 해제 후 장면에서 제거한다", async () => {
    const loader = createStudioThreeGlbLoader();
    const gltf = await loader.parseAsync(JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [] }] }), "");
    gltf.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    gltf.animations.push(new THREE.AnimationClip("idle", 1, [new THREE.NumberKeyframeTrack(".rotation[y]", [0, 1], [0, 0.5])]));
    const load = vi.spyOn(loader, "loadAsync").mockResolvedValue(gltf);
    const scene = new THREE.Scene();
    const props = ["a", "b"].map((id) => ({ id, url: "/same.glb", x: 100, y: 100, heightMeters: 1, animated: true }));
    const controller = loadStudioThreeModelProps(scene, loader, props, () => false);
    await vi.waitFor(() => expect(scene.children).toHaveLength(2));
    expect(load).toHaveBeenCalledTimes(1);
    controller.update(0.1);
    expect(scene.children[0]?.children[0]?.rotation.y).toBeGreaterThan(0);
    controller.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it("동작 줄이기 설정은 한 번 조회하고 실행 중 변경에도 원본 모션을 정지·재개한다", async () => {
    const query = { matches: true };
    const matchMedia = vi.fn(() => query);
    vi.stubGlobal("window", { matchMedia });
    try {
      const loader = createStudioThreeGlbLoader();
      const gltf = await loader.parseAsync(JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [] }] }), "");
      gltf.scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      const track = new THREE.NumberKeyframeTrack(".rotation[y]", [0, 1], [0, 0.5]);
      gltf.animations.push(new THREE.AnimationClip("idle", 1, [track]));
      const originalValues = Array.from(track.values);
      vi.spyOn(loader, "loadAsync").mockResolvedValue(gltf);
      const scene = new THREE.Scene();
      const controller = loadStudioThreeModelProps(scene, loader, [{ id: "idle", url: "/idle.glb", x: 100, y: 100, heightMeters: 1, animated: true }], () => false);
      await vi.waitFor(() => expect(scene.children).toHaveLength(1));
      const model = scene.children[0]?.children[0];
      if (!model) throw new Error("idle 캐릭터가 없습니다.");
      controller.update(0.1);
      expect(model.rotation.y).toBe(0);
      query.matches = false;
      controller.update(0.1);
      expect(model.rotation.y).toBeGreaterThan(0);
      const paused = model.rotation.y;
      query.matches = true;
      controller.update(0.1);
      expect(model.rotation.y).toBe(paused);
      expect(matchMedia).toHaveBeenCalledExactlyOnceWith("(prefers-reduced-motion: reduce)");
      expect(Array.from(track.values)).toEqual(originalValues);
      controller.dispose();
    } finally { vi.unstubAllGlobals(); }
  });

  it("복제한 SkinnedMesh의 개별 Skeleton과 bone texture를 모두 한 번씩 해제한다", async () => {
    const loader = createStudioThreeGlbLoader();
    const gltf = await loader.parseAsync(JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [] }] }), "");
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const count = geometry.getAttribute("position").count;
    const weights = new Float32Array(count * 4);
    for (let vertex = 0; vertex < count; vertex += 1) weights[vertex * 4] = 1;
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
    const bone = new THREE.Bone();
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone]));
    gltf.scene.add(mesh);
    vi.spyOn(loader, "loadAsync").mockResolvedValue(gltf);
    const scene = new THREE.Scene();
    const props = ["rig-a", "rig-b"].map((id) => ({ id, url: "/same-rig.glb", x: 100, y: 100, heightMeters: 1 }));
    const controller = loadStudioThreeModelProps(scene, loader, props, () => false);
    await vi.waitFor(() => expect(scene.children).toHaveLength(2));
    const clones: THREE.SkinnedMesh[] = [];
    scene.traverse((child) => { if (child instanceof THREE.SkinnedMesh) clones.push(child); });
    expect(clones).toHaveLength(2);
    expect(new Set(clones.map((clone) => clone.skeleton)).size).toBe(2);
    const receipts = clones.map((clone) => {
      expect(clone.skeleton).not.toBe(mesh.skeleton);
      clone.skeleton.computeBoneTexture();
      const texture = clone.skeleton.boneTexture;
      if (!texture) throw new Error("렌더링용 bone texture가 없습니다.");
      return { skeleton: clone.skeleton, dispose: vi.spyOn(clone.skeleton, "dispose"), textureDispose: vi.spyOn(texture, "dispose") };
    });
    controller.dispose();
    controller.dispose();
    for (const receipt of receipts) {
      expect(receipt.dispose).toHaveBeenCalledTimes(1);
      expect(receipt.textureDispose).toHaveBeenCalledTimes(1);
      expect(receipt.skeleton.boneTexture).toBeNull();
    }
  });

  it("모델 실패는 관측 가능하게 알리고 기존 공간을 보존하며 자동 재시도하지 않는다", async () => {
    const loader = createStudioThreeGlbLoader();
    const load = vi.spyOn(loader, "loadAsync").mockRejectedValue(new Error("test load failure"));
    const scene = new THREE.Scene();
    const base = new THREE.Group();
    scene.add(base);
    const onError = vi.fn();
    const controller = loadStudioThreeModelProps(scene, loader, [{ id: "missing", url: "/missing.glb", x: 10, y: 10, heightMeters: 1 }], () => false, onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("/missing.glb"));
    expect(scene.children).toEqual([base]);
    expect(load).toHaveBeenCalledTimes(1);
    controller.dispose();
  });
});
