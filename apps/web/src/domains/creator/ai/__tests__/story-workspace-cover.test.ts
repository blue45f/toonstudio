// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { isStoredStoryCover, isStoryCoverDataUrl, readStoryCover, STORY_COVER_MAX_BYTES } from "../story-workspace-cover";
import { STORY_TEST_PNG } from "./story-workspace-test-fixtures";

describe("스토리 표지 입력 제한", () => {
  it("실제 PNG 헤더만 허용하고 SVG와 임의 외부 URL을 거절한다", () => {
    expect(isStoryCoverDataUrl(STORY_TEST_PNG)).toBe(true);
    expect(isStoryCoverDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBe(false);
    expect(isStoryCoverDataUrl("https://example.com/cover.png")).toBe(false);
    expect(isStoryCoverDataUrl("data:image/png;base64,bm90LWFuLWltYWdl")).toBe(false);
  });
  it("헤더의 해상도가 한도를 넘으면 브라우저 디코딩 전에 거절한다", () => {
    const bytes = new Uint8Array(24);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(bytes.buffer); view.setUint32(16, 100_000); view.setUint32(20, 100_000);
    expect(isStoryCoverDataUrl(`data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`)).toBe(false);
  });
  it("원본 크기와 형식 오류는 이미지 읽기 전에 실패한다", async () => {
    await expect(readStoryCover(new File([new Uint8Array(STORY_COVER_MAX_BYTES + 1)], "large.png", { type: "image/png" }))).rejects.toThrow("2MB");
    await expect(readStoryCover(new File(["<svg/>"], "cover.svg", { type: "image/svg+xml" }))).rejects.toThrow("PNG");
  });
  it("저장된 표지는 같은 작품의 고정된 미디어 경로만 허용한다", () => {
    const source = `/api/creator/works/own-work/media/cover/${"a".repeat(64)}`;
    expect(isStoredStoryCover(source, "own-work")).toBe(true);
    expect(isStoredStoryCover(source, "other-work")).toBe(false);
    expect(isStoredStoryCover(`${source}?redirect=other`, "own-work")).toBe(false);
  });
});
