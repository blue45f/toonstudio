import { describe, expect, it } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";
import type { AssetMetadataIR } from "@toonstudio/studio-project-model";

import {
  SERIAL_ASSET_PROVENANCE_KV_NAMESPACE,
  clearSerialReverseAssetCacheForTests,
  type SerialReverseAssetWriteDatabase,
  saveSerialReverseAssetMetadata,
} from "../assets/serial-reverse-asset-store";
import type { StudioWorkflowPackRightsReceipt } from "../assistant/studio-workflow-pack-rights-receipt";
import type { PageState } from "../project/page-state";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  collectDocumentRightsAssets,
  collectDocumentRightsAssetsAsync,
  EMPTY_DOCUMENT_RIGHTS_NOTICE_KO,
} from "./studio-document-rights-collector";

const SAMPLE_SHA256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createMemoryKv(): StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase {
  const data = new Map<string, string>();
  return {
    get: async (key) => data.get(key) ?? null,
    set: async (key, value) => { data.set(key, value); },
    delete: async (key) => { data.delete(key); },
    kvGet: async (namespace, key) => {
      expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
      return data.get(key) ?? null;
    },
    kvCompareAndSet: async (namespace, key, expected, next) => {
      expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
      if ((data.get(key) ?? null) !== expected) return false;
      if (next === null) data.delete(key);
      else data.set(key, next);
      return true;
    },
  };
}

function makePage(elements: PageState["elements"]): PageState {
  return {
    id: "page-1",
    elements,
    bg: "#ffffff",
    bgGrad: null,
    canvasH: 1200,
  };
}

function makeMetadataEntry(id: string, spdx: string): AssetMetadataIR {
  return {
    id,
    name: `레지스트리 소재 (${spdx})`,
    kind: "image-material",
    license: { spdx },
    provenance: {
      importer: "test-importer",
      sourceFileName: `${id}.zip`,
      importedAt: 1000,
      warnings: [],
      unmapped: [],
    },
  } as unknown as AssetMetadataIR;
}

