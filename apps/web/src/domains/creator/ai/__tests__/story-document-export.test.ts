import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { createStoryPdfBytes, encodeStoryDocument, storyDocumentFileName, wrapStoryText } from "../story-document-export";
import { buildTgToTdExportPackage, splitTgStoryIntoCuts } from "../story-cut-splitter-suite";
import { createStoryWorkspaceDocument, parseStoryWorkspaceDocument, STORY_BACKUP_MAX_BYTES } from "../story-workspace-document";

const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64"));

describe("스토리 원본과 문서 내보내기", () => {
  it("DOCX를 실제 압축 문서로 작성하고 8,000자 이후 원문도 보존한다", async () => {
    const text = `${"원고".repeat(4100)}\n마지막 대사 🐱 & <끝>`;
    const output = await encodeStoryDocument("한글 스토리", text, "Docx", "Pretendard");
    const parts = unzipSync(output.content);
    expect(parts["[Content_Types].xml"]).toBeDefined();
    expect(strFromU8(parts["word/document.xml"])).toContain("마지막 대사 🐱 &amp; &lt;끝&gt;");
    expect(output.byteLength).toBe(output.content.byteLength);
    expect(output.mimeType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  });

  it("PDF 바이트를 다시 읽을 수 있고 렌더러의 페이지 수를 보존한다", async () => {
    const bytes = await createStoryPdfBytes("스토리", "본문", "Pretendard", async function* () { yield PNG; yield PNG; });
    const parsed = await PDFDocument.load(bytes);
    expect(parsed.getTitle()).toBe("스토리");
    expect(parsed.getPageCount()).toBe(2);
    expect(parsed.getPage(0).getWidth()).toBeCloseTo(595.28);
  });

  it("HTML에서 사용자 입력을 실행하지 않고 TXT와 함께 원문 전체를 보존한다", async () => {
    const text = `${"가".repeat(9000)}<script>alert('x')</script>\n끝`;
    const html = await encodeStoryDocument("<제목>", text, "Html", "Pretendard");
    const decoded = new TextDecoder().decode(html.content);
    expect(decoded).toContain("&lt;script&gt;");
    expect(decoded).not.toContain("<script>");
    expect(decoded).toContain("가".repeat(9000));
    const txt = await encodeStoryDocument("제목", text, "Txt", "Pretendard");
    expect(new TextDecoder().decode(txt.content)).toBe(`제목\n\n${text}`);
    expect(storyDocumentFileName("../../작품:제목", "docx")).toBe(".._.._작품_제목.docx");
  });

  it("줄바꿈과 유니코드 문자를 PDF 페이지 줄로 나눌 때 잃지 않는다", () => {
    const lines = wrapStoryText("한글🙂끝\n\n다음", (text) => Array.from(text).length * 10, 20);
    expect(lines).toEqual(["한글", "🙂끝", "", "다음"]);
    expect(() => wrapStoryText("본문", () => 0, 0)).toThrow();
  });

  it("컷 전달에서 긴 지문과 대사를 자르지 않는다", () => {
    const text = `${"장면 설명 ".repeat(100)}마지막 대사`;
    const packageData = buildTgToTdExportPackage("story", "제목", splitTgStoryIntoCuts(text).cuts);
    expect(packageData.cuts[0]?.storyboardContent).toBe(text);
  });

  it("백업에 본문·설정·수정 컷을 보존하고 잘못된 순서·필드·중복 ID를 거부한다", () => {
    const document = createStoryWorkspaceDocument("처음\n-----\n끝");
    const edited = { ...document, cuts: document.cuts.map((cut) => ({ ...cut, description: "수정 지문", isModified: true })) };
    expect(parseStoryWorkspaceDocument(JSON.stringify(edited))).toEqual(edited);
    expect(() => parseStoryWorkspaceDocument(JSON.stringify({ ...document, cuts: [...document.cuts].reverse() }))).toThrow();
    expect(() => parseStoryWorkspaceDocument(JSON.stringify({ ...document, concepts: [{ instanceId: "unknown", fieldId: "unsupported", inputText: "설정" }] }))).toThrow();
    expect(() => parseStoryWorkspaceDocument("{bad json")).toThrow("JSON");
    expect(() => parseStoryWorkspaceDocument(JSON.stringify({ ...document, canvasText: "가".repeat(Math.ceil(STORY_BACKUP_MAX_BYTES / 3)) }))).toThrow("너무 큽니다");
  });
});
