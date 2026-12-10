import { describe, expect, it, vi } from "vitest";

import { creativeProviderRequest } from "./creative-provider-request";
import type { CreativeReference } from "./creative-provider-schema";
import { CREATIVE_TOOLS, creativeTool } from "./creative-tool-catalog";
import { creativeOptionsForOperation, creativeReferenceRole, DEFAULT_CREATIVE_OPTIONS } from "./creative-tool-options";
import { prepareCreativeToolRequest } from "./creative-tool-request";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
function reference(kind: CreativeReference["kind"], id: string = kind): CreativeReference {
  const mime = kind === "image" ? "image/png" : kind === "video" ? "video/mp4" : "audio/wav";
  const bytes = kind === "image" ? [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0] : kind === "video" ? [0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109] : [82, 73, 70, 70, 4, 0, 0, 0, 87, 65, 86, 69];
  return { id, name: id, role: "reference", kind, dataUrl: "data:" + mime + ";base64," + btoa(String.fromCharCode(...bytes)), ...(kind === "image" ? { width: 1, height: 1 } : kind === "video" ? { durationSec: 3, width: 1280, height: 720 } : { durationSec: 3 }) };
}
function input(id: string, references: readonly CreativeReference[]) {
  const tool = creativeTool(id);
  if (tool.action.kind !== "provider") throw new Error("실행 도구가 필요해요.");
  return { tool, operation: tool.action.operation, references, mask: tool.action.operation === "image-inpaint" ? { ...reference("image", "mask"), role: "mask" as const } : null, prompt: "낮의 작업실과 등장인물", options: DEFAULT_CREATIVE_OPTIONS, costConfirmed: true };
}

