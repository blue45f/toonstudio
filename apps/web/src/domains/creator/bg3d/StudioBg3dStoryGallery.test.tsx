// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { useApp } from "@/shared/lib/store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import {
  changeStoryGalleryImage, listStoryGallery, readStoryGalleryImage, saveStoryGalleryImage,
} from "../scene-3d/story-image-gallery";
import * as server from "../workspace/server-ai-client";
import * as raster from "../planning/story-beats/story-image-raster";
import { StudioBg3dStoryImagePrompts } from "./StudioBg3dStoryImagePrompts";
import { StudioBg3dStoryGallery } from "./StudioBg3dStoryGallery";

const records = new Map<string, string>();
const database = {
  async kvGet(_ns: string, key: string) { return records.get(key) ?? null; },
  async kvList(_ns: string, { prefix, limit, afterKey }: { prefix: string; limit: number; afterKey?: string }) {
    return [...records.keys()].sort().filter((key) => key.startsWith(prefix) && (!afterKey || key > afterKey))
      .slice(0, limit).map((key) => ({ key, value: records.get(key) }));
  },
  async kvCompareAndSet(_ns: string, key: string, expected: string | null, next: string) {
    if ((records.get(key) ?? null) !== expected) return false;
    records.set(key, next);
    return true;
  },
};
function createBytes() {
  return createStudioOpfsAssetStore({
    fs: createStudioOpfsMemoryFileSystem(), freshReads: true, validateNewOwnerRefs: true,
    digest: async (bytes) => {
      const hex = sha256HexPortable(bytes);
      const result = new Uint8Array(32);
      for (let i = 0; i < result.length; i += 1) result[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      return result.buffer;
    },
  });
}
let store = createBytes();
vi.mock("../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => database }));
vi.mock("../assets/asset-library-sqlite-opfs-repository", () => ({ acquireProductStudioAssetCasStore: async () => store }));

const image = {
  cut: 2, style: "푸른 수채화", prompt: "A rainy day.",
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
};
const { userId, authGeneration } = useApp.getState();
beforeEach(() => {
  store = createBytes(); records.clear();
  useApp.setState({ userId: "gallery-a", authGeneration: authGeneration + 1 });
});
afterEach(() => {
  cleanup(); useApp.setState({ userId, authGeneration }); vi.restoreAllMocks();
});

describe("3D 컷 보관함", () => {
  it("목록과 원본을 분리하고 같은 원본으로 만든 컷의 즐겨찾기·복구는 독립적으로 다룬다", async () => {
    const first = await saveStoryGalleryImage(image);
    const second = await saveStoryGalleryImage({ ...image, cut: 4, style: "선화" });
    expect((await store.list())).toHaveLength(1);
    expect([...records.values()].every((raw) => !raw.includes("data:image"))).toBe(true);
    expect(await listStoryGallery({ query: "푸른" })).toEqual([first]);
    expect(await listStoryGallery({ query: "4컷" })).toEqual([second]);
    const page = await listStoryGallery({ limit: 1 });
    const next = await listStoryGallery({ limit: 1, offset: 1 });
    expect(page[0]?.id).not.toBe(next[0]?.id);
    await changeStoryGalleryImage(first, "favorite");
    await expect(changeStoryGalleryImage(first, "trashed")).rejects.toThrow("변경");
    const saved = { ...first, favorite: true };
    expect(await listStoryGallery({ view: "favorites" })).toEqual([saved]);
    await changeStoryGalleryImage(saved, "trashed");
    expect(await readStoryGalleryImage(first.id)).toBeNull();
    expect(await listStoryGallery()).toEqual([second]);
    expect(await listStoryGallery({ view: "trash" })).toEqual([{ ...saved, trashed: true }]);
    await changeStoryGalleryImage({ ...saved, trashed: true }, "trashed");
    expect(await readStoryGalleryImage(first.id)).toEqual(saved);
  });

  it("수동 캡처 출처를 유지하고 이전 형식은 생성본으로 읽는다", async () => {
    const generated = await saveStoryGalleryImage(image);
    expect(generated.source).toBe("generated");
    for (const [key, raw] of records) records.set(key, raw.replace('"source":"generated",', ""));
    expect((await readStoryGalleryImage(generated.id))?.source).toBe("generated");
    const shot = await saveStoryGalleryImage({ ...image, source: "capture" });
    await changeStoryGalleryImage(shot, "favorite");
    expect((await readStoryGalleryImage(shot.id))?.source).toBe("capture");
  });

  it("손님과 비어 있는 계정에는 보관함을 열지 않는다", async () => {
    for (const userId of ["guest", "  ", " gallery-a "]) {
      useApp.setState({ userId });
      await expect(saveStoryGalleryImage(image)).rejects.toThrow("로그인");
      await expect(listStoryGallery()).rejects.toThrow("로그인");
    }
  });

  it("생성 중 미리보기를 매번 다시 읽지 않고 일괄 저장 후 갱신한다", async () => {
    const list = vi.spyOn(database, "kvList");
    const page = render(<StudioBg3dStoryGallery disabled={false} />);
    fireEvent.click(screen.getByTestId("bg3d-story-gallery"));
    expect(await screen.findByText("이 목록에 해당하는 컷이 없어요.")).toBeTruthy();
    page.rerender(<StudioBg3dStoryGallery disabled />);
    list.mockClear();
    await act(async () => {
      await saveStoryGalleryImage(image);
      await saveStoryGalleryImage({ ...image, cut: 3 });
    });
    expect(list).not.toHaveBeenCalled();
    page.rerender(<StudioBg3dStoryGallery disabled={false} />);
    expect(await screen.findByRole("link", { name: "원본 내려받기" })).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("계정 변경과 로그아웃 뒤 다른 사용자가 원본을 읽거나 바꿀 수 없다", async () => {
    const saved = await saveStoryGalleryImage(image);
    useApp.setState({ userId: "gallery-b" });
    expect(await listStoryGallery()).toEqual([]);
    expect(await readStoryGalleryImage(saved.id)).toBeNull();
    await expect(changeStoryGalleryImage(saved, "trashed")).rejects.toThrow();
    useApp.setState({ userId: null });
    await expect(saveStoryGalleryImage(image)).rejects.toThrow("로그인");
    useApp.setState({ userId: "gallery-a" });
    expect(await listStoryGallery()).toEqual([saved]);
  });

  it("인증 세대가 바뀐 시점에 읽고 있던 원본도 표시하지 않는다", async () => {
    const saved = await saveStoryGalleryImage(image);
    const get = store.get.bind(store);
    vi.spyOn(store, "get").mockImplementationOnce(async (...args) => {
      const bytes = await get(...args);
      useApp.setState({ authGeneration: authGeneration + 2 });
      return bytes;
    });
    await expect(readStoryGalleryImage(saved.id)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("원격 URL, 용량 부족, 검증 불일치가 발생하면 목록을 발행하지 않는다", async () => {
    await expect(saveStoryGalleryImage({ ...image, dataUrl: "https://example.invalid/pic" })).rejects.toThrow();
    vi.spyOn(store, "put").mockRejectedValueOnce(new DOMException("저장 공간 부족", "QuotaExceededError"));
    await expect(saveStoryGalleryImage(image)).rejects.toMatchObject({ name: "QuotaExceededError" });
    vi.spyOn(store, "get").mockResolvedValueOnce(null);
    await expect(saveStoryGalleryImage(image)).rejects.toThrow("원본");
    expect(records.size).toBe(0);
  });

  it("SQLite 응답이 유실돼도 저장본을 대조해 완성 항목을 중복 등록하지 않는다", async () => {
    vi.spyOn(database, "kvCompareAndSet").mockImplementationOnce(async (_ns, key, _expected, raw) => {
      records.set(key, raw);
      throw new Error("응답 유실");
    });
    const saved = await saveStoryGalleryImage(image);
    expect(await listStoryGallery()).toEqual([saved]);
    expect(records.size).toBe(1);
  });

  it("저장 공간이 모자라면 원본을 유지하고 생성 요청 없이 저장만 재시도한다", async () => {
    vi.spyOn(store, "put").mockRejectedValueOnce(new DOMException("가득 참", "QuotaExceededError"));
    const generate = vi.spyOn(server, "generateStudioServerFreeImage").mockResolvedValue({
      ok: true, data: { dataUrl: image.dataUrl, width: 1, height: 1, provider: "test", model: "test" },
    });
    vi.spyOn(raster, "decodeStoryImage").mockResolvedValue({ width: 1, height: 1 });
    render(<StudioBg3dStoryImagePrompts cuts={[{
      shotSize: "BustShot", angle: "EyeLevelAngle", position: "Front", lens: "Standard",
      light: "Ambient", backdrop: "interior", cast: 1, pose: "talk", expression: "joy",
    }]} index={0} disabled={false} signedIn busy={false} onBusyChange={vi.fn()} />);
    fireEvent.click(screen.getByTestId("bg3d-story-image-prompts"));
    fireEvent.click(screen.getByTestId("bg3d-story-generate-images"));
    const retry = await screen.findByRole("button", { name: "생성 없이 다시 저장" });
    expect(screen.getByRole("link", { name: "1컷 내려받기" }).getAttribute("href")).toBe(image.dataUrl);
    expect(records.size).toBe(0);
    fireEvent.click(retry);
    expect(await screen.findByText("이 기기의 컷 보관함에 저장했어요.")).toBeTruthy();
    expect(generate).toHaveBeenCalledTimes(1);
    expect((await listStoryGallery())[0]?.dataUrl).toBe(image.dataUrl);
  });

  it("완료한 컷은 여섯 장까지만 유지하고 닫은 원본을 생성 없이 다시 연다", async () => {
    const generate = vi.spyOn(server, "generateStudioServerFreeImage").mockResolvedValue({
      ok: true, data: { dataUrl: image.dataUrl, width: 1, height: 1, provider: "test", model: "test" },
    });
    vi.spyOn(raster, "decodeStoryImage").mockResolvedValue({ width: 1, height: 1 });
    const cue = {
      shotSize: "BustShot", angle: "EyeLevelAngle", position: "Front", lens: "Standard",
      light: "Ambient", backdrop: "interior", cast: 1, pose: "talk", expression: "joy",
    } as const;
    render(<StudioBg3dStoryImagePrompts cuts={Array.from({ length: 7 }, () => cue)}
      index={0} disabled={false} signedIn busy={false} onBusyChange={vi.fn()} />);
    fireEvent.click(screen.getByTestId("bg3d-story-image-prompts"));
    fireEvent.click(screen.getByRole("button", { name: "전체 7컷" }));
    fireEvent.click(screen.getByTestId("bg3d-story-generate-images"));
    expect(await screen.findByRole("button", { name: "1컷 원본 다시 열기" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /컷 내려받기/u })).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "저장한 미리보기 닫기" }));
    expect(screen.queryByRole("link", { name: /컷 내려받기/u })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "1컷 원본 다시 열기" }));
    expect((await screen.findByRole("link", { name: "1컷 내려받기" })).getAttribute("href")).toBe(image.dataUrl);
    expect(generate).toHaveBeenCalledTimes(7);
  });

  it("패널을 닫았다가 다시 열어 원본 다운로드·그림체 재사용·휴지통 복구를 할 수 있다", async () => {
    await saveStoryGalleryImage(image);
    const onStyle = vi.fn();
    render(<StudioBg3dStoryGallery disabled={false} onStyle={onStyle} />);
    const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
    await click("이 기기의 컷 보관함");
    await click("그림체 적용");
    expect(onStyle).toHaveBeenCalledWith(image.style);
    expect(screen.getByRole("link", { name: "원본 내려받기" }).getAttribute("href")).toBe(image.dataUrl);
    await click("휴지통으로 이동");
    expect(await screen.findByText("이 목록에 해당하는 컷이 없어요.")).toBeTruthy();
    await click("이 기기의 컷 보관함");
    await click("이 기기의 컷 보관함");
    await click("휴지통");
    await click("컷 복구");
    expect(await screen.findByText("이 목록에 해당하는 컷이 없어요.")).toBeTruthy();
    await click("전체");
    expect(await screen.findByRole("link", { name: "원본 내려받기" })).toBeTruthy();
  });
});
