import { describe, expect, it } from "vitest";
import { studioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import { buildSmartEditorBubbleAsset } from "../lettering/studio-smart-editor-insertion";
import { createDefaultEdProceduralBubbleParams } from "../lettering/studio-smart-editor-magic-suite";
import type { El } from "../studio-element-model";
import { normalizeStudioProceduralSourceTransition, normalizeStudioProceduralDocumentTransition, studioAuthoringDocumentError } from "./studio-procedural-source-transition";

function original(): Extract<El, { type: "image" }> {
  const asset = buildSmartEditorBubbleAsset(createDefaultEdProceduralBubbleParams());
  if (!asset.proceduralSvg) throw new Error("원본이 없습니다.");
  return { id: "source-a", type: "image", x: 20, y: 30, width: 240, height: 140, rotation: 12,
    name: "권리 표시 유지", src: studioProceduralSvgRenderUri(asset.proceduralSvg), proceduralSvg: asset.proceduralSvg };
}
describe("벡터 원본에서 래스터로의 명시적 정본 전환", () => {
  it("페이지 이동과 래스터 편집을 함께 해도 전체 문서 ID로 원본 연결을 정리한다", () => {
    const before = original();
    const first = { id: "first", bg: "#ffffff", bgGrad: null, canvasH: 1600, elements: [before] };
    const second = { ...first, id: "second", elements: [] };
    const next = normalizeStudioProceduralDocumentTransition([first, second], [
      { ...first, elements: [] }, { ...second, elements: [{ ...before, src: "blob:cropped-and-moved" }] },
    ]);
    expect(next[1]?.elements[0]).not.toHaveProperty("proceduralSvg");
    expect(studioAuthoringDocumentError({ pagesList: next })).toBeNull();
  });
  it("컷의 크기만 바뀌면 정점을 유지하고 사선·분할처럼 형상이 바뀌면 이전 정점을 떼어낸다", () => {
    const frame = { id: "frame-a", type: "frame" as const, x: 0, y: 0, width: 100, height: 100,
      points: [0, 0, 100, 0, 100, 100, 0, 100], editableFrame: { version: 1 as const, vertices: [
        { x: 0, y: 0, cornerRadius: 0 }, { x: 100, y: 0, cornerRadius: 0 },
        { x: 100, y: 100, cornerRadius: 0 }, { x: 0, y: 100, cornerRadius: 0 }] } };
    const resized = { ...frame, width: 200, height: 50, points: [0, 0, 200, 0, 200, 50, 0, 50] };
    expect(normalizeStudioProceduralSourceTransition([frame], [resized])[0]).toBe(resized);
    const slanted = { ...frame, points: [0, 0, 100, 0, 70, 100, 0, 100] };
    expect(normalizeStudioProceduralSourceTransition([frame], [slanted])[0]).not.toHaveProperty("editableFrame");
  });
  it("자르기·왜곡처럼 새 PNG를 쓰는 편집은 원본 링크만 제거하고 이전 객체를 보존한다", () => {
    const before = original(), next = { ...before, src: "data:image/png;base64,bmV3" };
    const after = normalizeStudioProceduralSourceTransition([before], [next]);
    expect(after[0]).toEqual({ ...next, proceduralSvg: undefined });
    expect(after[0]).not.toHaveProperty("proceduralSvg");
    expect(before.proceduralSvg).toBeDefined(); expect(next.proceduralSvg).toBeDefined();
    expect(studioAuthoringDocumentError({ elements: after })).toBeNull();
  });
  it("원본 재편집·undo 복원·위치 변경은 원본과 다른 필드를 모두 유지한다", () => {
    const before = original();
    const params = createDefaultEdProceduralBubbleParams("Rectangle");
    const source = buildSmartEditorBubbleAsset(params).proceduralSvg;
    if (!source) throw new Error("원본이 없습니다.");
    const edited = { ...before, proceduralSvg: source, src: studioProceduralSvgRenderUri(source) };
    expect(normalizeStudioProceduralSourceTransition([before], [edited])[0]).toBe(edited);
    expect(normalizeStudioProceduralSourceTransition([{ ...before, src: "data:image/png;base64,AA==", proceduralSvg: undefined }], [before])[0]).toBe(before);
    const moved = { ...before, x: 120 };
    expect(normalizeStudioProceduralSourceTransition([before], [moved])[0]).toBe(moved);
  });
  it("다른 페이지를 함께 저장해도 편집한 원본만 전환하고 손상된 예약 주소는 거절한다", () => {
    const before = original(), untouched = { ...original(), id: "source-b" };
    const page = { id: "page-a", bg: "#ffffff", bgGrad: null, canvasH: 1600, elements: [before, untouched] };
    const pages = normalizeStudioProceduralDocumentTransition([page], [{ ...page, elements: [{ ...before, src: "blob:edited" }, untouched] }]);
    expect(pages[0]?.elements[0]).not.toHaveProperty("proceduralSvg");
    expect(pages[0]?.elements[1]).toBe(untouched);
    const bad = { ...before, src: "procedural-svg:render/broken" };
    expect(normalizeStudioProceduralSourceTransition([before], [bad])[0]).toBe(bad);
    expect(studioAuthoringDocumentError({ elements: [bad] })).toContain("일치하지");
  });
  it("대사만 바꾼 변경에서 루비가 제 글자를 따라간다", () => {
    const line: El = { id: "line", type: "text", text: "가나", x: 0, y: 0, width: 200, fontSize: 20, fill: "#111111", rotation: 0, rubySpans: [{ start: 1, end: 2, ruby: "나" }] };
    const page = { id: "first", bg: "#ffffff", bgGrad: null, canvasH: 1600, elements: [line] };
    const next = normalizeStudioProceduralDocumentTransition([page], [{ ...page, elements: [{ ...line, text: "아 가나" }] }]);
    expect(next[0]?.elements[0]).toMatchObject({ text: "아 가나", rubySpans: [{ start: 3, end: 4, ruby: "나" }] });
    const same = [{ ...page, elements: [{ ...line, x: 40 }] }];
    expect(normalizeStudioProceduralDocumentTransition([page], same)).toBe(same);
  });
});
