import { describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, listBrushes } from "../brush/studio-brush-library";
import { listPalettes } from "../color/palette-library";
import {
  hydratePortableBrushSnapshot,
  normalizePortablePaletteColors,
} from "../workspace/studio-creator-pack-brush-hydration";
import {
  installStudioCreatorPack,
  validateStudioCreatorPack,
  type StudioCreatorPackStorage,
} from "../studio-creator-pack-runtime";
import {
  createStudioCommunityPublishManifest,
  deriveStudioCommunityPublishEngines,
  projectCreatorMarketplaceRecordToStudioPack,
  sanitizeStudioPublishTags,
} from "../workspace/community-marketplace";
import type {
  CreatorMarketplaceJsonValue,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

function memoryStorage(): StudioCreatorPackStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

describe("Studio brush grain URI-scheme & palette round-trip", () => {
  it("paper:/pattern: 내장 질감이 든 브러시를 게시→검증→설치하면 원래 paper:* 타일로 무손실 복원된다", async () => {
    const brushSnapshot = {
      ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
      brushId: "oil",
      brushDynamics: {
        ...DEFAULT_STUDIO_BRUSH_SNAPSHOT.brushDynamics,
        grain: {
          ...DEFAULT_STUDIO_BRUSH_SNAPSHOT.brushDynamics.grain,
          amount: 0.72,
          scale: 20,
          tile: { kind: "builtin" as const, id: "paper:watercolor-rough" as const },
        },
      },
    };
    const candidate = {
      id: "local-oil-grain-1",
      kind: "brush" as const,
      name: "거친 유화 붓",
      definition: {
        snapshot: brushSnapshot as unknown as CreatorMarketplaceJsonValue,
      },
    };

    const manifest = await createStudioCommunityPublishManifest(candidate, {
      title: "  거친 유화 붓 ✨  ",
      tags: ["유화", "질감", "유화", "웹툰", "배경", "펜촉", "선화", "채색", "추가무시"],
      resourceVersion: "1.0.0",
      license: "toonstudio-standard",
      containsAi: false,
      creatorOwnsRights: true,
      recognizableMarketplaceDerivative: false,
    });

    expect(manifest.name).toBe("거친 유화 붓 ✨");
    expect(manifest.tags).toHaveLength(8);
    expect(manifest.compatibility.engines).toEqual(expect.arrayContaining(["canvas2d", "webgl2"]));
    expect(deriveStudioCommunityPublishEngines(candidate)).toContain("webgl2");
    expect(sanitizeStudioPublishTags(["#Pen", "pen", "Line Art"], "brush")).toEqual(["pen", "line-art"]);

    const entry = manifest.entries[0]!;
    expect(entry.delivery.mode).toBe("portable-json");
    if (entry.delivery.mode !== "portable-json") return;
    const rawSnapshot = entry.delivery.payload.definition.snapshot as Record<string, unknown>;
    const rawGrain = (rawSnapshot.brushDynamics as Record<string, Record<string, unknown>>).grain;
    expect(rawGrain.tile).toEqual({ kind: "builtin", id: "builtin-paper--watercolor-rough" });

    // 하이드레이션 시 원래 paper:watercolor-rough로 복원되는지 확인
    const hydrated = hydratePortableBrushSnapshot(rawSnapshot) as Record<string, unknown>;
    const hydratedGrain = (hydrated.brushDynamics as Record<string, Record<string, unknown>>).grain;
    expect(hydratedGrain.tile).toEqual({ kind: "builtin", id: "paper:watercolor-rough" });

    // 마켓 레코드 → Studio 팩 투영 → 검증 → 설치 전체 왕복
    const publishedRecord: CreatorMarketplaceResourceRecord = {
      ...manifest,
      id: "release-oil-grain-1",
      access: "free",
      manifestHash: "a".repeat(64),
      manifestByteSize: entry.delivery.byteSize,
      isOwner: true,
      publisher: { id: "artist-1", name: "테스트 작가", avatar: null },
      createdAt: "2026-12-25T10:00:00.000Z",
      updatedAt: "2026-12-25T10:00:00.000Z",
    };
    const projected = projectCreatorMarketplaceRecordToStudioPack(publishedRecord);
    expect(projected.status).toBe("installable");
    if (projected.status !== "installable") return;

    const validation = validateStudioCreatorPack(projected.pack);
    expect(validation.valid).toBe(true);
    expect(validation.issues).toEqual([]);

    const storage = memoryStorage();
    const installed = installStudioCreatorPack(projected.pack, storage);
    expect(installed.status).toBe("installed");
    const saved = listBrushes(storage);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.brushDynamics.grain.tile).toEqual({ kind: "builtin", id: "paper:watercolor-rough" });
  });

  it("팔레트 대문자·중복 hex를 순서를 유지해 소문자 중복 제거한다", () => {
    expect(
      normalizePortablePaletteColors(["#AABBCC", "#112233", "#aabbcc", "#FFFFFF", "invalid"]),
    ).toEqual(["#aabbcc", "#112233", "#ffffff"]);

    const storage = memoryStorage();
    const paletteRecord: CreatorMarketplaceResourceRecord = {
      schemaVersion: 1,
      id: "release-pal-upper",
      packageId: "community/palette/v2-upper",
      name: "대문자 팔레트",
      description: "",
      kind: "palette",
      resourceVersion: "1.0.0",
      minimumStudioVersion: "1.0.0",
      tags: ["palette"],
      license: "cc0-1.0",
      attributionText: "",
      containsAi: false,
      access: "free",
      provenance: { origin: "original", authoredByPublisher: true },
      compatibility: { engines: ["canvas2d"] },
      manifestHash: "b".repeat(64),
      manifestByteSize: 64,
      isOwner: true,
      publisher: { id: "artist-1", name: "작가", avatar: null },
      createdAt: "2026-12-25T10:00:00.000Z",
      updatedAt: "2026-12-25T10:00:00.000Z",
      entries: [{
        id: "palette/upper",
        kind: "palette",
        name: "대문자 팔레트",
        delivery: {
          mode: "portable-json",
          mediaType: "application/vnd.toonstudio.palette+json",
          payload: {
            schemaVersion: 1,
            resourceKind: "palette",
            runtime: "studio-palette-v1",
            definition: { colors: ["#112233", "#aabbcc"] },
          },
          byteSize: 64,
          sha256: "c".repeat(64),
        },
      }],
    };
    const projected = projectCreatorMarketplaceRecordToStudioPack(paletteRecord);
    if (projected.status !== "installable") throw new Error("installable expected");
    expect(installStudioCreatorPack(projected.pack, storage).status).toBe("installed");
    expect(listPalettes(storage)[0]?.colors).toEqual(["#112233", "#aabbcc"]);
  });
});
