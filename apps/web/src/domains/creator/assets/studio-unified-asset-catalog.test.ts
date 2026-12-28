import { describe, expect, it } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";

import {
  SERIAL_ASSET_PROVENANCE_KV_NAMESPACE,
  clearSerialReverseAssetCacheForTests,
  saveSerialReverseAssetMetadata,
} from "./serial-reverse-asset-store";
import {
  buildStudioUnifiedAssetCatalog,
  countStudioUnifiedAssets,
  curateStudioUnifiedAssetHighlights,
  searchStudioUnifiedAssets,
  type StudioUnifiedBackgroundSource,
} from "../workspace/unified-asset-catalog";

import type { StudioElementItem } from "../workspace/elements-catalog";
import type { StudioObjectInsertItem } from "../workspace/object-insert-catalog";
import type { StudioAsset } from "./asset-library";
import type { SceneTemplate } from "../workspace/scene-templates";

const backgrounds: readonly StudioUnifiedBackgroundSource[] = [
  {
    id: "school-night",
    label: "비 오는 밤 학교 복도",
    genre: "학원",
    imgSrc: "/school-night.webp",
    width: 1536,
    height: 1024,
  },
  {
    id: "school-night",
    label: "중복 학교 복도",
    genre: "학원",
    imgSrc: "/duplicate.webp",
  },
];

const sceneTemplate: SceneTemplate = {
  id: "confession-test",
  label: "고백 장면",
  category: "romance",
  description: "두 사람이 대화하는 로맨스 장면",
  build: () => [],
};

const element: StudioElementItem = {
  id: "effect-rain-test",
  label: "빗줄기 효과",
  category: "effect",
  keywords: ["비", "우천", "rain"],
  width: 320,
  height: 320,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>',
};

const object3d: StudioObjectInsertItem = {
  id: "obj-prop-chair-test",
  kind: "vrm-prop",
  sourceId: "chair-test",
  label: "교실 의자",
  family: "prop-body",
  familyLabel: "몸 소품",
  keywords: ["학교", "의자", "chair"],
  hint: "3D 포즈 도구에서 교실 의자를 엽니다.",
  openTarget: "vrm-poser",
  defaultWidth: 280,
  defaultHeight: 280,
};

const localAsset: StudioAsset = {
  id: "local-school-logo",
  name: "내 학교 문양",
  dataUrl: "data:image/png;base64,AA==",
  width: 512,
  height: 512,
  createdAt: 2,
  kind: "ai",
};

function catalog() {
  return buildStudioUnifiedAssetCatalog({
    backgrounds,
    sceneTemplates: [sceneTemplate],
    localAssets: [localAsset],
    elements: [element],
    objects: [object3d],
    nativeTools: [],
  });
}

