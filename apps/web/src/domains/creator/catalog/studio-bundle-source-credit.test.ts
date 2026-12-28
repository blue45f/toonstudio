import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { StudioWorkAssetElementSchema, StudioWorkAssetManifestSchema, parseStudioWorkAssetStructuredEditValue } from "@toonstudio/contracts/studio-work-asset-contract";
import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";
import { createAssetRecord } from "../assets/asset-library";
import { projectStudioAssetRightsUsages } from "../assets/asset-rights-projection";
import {
  SERIAL_ASSET_PROVENANCE_KV_NAMESPACE,
  clearSerialReverseAssetCacheForTests,
  saveSerialReverseAssetMetadata,
} from "../assets/serial-reverse-asset-store";
import {
  applyStudioBundleSourcePatch,
  insertStudioAssetWithBundleCredit,
  insertStudioAssetWithProvenance,
  parseStudioBundleSourceCredit,
  studioBundleAssetRights,
  studioBundleFrameBackgroundPatch,
  studioBundleCreditMatchesSource,
} from "./studio-bundle-source-credit";
import { studioBundleCreditFixture } from "./studio-bundle-source-credit.test-fixture";
import { buildStudioProjectArchive, importStudioProjectArchive } from "../project/project-archive";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";

import type { FrameEl, ImageEl } from "../studio-element-model";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";

const CREDIT = studioBundleCreditFixture();
const IMAGE: ImageEl = { id: "placed", type: "image", src: CREDIT.renderPath, x: 0, y: 0, width: 10, height: 10, rotation: 0, bundleSourceCredit: CREDIT };
const project = (image: unknown) => ({ version: 2, title: "번들 검증", pagesList: [{ id: "page", elements: [image], bg: "#ffffff", bgGrad: null, canvasH: 1080 }] });

