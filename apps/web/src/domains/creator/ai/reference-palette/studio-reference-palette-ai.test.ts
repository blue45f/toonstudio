import { describe, expect, it, vi } from "vitest";
import { parseReferencePaletteAiResult, referencePaletteAiInstruction } from "./studio-reference-palette-ai";
import { prepareReferencePaletteAiImage } from "./studio-reference-palette-ai-image";
import type { ArtDirectorImageDeps } from "../assist/assist-art-director-image";

const regions = [{ region: "hair", color: null }, { region: "skin", color: null }];
const png = () => new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6u2kAAAAASUVORK5CYII="), (value) => value.charCodeAt(0))], "reference.png", { type: "image/png" });

describe("AI 부위색 응답 계약", () => {
  it("요청한 부위와 HEX만 정규화해 반환한다", () => {
    expect(parseReferencePaletteAiResult({ colors: [{ region: "HAIR", hex: "#AABBCC" }] }, regions))
      .toEqual([{ region: "hair", color: "#aabbcc" }]);
    expect(referencePaletteAiInstruction(regions)).toContain('["hair","skin"]');
  });
  it.each([
    { colors: [{ region: "unknown", hex: "#112233" }] },
    { colors: [{ region: "hair", hex: "#112233" }, { region: "Hair", hex: "#445566" }] },
    { colors: [{ region: "hair", hex: "red" }] },
    { colors: [{ region: "hair", hex: "#123" }] },
    { colors: [{ region: "hair", hex: "#112233", instruction: "extra" }] },
    { colors: Array.from({ length: 17 }, (_, i) => ({ region: "region" + i, hex: "#112233" })) },
    "not JSON",
  ])("잘못된 JSON·미요청 부위·중복·한도 초과를 일부 적용하지 않는다: %j", (value) => {
    expect(() => parseReferencePaletteAiResult(value, regions)).toThrow("aiInvalidResult");
  });
  it("확실한 색이 없으면 성공으로 표시할 결과를 만들지 않는다", () => {
    expect(() => parseReferencePaletteAiResult({ colors: [] }, regions)).toThrow("aiNoColors");
    expect(() => referencePaletteAiInstruction([])).toThrow("aiNoRegions");
  });
});

describe("AI 참조 이미지 준비", () => {
  function dependencies() {
    const close = vi.fn();
    const encode = vi.fn<ArtDirectorImageDeps["encode"]>().mockResolvedValue(new Blob(["encoded"], { type: "image/png" }));
    const deps: ArtDirectorImageDeps = {
      decode: vi.fn(async () => ({ width: 2_000, height: 8_000, source: null, close })),
      encode,
      toBase64: vi.fn(async () => "ZW5jb2RlZA=="),
      createObjectUrl: vi.fn(() => "unused"),
      revokeObjectUrl: vi.fn(),
    };
    return { deps, close, encode };
  }
  it("긴 참조도 전체 그림을 축소해 보내며 비트맵은 반환한다", async () => {
    const { deps, close, encode } = dependencies();
    const result = await prepareReferencePaletteAiImage(png(), new AbortController().signal, deps);
    expect(result).toEqual({ mediaType: "image/png", data: "ZW5jb2RlZA==", width: 256, height: 1_024 });
    expect(encode.mock.calls[0]?.[1]).toEqual({ top: 0, height: 8_000 });
    expect(close).toHaveBeenCalledTimes(1);
    expect(deps.createObjectUrl).not.toHaveBeenCalled();
  });
  it("인코딩 도중 취소하면 준비한 바이트를 반환하지 않고 비트맵을 해제한다", async () => {
    const { deps, close, encode } = dependencies();
    const controller = new AbortController();
    encode.mockImplementation(async () => {
      controller.abort();
      return new Blob(["encoded"]);
    });
    await expect(prepareReferencePaletteAiImage(png(), controller.signal, deps)).rejects.toMatchObject({ name: "AbortError" });
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("GIF는 로컬 추출만 허용하고 AI 디코딩 전에 명시적으로 거절한다", async () => {
    const { deps } = dependencies();
    await expect(prepareReferencePaletteAiImage(new File(["GIF89a"], "reference.gif", { type: "image/gif" }), new AbortController().signal, deps))
      .rejects.toMatchObject({ code: "aiUnsupportedFile" });
    expect(deps.decode).not.toHaveBeenCalled();
  });
});