describe("Studio unified asset catalog", () => {
  it("preserves source indexes for every family's catalog priority", () => {
    const items = buildStudioUnifiedAssetCatalog({
      backgrounds: [{ ...backgrounds[0], id: "bg-first" }, { ...backgrounds[0], id: "bg-second" }],
      sceneTemplates: [sceneTemplate, { ...sceneTemplate, id: "scene-second" }],
      localAssets: [localAsset, { ...localAsset, id: "local-older", createdAt: 1 }],
      elements: [element, { ...element, id: "element-second" }],
      objects: [object3d, { ...object3d, id: "object-second" }],
      nativeTools: [
        { id: "bubble", menu: "bubble", title: "Speech bubble", description: "Native bubble tool", keywords: [] },
      ],
    });
    expect(items.every((item) => Number.isFinite(item.sortPriority))).toBe(true);
    expect(items.find((item) => item.id === "native-tool:bubble")).toBeDefined();
    for (const [first, second] of [
      ["background:bg-first", "background:bg-second"], ["scene-template:confession-test", "scene-template:scene-second"],
      ["local:local-school-logo", "local:local-older"], ["element:effect-rain-test", "element:element-second"],
      ["3d:obj-prop-chair-test", "3d:object-second"],
    ]) {
      expect(items.find((item) => item.id === first)!.sortPriority - items.find((item) => item.id === second)!.sortPriority).toBe(1);
    }
  });

  it("deduplicates source ids and exposes every discovery family", () => {
    const items = catalog();
    expect(items).toHaveLength(5);
    expect(items.filter((item) => item.id === "background:school-night")).toHaveLength(1);
    expect(countStudioUnifiedAssets(items)).toEqual({
      all: 5,
      scene: 2,
      element: 1,
      "3d": 1,
      mine: 1,
    });
  });

  it("matches Korean multi-token queries and their synonyms", () => {
    const results = searchStudioUnifiedAssets(catalog(), { query: "학교 밤" });
    expect(results.map((item) => item.id)).toContain("background:school-night");

    const threeD = searchStudioUnifiedAssets(catalog(), { query: "입체 의자" });
    expect(threeD.map((item) => item.id)).toEqual(["3d:obj-prop-chair-test"]);
  });

  it("keeps scope and category filters independent", () => {
    const items = catalog();
    expect(searchStudioUnifiedAssets(items, { scope: "mine" }).map((item) => item.id))
      .toEqual(["local:local-school-logo"]);
    expect(searchStudioUnifiedAssets(items, { category: "element" }).map((item) => item.id))
      .toEqual(["element:effect-rain-test"]);
  });

  it("ranks an exact title match before broad keyword matches", () => {
    const results = searchStudioUnifiedAssets(catalog(), { query: "고백 장면" });
    expect(results[0]?.id).toBe("scene-template:confession-test");
  });

  it("links reviewed backgrounds and scene templates for discovery", () => {
    const linkedBackground = {
      ...backgrounds[0],
      id: "webtoon-romance-cherry-blossom",
      label: "벚꽃 산책길",
      genre: "romance",
    };
    const linkedTemplate = {
      ...sceneTemplate,
      id: "confession",
      label: "고백 장면",
    };
    const items = buildStudioUnifiedAssetCatalog({
      backgrounds: [linkedBackground],
      sceneTemplates: [linkedTemplate],
      localAssets: [],
      elements: [],
      objects: [],
      nativeTools: [],
    });
    const background = items.find((item) => item.id === "background:webtoon-romance-cherry-blossom");
    const template = items.find((item) => item.id === "scene-template:confession");

    expect(background?.badges).toContain("템플릿 연계 1");
    expect(template?.badges).toContain("추천 배경 1");
    expect(searchStudioUnifiedAssets(items, { query: "고백 장면" }).map((item) => item.id))
      .toContain("background:webtoon-romance-cherry-blossom");
    expect(searchStudioUnifiedAssets(items, { query: "벚꽃 산책길" }).map((item) => item.id))
      .toContain("scene-template:confession");
  });

  it("curates balanced highlights instead of filling the first category only", () => {
    const highlights = curateStudioUnifiedAssetHighlights(catalog(), { limit: 5 });
    expect(new Set(highlights.map((item) => item.category))).toEqual(
      new Set(["scene", "element", "3d", "mine"]),
    );
  });

  it("keeps flattened speech-balloon SVGs hidden and exposes the native editor", () => {
    const items = buildStudioUnifiedAssetCatalog({
      backgrounds: [],
      sceneTemplates: [],
      localAssets: [],
      objects: [],
    });
    expect(items.some((item) =>
      item.source.kind === "element" && item.source.value.category === "bubble"
    )).toBe(false);
    expect(searchStudioUnifiedAssets(items, { query: "말풍선" })[0]?.source.kind)
      .toBe("native-tool");
  });

  it("uses image preview when a 3D object insert item provides thumbnailUrl", () => {
    const items = buildStudioUnifiedAssetCatalog({
      backgrounds: [],
      sceneTemplates: [],
      localAssets: [],
      elements: [],
      objects: [
        object3d,
        {
          ...object3d,
          id: "obj-prop-smartphone-v8",
          thumbnailUrl: "/assets/3d/refined-v8/thumbnails/smartphone_camera.png",
        },
      ],
      nativeTools: [],
    });
    const plain = items.find((item) => item.id === "3d:obj-prop-chair-test");
    const withThumb = items.find((item) => item.id === "3d:obj-prop-smartphone-v8");
    expect(plain?.preview.kind).toBe("none");
    expect(withThumb?.preview).toEqual({
      kind: "image",
      src: "/assets/3d/refined-v8/thumbnails/smartphone_camera.png",
    });
  });

  it("exposes serial reverse-asset role badge, episode, tags, and rights confirmation", async () => {
    clearSerialReverseAssetCacheForTests();
    const map = new Map<string, string>();
    const kv = {
      get: async (key: string) => map.get(key) ?? null,
      set: async (key: string, value: string) => { map.set(key, value); },
      delete: async (key: string) => { map.delete(key); },
      kvGet: async (namespace: string, key: string) => {
        expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
        return map.get(key) ?? null;
      },
      kvCompareAndSet: async (namespace: string, key: string, expected: string | null, next: string | null) => {
        expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
        if ((map.get(key) ?? null) !== expected) return false;
        if (next === null) map.delete(key);
        else map.set(key, next);
        return true;
      },
    };
    const contentHash = `sha256:${"c".repeat(64)}` as const;
    await saveSerialReverseAssetMetadata({
      assetId: "local-serial-bg",
      contentHash,
      name: "교실 야간 배경",
      role: "serial-bg",
      episode: "14화",
      tags: ["야간", "복도"],
      sourceRights: createPanelImportRights({
        confirmed: true,
        attestedAt: "2026-12-27T10:00:00.000Z",
        source: { fileName: "bg.png", mimeType: "image/png", sizeBytes: 10, width: 100, height: 100, sha256: "d".repeat(64) },
      }),
    }, kv);

    const items = buildStudioUnifiedAssetCatalog({
      backgrounds: [],
      sceneTemplates: [],
      localAssets: [{
        id: "local-serial-bg",
        name: "원본",
        dataUrl: "data:image/png;base64,AA==",
        contentHash,
        width: 100,
        height: 100,
        createdAt: 10,
      }],
      elements: [],
      objects: [],
      nativeTools: [],
    });
    const serial = items.find((item) => item.id === "local:local-serial-bg");
    expect(serial?.badges).toContain("연재 배경");
    expect(serial?.badges).toContain("14화");
    expect(serial?.badges).toContain("권리 확인");
    expect(searchStudioUnifiedAssets(items, { query: "복도" }).map((item) => item.id)).toEqual(["local:local-serial-bg"]);
  });
});