describe("번들 렌더의 정식 출처 계약", () => {
  it("CC0·원장·공용 출처·해시의 모순과 알 수 없는 필드를 거부한다", () => {
    expect(parseStudioBundleSourceCredit(CREDIT)).toEqual(CREDIT);
    for (const patch of [
      { contentHash: "invalid" }, { serve: "hold" }, { commercialUse: false },
      { status: "licensed" }, { licenseUrl: "https://example.test/cc0" },
      { sourceUrl: "https://itch.io/download/private" },
      { sourceUrl: "https://rg-poly.itch.io/cute-park-pack?key=opaque" },
      { sourceUrl: "https://example.test/cute-park-pack" }, { provider: "" }, { futureGrant: true },
      { renderPath: "/assets/studio/bundle-scenes-v1/different-asset.webp" },
    ]) expect(parseStudioBundleSourceCredit({ ...CREDIT, ...patch })).toBeNull();
    expect(parseStudioBundleSourceCredit(studioBundleCreditFixture({ ledgerPackId: "rg-poly-food-pack" }))).not.toBeNull();
  });

  it("외부의 같은 pathname·미지원 data MIME·잘못된 base64는 같은 번들 이미지로 승격하지 않는다", () => {
    expect(studioBundleCreditMatchesSource(CREDIT, CREDIT.renderPath)).toBe(true);
    for (const source of [`https://outside.example${CREDIT.renderPath}`, `javascript:${CREDIT.renderPath}`, "data:image/svg+xml;base64,PHN2Zy8+", "data:text/plain;base64,QQ==", "data:image/webp;base64,%%%", "/assets/other.webp"]) expect(studioBundleCreditMatchesSource(CREDIT, source)).toBe(false);
    const wrongBackground = { id: "wrong-frame", type: "frame" as const, x: 0, y: 0, width: 20, height: 20, bg: "/assets/other.webp", bundleSourceCredit: CREDIT };
    expect(projectStudioAssetRightsUsages([{ id: "page", elements: [wrongBackground] }])[0]).toMatchObject({ licenseId: "unknown" });
  });

  it("삽입 patch와 권리 명세에 동일한 소재 ID·해시·CC0를 남기고 번들 출처가 없어도 이름과 확인된 권리를 보존한다", () => {
    const add = vi.fn<
      (
        src: string,
        width: number,
        height: number,
        provenance?: StudioPublishAiProvenance | undefined,
        animated?: boolean,
        patch?: Pick<ImageEl, "bundleSourceCredit" | "communityAssetCredit" | "sourceRights" | "aiProvenance"> & { name?: string },
      ) => boolean
    >(() => true);
    const record = createAssetRecord({ name: "공원", dataUrl: IMAGE.src, width: 10, height: 10, contentHash: CREDIT.contentHash, bundleSourceCredit: CREDIT, rights: studioBundleAssetRights(CREDIT) });
    expect(insertStudioAssetWithBundleCredit(record, add)).toBe(true);
    expect(add).toHaveBeenLastCalledWith(IMAGE.src, 10, 10, undefined, false, { name: "공원", bundleSourceCredit: CREDIT });
    expect(projectStudioAssetRightsUsages([{ id: "page", elements: [IMAGE] }])).toEqual([expect.objectContaining({
      assetId: `bundle:${CREDIT.assetId}`, assetVersion: CREDIT.contentHash,
      source: { kind: "external", id: CREDIT.sourceUrl }, licenseId: "cc0-1.0", commercialUse: true, redistribution: "allowed",
    })]);

    const plain = createAssetRecord({ name: "일반", dataUrl: IMAGE.src, width: 10, height: 10 });
    insertStudioAssetWithBundleCredit(plain, add);
    expect(add).toHaveBeenLastCalledWith(IMAGE.src, 10, 10, undefined, false, { name: "일반" });

    const cc0NoBundle = createAssetRecord({
      name: "공원 벤치",
      dataUrl: IMAGE.src,
      width: 10,
      height: 10,
      rights: {
        sourceKind: "imported",
        sourceId: "kenney-bench",
        licenseId: "CC0-1.0",
        licenseLabel: "CC0 1.0",
        licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
        attributionRequired: false,
        attributionText: "Kenney — https://kenney.nl/assets/furniture-kit",
        rightsConfirmed: true,
      },
    });
    insertStudioAssetWithBundleCredit(cc0NoBundle, add);
    const cc0Patch = add.mock.calls.at(-1)?.[5];
    expect(cc0Patch).toMatchObject({
      name: "공원 벤치",
      communityAssetCredit: {
        assetId: "kenney-bench",
        authorName: "Kenney",
        licenseId: "cc0-1.0",
        commercialUse: true,
        containsAi: false,
      },
    });
    expect(projectStudioAssetRightsUsages([{ id: "page", elements: [{ ...IMAGE, bundleSourceCredit: undefined, communityAssetCredit: cc0Patch?.communityAssetCredit }] }])).toEqual([
      expect.objectContaining({ assetId: "kenney-bench", licenseId: "cc0-1.0", commercialUse: true }),
    ]);

    const aiNoBundle = createAssetRecord({
      name: "골목 배경",
      dataUrl: IMAGE.src,
      width: 10,
      height: 10,
      kind: "ai",
      rights: {
        sourceKind: "ai-generated",
        sourceId: "gpt25-alley-01",
        licenseId: "toonstudio-first-party-generated",
        licenseLabel: "ToonStudio 1차 AI 생성 소재",
        licenseUrl: null,
        attributionRequired: false,
        attributionText: "ToonStudio · openai · gpt-image-1",
        rightsConfirmed: true,
      },
    });
    insertStudioAssetWithBundleCredit(aiNoBundle, add);
    expect(add.mock.calls.at(-1)?.[5]).toMatchObject({
      name: "골목 배경",
      aiProvenance: {
        assetId: "gpt25-alley-01",
        action: "generated",
        provider: "openai",
        model: "gpt-image-1",
      },
      communityAssetCredit: {
        assetId: "gpt25-alley-01",
        licenseId: "toonstudio-standard",
        containsAi: true,
      },
    });

    expect(() => createAssetRecord({ ...record, contentHash: `sha256:${"b".repeat(64)}` })).toThrow("해시");
    expect(() => createAssetRecord({ ...record, rights: { ...studioBundleAssetRights(CREDIT), rightsConfirmed: false } })).toThrow("권리");
  });

  it("공유 Web/API asset descriptor의 strict 경계가 정식 credit을 보존하고 잘못된 기록은 거부한다", () => {
    const { src: _src, ...descriptor } = IMAGE;
    expect(StudioWorkAssetElementSchema.parse(descriptor).bundleSourceCredit).toEqual(CREDIT);
    expect(parseStudioWorkAssetStructuredEditValue("bundleSourceCredit", CREDIT)).toEqual(CREDIT);
    expect(() => StudioWorkAssetElementSchema.parse({ ...descriptor, bundleSourceCredit: { ...CREDIT, status: "licensed" } })).toThrow();
    expect(() => StudioWorkAssetElementSchema.parse({ ...descriptor, type: "vrm" })).toThrow();
  });

  it("실제 admitted manifest의 바이트 해시와 descriptor 출처 해시가 다르면 거부한다", () => {
    const manifest = { version: 1, assetId: IMAGE.id, elementType: "image", mimeType: "image/webp", byteSize: 64,
      sha256: CREDIT.contentHash.slice(7), intrinsicImage: { width: 10, height: 10, decodedRgbaBytes: 400 },
      descriptor: { version: 1, element: { id: IMAGE.id, type: "image", x: 0, y: 0, width: 10, height: 10, rotation: 0, bundleSourceCredit: CREDIT } }, updatedAt: "2026-10-28T00:00:00Z" };
    expect(StudioWorkAssetManifestSchema.safeParse(manifest).success).toBe(true);
    expect(StudioWorkAssetManifestSchema.safeParse({ ...manifest, sha256: "b".repeat(64) }).success).toBe(false);
  });

  it("프로젝트 serialize/parse가 출처를 보존하고 손상된 출처는 전체 프로젝트에서 거부한다", () => {
    const parsed = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(project(IMAGE))));
    expect(parsed.pagesList[0]?.elements[0]).toMatchObject({ bundleSourceCredit: CREDIT });
    expect(() => parseStudioProjectFile(project({ ...IMAGE, bundleSourceCredit: { ...CREDIT, contentHash: "wrong" } }))).toThrow("출처");
  });

  it("프레임 배경의 출처를 보존하며 일반·AI 배경으로 교체할 때 이전 번들 기록을 제거한다", () => {
    const patch = studioBundleFrameBackgroundPatch({ bundleSourceCredit: CREDIT }, IMAGE.src);
    const frame: FrameEl = { id: "frame", type: "frame", x: 0, y: 0, width: 200, height: 100, ...patch };
    expect(parseStudioProjectFile(project(frame)).pagesList[0]?.elements[0]).toMatchObject({ bundleSourceCredit: CREDIT });
    expect(projectStudioAssetRightsUsages([{ id: "page", elements: [frame] }])[0]).toMatchObject({ assetId: `bundle:${CREDIT.assetId}`, assetVersion: CREDIT.contentHash });
    const typedFrame = frame;
    expect(applyStudioBundleSourcePatch(typedFrame, { x: 40 })).toMatchObject({ bundleSourceCredit: CREDIT });
    expect(applyStudioBundleSourcePatch(typedFrame, { bgColor: "white" })).toMatchObject({ bundleSourceCredit: CREDIT });
    expect(applyStudioBundleSourcePatch(typedFrame, { bg: undefined })).toMatchObject({ bundleSourceCredit: undefined });
    const replaced = applyStudioBundleSourcePatch(typedFrame, { bg: "/assets/normal.webp" });
    expect(projectStudioAssetRightsUsages([{ id: "page", elements: [replaced] }])).toEqual([]);
    expect(parseStudioProjectFile(project(replaced)).pagesList[0]?.elements[0]).toMatchObject({ bg: "/assets/normal.webp" });
  });

  it("실제 이미지 바이트와 출처·권리·해시를 프로젝트 아카이브로 왕복한다", async () => {
    const base64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO4H8xkAAAAASUVORK5CYII=";
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const hash = createHash("sha256").update(bytes).digest("hex");
    const credit = studioBundleCreditFixture({ contentHash: `sha256:${hash}` });
    const src = `data:image/png;base64,${base64}`;
    const archive = await buildStudioProjectArchive({ project: project({ ...IMAGE, src, bundleSourceCredit: credit }) }, { crc32ExecutionMode: "direct-headless" });
    expect(archive.isSelfContained).toBe(true);
    expect(archive.manifest.attachments).toEqual([expect.objectContaining({ sha256: hash })]);
    const restored = await importStudioProjectArchive(archive.blob);
    expect(restored.project.pagesList[0]?.elements[0]).toMatchObject({ src, bundleSourceCredit: credit });
    // 편집된 래스터도 문서 저장은 가능하지만 원본 해시와 다른 바이트를 CC0로 승격하지 않는다.
    expect(parseStudioProjectFile(project({ ...IMAGE, src, bundleSourceCredit: CREDIT })).pagesList[0]?.elements[0]).toMatchObject({ src });
    expect(studioBundleCreditMatchesSource(CREDIT, src)).toBe(false);
    expect(studioBundleCreditMatchesSource(credit, src)).toBe(true);
  });

  it("연재 역자산화 소재 삽입 시 name·sourceRights·aiProvenance를 복원한다", async () => {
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
    const sourceRights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-27T10:00:00.000Z",
      source: { fileName: "cut.png", mimeType: "image/png", sizeBytes: 12, width: 10, height: 10, sha256: "e".repeat(64) },
    });
    const aiProvenance = { action: "edited" as const, provider: "local", model: "cutout" };
    const contentHash = `sha256:${"f".repeat(64)}` as const;
    await saveSerialReverseAssetMetadata({
      assetId: "serial-asset-1",
      contentHash,
      name: "12화 주인공 컷",
      role: "serial-fg",
      episode: "12화",
      sourceRights,
      aiProvenance,
    }, kv);

    const record = createAssetRecord({ name: "임시 이름", dataUrl: IMAGE.src, width: 10, height: 10, contentHash }, "serial-asset-1");
    const add = vi.fn(() => true);
    expect(await insertStudioAssetWithProvenance(record, add, kv)).toBe(true);
    expect(add).toHaveBeenLastCalledWith(
      IMAGE.src,
      10,
      10,
      aiProvenance,
      false,
      { name: "12화 주인공 컷", sourceRights, aiProvenance },
    );
  });
});
