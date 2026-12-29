import { STUDIO_VRM_HAIR_CLIPS } from "../vrm/studio-vrm-hair-clips";
import { statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { getStudioBg3dEnvironmentAsset, getStudioBg3dEnvironmentAssetByHash } from "../bg3d/studio-bg3d-environment-catalog";
import { resolveHeroBg3dDeliveryAsset } from "../bg3d/studio-bg3d-hero-tier-selector";
import { PRIMITIVE_DEFS } from "./background-3d-metadata";
import { BG_SCENE_TEMPLATES } from "./background-3d-scene-templates";
import {
  filterStudioObjectInsertItems,
  findStudioBg3dModelInsertBySourceId,
  findStudioObjectInsertItem,
  listStudioObjectInsertFamilies,
  listStudioObjectInsertItems,
  planStudioObjectInsertPlacement,
  STUDIO_OBJECT_INSERT_CATALOG_VERSION,
} from "./object-insert-catalog";
import { isStudioSceneOnlyProp } from "../vrm/studio-vrm-scene-objects";
import { isStudioPropModelSelectable, isStudioVrmPropSelectable } from "../vrm/studio-vrm-prop-quality-policy";
import { VRM_PROPS } from "../vrm/studio-vrm-props";

describe("studio object insert catalog (Canva-style 3D elements)", () => {
  it("공원 템플릿 카드가 실제로 배치하는 공원 광장의 촬영본을 사용한다", () => {
    expect(findStudioObjectInsertItem("obj-scene-park_plaza")).toMatchObject({
      sourceId: "park_plaza",
      thumbnailUrl: "/assets/studio/scene-template-previews/park_plaza.webp",
    });
  });

  it("첫 여섯 배경의 카드·모바일 배포본·원고 복원이 등록된 모델을 가리킨다", () => {
    const items = listStudioObjectInsertItems().slice(0, 6);
    for (const item of items) {
      const desktop = getStudioBg3dEnvironmentAsset(item.sourceId);
      const mobile = resolveHeroBg3dDeliveryAsset(item.sourceId, { viewportWidthPx: 390 }).asset;
      expect(desktop, item.id).toBeTruthy();
      expect(mobile, item.id).toBeTruthy();
      if (!desktop || !mobile) throw new Error("등록된 복원본·모바일 배경이 필요합니다.");
      expect(item).toMatchObject({
        kind: "bg3d-scene-prop", assetUrl: desktop.url, bundledEnvironmentId: desktop.id,
        assetLicense: desktop.provenance.license, thumbnailUrl: desktop.thumbnailUrl,
      });
      expect(getStudioBg3dEnvironmentAssetByHash(desktop.sha256)).toBe(desktop);
      expect(getStudioBg3dEnvironmentAssetByHash(mobile.sha256)).toBe(mobile);
    }
  });

  it("요소 패널의 Hero 원본 카드와 이전 메뉴 링크의 새 삽입이 복원본을 고른다", () => {
    const items = listStudioObjectInsertItems().filter((item) => item.sourceId.startsWith("ts-bg3d-hero-v1-"));
    expect(items).toHaveLength(3);
    for (const item of items) {
      const desktop = getStudioBg3dEnvironmentAsset(item.sourceId);
      expect(desktop, item.id).toBeTruthy();
      expect(item.sourceId).toMatch(/-desktop-material-restored$/u);
      expect(item.assetUrl).toBe(desktop?.url);
      expect(item.assetUrl).toContain("/material-restored/");
      expect(findStudioBg3dModelInsertBySourceId(item.sourceId)).toBe(item);
      const originalId = item.sourceId.replace(/-material-restored$/u, "");
      expect(findStudioBg3dModelInsertBySourceId(originalId)).toBe(item);
      const original = getStudioBg3dEnvironmentAsset(originalId);
      expect(original?.id).toBe(originalId);
      expect(original?.url).not.toBe(desktop?.url);
      expect(original && getStudioBg3dEnvironmentAssetByHash(original.sha256)).toBe(original);
    }
  });

  it("lists primitives, props, and scene templates with unique ids", () => {
    const items = listStudioObjectInsertItems();
    expect(STUDIO_OBJECT_INSERT_CATALOG_VERSION).toBe("object-insert-catalog-v1");
    const selectableProps = VRM_PROPS.filter(({ id }) => !isStudioSceneOnlyProp(id) && isStudioVrmPropSelectable(id));
    expect(items.length).toBeGreaterThan(
      Object.keys(PRIMITIVE_DEFS).length + selectableProps.length,
    );
    const ids = items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);

    const primitives = items.filter((item) => item.kind === "bg3d-primitive");
    expect(primitives).toHaveLength(Object.keys(PRIMITIVE_DEFS).length);
    expect(primitives.every((item) => item.openTarget === "bg3d-editor")).toBe(
      true,
    );

    const props = items.filter((item) => item.kind === "vrm-prop");
    expect(props.map((item) => item.sourceId)).toEqual(selectableProps.map((prop) => prop.id));
    expect(props.every((item) => item.openTarget === "vrm-poser")).toBe(true);

    const scenes = items.filter((item) => item.kind === "bg3d-scene-template");
    expect(scenes).toHaveLength(BG_SCENE_TEMPLATES.length);
    expect(new Set(scenes.map((item) => item.sourceId))).toEqual(
      new Set(BG_SCENE_TEMPLATES.map((template) => template.id)),
    );
    expect(scenes.some((item) => item.sourceId === "fantasy_tavern")).toBe(true);
    expect(scenes.every((item) => item.openTarget === "bg3d-templates")).toBe(
      true,
    );
    for (const item of scenes) {
      expect(item.assetUrl).toBeUndefined();
      expect(item.thumbnailUrl).toBe(`/assets/studio/scene-template-previews/${item.sourceId}.webp`);
    }

    const publicRoot = process.cwd().endsWith("/apps/web")
      ? join(process.cwd(), "public")
      : join(process.cwd(), "apps/web/public");
    for (const item of items) {
      if (item.assetUrl) {
        const stat = statSync(join(publicRoot, item.assetUrl));
        expect(stat.isFile(), item.assetUrl).toBe(true);
        expect(stat.size, item.assetUrl).toBeGreaterThan(1024);
      }
      if (item.thumbnailUrl) {
        const stat = statSync(join(publicRoot, item.thumbnailUrl));
        expect(stat.isFile(), item.thumbnailUrl).toBe(true);
        expect(stat.size, item.thumbnailUrl).toBeGreaterThan(1024);
      }
    }
  });

  it("inserts explicit refined revisions without relabeling persisted legacy prop IDs", () => {
    for (const name of ["hanging_sign", "traffic_light", "mailbox", "bubble_tea", "ice_cream_cone", "fox_mask", "robot_pet"]) {
      const id = `obj-prop-blender_${name}_v8`;
      const entry = findStudioObjectInsertItem(id);
      expect(entry?.sourceId).toBe(`blender_${name}_v8`);
      expect(entry?.label).toContain("개선형");
      expect(entry?.assetUrl).toBe(`/assets/3d/refined-v8/${name}.glb`);
      expect(entry?.thumbnailUrl).toBe(`/assets/3d/refined-v8/thumbnails/${name}.png`);
      const placement = planStudioObjectInsertPlacement({ itemId: id, canvasWidth: 800, canvasHeight: 1200 });
      expect(placement?.sourceId).toBe(`blender_${name}_v8`);
      const scene = ["hanging_sign", "traffic_light", "mailbox", "robot_pet"].includes(name);
      expect(placement?.openTarget).toBe(scene ? "bg3d-editor" : "vrm-poser");
      expect(findStudioBg3dModelInsertBySourceId(`blender_${name}`)).toBeNull();
      expect(findStudioObjectInsertItem(`obj-prop-blender_${name}`)).toBeNull();
    }
    for (const name of ["blackboard", "desk", "chair", "sofa"]) {
      const id = `obj-furniture-${name}_v8`;
      const entry = findStudioObjectInsertItem(id);
      expect(entry?.kind).toBe("bg3d-scene-prop");
      expect(entry?.family).toBe("scene-furniture");
      expect(entry?.assetUrl).toBe(`/assets/3d/refined-v8/${name}.glb`);
      expect(entry?.sceneProp).toMatchObject({ id: `refined-v8-${name}`, glbUrl: entry?.assetUrl, license: "CC0-1.0" });
      expect(entry?.thumbnailUrl).toBe(`/assets/3d/refined-v8/thumbnails/${name}.png`);
      const placement = planStudioObjectInsertPlacement({ itemId: id, canvasWidth: 800, canvasHeight: 1200 });
      expect(placement?.sourceId).toBe(`${name}_v8`);
      expect(placement?.openTarget).toBe("bg3d-editor");
    }

    const sceneProps = filterStudioObjectInsertItems({ kind: "bg3d-scene-prop", family: "scene-furniture", limit: 200 });
    expect(sceneProps.filter((item) => !item.sceneProp)).toHaveLength(20);
    expect(sceneProps.filter((item) => item.sceneProp)).toHaveLength(24);
    expect(listStudioObjectInsertItems().some((item) => item.blockout)).toBe(false);
    for (const ceId of ["bench", "bookshelf", "chair", "desk", "doorway", "stairs", "streetlamp", "window-wall"]) {
      const entry = findStudioObjectInsertItem(`obj-furniture-ce_${ceId}`);
      expect(entry?.kind).toBe("bg3d-scene-prop");
      expect(entry?.assetUrl).toBe(`/creator-essentials/prop-${ceId}.glb`);
      expect(entry?.thumbnailUrl).toBe(`/creator-essentials/prop-${ceId}.preview.png`);
    }
    const polyhavenFiltered = filterStudioObjectInsertItems({ query: "polyhaven", family: "scene-furniture" });
    expect(polyhavenFiltered).toHaveLength(12);
    expect(findStudioObjectInsertItem("obj-furniture-ph_gothicbed_01")?.assetUrl).toBe(
      "/assets/studio/cc0-20260906/assets/polyhaven-gothicbed-01/GothicBed_01.glb",
    );
    const kenneyFiltered = filterStudioObjectInsertItems({ query: "kenney", family: "scene-furniture" });
    expect(kenneyFiltered).toHaveLength(12);
    expect(findStudioObjectInsertItem("obj-furniture-kn_city_building_a")?.assetUrl).toBe(
      "/assets/studio/cc0-20260906/assets/kenney-city-commercial/building-a.glb",
    );
  });

  it("장면 전용 소품은 같은 파일을 한 번만 노출하고 바닥형과 자유 배치를 구분한다", () => {
    const items = listStudioObjectInsertItems();
    const registered = items.filter((item) => item.sceneProp);
    expect(registered).toHaveLength(30);
    expect(new Set(registered.map((item) => item.assetUrl)).size).toBe(registered.length);
    const models = registered.filter((item) => item.id.startsWith("obj-prop-"));
    const sceneProps = VRM_PROPS.filter(({ id, geometrySource }) => isStudioSceneOnlyProp(id)
      && geometrySource.kind === "gltf" && isStudioPropModelSelectable(geometrySource.url));
    expect(models).toHaveLength(26);
    expect(models.map((item) => item.sourceId)).toEqual(sceneProps.map((prop) => prop.id));
    const free = filterStudioObjectInsertItems({ family: "scene-free-prop" });
    expect(new Set(free.map((item) => item.sourceId))).toEqual(new Set([
      "blender_scifi_drone", "blender_cyber_hoverbike", "blender_steampunk_airship",
      "blender_bonsai_tree", "blender_tea_set", "blender_hanging_sign_v8",
    ]));
    for (const prop of sceneProps) {
      if (prop.geometrySource.kind !== "gltf") throw new Error("장면 소품 원본이 없습니다.");
      const url = prop.geometrySource.url;
      const item = findStudioObjectInsertItem(`obj-prop-${prop.id}`);
      expect(item).toMatchObject({
        kind: "bg3d-scene-prop", sourceId: prop.id, openTarget: "bg3d-editor",
        assetUrl: url, assetLicense: "CC0-1.0", sceneProp: { glbUrl: url, license: "CC0-1.0" },
      });
      expect(items.filter((candidate) => candidate.sourceId === prop.id || candidate.assetUrl === url)).toEqual([item]);
      expect(findStudioBg3dModelInsertBySourceId(prop.id)).toBe(item);
      expect(findStudioBg3dModelInsertBySourceId(url)).toBeNull();
    }
    expect(filterStudioObjectInsertItems({ family: "prop-body" }).some((item) => isStudioSceneOnlyProp(item.sourceId))).toBe(false);
    expect(findStudioObjectInsertItem("obj-prop-blender_paper_lantern")).toMatchObject({
      openTarget: "vrm-poser", family: "prop-hand",
    });
  });

  it.each(["blender_potted_monstera", "blender_ramen_bowl"])("%s의 기존 ID는 유지하고 새 배치를 막는다", (sourceId) => {
    const itemId = `obj-prop-${sourceId}`;
    expect(findStudioObjectInsertItem(itemId)?.sourceId).toBe(sourceId);
    expect(filterStudioObjectInsertItems({ query: sourceId })).toEqual([]);
    expect(findStudioBg3dModelInsertBySourceId(sourceId)).toBeNull();
    expect(planStudioObjectInsertPlacement({ itemId, canvasWidth: 800, canvasHeight: 1200 })).toBeNull();
  });

  it("inserts painted revisions instead of the quarantined procedural originals", () => {
    for (const [baseId, file, label] of [
      ["sword", "painted_longsword", "검 · 채색형"],
      ["crown", "painted_crown", "왕관 · 채색형"],
      ["wings", "painted_feather_wings", "날개 · 채색형"],
    ] as const) {
      const id = `obj-prop-${baseId}_painted_v1`;
      const entry = findStudioObjectInsertItem(id);
      expect(entry?.sourceId).toBe(`${baseId}_painted_v1`);
      expect(entry?.label).toBe(label);
      expect(entry?.assetUrl).toBe(`/assets/3d/meshy-painted-v1/${file}.glb`);
      expect(entry?.thumbnailUrl).toBeUndefined();
      const placement = planStudioObjectInsertPlacement({ itemId: id, canvasWidth: 800, canvasHeight: 1200 });
      expect(placement?.sourceId).toBe(`${baseId}_painted_v1`);
      expect(placement?.openTarget).toBe("vrm-poser");
      // 원본 ID는 저장된 문서용으로만 해석하고 새 삽입 목록에는 내지 않는다.
      expect(findStudioObjectInsertItem(`obj-prop-${baseId}`)).toBeNull();
    }
  });

  it("신규 검색·가족별 목록에는 검수된 소품만 표시하고, 저장된 항목은 원래 ID로 복원한다", () => {
    const entries = listStudioObjectInsertItems();
    for (const prop of VRM_PROPS.filter(({ id }) => !isStudioVrmPropSelectable(id))) {
      expect(findStudioObjectInsertItem(`obj-prop-${prop.id}`)?.sourceId).toBe(prop.id);
      expect(entries.some((item) => item.sourceId === prop.id)).toBe(false);
      expect(filterStudioObjectInsertItems({ query: prop.label }).some((item) => item.sourceId === prop.id)).toBe(false);
    }
    for (const clip of STUDIO_VRM_HAIR_CLIPS) {
      const expected = expect.objectContaining({ id: `obj-prop-${clip.id}`, openTarget: "vrm-poser", aiGenerated: true,
        assetUrl: clip.assetUrl, thumbnailUrl: clip.thumbnailUrl });
      expect(filterStudioObjectInsertItems({ query: clip.label, family: "prop-head" })).toContainEqual(expected);
      expect(filterStudioObjectInsertItems({ query: clip.labelEn, family: "prop-head" })).toContainEqual(expected);
    }
  });

  it("filters by query and family with contrasting results", () => {
    const sword = filterStudioObjectInsertItems({ query: "검" });
    expect(sword.some((item) => item.sourceId === "sword_painted_v1")).toBe(true);
    expect(sword.some((item) => item.sourceId === "sword")).toBe(false);
    expect(sword.every((item) => item.kind === "vrm-prop" || item.label.includes("검") || item.keywords.some((k) => k.includes("검")))).toBe(true);

    const box = filterStudioObjectInsertItems({
      query: "box",
      family: "primitive",
    });
    expect(box.some((item) => item.sourceId === "box")).toBe(true);
    expect(box.every((item) => item.family === "primitive")).toBe(true);

    const cafe = filterStudioObjectInsertItems({ query: "카페" });
    expect(cafe.some((item) => item.sourceId === "cafe")).toBe(true);

    const empty = filterStudioObjectInsertItems({
      query: "zzzz-not-a-real-object-zzzz",
    });
    expect(empty).toEqual([]);
  });

  it("plans deterministic placement plates for canvas insert", () => {
    const box = findStudioObjectInsertItem("obj-prim-box");
    expect(box).not.toBeNull();
    const first = planStudioObjectInsertPlacement({
      itemId: "obj-prim-box",
      canvasWidth: 800,
      canvasHeight: 1200,
      existingCount: 0,
    });
    const second = planStudioObjectInsertPlacement({
      itemId: "obj-prim-box",
      canvasWidth: 800,
      canvasHeight: 1200,
      existingCount: 1,
    });
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first!.openTarget).toBe("bg3d-editor");
    expect(first!.sourceId).toBe("box");
    expect(first!.width).toBeGreaterThan(0);
    expect(first!.x).not.toBe(second!.x);

    const anchored = planStudioObjectInsertPlacement({
      itemId: "obj-prop-sword_painted_v1",
      canvasWidth: 800,
      canvasHeight: 1200,
      anchorX: 100,
      anchorY: 200,
    });
    expect(anchored).not.toBeNull();
    expect(anchored!.openTarget).toBe("vrm-poser");
    expect(anchored!.sourceId).toBe("sword_painted_v1");
    expect(anchored!.x).toBeLessThan(100);
    expect(anchored!.y).toBeLessThan(200);

    expect(
      planStudioObjectInsertPlacement({
        itemId: "missing",
        canvasWidth: 800,
        canvasHeight: 1200,
      }),
    ).toBeNull();
  });

  it("exposes family counts for chip UI", () => {
    const families = listStudioObjectInsertFamilies();
    expect(families.length).toBeGreaterThanOrEqual(6);
    expect(families.every((family) => family.count > 0)).toBe(true);
    const primitive = families.find((family) => family.id === "primitive");
    expect(primitive?.count).toBe(Object.keys(PRIMITIVE_DEFS).length);
  });
});