describe("도구 화면과 실제 공급자 입력 연결", () => {
  for (const tool of CREATIVE_TOOLS.filter((item) => item.action.kind === "provider")) {
    it(tool.id + "에서 준비한 입력이 실제 공급자 요청 검사를 통과한다", () => {
      if (tool.action.kind !== "provider") throw new Error("실행 도구가 필요해요.");
      const operation = tool.action.operation;
      const references = operation === "image-generate" ? [] : operation === "image-edit" ? [reference("image", "scene"), reference("image", "product")]
        : operation === "video-inpaint" ? [reference("video", "source"), reference("video", "mask")]
        : operation === "avatar" ? [reference("image"), reference("audio")]
        : operation === "video-lipsync" ? [reference("video"), reference("audio")]
        : operation === "video-reference" ? [reference("image"), reference("video")]
        : operation === "video-extend" ? [reference("video")] : [reference("image")];
      expect(() => creativeProviderRequest(prepareCreativeToolRequest(input(tool.id, references)))).not.toThrow();
    });
  }
  it("첫 원본과 추가 참조 역할을 나누고 아바타·입모양 동기화의 음성은 원본으로 연결한다", () => {
    expect(creativeReferenceRole("image-edit", "image", 0)).toBe("source");
    expect(creativeReferenceRole("image-edit", "image", 1)).toBe("reference");
    expect(creativeReferenceRole("avatar", "audio", 1)).toBe("source");
    expect(creativeReferenceRole("video-lipsync", "audio", 0)).toBe("source");
  });
  it("원본이 필요한 제작 레시피를 빈 참조로 실행하지 않는다", () => {
    expect(() => prepareCreativeToolRequest(input("product-swap", [reference("image")]))).toThrow("원본 장면과 새 제품");
    expect(() => prepareCreativeToolRequest(input("product-ad", [reference("video")]))).toThrow("제품 이미지");
    expect(() => prepareCreativeToolRequest(input("video-recreate", [reference("image")]))).toThrow("원본 영상");
  });
  it("영상 만들기에서만 첫·끝 프레임으로 전환하고 두 원본의 순서를 보존한다", () => {
    const first = reference("image", "first"); const last = reference("image", "last");
    const request = prepareCreativeToolRequest({ ...input("video-create", [first, last]), operation: "video-frames", options: { ...DEFAULT_CREATIVE_OPTIONS, durationSec: 12, aspect: "1:1", resolution: "480p", seed: "42" } });
    expect(request.references.map((r) => [r.id, r.role])).toEqual([["first", "first-frame"], ["last", "last-frame"]]);
    expect(creativeProviderRequest(request)).toMatchObject({ first_frame_url: first.dataUrl, last_frame_url: last.dataUrl, duration: "6s", aspect_ratio: "16:9", resolution: "720p", seed: 42 });
    expect(() => prepareCreativeToolRequest({ ...input("video-extend", [reference("video")]), operation: "video-frames" })).toThrow("지원하지 않는");
  });
  it("마스크를 그리지 않은 영역 편집을 전체 이미지 편집으로 보내지 않는다", () => {
    expect(() => prepareCreativeToolRequest({ ...input("smart-edit", [reference("image")]), mask: null })).toThrow("마스크");
  });
  it("직접 만든 영상 마스크를 원본 다음에 연결하고 외부 마스크와 중복 제출하지 않는다", () => {
    const source = reference("video", "source"); const mask = { ...reference("video", "drawn-mask"), role: "mask" as const };
    const tool = CREATIVE_TOOLS.find((item) => item.action.kind === "provider" && item.action.operation === "video-inpaint");
    if (!tool) throw new Error("영상 영역 편집 도구가 필요해요.");
    const request = prepareCreativeToolRequest({ ...input(tool.id, [source]), mask });
    expect(request.references.map((item) => [item.id, item.role])).toEqual([["source", "source"], ["drawn-mask", "mask"]]);
    expect(creativeProviderRequest(request)).toMatchObject({ video_url: source.dataUrl, mask_video_url: mask.dataUrl });
    expect(() => prepareCreativeToolRequest({ ...input(tool.id, [source, reference("video", "uploaded-mask")]), mask })).toThrow("함께 사용할 수 없어요");
    expect(() => prepareCreativeToolRequest(input(tool.id, [source]))).toThrow("영상 마스크");
    expect(() => prepareCreativeToolRequest({ ...input(tool.id, [source]), mask: reference("image") })).toThrow("영상 마스크");
  });
  it("숨은 지시문으로 배경 제거 요금이나 립싱크 입력을 바꾸지 않는다", () => {
    const background = prepareCreativeToolRequest({ ...input("background-remove", [reference("image")]), prompt: "숨은 이전 지시" });
    const lipsync = prepareCreativeToolRequest({ ...input("video-dubbing", [reference("video"), reference("audio")]), prompt: "이전 지시" });
    expect(background.prompt).toBe(""); expect(lipsync.prompt).toBe("");
    expect(creativeProviderRequest(background)).not.toHaveProperty("prompt");
    expect(creativeProviderRequest(lipsync)).not.toHaveProperty("prompt");
  });
  it("다른 도구에서 설정한 시드·출력 수를 지원하지 않는 영상 요청에 넣지 않는다", () => {
    const form = { ...DEFAULT_CREATIVE_OPTIONS, seed: "42", count: 6, layers: 10, resolution: "1080p" as const };
    expect(creativeOptionsForOperation("video-reference", form)).toEqual({ durationSec: 6, aspect: "16:9", resolution: "720p", generateAudio: false });
    expect(creativeOptionsForOperation("avatar", form)).toEqual({});
    expect(creativeOptionsForOperation("image-edit", form)).toMatchObject({ seed: 42, count: 6 });
  });
  it("실행할 수 없는 기능과 기존 작업실 링크를 유료 요청으로 보내지 않는다", () => {
    for (const tool of CREATIVE_TOOLS.filter((item) => item.action.kind !== "provider")) {
      expect(() => prepareCreativeToolRequest({ ...input("image-create", []), tool })).toThrow("지원하지 않는");
    }
    expect(() => creativeTool("unknown-tool")).toThrow();
  });
});
