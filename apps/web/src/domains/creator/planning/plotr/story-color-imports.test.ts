import { afterEach, describe, expect, it, vi } from "vitest";
import { createStoryColorSharedAssets, readStoryColorClipboard } from "./story-color-imports";
import { colorTestDeferred, colorTestSource, colorTestStorage } from "./story-color-test-fixtures";
import { serializeStudioAssetManifest, STUDIO_ASSET_LIBRARY_SQLITE_MANIFEST_KEY, type StudioAssetManifestEntry } from "../../studio-asset-library-sqlite-opfs-repository";
import { readStoryColorSource } from "./story-color-source";
import { validateStoryColorSourceOrigin } from "./story-color-source-origin";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function assetFixture() {
  const stored = colorTestStorage(), source = await colorTestSource(), bytes = new Uint8Array(await source.blob.arrayBuffer());
  const put = await stored.cas.put(bytes, { mime: source.mime, codec: "identity" });
  const entry: StudioAssetManifestEntry = { id: "shared-color-original", name: "기기 공용 인물 참조", contentHash: put.ref.hash, byteSize: bytes.length, mimeType: source.mime, width: source.width, height: source.height, createdAt: 1, kind: "ai", rights: { sourceKind: "ai-generated", sourceId: "provider-output-public-id", licenseId: "user-confirmed", licenseLabel: "사용자 확인 출처", licenseUrl: null, attributionRequired: true, attributionText: "실제 업로드 출처 문구", rightsConfirmed: true } };
  stored.values.set(STUDIO_ASSET_LIBRARY_SQLITE_MANIFEST_KEY, serializeStudioAssetManifest([entry]));
  return { ...stored, source, entry, library: createStoryColorSharedAssets(stored.options) };
}
describe("클립보드·기기 공용 에셋의 실제 채색 입력", () => {
  it("목록은 metadata만 읽고 선택한 CAS 원본·해시·권리와 알려진 AI 출처를 보존한다", async () => {
    const h = await assetFixture(), get = vi.spyOn(h.cas, "get"), list = await h.library.list(); expect(get).not.toHaveBeenCalled();
    const selected = list[0]; if (!selected) throw new Error("공용 에셋 fixture 누락"); const file = await h.library.read(selected);
    expect(new Uint8Array(await file.blob.arrayBuffer())).toEqual(new Uint8Array(await h.source.blob.arrayBuffer()));
    expect(file.origin).toMatchObject({ kind: "device-asset", assetId: h.entry.id, contentHash: h.entry.contentHash, rights: h.entry.rights });
    vi.stubGlobal("createImageBitmap", vi.fn(async (): Promise<ImageBitmap> => ({ width: 160, height: 80, close() {} })));
    const read = await readStoryColorSource(file.blob, file.name, undefined, file.provenance, file.origin);
    expect(read.sha256).toBe(h.source.sha256); expect(read.provenance?.origin).toBe("ai-generated"); expect(read.origin).toEqual(file.origin);
    expect(() => validateStoryColorSourceOrigin({ ...read, sha256: "0".repeat(64) })).toThrow(/해시/u);
  });
  it("지원하지 않는 형식과 한도 초과 원본은 목록에서 읽기 대상으로 제시하지 않는다", async () => {
    const h = await assetFixture(); h.values.set(STUDIO_ASSET_LIBRARY_SQLITE_MANIFEST_KEY, serializeStudioAssetManifest([{ ...h.entry, id: "animated", mimeType: "image/gif" }, { ...h.entry, id: "oversized", width: 8193 }, h.entry]));
    expect((await h.library.list()).map(entry => entry.id)).toEqual([h.entry.id]);
  });
  it("선택 뒤 원장 교체·CAS 해시 불일치는 이전 원본을 받아들이지 않는다", async () => {
    const h = await assetFixture(), selected = (await h.library.list())[0]; if (!selected) throw new Error("에셋 누락");
    h.values.set(STUDIO_ASSET_LIBRARY_SQLITE_MANIFEST_KEY, serializeStudioAssetManifest([{ ...h.entry, name: "바뀐 기록" }]));
    await expect(h.library.read(selected)).rejects.toThrow(/바뀌었/u);
    h.values.set(STUDIO_ASSET_LIBRARY_SQLITE_MANIFEST_KEY, serializeStudioAssetManifest([h.entry]));
    vi.spyOn(h.cas, "get").mockResolvedValueOnce(new Uint8Array(h.entry.byteSize));
    await expect(h.library.read(selected)).rejects.toThrow(/원본 해시/u);
  });
  it("CAS 읽기 중 원장·세대 변경도 마지막 입력 채택 전에 거절한다", async () => {
    const h = await assetFixture(), selected = (await h.library.list())[0]; if (!selected) throw new Error("에셋 누락");
    const get = h.cas.get.bind(h.cas); let current = true;
    vi.spyOn(h.cas, "get").mockImplementationOnce(async (...args) => { const bytes = await get(...args); current = false; return bytes; });
    await expect(h.library.read(selected, undefined, () => current)).rejects.toMatchObject({ name: "AbortError" });
    current = true;
    vi.spyOn(h.cas, "get").mockImplementationOnce(async (...args) => { const bytes = await get(...args); h.values.set(STUDIO_ASSET_LIBRARY_SQLITE_MANIFEST_KEY, serializeStudioAssetManifest([])); return bytes; });
    await expect(h.library.read(selected)).rejects.toThrow(/읽는 동안/u);
  });
  it("클립보드의 실제 Blob 사본만 읽고 텍스트 URL은 fetch하지 않는다", async () => {
    const source = await colorTestSource(), getType = vi.fn(async () => source.blob), fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("navigator", { clipboard: { read: async () => [{ types: ["text/plain", "image/png"], getType }] } });
    const files = await readStoryColorClipboard(); expect(files[0]?.blob).toBe(source.blob); expect(files[0]?.origin?.kind).toBe("clipboard"); expect(getType).toHaveBeenCalledWith("image/png"); expect(fetch).not.toHaveBeenCalled();
    vi.stubGlobal("navigator", { clipboard: { read: async () => [{ types: ["text/plain"], getType }] } });
    await expect(readStoryColorClipboard()).rejects.toThrow(/텍스트 주소/u); expect(fetch).not.toHaveBeenCalled();
  });
  it("클립보드 권한 응답이 늦어 취소·scope 변경되면 파일 읽기를 시작하지 않는다", async () => {
    const gate = colorTestDeferred<ClipboardItems>(), getType = vi.fn(), controller = new AbortController();
    vi.stubGlobal("navigator", { clipboard: { read: () => gate.promise } });
    const running = readStoryColorClipboard(controller.signal); controller.abort(); gate.resolve([{ types: ["image/png"], getType, presentationStyle: "unspecified" }]);
    await expect(running).rejects.toMatchObject({ name: "AbortError" }); expect(getType).not.toHaveBeenCalled();
  });
});
