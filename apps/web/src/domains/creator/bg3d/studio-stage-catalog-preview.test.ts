import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { STUDIO_STAGE_ALL_ACTOR_ENTRIES, STUDIO_STAGE_VRM_CHARACTER_CATALOG } from "./studio-stage-actor-catalog";
import { prepareStageModelFilesWithVrmSupport } from "./studio-stage-actor-spawner";
import { STUDIO_STAGE_ATTACHED_MODELS } from "./studio-stage-attached-models";
import { createStageModelResolver, stageWebtoonActorForHash, supportsStageHandGrip } from "./studio-stage-model-identity";
import { stageCatalogPreview, withStageCatalogPreview } from "./studio-stage-catalog-preview";
import { stageBundlePreview, stageLocationPreview } from "./studio-stage-illustrated-models";
import {
  selectableStageLocations, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES, STUDIO_STAGE_VERIFIED_PROP_PACK, STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK,
} from "./studio-stage-mcp-asset-packs";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_PROPS, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");

function modelSource(bytes: Uint8Array) {
  return { contentHash: "sha256:" + createHash("sha256").update(bytes).digest("hex"), byteSize: bytes.byteLength };
}

describe("장면 보관함의 검증된 미리보기", () => {
  it.each([
    { width: 480, height: 306, limit: 48, source: (id: string) => `/assets/3d/webtoon-scenes/catalog/${id}.webp` },
    { width: 960, height: 612, limit: 96, source: (id: string, location: boolean) => location ? stageLocationPreview(id) : stageBundlePreview(id) },
  ])("모든 장소와 장르 묶음의 $width × $height 사진을 $limit KiB 안에 담는다", ({ width, height, limit, source }) => {
    const hashes = new Set<string>();
    const locations = selectableStageLocations("desktop");
    expect(selectableStageLocations("mobile").map(item => item.id)).toEqual(locations.map(item => item.id));
    const cards = [...locations, ...STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES];
    for (const card of cards) {
      const { id } = card;
      const bytes = readFileSync(join(root, source(id, "assetUrl" in card)));
      expect(bytes.toString("ascii", 8, 16), id).toBe("WEBPVP8 ");
      expect(bytes.readUInt32LE(4) + 8, id).toBe(bytes.byteLength);
      expect([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], id).toEqual([width, height]);
      expect(bytes.byteLength, id).toBeGreaterThan(1024);
      expect(bytes.byteLength, id).toBeLessThanOrEqual(limit * 1024);
      hashes.add(modelSource(bytes).contentHash);
    }
    expect(hashes.size).toBe(cards.length);
  });

  it.each(STUDIO_STAGE_VRM_CHARACTER_CATALOG)("검수된 $id 원본의 해시와 크기가 모두 맞아야 인물 사진을 쓴다", entry => {
    const source = modelSource(readFileSync(join(root, entry.assetUrl)));
    expect(source).toEqual({ contentHash: "sha256:" + entry.sha256, byteSize: entry.byteLength });
    const url = stageCatalogPreview(source);
    if (!url) throw new Error(entry.id + "의 인물 사진이 없습니다.");
    expect(url).toBe(entry.thumbnailUrl);
    const image = readFileSync(join(root, url));
    expect(image.toString("hex", 0, 8)).toBe("89504e470d0a1a0a");
    expect(image.length).toBeGreaterThan(1024);
    expect(stageCatalogPreview({ ...source, contentHash: null })).toBeNull();
    expect(stageCatalogPreview({ ...source, byteSize: null })).toBeNull();
    expect(stageCatalogPreview({ ...source, contentHash: "sha256:" + "0".repeat(64) })).toBeNull();
    expect(stageCatalogPreview({ ...source, byteSize: source.byteSize - 1 })).toBeNull();
  });

  it.each(["ts-vrm-hero-v1-academy-male", "ts-vrm-hero-v1-romance-female"])(
    "출연진으로 배치한 %s의 GLB도 원본 VRM과 같은 사진을 쓴다", async id => {
      const entry = STUDIO_STAGE_VRM_CHARACTER_CATALOG.find(item => item.id === id);
      if (!entry?.thumbnailUrl) throw new Error(id + "의 인물 사진이 없습니다.");
      const original = readFileSync(join(root, entry.assetUrl));
      const file = new File([Uint8Array.from(original)], id + ".vrm", { type: "model/gltf-binary" });
      const { files, vrmFiles } = await prepareStageModelFilesWithVrmSupport([file]);
      expect(files[0].name).toBe(id + ".glb");
      expect(vrmFiles.has(files[0])).toBe(true);
      const converted = modelSource(new Uint8Array(await files[0].arrayBuffer()));
      expect(converted).toEqual(modelSource(original));
      expect(stageCatalogPreview(converted)).toBe(entry.thumbnailUrl);
    },
  );

  it("보관용 원본만 남은 인물에는 검수 사진을 연결하지 않는다", () => {
    const excluded = STUDIO_STAGE_ALL_ACTOR_ENTRIES.filter(entry =>
      entry.kind === "vrm-character" && !STUDIO_STAGE_VRM_CHARACTER_CATALOG.includes(entry));
    for (const entry of excluded) {
      expect(stageCatalogPreview({ contentHash: "sha256:" + entry.sha256, byteSize: entry.byteLength })).toBeNull();
    }
  });

  it.each(STUDIO_STAGE_ATTACHED_MODELS)("원고에서 이름을 바꾼 $model 첨부도 새 파일과 구분해 사진과 종류를 유지한다 ($byteLength)", ({ model, sha256, byteLength }) => {
    const contentHash = "sha256:" + sha256;
    const resolve = createStageModelResolver({ modelLibrary: [{ id: "saved", contentHash }] });
    const actor = model === "taeoh";
    expect(resolve({ id: "in-scene", modelId: "saved", name: "작가가 붙인 이름" })).toMatchObject({
      kind: actor ? "character" : "environment", locked: !actor, registeredProp: false, contentHash,
    });
    expect(stageWebtoonActorForHash(contentHash)).toBe(actor ? model : undefined);
    expect(supportsStageHandGrip(contentHash)).toBe(actor);
    expect(stageCatalogPreview({ contentHash, byteSize: byteLength + 1 })).toBeNull();
    for (const profile of ["desktop", "mobile"] as const) {
      const fresh = webtoonStageModel(model, profile);
      expect(sha256).not.toBe(fresh.sha256);
      expect(stageCatalogPreview({ contentHash, byteSize: byteLength })).toBe(fresh.thumbnailUrl);
    }
  });

  it("두 기기의 배역, 배경, 소품을 실제 카탈로그 파일에 연결한다", () => {
    const models = [...WEBTOON_STAGE_CAST, ...WEBTOON_STAGE_PROPS].flatMap(name =>
      (["desktop", "mobile"] as const).map(profile => webtoonStageModel(name, profile)));
    const urls = new Set<string>();
    for (const entry of [...models, ...STUDIO_STAGE_VERIFIED_PROP_PACK, ...STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK]) {
      const source = { contentHash: "sha256:" + entry.sha256, byteSize: entry.byteLength };
      const url = stageCatalogPreview(source);
      if (!url) throw new Error(entry.id + "의 미리보기가 없습니다.");
      expect(url).toBe(entry.thumbnailUrl ?? `/assets/3d/webtoon-scenes/catalog/${entry.id}.webp`);
      expect(stageCatalogPreview({ ...source, byteSize: entry.byteLength - 1 })).toBeNull();
      urls.add(url);
    }
    for (const url of urls) {
      const bytes = readFileSync(join(root, url));
      expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
      expect(bytes.length).toBeGreaterThan(1024);
    }
  });

  it("보관함에서만 비어 있는 사진을 채우고 직접 저장한 사진과 외부 파일을 그대로 둔다", () => {
    const actor = webtoonStageModel("sian", "mobile");
    const row: Bg3dModelLibraryEntry = {
      id: "actor", name: "시안", source: "indexed-db", format: "glb", status: "verified", statusMessage: "",
      createdAt: 1, updatedAt: 2, byteSize: actor.byteLength, contentHash: `sha256:${actor.sha256}`,
      canUse: true, commercialUse: true, thumbnail: null,
    };
    expect(withStageCatalogPreview(row).thumbnail).toBe(actor.thumbnailUrl);
    expect(row.thumbnail).toBeNull();
    const others: Bg3dModelLibraryEntry[] = [
      { ...row, thumbnail: "data:image/png;base64,AA==" }, { ...row, contentHash: null },
      { ...row, contentHash: `sha256:${"d".repeat(64)}` }, { ...row, canUse: false },
    ];
    for (const other of others) expect(withStageCatalogPreview(other)).toBe(other);
  });
});
