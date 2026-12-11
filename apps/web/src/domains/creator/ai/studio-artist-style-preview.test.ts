import { describe, expect, it } from "vitest";
import { synthesizeLocalStyleModelPreviewDataUrl } from "./studio-artist-style-dna";

function svgText(dataUrl: string): string {
  const prefix = "data:image/svg+xml;base64,";
  expect(dataUrl.startsWith(prefix)).toBe(true);
  const bytes = Uint8Array.from(atob(dataUrl.slice(prefix.length)), (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

describe("화풍 미리보기의 브라우저 UTF-8 인코딩", () => {
  it("한글과 이모지를 Node Buffer 없이 SVG에 보존한다", () => {
    const result = synthesizeLocalStyleModelPreviewDataUrl({
      artistLabel: "작가 한글 🐈", triggerWord: "toon_한글_🙂", prompt: "서울의 밤 🌙 — 반가워요",
    });
    const svg = svgText(result.dataUrl);
    expect(svg).toContain("작가 한글 🐈");
    expect(svg).toContain("toon_한글_🙂");
    expect(svg).toContain("서울의 밤 🌙 — 반가워요");
    expect(result).toMatchObject({ width: 832, height: 1216 });
  });

  it("긴 한글·이모지 입력도 기존 글자 수 제한 안에서 안전하게 인코딩한다", () => {
    const source = "한글🌙".repeat(25_000);
    const result = synthesizeLocalStyleModelPreviewDataUrl({ artistLabel: source, triggerWord: source, prompt: source });
    const svg = svgText(result.dataUrl);
    expect(svg).toContain("한글🌙");
    expect(svg).not.toContain(source);
    expect(result.dataUrl.length).toBeLessThan(10_000);
  });
});