describe("studio-document-rights-collector", () => {
  it("소재 출처가 0건이면 샘플을 주입하지 않고 정직한 빈 상태 안내를 돌려준다", () => {
    clearSerialReverseAssetCacheForTests();
    const result = collectDocumentRightsAssets({
      pages: [makePage([])],
    });
    expect(result.assets).toHaveLength(0);
    expect(result.hasRealMetadata).toBe(false);
    expect(result.emptyNoticeKo).toBe(EMPTY_DOCUMENT_RIGHTS_NOTICE_KO);
  });

  it("연재 역자산화 저장소의 sourceRights/aiProvenance를 비동기로 수집하고 법률 인증 아님(미검증)으로 유지한다", async () => {
    clearSerialReverseAssetCacheForTests();
    const store = createMemoryKv();
    const rights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-28T00:00:00.000Z",
      note: "직접 작화한 1화 골목",
      source: {
        fileName: "ep1-alley.png",
        mimeType: "image/png",
        sizeBytes: 12345,
        width: 800,
        height: 1200,
        sha256: SAMPLE_SHA256,
      },
    });
    await saveSerialReverseAssetMetadata(
      {
        assetId: "serial-alley-1",
        contentHash: `sha256:${SAMPLE_SHA256}`,
        name: "1화 골목 배경",
        role: "serial-bg",
        episode: "1화",
        tags: ["골목"],
        sourceRights: rights,
        aiProvenance: { action: "edited", provider: "local", model: "mask" },
      },
      store,
    );
    clearSerialReverseAssetCacheForTests();

    const result = await collectDocumentRightsAssetsAsync(
      {
        pages: [
          makePage([
            {
              id: "serial-alley-1",
              type: "image",
              src: "data:image/png;base64,AA==",
              x: 0,
              y: 0,
              width: 800,
              height: 1200,
              rotation: 0,
            },
          ]),
        ],
      },
      store,
    );

    expect(result.hasRealMetadata).toBe(true);
    expect(result.assets).toHaveLength(1);
    const asset = result.assets[0]!;
    expect(asset.assetId).toBe("serial-alley-1");
    expect(asset.collectedFrom).toBe("serial-reverse-store");
    expect(asset.commercialAllowed).toBe(false);
    expect(asset.verified).toBe(false);
    expect(asset.selfAttestedOnly).toBe(true);
    expect(asset.sourceOrigin).toContain("법률 인증 아님");
    expect(asset.aiProvenanceSummary).toContain("AI(edited)");
  });

  it("asset-metadata 레지스트리(GPL/CC0), 워크플로 팩 영수증, 제3자 출처 메모를 한 목록으로 합친다", () => {
    clearSerialReverseAssetCacheForTests();
    const receipt: StudioWorkflowPackRightsReceipt = {
      receiptSchemaVersion: 1,
      generatedAtIso: "2026-12-28T00:00:00.000Z",
      packId: "pack-1",
      packName: "테스트 팩",
      genre: "액션",
      platformId: "naver-webtoon",
      clearedForCommercialExport: false,
      blockedLicenses: ["CC-BY-NC"],
      summary: "비상업 소재 포함",
      assets: [
        { assetLabel: "비상업 소품", license: "CC-BY-NC", commercialStatus: "blocked" },
      ],
      integrityHash: "fnv1a-00000000",
    };

    const result = collectDocumentRightsAssets({
      pages: [makePage([])],
      assetIds: ["tex-gpl", "tex-cc0"],
      assetMetadataEntries: [
        makeMetadataEntry("tex-gpl", "GPL-3.0"),
        makeMetadataEntry("tex-cc0", "CC0-1.0"),
      ],
      workflowPackReceipt: receipt,
      thirdPartyAttributionNotes: "외부 배경 3D (AGPL 라이선스 포함)",
    });

    expect(result.assets.some((a) => a.assetId === "tex-gpl" && a.rawLicenseCode === "GPL-3.0" && !a.commercialAllowed)).toBe(true);
    expect(result.assets.some((a) => a.assetId === "tex-cc0" && a.licenseCode === "CC0" && a.commercialAllowed && a.verified)).toBe(true);
    expect(result.assets.some((a) => a.collectedFrom === "workflow-pack-receipt" && a.licenseCode === "CC-BY-NC")).toBe(true);
    expect(result.assets.some((a) => a.collectedFrom === "third-party-note" && a.rawLicenseCode === "AGPL")).toBe(true);
    expect(result.unverifiedCount).toBe(3);
    expect(result.emptyNoticeKo).toBeNull();
  });

  it("커뮤니티 비상업 소재와 AI 이력 이미지는 상업 출고 차단 대상으로 수집한다", () => {
    clearSerialReverseAssetCacheForTests();
    const result = collectDocumentRightsAssets({
      pages: [
        makePage([
          {
            id: "img-community",
            type: "image",
            src: "data:image/png;base64,AA==",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            rotation: 0,
            communityAssetCredit: {
              assetId: "comm-1",
              authorName: "작가A",
              licenseId: "cc-by-nc-4.0",
              licenseLabel: "CC BY-NC 4.0",
              attributionText: "작가A",
              attributionRequired: true,
              commercialUse: false,
              containsAi: false,
            },
          },
          {
            id: "img-ai",
            type: "image",
            src: "data:image/png;base64,AA==",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            rotation: 0,
            aiProvenance: { action: "generated", provider: "server", model: "demo" },
          },
        ]),
      ],
    });

    expect(result.assets).toHaveLength(2);
    expect(result.assets.every((asset) => !asset.commercialAllowed || !asset.verified)).toBe(true);
  });

  it("CC-BY-ND(변경 금지) 라이선스를 CC-BY로 오분류하지 않고 상업 출고 차단 대상으로 유지한다", () => {
    clearSerialReverseAssetCacheForTests();
    const result = collectDocumentRightsAssets({
      pages: [makePage([])],
      assetMetadataEntries: [
        makeMetadataEntry("tex-nd", "CC-BY-ND-4.0"),
        makeMetadataEntry("tex-by", "CC-BY-4.0"),
      ],
    });

    const ndAsset = result.assets.find((asset) => asset.assetId === "tex-nd");
    const byAsset = result.assets.find((asset) => asset.assetId === "tex-by");
    expect(ndAsset).toMatchObject({
      licenseCode: "UNKNOWN",
      rawLicenseCode: "CC-BY-ND-4.0",
      commercialAllowed: false,
      verified: false,
    });
    expect(byAsset).toMatchObject({
      licenseCode: "CC-BY",
      rawLicenseCode: "CC-BY-4.0",
      commercialAllowed: true,
      verified: true,
    });
  });
});
