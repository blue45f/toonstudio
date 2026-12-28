import { afterEach, describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";

import {
  installStudioAssetLibraryPortForTest,
  type StudioAsset,
  type StudioAssetLibraryPort,
} from "../../assets/asset-library";
import type { SerialReverseAssetMetadata } from "../../assets/serial-reverse-asset-store";
import type { PageState } from "../../project/page-state";
import type { RecurringLocationRecord } from "../../reverse-kit/recurring-location-bank-store";
import {
  executeLocalStoryboardAssemblyStep,
  extractStoryboardResult,
  readSavedReverseWorldviewCharacters,
} from "./studio-agent-storyboard-step";

const PNG_1PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function makeMemoryStorage(entries: Record<string, string>): Storage {
  const map = new Map<string, string>(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

function makeStubAssetPort(
  listReadOnlyImpl: () => Promise<StudioAsset[]>,
): StudioAssetLibraryPort {
  return {
    save: vi.fn(),
    list: listReadOnlyImpl,
    listReadOnly: listReadOnlyImpl,
    findByContentIdentities: vi.fn(async () => new Map()),
    delete: vi.fn(),
    deleteIfIdentityMatches: vi.fn(async () => false),
    rename: vi.fn(),
  };
}

afterEach(() => {
  installStudioAssetLibraryPortForTest(null);
  vi.restoreAllMocks();
});

describe("studio-agent-storyboard-step", () => {
  it("readSavedReverseWorldviewCharacters는 toonstudio:reverse-worldview-report:default 키를 최우선으로 읽는다", () => {
    const storage = makeMemoryStorage({
      "toonstudio:reverse-worldview-report:default": JSON.stringify({
        voiceFingerprints: [{ characterName: "서준", dominantRegister: "반말" }],
        characters: [{ name: "유나", dominantRegister: "해요체" }],
      }),
      "toonstudio:reverse-worldview-snapshot": JSON.stringify({
        characters: [{ name: "구버전인물" }],
      }),
    });

    const characters = readSavedReverseWorldviewCharacters(storage);
    expect(characters).toEqual([
      { name: "서준", dominantRegister: "반말" },
      { name: "유나", dominantRegister: "해요체" },
    ]);
  });

  it("deps.listAssets가 생략되면 기본 asset-library에서 배경 이미지를 동적 로드해 컷에 연결한다", async () => {
    const sha = "a".repeat(64);
    const savedAsset: StudioAsset = {
      id: "bg-rooftop-asset",
      name: "학교 옥상 배경",
      dataUrl: PNG_1PX,
      contentHash: `sha256:${sha}`,
      width: 720,
      height: 400,
      createdAt: 1_760_000_000_000,
    };
    const listReadOnly = vi.fn(async () => [savedAsset]);
    installStudioAssetLibraryPortForTest(makeStubAssetPort(listReadOnly));

    const location: RecurringLocationRecord = {
      locationId: "school-rooftop",
      nameKo: "학교 옥상",
      appearances: [1],
      appearanceCount: 1,
      basis: "measured",
      bgAssetIds: ["bg-rooftop-asset"],
      paletteHex: ["#334155"],
      lightingNote: "노을",
      sourceRightsSummary: "자기 확인 1건",
      verifiedCommercial: false,
      updatedAt: 1_760_000_000_000,
    };
    const serialMeta: SerialReverseAssetMetadata = {
      assetId: "bg-rooftop-asset",
      contentHash: `sha256:${sha}`,
      name: "학교 옥상 배경",
      role: "serial-bg",
      episode: "1화",
      tags: ["학교 옥상"],
      palette: ["#334155"],
      sourceRights: createPanelImportRights({
        confirmed: true,
        attestedAt: "2026-12-28T00:00:00.000Z",
        source: { fileName: "rooftop.png", mimeType: "image/png", sha256: sha, sizeBytes: 512, width: 720, height: 400 },
      }),
      savedAt: 1_760_000_000_000,
    };
    const basePage: PageState = {
      id: "page-default-assets",
      bg: "#ffffff",
      bgGrad: null,
      canvasW: 720,
      canvasH: 1080,
      elements: [],
    };

    const res = await executeLocalStoryboardAssemblyStep({
      args: {
        scriptText: "1컷 [학교 옥상]\n서준: 드디어 도착했다.",
        mode: "append",
      },
      dryRun: false,
      activePage: basePage,
      contextDeps: {
        listLocations: async () => [location],
        listPosePresets: async () => [],
        listSerialMetadata: async () => [serialMeta],
        loadWorldviewCharacters: () => [],
      },
    });

    expect(listReadOnly).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const assembled = extractStoryboardResult(res.output);
    expect(assembled).not.toBeNull();
    expect(assembled?.matchedLocationCount).toBe(1);
    expect(assembled?.nextPage.elements.some((el) => el.type === "image" && el.src === PNG_1PX)).toBe(true);
  });

  it("기본 asset-library 로드가 실패해도 빈 배열로 폴백해 콘티 조립을 중단하지 않는다", async () => {
    installStudioAssetLibraryPortForTest(
      makeStubAssetPort(async () => {
        throw new Error("OPFS unavailable");
      }),
    );

    const res = await executeLocalStoryboardAssemblyStep({
      args: {
        scriptText: "1컷\n서준: 안전 폴백 테스트.",
        mode: "append",
      },
      dryRun: true,
      contextDeps: {
        listLocations: async () => [],
        listPosePresets: async () => [],
        listSerialMetadata: async () => [],
        loadWorldviewCharacters: () => [],
      },
    });

    expect(res.ok).toBe(true);
  });
});
