import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { stageCatalogPreview, withStageCatalogPreview } from "./studio-stage-catalog-preview";
import { STUDIO_STAGE_VERIFIED_PROP_PACK, STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_PROPS, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";

describe("장면 보관함의 검증된 미리보기", () => {
  it("두 기기의 배역, 배경, 소품을 실제 카탈로그 파일에 연결한다", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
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
